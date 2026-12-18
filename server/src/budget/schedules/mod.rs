use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::{StatusCode, header::CACHE_CONTROL};
use axum::response::IntoResponse;
use axum::routing::{get, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Error, MAX_CENTS, name, validate_date};
use crate::Ledger;
use crate::store::{
    Row, Statement, Value,
    Value::{Integer, Text},
    sql,
};
use cadence::{Cadence, date};
use matching::Matching;
pub(super) use matching::{MAX_DAYS, Rule, merchant};

mod actions;
mod cadence;
mod matching;
mod suggestions;

#[cfg(test)]
mod tests;

pub(super) fn router() -> Router<Ledger> {
    Router::new()
        .route("/api/schedules", get(list).post(create))
        .route("/api/schedules/dismiss", put(dismiss))
        .route("/api/schedules/{id}", put(change).delete(remove))
        .route("/api/schedules/{id}/matching", put(matching::change))
        .route("/api/schedules/{id}/category", put(actions::categorize))
        .route("/api/schedules/{id}/skip", put(actions::skip))
        .route("/api/schedules/{id}/pay", put(actions::pay))
        .route("/api/schedules/{id}/review", put(actions::review))
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Bill {
    name: String,
    amount: i64,
    category: String,
    start: String,
    frequency: String,

    #[serde(default, skip_serializing_if = "Matching::is_empty")]
    matching: Matching,

    #[serde(skip_serializing)]
    emoji: Option<&'static emojis::Emoji>,
}

impl Bill {
    fn read(row: &mut Row) -> Self {
        Self {
            name: row.text(),
            amount: row.number(),
            category: row.text(),
            start: row.text(),
            frequency: row.text(),
            matching: Matching::read(row),
            emoji: None,
        }
    }
}

#[derive(Serialize)]
struct Schedule {
    id: String,
    status: String,

    #[serde(flatten)]
    bill: Bill,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct List {
    schedules: Vec<Schedule>,
    suggestions: Vec<Bill>,
    match_days: i64,
}

async fn list(State(ledger): State<Ledger>) -> Result<impl IntoResponse, Error> {
    let today = date(&ledger.today());
    let mut reads = vec![sql!("budget/schedules/list", [],)];
    if ledger.options.suggest_bills {
        reads.push(suggestions::history(today));
        reads.push(sql!("budget/schedules/dismissed", []));
    }
    let mut results = ledger.db.run(reads).await?.into_iter();
    let schedules = results
        .next()
        .unwrap()
        .into_iter()
        .map(|mut row| Schedule {
            id: row.text(),
            status: row.text(),
            bill: Bill::read(&mut row),
        })
        .collect::<Vec<_>>();
    let match_days = ledger.options.match_days;
    let suggestions = match (results.next(), results.next()) {
        (Some(history), Some(dismissed)) => {
            suggestions::detect(&schedules, history, dismissed, today, match_days)
        }
        _ => Vec::new(),
    };
    Ok((
        [(CACHE_CONTROL, "no-store")],
        Json(List {
            schedules,
            suggestions,
            match_days,
        }),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Dismissal {
    name: String,
    amount: i64,
}

async fn dismiss(
    State(ledger): State<Ledger>,
    Json(item): Json<Dismissal>,
) -> Result<StatusCode, Error> {
    validate_amount(item.amount)?;
    let label = name(&item.name)?.to_lowercase();
    ledger
        .db
        .run(vec![sql!(
            "budget/schedules/dismiss",
            [Text(label), Integer(item.amount)]
        )])
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn create(State(ledger): State<Ledger>, Json(bill): Json<Bill>) -> Result<StatusCode, Error> {
    ledger.db.run(writes(bill, ledger.today(), true)?).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) fn seed(value: serde_json::Value, today: &str) -> Option<Vec<Statement>> {
    writes(serde_json::from_value(value).ok()?, today.to_owned(), false).ok()
}

fn validate_amount(amount: i64) -> Result<(), Error> {
    if !(1..=MAX_CENTS).contains(&amount) {
        return Err(Error::Invalid("Use a positive amount in whole cents"));
    }
    Ok(())
}

fn validate(amount: i64, start: &str, frequency: &str) -> Result<(), Error> {
    validate_amount(amount)?;
    validate_date(start)?;
    if Cadence::parse(frequency).is_none() {
        return Err(Error::Invalid("Choose a valid bill frequency"));
    }
    Ok(())
}

impl Bill {
    fn params(self, id: String, category: String) -> Result<[Value; 7], Error> {
        validate(self.amount, &self.start, &self.frequency)?;
        Ok([
            Text(id),
            Text(name(&self.name)?),
            Integer(self.amount),
            Text(category),
            Text(self.start),
            Text(self.frequency),
            self.matching.store()?,
        ])
    }
}

fn writes(bill: Bill, today: String, replace: bool) -> Result<Vec<Statement>, Error> {
    let id = Uuid::new_v4().to_string();
    // A past anchor reserves earlier bills. A future anchor can be paused today.
    let since = today.min(bill.start.clone());
    let category = name(&bill.category)?;
    Ok(vec![
        super::catalog::record(&category, bill.emoji, replace),
        sql!(
            "budget/schedules/create",
            bill.params(id.clone(), category)?
        ),
        sql!("budget/schedules/activate", [Text(id), Text(since)]),
    ])
}

async fn replace(ledger: &Ledger, id: String, bill: Bill) -> Result<StatusCode, Error> {
    let category = if bill.category.is_empty() {
        String::new()
    } else {
        name(&bill.category)?
    };
    let emoji = bill.emoji.map_or(Value::Null, |e| Text(e.as_str().into()));
    let results = ledger
        .db
        .run(vec![
            sql!(
                concat!(
                    sql!("budget/schedules/editable"),
                    sql!("budget/schedules/replace")
                ),
                bill.params(id.clone(), category)?,
            ),
            sql!(
                concat!(
                    sql!("budget/schedules/editable"),
                    sql!("budget/schedules/backdate")
                ),
                [Text(id.clone())],
            ),
            sql!(
                concat!(
                    sql!("budget/schedules/editable"),
                    sql!("budget/schedules/category")
                ),
                [Text(id), emoji],
            ),
        ])
        .await?;
    if results[0].is_empty() {
        return Err(Error::NotFound("No schedule available for that change"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Edit {
    Bill(Bill),
    Criteria {
        amount: i64,
        matching: Option<Matching>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, tag = "action", rename_all = "lowercase")]
enum Change {
    Pause {},
    Resume {},
    Archive {},
    Edit(Edit),
}

async fn change(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(change): Json<Change>,
) -> Result<StatusCode, Error> {
    let status = match change {
        Change::Pause {} => "paused",
        Change::Resume {} => "active",
        Change::Archive {} => "archived",
        Change::Edit(Edit::Bill(bill)) => return replace(&ledger, id, bill).await,
        Change::Edit(Edit::Criteria { amount, matching }) => {
            validate_amount(amount)?;
            return matching::save(&ledger, id, Some(amount), matching).await;
        }
    };
    let rows = ledger
        .db
        .query(sql!(
            "budget/schedules/change_status",
            [Text(ledger.today()), Text(status.into()), Text(id)],
        ))
        .await?;
    if rows.is_empty() {
        return Err(Error::NotFound("No schedule available for that change"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(State(ledger): State<Ledger>, Path(id): Path<String>) -> Result<StatusCode, Error> {
    // The activation periods define the rule. Settled occurrences can still
    // reference the schedule after its last period has been removed.
    let results = ledger
        .db
        .run(vec![
            sql!("budget/schedules/remove_periods", [Text(id.clone())]),
            sql!("budget/schedules/remove_open", [Text(id.clone())]),
            sql!("budget/schedules/remove", [Text(id)]),
        ])
        .await?;
    if results[0].is_empty() {
        return Err(Error::NotFound("Recurring rule not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub(super) struct Occurrence {
    pub id: String,
    pub name: String,
    pub category: String,
    pub amount: i64,
    pub due: String,
    pub paid_on: Option<String>,
    pub reviewed: bool,
    pub frequency: Option<String>,
    pub matching: Option<Arc<Rule>>,
}

pub(super) struct Window {
    pub normal: (String, String),
    pub extended: (String, String),
}

impl Window {
    pub fn params(&self) -> [Value; 4] {
        [
            Text(self.extended.0.clone()),
            Text(self.normal.0.clone()),
            Text(self.extended.1.clone()),
            Text(self.normal.1.clone()),
        ]
    }
}

pub(super) fn queries(window: &Window) -> [Statement; 2] {
    [
        sql!(
            concat!(
                sql!("budget/schedules/window"),
                sql!("budget/schedules/series"),
                sql!("budget/schedules/periods")
            ),
            window.params(),
        ),
        // Explicit links use a 36-character UUID, a colon and the original due date.
        // Like payments, they survive a later pause even if they were settled early.
        sql!(
            concat!(
                sql!("budget/schedules/window"),
                sql!("budget/schedules/series"),
                sql!("budget/schedules/exceptions")
            ),
            window.params(),
        ),
    ]
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Preview {
    editing: Option<String>,
    name: String,
    amount: i64,
    start: String,
    frequency: String,

    #[serde(default)]
    matching: Matching,
}

impl Preview {
    pub fn queries(self, today: &str) -> Result<(String, Window, [Statement; 2]), Error> {
        validate(self.amount, &self.start, &self.frequency)?;
        // New rules cannot include payments before their anchor's matching
        // window. On edit, recorded payments can predate even the new anchor.
        let first = date("0001-01-01");
        let margin = time::Duration::days(MAX_DAYS);
        let first = if self.editing.is_some() {
            first
        } else {
            (date(&self.start) - time::Duration::days(3 * MAX_DAYS)).max(first)
        };
        let bounds = (first.to_string(), (date(today) + margin).to_string());
        let id = self.editing.unwrap_or_else(|| "draft".into());
        let params = [
            Text(bounds.0.clone()),
            Text(bounds.1.clone()),
            Text(id.clone()),
            Text(name(&self.name)?),
            Integer(self.amount),
            Text(self.start),
            Text(self.frequency),
            self.matching.store()?,
        ];
        let periods = sql!(
            concat!(
                sql!("budget/schedules/preview"),
                sql!("budget/schedules/periods")
            ),
            params.clone(),
        );
        let exceptions = sql!(
            concat!(
                sql!("budget/schedules/preview"),
                sql!("budget/schedules/exceptions")
            ),
            params,
        );
        // The draft may introduce the first custom window in the ledger.
        let window = Window {
            normal: bounds.clone(),
            extended: bounds,
        };
        Ok((id, window, [periods, exceptions]))
    }
}

enum Mark {
    Omit,
    Open {
        reviewed: bool,
        category: Option<String>,
    },
}

pub(super) fn occurrences(mut results: impl Iterator<Item = Vec<Row>>) -> Vec<Occurrence> {
    let periods = results.next().unwrap();
    let mut entries = Vec::new();
    let mut marks = HashMap::new();
    for mut row in results.next().unwrap() {
        let schedule = row.text();
        let due = row.text();
        let paid_on = row.optional();
        let skipped = row.number() != 0;
        let reviewed = row.number() != 0;
        let linked = row.optional();
        let category = row.optional();
        let id = format!("{schedule}:{due}");
        if skipped {
            marks.insert(id, Mark::Omit);
        } else if paid_on.is_some() || linked.is_some() {
            marks.insert(id.clone(), Mark::Omit);
            let name = row.text();
            let amount = row.number();
            let default_category = row.text();
            let category = category.unwrap_or(default_category);
            let frequency = row.optional();
            let matching = Matching::read(&mut row)
                .rule(&name, amount, linked)
                .map(Arc::new);
            entries.push(Occurrence {
                id,
                due,
                paid_on,
                reviewed,
                name,
                amount,
                category,
                frequency,
                matching,
            });
        } else if reviewed || category.is_some() {
            marks.insert(id, Mark::Open { reviewed, category });
        }
    }

    for mut row in periods {
        let schedule = row.text();
        let bill = Bill::read(&mut row);
        let since = date(&row.text());
        let until = row.optional().map(|day| date(&day));
        let end = date(&row.text());
        let cadence = Cadence::parse(&bill.frequency).expect("validated schedule frequency");
        let matching = bill
            .matching
            .rule(&bill.name, bill.amount, None)
            .map(Arc::new);
        for day in cadence.dates(date(&bill.start), since, end) {
            if until.is_some_and(|until| day >= until) {
                break;
            }
            let due = day.to_string();
            let id = format!("{schedule}:{due}");
            let (reviewed, category) = match marks.remove(&id) {
                Some(Mark::Omit) => continue,
                Some(Mark::Open { reviewed, category }) => (reviewed, category),
                None => (false, None),
            };
            entries.push(Occurrence {
                id,
                due,
                reviewed,
                paid_on: None,
                name: bill.name.clone(),
                amount: bill.amount,
                category: category.unwrap_or_else(|| bill.category.clone()),
                frequency: Some(bill.frequency.clone()),
                matching: matching.clone(),
            });
        }
    }
    entries
}
