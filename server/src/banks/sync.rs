use std::collections::HashMap;

use compio_simplefin::{Failure, Feed, Request};
use jiff::Timestamp;
use uuid::Uuid;

use super::{Error, Vault, rules::Rules, typing};
use crate::{
    Ledger,
    store::{
        Statement,
        Value::{Integer, Null, Text},
        sql,
    },
};

const DAY: i64 = 86_400;
// Bridge accepts 90 days but reports gen.api on any range longer than 45 days.
const LIMIT: i64 = 45 * DAY;
const OVERLAP: i64 = 5 * DAY;
const MAX_CENTS: u64 = (1 << 53) - 1;

pub(super) struct Window {
    pub start: i64,
    pub end: i64,
    kind: Kind,
}

enum Kind {
    Initial,
    Latest,
    CatchUp,
    History {
        oldest: i64,
        target: i64,
        empty: i64,
    },
}

impl Window {
    pub fn latest(last: i64, oldest: i64, now: i64) -> Self {
        let end = now + 1;
        if oldest == 0 {
            return Self {
                start: end - LIMIT,
                end,
                kind: Kind::Initial,
            };
        }
        // Advance from the last imported second rather than skipping a gap after a pause.
        let start = last + 1 - OVERLAP;
        let page_end = (start + LIMIT).min(end);
        Self {
            start,
            end: page_end,
            kind: if page_end < end {
                Kind::CatchUp
            } else {
                Kind::Latest
            },
        }
    }

    fn current(&self) -> bool {
        matches!(self.kind, Kind::Initial | Kind::Latest)
    }

    pub(super) fn request(&self, pending: bool) -> Request {
        Request {
            start: self.start,
            end: self.end,
            pending: pending && self.current(),
        }
    }

    pub fn earlier(oldest: i64, target: i64, empty: i64, now: i64) -> Self {
        let end = (oldest + OVERLAP).min(now + 1);
        let start = (end - LIMIT).max(target).max(1);
        Self {
            start,
            end,
            kind: Kind::History {
                oldest,
                target,
                empty,
            },
        }
    }
}

pub(super) fn received(
    account: &str,
    transaction: compio_simplefin::Transaction,
    date: String,
    rule: Option<(&str, i64)>,
) -> Statement {
    // A rule can be edited or deleted after matching but before the import commits.
    let (id, revision) = match rule {
        Some((id, revision)) => (Text(id.into()), Integer(revision)),
        None => (Null, Null),
    };
    // Preserve decisions and reviews on overlap. A new upstream ID with an existing
    // date/amount is only a candidate; never merge two real purchases by heuristic.
    sql!(
        "banks/sync/transaction",
        [
            Text(Uuid::new_v4().to_string()),
            Text(account.into()),
            Text(transaction.id),
            Text(transaction.name),
            Integer(transaction.amount),
            Text(date),
            id,
            revision
        ]
    )
}

// The immediately preceding statement sets the public warning in the same transaction.
// The request is rendered from typed parameters, never from the credential-bearing access URL.
fn issue(
    connection: &str,
    now: i64,
    request: Request,
    status: Option<u16>,
    encrypted: Option<String>,
) -> Statement {
    sql!(
        "banks/sync/issue",
        [
            Integer(now),
            Text(format!("GET {request}")),
            status.map_or(Null, |code| Integer(code.into())),
            encrypted.map_or(Null, Text),
            Text(connection.into()),
        ],
    )
}

pub(super) async fn failed(
    ledger: &Ledger,
    connection: &str,
    request: Request,
    now: i64,
    failure: Failure,
) -> Result<(), Error> {
    ledger
        .db
        .run(vec![
            sql!(
                "banks/warning",
                [Text(failure.error.to_string()), Text(connection.into())],
            ),
            issue(connection, now, request, failure.status, None),
        ])
        .await?;
    Ok(())
}

