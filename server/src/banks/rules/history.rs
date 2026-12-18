use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use axum::extract::{Path, State};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Banks, Error, Rules};
use crate::store::{
    Statement,
    Value::{Integer, Text},
    sql,
};

// Keep a few concurrent, single-use previews in memory. The client cannot append
// other transactions, and previewing doesn't write a second copy of bank history.
const BATCH: usize = 50;
const PREVIEWS: usize = 8;
type Previews = Arc<Mutex<VecDeque<Preview>>>;

pub(super) fn router() -> Router<Banks> {
    Router::new()
        .route("/api/banks/rules/{id}/preview", get(preview))
        .route("/api/banks/rules/{id}/apply", post(apply))
        .layer(Extension(Previews::default()))
}

#[derive(Serialize)]
struct Preview {
    token: String,
    transactions: Vec<Transaction>,
    more: bool,

    #[serde(skip)]
    rule: String,

    #[serde(skip)]
    revision: i64,
}

#[derive(Serialize)]
struct Transaction {
    name: String,
    date: String,
    amount: i64,
    reviewed: bool,

    #[serde(skip)]
    id: String,

    #[serde(skip)]
    account: String,

    #[serde(skip)]
    needle: String,
}

async fn preview(
    State(b): State<Banks>,
    Extension(previews): Extension<Previews>,
    Path(id): Path<String>,
) -> Result<Response, Error> {
    let rules = Rules::load(&b.db).await?;
    let Some(rule) = rules.ordered.iter().find(|r| r.id == id) else {
        return Err(Error::Invalid("This rule no longer exists."));
    };
    let rows =
        b.db.query(sql!(
            concat!(
                sql!("banks/rules/preview"),
                sql!("banks/rules/eligible"),
                sql!("banks/rules/order")
            ),
            [
                Integer(rule.accepts(-1).into()),
                Integer(rule.accepts(1).into())
            ],
        ))
        .await?;
    let mut matches = rows.into_iter().filter_map(|mut row| {
        let name = row.text();
        let date = row.text();
        let amount = row.number();
        let needle = name.trim().to_lowercase();
        if !rule.matches(&needle) || rules.winner(&needle, amount)?.id != id {
            return None;
        }
        Some(Transaction {
            name,
            date,
            amount,
            reviewed: row.number() != 0,
            id: row.text(),
            account: row.text(),
            needle,
        })
    });
    let transactions = matches.by_ref().take(BATCH).collect();
    let preview = Preview {
        token: Uuid::new_v4().to_string(),
        transactions,
        more: matches.next().is_some(),
        rule: id,
        revision: rule.revision,
    };
    let response = Json(&preview).into_response();
    if !preview.transactions.is_empty() {
        let mut pending = previews.lock().expect("preview queue poisoned");
        if pending.len() == PREVIEWS {
            pending.pop_front();
        }
        pending.push_back(preview);
    }
    Ok(response)
}

impl Transaction {
    fn update(self, rule: &str, revision: i64) -> Statement {
        // Recheck the winner and all material fields in the write itself. The
        // folded name comes from Rust, since SQLite's lower() is ASCII-only.
        sql!(
            concat!(
                sql!("banks/rules/apply"),
                sql!("banks/rules/eligible"),
                sql!("banks/rules/return_id")
            ),
            [
                Text(self.needle),
                Integer(self.amount),
                Text(rule.into()),
                Text(self.id),
                Text(self.account),
                Text(self.name),
                Text(self.date),
                Integer(self.reviewed.into()),
                Integer(revision),
            ],
        )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Approval {
    token: String,
}

#[derive(Serialize)]
struct ResultCount {
    applied: usize,
}

async fn apply(
    State(b): State<Banks>,
    Extension(previews): Extension<Previews>,
    Path(id): Path<String>,
    Json(approval): Json<Approval>,
) -> Result<Json<ResultCount>, Error> {
    let preview = {
        let mut pending = previews.lock().expect("preview queue poisoned");
        let index = pending
            .iter()
            .position(|p| p.rule == id && p.token == approval.token)
            .ok_or(Error::Invalid(
                "Preview these transactions again before applying the rule.",
            ))?;
        pending.remove(index).expect("matched preview is in queue")
    };
    let updates = preview
        .transactions
        .into_iter()
        .map(|e| e.update(&id, preview.revision))
        .collect();
    let applied = b.db.run(updates).await?.iter().map(Vec::len).sum();
    Ok(Json(ResultCount { applied }))
}
