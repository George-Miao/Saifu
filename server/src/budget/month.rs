use std::collections::BTreeMap;
use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use jiff::{
    ToSpan,
    civil::{Date, date},
};
use serde::{Deserialize, Serialize};

use super::{Error, Review, groups, schedules};
use crate::Ledger;
use crate::banks::rules::Rules;
use crate::store::{
    Row, Statement,
    Value::{Integer, Text},
    sql,
};

mod matches;

#[cfg(test)]
mod tests;

pub(super) fn router() -> Router<Ledger> {
    Router::new()
        .route("/api/month", get(get_month))
        .route("/api/schedules/matches", post(preview))
        .route("/api/categories/history", get(history))
        .route("/api/banks/items/{id}/review", put(review))
        .route(
            "/api/banks/items/{id}/match",
            put(matches::choose).delete(matches::undo),
        )
}

fn first_day(month: &str) -> Result<Date, Error> {
    let invalid = Error::Invalid("Use a valid month in YYYY-MM format");
    if month.len() != 7 {
        return Err(invalid);
    }
    format!("{month}-01")
        .parse::<Date>()
        .ok()
        .filter(|date| date.year() > 0)
        .ok_or(invalid)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HistoryFilter {
    month: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, untagged)]
enum Filter {
    Month { month: String },
    Range { range: Preset },
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Preset {
    Ytd,
    Year,
    All,
}

#[derive(Serialize)]
struct Range {
    key: Preset,
    start: String,
    end: String,
}

impl Preset {
    fn lower_bound(self, today: Date) -> Date {
        match self {
            Self::Ytd => date(today.year(), 1, 1),
            Self::Year => today - 1.years() + 1.days(),
            // This is an open lower bound for the indexed reads. Each schedule
            // projects from its own activation and anchor, not from year one.
            Self::All => date(1, 1, 1),
        }
    }

    fn select(self, entries: &mut Vec<Entry>, first: Date, today: String) -> Range {
        let start = match self {
            Self::All => {
                // Only surviving postings and allocations count, not skipped
                // occurrences, hidden accounts or a schedule's original anchor.
                entries.retain(|e| e.date <= today);
                let earliest = entries
                    .iter()
                    .flat_map(Entry::dates)
                    .min()
                    .unwrap_or(&today);
                format!("{}-01", &earliest[..7])
            }
            Self::Ytd | Self::Year => {
                let start = first.to_string();
                let days = start.as_str()..=today.as_str();
                entries.retain(|e| e.date <= today && e.dates().any(|day| days.contains(&day)));
                start
            }
        };
        Range {
            key: self,
            start,
            end: today,
        }
    }
}

#[derive(Serialize)]
struct Category {
    name: String,
    limit: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    reviewed: bool,
    name: String,
    amount: i64,
    date: String,
    category: String,
    kind: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    due_date: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    frequency: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    bank: Option<Bank>,

    #[serde(skip_serializing_if = "std::ops::Not::not")]
    possible_payment: bool,

    #[serde(skip)]
    matching: Option<Arc<schedules::Rule>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bank {
    account: String,
    credit: bool,
    by_rule: bool,
    ignored: bool,

    #[serde(skip_serializing_if = "Option::is_none")]
    nickname: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    matched: Option<matches::Candidate>,

    #[serde(skip_serializing_if = "Vec::is_empty")]
    candidates: Vec<matches::Candidate>,

    #[serde(skip)]
    account_id: String,

    #[serde(skip)]
    card: bool,

    #[serde(skip)]
    automatic: bool,

    #[serde(skip_serializing_if = "Option::is_none")]
    choice: Option<String>,
}

impl Entry {
    fn dates(&self) -> impl Iterator<Item = &str> {
        std::iter::once(self.date.as_str()).chain(self.due_date.as_deref())
    }

    fn manual(mut row: Row) -> Self {
        let id = row.number().to_string();
        let reviewed = row.number() != 0;
        let name = row.text();
        let amount = row.number();
        let mut date = row.text();
        let category = row.text();
        let kind = row.text();
        let due_date = row
            .optional()
            .map(|paid| std::mem::replace(&mut date, paid));
        Self {
            id,
            reviewed,
            name,
            amount,
            date,
            category,
            kind,
            due_date,
            frequency: None,
            bank: None,
            possible_payment: false,
            matching: None,
        }
    }

    fn scheduled(occurrence: schedules::Occurrence) -> Self {
        let (kind, date, due_date) = match occurrence.paid_on {
            Some(paid) => ("expense", paid, Some(occurrence.due)),
            None => ("bill", occurrence.due, None),
        };
        Self {
            id: occurrence.id,
            reviewed: occurrence.reviewed,
            name: occurrence.name,
            amount: occurrence.amount,
            date,
            category: occurrence.category,
            kind: kind.into(),
            due_date,
            frequency: occurrence.frequency,
            bank: None,
            possible_payment: false,
            matching: occurrence.matching,
        }
    }