// A completed catch-up page returns the committed cursor for the next request.
pub(super) async fn apply(
    ledger: &Ledger,
    connection: &str,
    feed: Feed,
    window: Window,
    now: i64,
    vault: &Vault,
) -> Result<Option<i64>, Error> {
    let db = &ledger.db;
    let mut known = HashMap::new();
    let mut selected = 0;
    for mut row in db
        .query(sql!("banks/sync/accounts", [Text(connection.into())],))
        .await?
    {
        let remote = row.text();
        let id = row.text();
        let enabled = row.number() != 0;
        if enabled {
            selected += 1;
        }
        known.insert(remote, (id, enabled));
    }
    let rules = Rules::load(db).await?;
    let mut warnings = feed.warnings;
    let mut changes = Vec::new();
    let mut pending = Vec::new();
    let mut found = false;
    let latest = window.current();
    for account in feed.accounts {
        if account.balance.unsigned_abs() > MAX_CENTS
            || Timestamp::from_second(account.balance_at).is_err()
        {
            warnings.push("An account has an invalid balance or timestamp.".into());
            continue;
        }
        let (id, enabled) = match known.remove(&account.id) {
            Some(record) => record,
            None if latest => (Uuid::new_v4().to_string(), false),
            None => continue,
        };
        if latest {
            changes.push(sql!(
                "banks/sync/account",
                [
                    Text(id.clone()),
                    Text(connection.into()),
                    Text(account.id),
                    Text(account.name),
                    Text(account.institution),
                    Integer(account.balance),
                    Integer(account.balance_at)
                ]
            ));
            if !enabled && let Some(hint) = typing::provider(&id, account.type_hints) {
                changes.push(hint);
            }
        }
        if !enabled {
            continue;
        }
        if latest {
            changes.push(sql!(
                "banks/sync/observe",
                [
                    Text(id.clone()),
                    Integer(account.balance_at),
                    Integer(account.balance)
                ]
            ));
        }
        for tx in account.transactions {
            if tx.amount == 0 {
                continue;
            }
            if tx.amount.unsigned_abs() > MAX_CENTS {
                warnings.push("A transaction was outside the supported amount range.".into());
                continue;
            }
            if tx.pending {
                if latest && ledger.options.pending && warnings.is_empty() {
                    pending.push(sql!(
                        "banks/sync/pending",
                        [
                            Text(id.clone()),
                            Text(tx.id),
                            Text(tx.name),
                            Integer(tx.amount)
                        ]
                    ));
                }
                continue;
            }
            if let Kind::History { oldest, .. } = window.kind
                && tx.posted < oldest
            {
                found = true;
            }
            let date = Timestamp::from_second(tx.posted)
                .map_err(|_| Error::Invalid("Invalid bank date."))?
                .to_zoned(ledger.zone.clone())
                .date()
                .to_string();
            let rule = rules.matching(&tx.name, tx.amount);
            changes.push(received(&id, tx, date, rule));
        }
    }
    if latest && warnings.is_empty() {
        for (id, _) in known.values() {
            changes.push(sql!("banks/sync/missing", [Text(id.clone())],));
        }
    }
    if known.values().any(|(_, enabled)| *enabled) {
        warnings.push(
            "A selected account was not returned. Check the connection before continuing history."
                .into(),
        );
    }
    let complete = warnings.is_empty();
    // Pending is a snapshot, not a stream of independent posted transactions.
    if latest && complete && selected > 0 {
        changes.push(sql!("banks/sync/clear_pending", [Text(connection.into())],));
        changes.extend(pending);
    }
    let warning = if complete {
        Null
    } else {
        Text(warnings.join(" "))
    };
    changes.push(sql!("banks/warning", [warning, Text(connection.into())],));
    let through = window.end - 1;
    if !complete {
        let encrypted = if feed.errors.is_empty() {
            None
        } else {
            // Error messages can contain personal details. Bind them to this connection
            // and a distinct purpose so they cannot be substituted for access credentials.
            let json = serde_json::to_string(&feed.errors).map_err(|_| Error::Storage)?;
            Some(vault.seal(&format!("sync-error:{connection}"), &json)?)
        };
        changes.push(issue(
            connection,
            now,
            window.request(ledger.options.pending),
            Some(200),
            encrypted,
        ));
    } else if let Kind::History { target, empty, .. } = window.kind {
        // Ignore repeats in the overlap. Explicit backfill crosses empty windows.
        let blanks = if found { 0 } else { empty + 1 };
        let stop = window.start <= target.max(1) || (target == 0 && blanks >= 2);
        changes.push(sql!(
            "banks/sync/history",
            [
                Integer(window.start),
                Integer(blanks),
                Integer(if stop { -1 } else { target }),
                Text(connection.into()),
            ],
        ));
    } else if matches!(window.kind, Kind::Initial) && selected > 0 {
        let target = ledger.options.backfill_until.max(0);
        let until = if target >= window.start { -1 } else { target };
        changes.push(sql!(
            "banks/sync/synced_range",
            [
                Integer(through),
                Integer(window.start),
                Integer(until),
                Text(connection.into())
            ]
        ));
    } else {
        changes.push(sql!(
            "banks/sync/synced",
            [Integer(through), Text(connection.into())],
        ));
    }
    db.run(changes).await?;
    Ok((complete && matches!(window.kind, Kind::CatchUp)).then_some(through))
}
