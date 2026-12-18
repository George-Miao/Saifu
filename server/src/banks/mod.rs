use std::collections::BTreeMap;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use flume::Sender;
use serde::Deserialize;

use crate::{
    Ledger,
    store::{
        self, Store,
        Value::{Null, Text},
        sql,
    },
};
use vault::Vault;

mod overview;
mod provision;
pub(crate) mod rules;
mod sync;
mod typing;
mod vault;
mod worker;

pub(crate) use provision::SetupToken;
pub(super) use worker::Worker;

#[cfg(test)]
mod tests;

#[derive(Debug)]
enum Error {
    Invalid(&'static str),
    Inactive,
    Busy,
    Key,
    Storage,
    Provider(compio_simplefin::Error),
    Quota,
}

impl From<store::Error> for Error {
    fn from(_: store::Error) -> Self {
        Self::Storage
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        match self {
            Self::Invalid(reason) => (StatusCode::UNPROCESSABLE_ENTITY, reason),
            Self::Inactive => (StatusCode::CONFLICT, "This connection is not active."),
            Self::Key => (
                StatusCode::SERVICE_UNAVAILABLE,
                "Check the server's bank encryption key.",
            ),
            Self::Storage => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not update bank data.",
            ),
            Self::Busy => (
                StatusCode::SERVICE_UNAVAILABLE,
                "Bank sync is busy. Try again shortly.",
            ),
            Self::Quota => (
                StatusCode::TOO_MANY_REQUESTS,
                "Daily bank request limit reached. Try again later.",
            ),
            Self::Provider(error) => {
                return (StatusCode::BAD_GATEWAY, error.to_string()).into_response();
            }
        }
        .into_response()
    }
}

#[derive(Clone)]
struct Banks {
    db: Store,
    options: crate::config::Options,
    queue: Option<Sender<Job>>,
}

struct Job {
    action: Action,
    reply: Sender<Result<(), Error>>,
}

enum Action {
    Connect {
        id: Option<String>,
        token: String,
    },
    Select {
        id: String,
        choices: BTreeMap<String, Choice>,
    },
    Refresh(String),
    Disconnect(String),
    Backfill {
        id: String,
        since: String,
    },
}

impl Banks {
    async fn dispatch(&self, action: Action) -> Result<StatusCode, Error> {
        let queue = self.queue.as_ref().ok_or(Error::Key)?;
        let (reply, result) = flume::bounded(1);
        queue
            .try_send(Job { action, reply })
            .map_err(|_| Error::Busy)?;
        result.recv_async().await.map_err(|_| Error::Busy)??;
        Ok(StatusCode::NO_CONTENT)
    }
}

pub(super) fn router(
    ledger: Ledger,
    config: Option<crate::config::Banking>,
) -> Result<(Router, Option<Worker>), &'static str> {
    let db = ledger.db.clone();
    let options = ledger.options;
    let (queue, worker) = if let Some(config) = config {
        let (tx, rx) = flume::bounded(8);
        (Some(tx), Some(Worker::new(ledger, config, rx)?))
    } else {
        (None, None)
    };
    let api = Router::new()
        .route("/api/banks", get(overview::list).post(connect))
        .route("/api/banks/{id}", delete(disconnect))
        .route("/api/banks/{id}/reconnect", post(reconnect))
        .route("/api/banks/{id}/sync", post(refresh))
        .route("/api/banks/{id}/backfill", post(backfill))
        .route("/api/banks/{id}/accounts", put(select))
        .route("/api/banks/items/{id}", put(classify))
        .merge(rules::router())
        .with_state(Banks { db, queue, options });
    Ok((api, worker))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Setup {
    token: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Choice {
    selected: bool,
    #[serde(rename = "type")]
    kind: String,
    pub(crate) replace: Option<String>,
}

impl Choice {
    pub(crate) fn valid(&self) -> bool {
        (self.selected || self.replace.is_none())
            && matches!(
                self.kind.as_str(),
                "checking" | "savings" | "credit" | "loan" | "investment" | "other"
            )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct History {
    since: String,
}

async fn connect(
    State(b): State<Banks>,
    Json(Setup { token }): Json<Setup>,
) -> Result<StatusCode, Error> {
    b.dispatch(Action::Connect { id: None, token }).await
}
async fn reconnect(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(Setup { token }): Json<Setup>,
) -> Result<StatusCode, Error> {
    b.dispatch(Action::Connect {
        id: Some(id),
        token,
    })
    .await
}
async fn select(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(choices): Json<BTreeMap<String, Choice>>,
) -> Result<StatusCode, Error> {
    if choices.is_empty() {
        return Err(Error::Invalid("Choose at least one account to update."));
    }
    b.dispatch(Action::Select { id, choices }).await
}
async fn refresh(State(b): State<Banks>, Path(id): Path<String>) -> Result<StatusCode, Error> {
    b.dispatch(Action::Refresh(id)).await
}
async fn disconnect(State(b): State<Banks>, Path(id): Path<String>) -> Result<StatusCode, Error> {
    b.dispatch(Action::Disconnect(id)).await
}
async fn backfill(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(History { since }): Json<History>,
) -> Result<StatusCode, Error> {
    b.dispatch(Action::Backfill { id, since }).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Classification {
    kind: String,
    category: String,
}

async fn classify(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(change): Json<Classification>,
) -> Result<StatusCode, Error> {
    let category = match change.kind.as_str() {
        "expense" | "refund" if !change.category.is_empty() => Text(change.category),
        "expense" | "refund" | "income" | "transfer" | "duplicate"
            if change.category.is_empty() =>
        {
            Null
        }
        _ => return Err(Error::Invalid("Choose a valid classification.")),
    };
    let rows =
        b.db.query(sql!(
            "banks/classify",
            [Text(change.kind), category, Text(id)]
        ))
        .await?;
    if rows.is_empty() {
        return Err(Error::Invalid(
            "Choose a valid type and category for this transaction.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
