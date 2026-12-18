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

fn rename(writes: &mut Vec<Statement>, old: String, next: String, emoji: Value) {
    let change = |query| sql!(query, [Text(next.clone()), Text(old.clone())]);
    // Manual entries, group members and occurrence overrides follow the catalog foreign key.
    writes.extend([
        sql!(
            "budget/catalog/rename",
            [Text(next.clone()), emoji, Text(old.clone())],
        ),
        change(sql!("budget/catalog/rename_transactions")),
        change(sql!("budget/catalog/rename_schedules")),
        change(sql!("budget/catalog/rename_rules")),
    ]);
}
