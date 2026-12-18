use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use flume::Receiver;
use jiff::{Timestamp, civil::Date};

use super::{
    Action, Choice, Error, Job, SetupToken, Vault, provision,
    sync::{self, Window},
};
use crate::{
    Ledger,
    config::Banking,
    store::{
        Value::{Integer, Text},
        sql,
    },
};

mod selection;

#[cfg(test)]
mod tests;

use selection::Source;

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;
const PERIOD: Duration = Duration::from_secs(5 * 60);

pub(crate) struct Worker {
    ledger: Ledger,
    vault: Vault,
    jobs: Receiver<Job>,
    tokens: Vec<(String, SetupToken)>,
    accounts: BTreeMap<String, Choice>,
}

// One owner, one importer. No database transaction spans a network request.
impl Worker {
    pub(super) fn new(
        ledger: Ledger,
        config: Banking,
        jobs: Receiver<Job>,
    ) -> Result<Self, &'static str> {
        Ok(Self {
            ledger,
            vault: Vault::new(&config.key)?,
            jobs,
            tokens: config.tokens,
            accounts: config.accounts,
        })
    }

    async fn configure(&mut self) -> Result<(), String> {
        let db = &self.ledger.db;
        for (slot, token) in std::mem::take(&mut self.tokens) {
            provision::connect(db, &self.vault, Some(&slot), None, token)
                .await
                .map_err(|e| match e {
                    Error::Provider(failure) => format!("{slot}: {failure}"),
                    Error::Invalid(msg) => format!("{slot}: {msg}"),
                    _ => format!(
                        "Could not save {slot}. Check storage and rotate the token before retrying."
                    ),
                })?;
        }
        if !self.accounts.is_empty() {
            selection::save(db, Source::Startup, std::mem::take(&mut self.accounts))
                .await
                .map_err(|_| "Check the IDs and types in SAIFU_SIMPLEFIN_ACCOUNTS")?;
        }
        let target = self.ledger.options.backfill_until;
        if target > 0 {
            db.query(sql!("banks/worker/backfill", [Integer(target)],))
                .await
                .map_err(|_| "Could not configure backfill")?;
        }
        Ok(())
    }

    pub(crate) async fn start(mut self) -> Result<(), String> {
        self.configure().await?;
        compio::runtime::spawn(async move {
            let mut tick = Instant::now();
            loop {
                if Instant::now() >= tick {
                    if self.scheduled().await.is_err() {
                        eprintln!("Could not read the bank schedule");
                    }
                    tick = Instant::now() + PERIOD;
                }
                match compio::time::timeout(
                    tick.saturating_duration_since(Instant::now()),
                    self.jobs.recv_async(),
                )
                .await
                {
                    Ok(Ok(job)) => {
                        let _ = job.reply.send(self.execute(job.action).await);
                    }
                    Ok(Err(_)) => break,
                    Err(_) => continue,
                }
            }
        })
        .detach();
        Ok(())
    }

    async fn scheduled(&self) -> Result<(), Error> {
        let options = self.ledger.options;
        let now = Timestamp::now().as_second();
        let rows = self.ledger.db.query(sql!("banks/worker/due", [])).await?;
        for mut row in rows {
            let id = row.text();
            let recent = row.number();
            let backfilling = options.backfilling(row.number());
            let history = row.number();
            let historical = recent != 0
                && (options.sync_hours == 0 || now - recent < options.sync_hours * HOUR);
            if historical && (!backfilling || now - history < options.backfill_hours * HOUR) {
                continue;
            }
            match self.refresh(&id, historical).await {
                Ok(()) | Err(Error::Quota | Error::Provider(_)) => (),
                Err(_) => eprintln!("Bank synchronization could not complete"),
            }
        }
        Ok(())
    }

    async fn execute(&self, action: Action) -> Result<(), Error> {
        let db = &self.ledger.db;
        match action {
            Action::Connect { id, token } => {
                let token = SetupToken::parse(&token).map_err(Error::Provider)?;
                let id = provision::connect(db, &self.vault, None, id, token)
                    .await?
                    .ok_or(Error::Inactive)?;
                self.after_change(&id).await
            }
            Action::Refresh(id) => self.refresh(&id, false).await,
            Action::Select { id, choices } => {
                if selection::save(db, Source::Connection(&id), choices).await? {
                    self.after_change(&id).await?;
                }
                Ok(())
            }
            Action::Disconnect(id) => {
                let result = db
                    .run(vec![
                        sql!("banks/worker/disconnect", [Text(id.clone())]),
                        sql!("banks/clear_issue", [Text(id)]),
                    ])
                    .await?;
                if result[0].is_empty() {
                    return Err(Error::Inactive);
                }
                Ok(())
            }
            Action::Backfill { id, since } => {
                let start = since
                    .parse::<Date>()
                    .ok()
                    .filter(|d| d.to_string() == since)
                    .and_then(|d| d.at(0, 0, 0, 0).to_zoned(self.ledger.zone.clone()).ok())
                    .map(|z| z.timestamp().as_second())
                    .filter(|n| *n > 0)
                    .ok_or(Error::Invalid("Choose a start date after 1970-01-01."))?;
                let result = db
                    .query(sql!(
                        "banks/worker/request_history",
                        [Integer(start), Text(id.clone())]
                    ))
                    .await?;
                if result.is_empty() {
                    return Err(Error::Invalid(
                        "Select accounts, sync, and choose an earlier date.",
                    ));
                }
                self.refresh(&id, true).await
            }
        }
    }

    // A token is single-use. If discovery fails after a successful save, show its stored
    // warning instead of asking the user to submit an already consumed token again.
    async fn after_change(&self, id: &str) -> Result<(), Error> {
        match self.refresh(id, false).await {
            Err(Error::Provider(_)) => Ok(()),
            Err(Error::Quota) => {
                self.warn(
                    id,
                    "Daily request limit reached. Automatic sync will resume later.",
                )
                .await
            }
            result => result,
        }
    }

    async fn warn(&self, id: &str, message: &str) -> Result<(), Error> {
        self.ledger
            .db
            .query(sql!(
                "banks/warning",
                [Text(message.into()), Text(id.into())],
            ))
            .await?;
        Ok(())
    }

    async fn refresh(&self, id: &str, historical: bool) -> Result<(), Error> {
        let db = &self.ledger.db;
        let now = Timestamp::now().as_second();
        let mut row = db
            .query(sql!(
                "banks/worker/connection",
                [Text(id.into()), Integer(now - DAY)]
            ))
            .await?
            .pop()
            .ok_or(Error::Inactive)?;
        let provider = row.text();
        let access = match self.vault.open(id, &row.text()) {
            Ok(url) => url,
            Err(err) => {
                self.warn(
                    id,
                    "Could not unlock this connection. Check the server bank key.",
                )
                .await?;
                return Err(err);
            }
        };
        let mut last = row.number();
        let oldest = row.number();
        let target = row.number();
        let empty = row.number();
        let calls = row.number();
        // Reserve capacity for current-day imports. Bridge's published ceiling is 24/day.
        let limit = self.ledger.options.daily_limit;
        let limit = if historical {
            limit - (limit / 5).max(1)
        } else {
            limit
        };
        if historical && (oldest <= 0 || target < 0) {
            return Ok(());
        }
        let update = if historical {
            sql!("banks/worker/history_attempt")
        } else {
            sql!("banks/worker/sync_attempt")
        };
        for _ in calls..limit {
            let window = if historical {
                Window::earlier(oldest, target, empty, now)
            } else {
                Window::latest(last, oldest, now)
            };
            let at = Timestamp::now().as_second();
            db.run(vec![
                sql!("banks/worker/expire_calls", [Integer(at - DAY)]),
                sql!("banks/worker/record_call", [Text(id.into()), Integer(at)],),
                sql!(update, [Integer(at), Text(id.into())]),
            ])
            .await?;
            let request = window.request(self.ledger.options.pending);
            let result = match provider.as_str() {
                "simplefin" => request.fetch(&access).await,
                _ => return Err(Error::Invalid("Unsupported bank provider.")),
            };
            let feed = match result {
                Ok(feed) => feed,
                Err(failure) => {
                    sync::failed(&self.ledger, id, request, at, failure).await?;
                    return Err(Error::Provider(failure.error));
                }
            };
            let Some(through) =
                sync::apply(&self.ledger, id, feed, window, at, &self.vault).await?
            else {
                return Ok(());
            };
            last = through;
        }
        Err(Error::Quota)
    }
}