    fn imported(mut row: Row, rules: &Rules) -> Self {
        let id = row.text();
        let reviewed = row.number() != 0;
        let name = row.text();
        let amount = row.number();
        let date = row.text();
        let category = row.text();
        let credit = amount > 0;
        let decision = row.optional();
        let by_rule = row.number() != 0;
        let automatic = decision.is_none();
        let kind = decision.unwrap_or_else(|| if credit { "credit" } else { "expense" }.into());
        let bank = Bank {
            account: row.text(),
            credit,
            by_rule,
            nickname: rules.nickname(&name, amount),
            account_id: row.text(),
            card: row.text() == "credit",
            choice: row.optional(),
            ignored: row.optional().is_some() && automatic,
            automatic,
            matched: None,
            candidates: Vec::new(),
        };
        Self {
            id,
            reviewed,
            name,
            amount: amount.abs(),
            date,
            category,
            kind,
            due_date: None,
            frequency: None,
            bank: Some(bank),
            possible_payment: false,
            matching: None,
        }
    }
}

#[derive(Serialize)]
struct Snapshot {
    month: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    range: Option<Range>,

    catalog: BTreeMap<String, Option<String>>,
    categories: Vec<Category>,
    entries: Vec<Entry>,

    #[serde(skip_serializing_if = "Vec::is_empty")]
    groups: Vec<groups::Group>,
}

async fn get_month(
    State(ledger): State<Ledger>,
    Query(filter): Query<Filter>,
) -> Result<Json<Snapshot>, Error> {
    Ok(Json(snapshot(&ledger, filter).await?))
}

// Keep year metrics and the monthly list on the same matching and allocation rules.
type History = BTreeMap<String, BTreeMap<String, i64>>;

async fn history(
    State(ledger): State<Ledger>,
    Query(filter): Query<HistoryFilter>,
) -> Result<Json<History>, Error> {
    let year = first_day(&filter.month)?.year();
    let first = date((year - 4).max(1), 1, 1);
    let today = ledger.today();
    let last = date(year, 12, 31).min(today.parse().expect("ledger date"));
    let mut history = History::new();
    if first > last {
        return Ok(Json(history));
    }
    let mut queries = Vec::with_capacity(4);
    add_entries(&mut queries, &ledger, first, last);
    let results = ledger.db.run(queries).await?;
    let from = first.to_string();
    let through = last.last_of_month().to_string();
    for entry in entries(&ledger, &today, &Rules::default(), results.into_iter()) {
        let net = match entry.kind.as_str() {
            "expense" => entry.amount,
            "refund" => -entry.amount,
            _ => continue,
        };
        if entry.date > today {
            continue;
        }
        let mut allocation = entry.due_date.unwrap_or(entry.date);
        if allocation < from || allocation > through {
            continue;
        }
        allocation.truncate(7);
        let categories = history.entry(allocation).or_default();
        *categories.entry(entry.category).or_default() += net;
    }
    Ok(Json(history))
}

fn add_entries(queries: &mut Vec<Statement>, ledger: &Ledger, first: Date, last: Date) {
    // Include the other side of a cross-month match, its competing candidates,
    // and their explicit links. Both months must resolve the same pair.
    let bounds = |days: i64| {
        let margin = (3 * days).days();
        let start = first.saturating_sub(margin).max(date(1, 1, 1)).to_string();
        let end = last.saturating_add(margin).to_string();
        (start, end)
    };
    let window = schedules::Window {
        normal: bounds(ledger.options.match_days),
        extended: bounds(schedules::MAX_DAYS),
    };
    sources(queries, &window);
    queries.extend(schedules::queries(&window));
}

fn sources(queries: &mut Vec<Statement>, window: &schedules::Window) {
    queries.extend([
        sql!(
            concat!(sql!("budget/schedules/window"), sql!("budget/month/manual")),
            window.params(),
        ),
        sql!(
            concat!(
                sql!("budget/schedules/window"),
                sql!("budget/month/imported")
            ),
            window.params(),
        ),
    ]);
}

#[derive(Serialize)]
struct Payment {
    name: String,
    date: String,
    amount: i64,
    reviewed: bool,
    account: Option<String>,
}

async fn preview(
    State(ledger): State<Ledger>,
    Json(draft): Json<schedules::Preview>,
) -> Result<Json<Vec<Payment>>, Error> {
    let today = ledger.today();
    let (id, window, series) = draft.queries(&today)?;
    let mut queries = Vec::with_capacity(4);
    sources(&mut queries, &window);
    queries.extend(series);
    let rows = ledger.db.run(queries).await?;
    let mut payments = Vec::new();
    for entry in entries(&ledger, &today, &Rules::default(), rows.into_iter()) {
        if entry.due_date.is_none() || entry.date > today {
            continue;
        }
        let occurrence = entry
            .bank
            .as_ref()
            .and_then(|b| b.matched.as_ref())
            .map_or(&entry.id, |matched| &matched.id);
        if occurrence
            .split_once(':')
            .is_none_or(|(schedule, _)| schedule != id)
        {
            continue;
        }
        payments.push(Payment {
            name: entry.name,
            date: entry.date,
            amount: -entry.amount,
            reviewed: entry.reviewed,
            account: entry.bank.map(|bank| bank.account),
        });
    }
    payments.sort_unstable_by(|a, b| b.date.cmp(&a.date).then_with(|| a.name.cmp(&b.name)));
    Ok(Json(payments))
}

fn entries(
    ledger: &Ledger,
    today: &str,
    rules: &Rules,
    mut results: impl Iterator<Item = Vec<Row>>,
) -> Vec<Entry> {
    let manual = results.next().unwrap().into_iter().map(Entry::manual);
    let imported = results
        .next()
        .unwrap()
        .into_iter()
        .map(|row| Entry::imported(row, rules));
    let scheduled = schedules::occurrences(results)
        .into_iter()
        .map(Entry::scheduled);
    let mut entries: Vec<_> = manual.chain(imported).chain(scheduled).collect();
    matches::resolve(&mut entries, today, ledger.options);
    // Deleted rules can still supply a confirmed link. If the charge was
    // corrected or hidden, its unmatched counterpart must not reserve money.
    entries.retain(|e| e.kind != "bill" || e.frequency.is_some() || !e.id.contains(':'));
    entries
}

async fn snapshot(ledger: &Ledger, filter: Filter) -> Result<Snapshot, Error> {
    let today = ledger.today();
    let (first, last) = match &filter {
        Filter::Month { month } => {
            let first = first_day(month)?;
            (first, first.last_of_month())
        }
        Filter::Range { range } => {
            let last = today.parse().expect("ledger date");
            (range.lower_bound(last), last)
        }
    };
    let mut queries = Vec::with_capacity(8);
    queries.extend([
        sql!("budget/month/catalog", []),
        sql!("budget/month/limits", []),
        sql!("budget/groups/list", []),
        Rules::query(),
    ]);
    add_entries(&mut queries, ledger, first, last);
    let mut results = ledger.db.run(queries).await?.into_iter();
    let catalog = results
        .next()
        .expect("category catalog query")
        .into_iter()
        .map(|mut row| (row.text(), row.optional()))
        .collect();
    let categories = results
        .next()
        .unwrap()
        .into_iter()
        .map(|mut row| Category {
            name: row.text(),
            limit: row.number(),
        })
        .collect();
    let groups = groups::read(results.next().unwrap());
    let rules = Rules::read(results.next().unwrap());
    let mut entries = entries(ledger, &today, &rules, results);
    let (month, range) = match filter {
        Filter::Month { month } => {
            entries.retain(|e| e.dates().any(|day| day.starts_with(&month)));
            (month, None)
        }
        Filter::Range { range } => (
            today[..7].to_owned(),
            Some(range.select(&mut entries, first, today)),
        ),
    };
    for entry in &mut entries {
        // A corrected or unpaired credit needs classification again. Keep the
        // original review in storage in case the match becomes valid again.
        if matches!(entry.kind.as_str(), "credit" | "hold") {
            entry.reviewed = false;
        }
    }
    Ok(Snapshot {
        month,
        range,
        categories,
        entries,
        catalog,
        groups,
    })
}

async fn item(ledger: &Ledger, id: &str) -> Result<Entry, Error> {
    let mut row = ledger
        .db
        .query(sql!("budget/month/posted", [Text(id.into())],))
        .await?
        .pop()
        .ok_or(Error::NotFound("Transaction not found"))?;
    snapshot(ledger, Filter::Month { month: row.text() })
        .await?
        .entries
        .into_iter()
        .find(|e| e.id == id && e.bank.is_some())
        .ok_or(Error::NotFound("Transaction no longer selected"))
}

async fn review(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(change): Json<Review>,
) -> Result<StatusCode, Error> {
    // A credit can be a resolved transfer without rewriting the bank's posted data.
    if change.reviewed && matches!(item(&ledger, &id).await?.kind.as_str(), "credit" | "hold") {
        return Err(Error::Invalid("Classify this transaction first."));
    }
    let rows = ledger
        .db
        .query(sql!(
            "budget/month/review",
            [Integer(change.reviewed.into()), Text(id)],
        ))
        .await?;
    if rows.is_empty() {
        return Err(Error::NotFound("Transaction not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}
