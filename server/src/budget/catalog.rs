use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use emojis::Emoji;
use serde::Deserialize;

use super::{Error, name, set_limit};
use crate::Ledger;
use crate::store::{
    Statement, Value,
    Value::{Integer, Null, Text},
    sql,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Category {
    name: String,
    emoji: Option<&'static Emoji>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Edit {
    previous: Option<String>,
    name: String,
    emoji: Option<&'static Emoji>,
    limit: Option<i64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Removal {
    name: String,
    replacement: String,
}

fn icon(emoji: Option<&Emoji>) -> Value {
    emoji.map_or(Null, |e| Text(e.as_str().into()))
}

// An ordinary assignment or a startup declaration must not reset an owner's choice.
pub(super) fn record(name: &str, emoji: Option<&Emoji>, replace: bool) -> Statement {
    sql!(
        "budget/catalog/record",
        [Text(name.into()), icon(emoji), Integer(replace.into())],
    )
}

pub(crate) fn seed(value: serde_json::Value) -> Option<Vec<Statement>> {
    let category: Category = serde_json::from_value(value).ok()?;
    Some(vec![record(
        &name(&category.name).ok()?,
        category.emoji,
        false,
    )])
}

pub(super) async fn save(
    State(ledger): State<Ledger>,
    Json(edit): Json<Edit>,
) -> Result<StatusCode, Error> {
    let next = name(&edit.name)?;
    let previous = edit.previous.as_deref().map(name).transpose()?;
    let emoji = icon(edit.emoji);
    let budget = edit
        .limit
        .map(|limit| set_limit(previous.as_ref().unwrap_or(&next).clone(), limit, true))
        .transpose()?;

    let mut writes = Vec::new();
    if let Some(old) = previous {
        // Update the source before renaming so a stale edit cannot change the destination.
        writes.extend(budget);
        if old == next {
            writes.push(sql!("budget/catalog/change_emoji", [emoji, Text(next)]));
        } else {
            rename(&mut writes, old, next, emoji);
        }
    } else {
        writes.push(sql!("budget/catalog/create", [Text(next), emoji]));
        writes.extend(budget);
    }
    match ledger.db.run(writes).await {
        Err(err) if err.unique() => Err(Error::Invalid("This category already exists.")),
        Err(err) => Err(err.into()),
        Ok(results) if results.iter().all(Vec::is_empty) => {
            Err(Error::NotFound("Category not found"))
        }
        Ok(_) => Ok(StatusCode::NO_CONTENT),
    }
}

// Bank transactions, schedules and rules store category names without a foreign key.
macro_rules! reassign {
    ($scope:literal, $old:expr, $next:expr $(, $extra:literal)* $(,)?) => {
        [
            concat!(sql!($scope), sql!("budget/catalog/rename_transactions")),
            concat!(sql!($scope), sql!("budget/catalog/rename_schedules")),
            concat!(sql!($scope), sql!("budget/catalog/rename_rules")),
            $(concat!(sql!($scope), sql!($extra)),)*
        ]
        .map(|query| sql!(query, [Text($old.clone()), Text($next.clone())]))
    };
}

fn rename(writes: &mut Vec<Statement>, old: String, next: String, emoji: Value) {
    // Manual entries, group members and occurrence overrides follow the catalog foreign key.
    writes.push(sql!(
        "budget/catalog/rename",
        [Text(next.clone()), emoji, Text(old.clone())],
    ));
    writes.extend(reassign!("budget/catalog/renamed", old, next));
}

pub(super) async fn remove(
    State(ledger): State<Ledger>,
    Json(removal): Json<Removal>,
) -> Result<StatusCode, Error> {
    let old = name(&removal.name)?;
    let next = if removal.replacement.is_empty() {
        String::new()
    } else {
        name(&removal.replacement)?
    };
    if old == next {
        return Err(Error::Invalid("Choose a different category"));
    }

    // A stale source or destination must leave every allocation and group intact.
    let writes = reassign!(
        "budget/catalog/reassignment",
        old,
        next,
        "budget/catalog/move_entries",
        "budget/catalog/move_occurrences",
        "budget/catalog/dissolve",
        "budget/catalog/ungroup",
        "budget/catalog/remove",
    );
    let results = ledger.db.run(writes.into()).await?;
    if results.last().is_none_or(Vec::is_empty) {
        return Err(Error::NotFound("Category or replacement not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}
