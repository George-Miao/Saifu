use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Error, MAX_CENTS, name};
use crate::Ledger;
use crate::store::{
    Row,
    Value::{Integer, Text},
    sql,
};

#[cfg(test)]
mod tests;

pub(super) fn router() -> Router<Ledger> {
    Router::new()
        .route("/api/category-groups", post(save))
        .route("/api/category-groups/{id}", put(save).delete(remove))
}

#[derive(Serialize)]
pub(super) struct Group {
    id: String,
    name: String,
    categories: Vec<String>,
    unassigned: i64,
}

pub(super) fn read(rows: Vec<Row>) -> Vec<Group> {
    let mut groups: Vec<Group> = Vec::new();
    for mut row in rows {
        let id = row.text();
        let category = row.text();
        if let Some(group) = groups.last_mut().filter(|g| g.id == id) {
            group.categories.push(category);
        } else {
            groups.push(Group {
                id,
                name: row.text(),
                categories: vec![category],
                unassigned: row.number(),
            });
        }
    }
    groups
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edit {
    name: String,
    categories: Vec<String>,

    #[serde(default)]
    unassigned: i64,
}

async fn save(
    State(ledger): State<Ledger>,
    path: Option<Path<String>>,
    Json(edit): Json<Edit>,
) -> Result<StatusCode, Error> {
    let name = name(&edit.name)?;
    if !(0..=MAX_CENTS).contains(&edit.unassigned) {
        return Err(Error::Invalid("Invalid unassigned amount"));
    }
    if edit.categories.is_empty()
        || edit
            .categories
            .iter()
            .any(|c| c.is_empty() || c.contains('\0'))
    {
        return Err(Error::Invalid("Choose at least one saved category"));
    }

    let mut writes = Vec::with_capacity(edit.categories.len() + 2);
    let unassigned = Integer(edit.unassigned);
    let id = if let Some(Path(id)) = path {
        writes.push(sql!(
            "budget/groups/update",
            [Text(name), unassigned, Text(id.clone())],
        ));
        writes.push(sql!("budget/groups/clear_members", [Text(id.clone())],));
        id
    } else {
        let id = Uuid::new_v4().to_string();
        writes.push(sql!(
            "budget/groups/create",
            [Text(id.clone()), Text(name), unassigned],
        ));
        id
    };

    // Selecting the parent makes a stale update a no-op throughout the transaction.
    for category in edit.categories {
        writes.push(sql!(
            "budget/groups/add_member",
            [Text(category), Text(id.clone())],
        ));
    }
    match ledger.db.run(writes).await {
        Err(err) if err.unique() => Err(Error::Invalid(
            "Use a unique group name and assign each category to only one group",
        )),
        Err(err) => Err(err.into()),
        Ok(results) if results[0].is_empty() => Err(Error::NotFound("Group not found")),
        Ok(_) => Ok(StatusCode::NO_CONTENT),
    }
}

async fn remove(State(ledger): State<Ledger>, Path(id): Path<String>) -> Result<StatusCode, Error> {
    let rows = ledger
        .db
        .query(sql!("budget/groups/remove", [Text(id)],))
        .await?;
    if rows.is_empty() {
        return Err(Error::NotFound("Group not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}
