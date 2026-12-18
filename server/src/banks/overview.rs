use axum::{Json, extract::State};
use jiff::Timestamp;
use serde::Serialize;
use std::collections::HashMap;

use super::{Banks, Error, rules::Rules, typing};
use crate::store::sql;

#[derive(Serialize)]
pub(super) struct Overview {
    enabled: bool,

    #[serde(rename = "staleHours")]
    stale_hours: i64,
    connections: Vec<Connection>,
    accounts: Vec<Account>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Connection {
    id: String,
    provider: String,
    active: bool,
    last_sync: Option<i64>,
    warning: Option<String>,
    last_issue: Option<SyncIssue>,
    oldest: Option<String>,
    backfilling: bool,
}

#[derive(Serialize)]
struct SyncIssue {
    at: i64,
    request: String,
    status: Option<i64>,
    response: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    id: String,
    connection: String,
    name: String,
    institution: String,
    balance: i64,
    balance_at: i64,
    selected: bool,
    missing: bool,

    #[serde(rename = "type")]
    kind: Option<String>,

    type_source: Option<&'static str>,
    pending: Vec<Pending>,
    history: Vec<Observation>,
}

#[derive(Serialize)]
struct Pending {
    name: String,
    amount: i64,

    #[serde(skip_serializing_if = "Option::is_none")]
    nickname: Option<String>,
}

#[derive(Serialize)]
struct Observation {
    at: i64,
    balance: i64,
}

pub(super) async fn list(State(b): State<Banks>) -> Result<Json<Overview>, Error> {
    // Never select access credentials for a user-facing projection.
    let mut sets =
        b.db.run(vec![
            sql!("banks/overview/connections", []),
            sql!("banks/overview/accounts", []),
            Rules::query(),
            sql!(
                "banks/overview/pending",
                [crate::store::Value::Integer(b.options.pending.into())]
            ),
            sql!("banks/overview/observations", []),
        ])
        .await?
        .into_iter();
    let mut connections = Vec::new();
    for mut row in sets.next().unwrap() {
        let id = row.text();
        let provider = row.text();
        let active = row.number() != 0;
        let last = row.number();
        let warning = row.optional();
        let oldest = row.number();
        let target = row.number();
        let backfilling = active && b.options.backfilling(target);
        let last_issue = row.optional().map(|request| {
            let at = row.number();
            let status = row.number();
            SyncIssue {
                at,
                request,
                status: (status != 0).then_some(status),
                response: row.text(),
            }
        });
        let oldest = if oldest > 0 {
            Some(
                Timestamp::from_second(oldest)
                    .map_err(|_| Error::Storage)?
                    .to_string()[..10]
                    .to_owned(),
            )
        } else {
            None
        };
        connections.push(Connection {
            id,
            provider,
            active,
            last_sync: (last != 0).then_some(last),
            warning,
            last_issue,
            oldest,
            backfilling,
        });
    }
    let mut accounts = Vec::new();
    let mut positions = HashMap::new();
    for mut row in sets.next().unwrap() {
        let id = row.text();
        positions.insert(id.clone(), accounts.len());
        let connection = row.text();
        let name = row.text();
        let institution = row.text();
        let balance = row.number();
        let balance_at = row.number();
        let selected = row.number() != 0;
        let missing = row.number() != 0;
        let saved = row.text();
        let (kind, source) = match row.optional().as_deref() {
            Some("manual") => (Some(saved), "manual"),
            _ if !b.options.auto_account_types => (None, "manual"),
            Some("provider") => (row.optional(), "provider"),
            _ => (typing::from_name(&name).map(String::from), "name"),
        };
        accounts.push(Account {
            id,
            connection,
            name,
            institution,
            balance,
            balance_at,
            selected,
            missing,
            type_source: kind.as_ref().map(|_| source),
            kind,
            pending: Vec::new(),
            history: Vec::new(),
        });
    }
    let rules = Rules::read(sets.next().unwrap());
    for mut row in sets.next().unwrap() {
        let account = positions[&row.text()];
        let name = row.text();
        let amount = row.number();
        accounts[account].pending.push(Pending {
            nickname: rules.nickname(&name, amount),
            name,
            amount,
        });
    }
    for mut row in sets.next().unwrap() {
        let account = positions[&row.text()];
        accounts[account].history.push(Observation {
            at: row.number(),
            balance: row.number(),
        });
    }
    Ok(Json(Overview {
        enabled: b.queue.is_some(),
        stale_hours: b.options.stale_hours,
        connections,
        accounts,
    }))
}
