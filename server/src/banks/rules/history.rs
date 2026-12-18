use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};

use super::{Banks, Error, needle};
use crate::store::{
    Statement, Store,
    Value::{Integer, Null, Text},
    sql,
};

// Only the name fold is engine-specific. Both paths use the same eligibility
// and priority checks, including when a save races an import or another edit.
macro_rules! matching {
    ($db:expr, $target:literal, $action:literal) => {
        match $db {
            Store::Sqlite(_) => concat!(
                sql!($target),
                sql!("banks/rules/sqlite"),
                sql!("banks/rules/eligible"),
                sql!($action),
            ),
            Store::Postgres(_) => concat!(
                sql!($target),
                sql!("banks/rules/postgres"),
                sql!("banks/rules/eligible"),
                sql!($action),
            ),
        }
    };
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Draft {
    merchant: String,
    exact: bool,
    kind: String,
    editing: Option<String>,
}

#[derive(Serialize)]
pub(super) struct Transaction {
    name: String,
    date: String,
    amount: i64,
    reviewed: bool,
}

pub(super) async fn matches(
    State(b): State<Banks>,
    Json(draft): Json<Draft>,
) -> Result<Json<Vec<Transaction>>, Error> {
    let kind = super::kind(Some(&draft.kind), false)?;
    let query = matching!(&b.db, "banks/rules/draft", "banks/rules/matches");
    let rows =
        b.db.query(sql!(
            query,
            [
                draft.editing.map_or(Null, Text),
                Text(needle(&draft.merchant)?),
                Integer(draft.exact.into()),
                Text(kind.into()),
            ],
        ))
        .await?;
    Ok(Json(
        rows.into_iter()
            .map(|mut row| Transaction {
                name: row.text(),
                date: row.text(),
                amount: row.number(),
                reviewed: row.number() != 0,
            })
            .collect(),
    ))
}

pub(super) fn classify(db: &Store, id: String) -> Statement {
    let query = matching!(db, "banks/rules/saved", "banks/rules/classify");
    sql!(query, [Text(id)])
}
