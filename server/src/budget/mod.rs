use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{post, put};
use axum::{Json, Router};
use serde::Deserialize;
use time::Date;
use time::macros::format_description;

use crate::Ledger;
use crate::store::{
    self,
    Value::{Integer, Null, Text},
    sql,
};

pub(crate) mod catalog;
mod groups;
mod month;
pub(crate) mod schedules;

#[cfg(test)]
mod tests;

// Cents must round-trip exactly through a JavaScript number.
const MAX_CENTS: i64 = (1 << 53) - 1;

pub(super) fn router(ledger: Ledger) -> Router {
    Router::new()
        .merge(groups::router())
        .merge(month::router())
        .merge(schedules::router())
        .route(
            "/api/categories",
            post(set_category)
                .put(catalog::save)
                .delete(catalog::remove),
        )
        .route("/api/entries", post(add_entry))
        .route("/api/entries/{id}/category", put(categorize))
        .route("/api/entries/{id}/review", put(review))
        .route("/api/entries/{id}/pay", put(pay))
        .route("/api/entries/{id}/skip", put(skip))
        .with_state(ledger)
}

#[derive(Debug)]
enum Error {
    Invalid(&'static str),
    NotFound(&'static str),
    Storage(store::Error),
}

impl From<store::Error> for Error {
    fn from(error: store::Error) -> Self {
        if error.foreign_key() {
            Self::Invalid("Choose a saved category")
        } else {
            Self::Storage(error)
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        match self {
            Self::Invalid(reason) => (StatusCode::UNPROCESSABLE_ENTITY, reason),
            Self::NotFound(reason) => (StatusCode::NOT_FOUND, reason),
            Self::Storage(store::Error::Sqlite(async_sqlite::Error::QueueFull)) => {
                (StatusCode::SERVICE_UNAVAILABLE, "Budget is busy")
            }
            Self::Storage(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Could not access budget"),
        }
        .into_response()
    }
}

fn name(value: &str) -> Result<String, Error> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 100 || value.chars().any(char::is_control) {
        return Err(Error::Invalid(
            "Use a name with 1 to 100 printable characters",
        ));
    }
    Ok(value.to_owned())
}

fn validate_date(date: &str) -> Result<(), Error> {
    if date.len() != 10
        || !Date::parse(date, format_description!("[year]-[month]-[day]"))
            .is_ok_and(|d| d.year() > 0)
    {
        return Err(Error::Invalid("Use a valid date in YYYY-MM-DD format"));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetCategory {
    name: String,
    limit: i64,
    emoji: Option<&'static emojis::Emoji>,
}

async fn set_category(
    State(ledger): State<Ledger>,
    Json(category): Json<SetCategory>,
) -> Result<StatusCode, Error> {
    ledger.db.run(category_writes(category, true)?).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn set_limit(name: String, limit: i64, replace: bool) -> Result<store::Statement, Error> {
    if !(0..=MAX_CENTS).contains(&limit) {
        return Err(Error::Invalid("Invalid category limit"));
    }
    Ok(sql!(
        "budget/set_limit",
        [Integer(limit), Text(name), Integer(replace.into())],
    ))
}

fn category_writes(category: SetCategory, replace: bool) -> Result<Vec<store::Statement>, Error> {
    let name = name(&category.name)?;
    Ok(vec![
        catalog::record(&name, category.emoji, replace),
        set_limit(name, category.limit, replace)?,
    ])
}

pub(crate) fn seed(value: serde_json::Value) -> Option<Vec<store::Statement>> {
    category_writes(serde_json::from_value(value).ok()?, false).ok()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct NewEntry {
    name: String,
    amount: i64,
    date: String,
    category: String,
    kind: String,
    emoji: Option<&'static emojis::Emoji>,

    #[serde(default)]
    create_category: bool,
}

async fn add_entry(
    State(ledger): State<Ledger>,
    Json(entry): Json<NewEntry>,
) -> Result<StatusCode, Error> {
    if !(1..=MAX_CENTS).contains(&entry.amount) {
        return Err(Error::Invalid("Use a positive amount in whole cents"));
    }
    validate_date(&entry.date)?;
    let category = match entry.kind.as_str() {
        "expense" | "bill" => Text(name(&entry.category)?),
        "income"
            if entry.category.is_empty() && !entry.create_category && entry.emoji.is_none() =>
        {
            Null
        }
        "income" => return Err(Error::Invalid("Income cannot have a category")),
        _ => return Err(Error::Invalid("Choose expense, income or bill")),
    };
    let mut writes = Vec::new();
    if let Text(category) = &category {
        if entry.create_category {
            writes.push(catalog::record(category, entry.emoji, true));
        } else if let Some(emoji) = entry.emoji {
            writes.push(sql!(
                "budget/update_emoji",
                [Text(emoji.as_str().into()), Text(category.clone())],
            ));
        }
    }
    writes.push(sql!(
        "budget/add_entry",
        [
            Text(name(&entry.name)?),
            Integer(entry.amount),
            Text(entry.date),
            category,
            Text(entry.kind)
        ],
    ));
    ledger.db.run(writes).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Assignment {
    category: String,
}

async fn categorize(
    State(ledger): State<Ledger>,
    Path(id): Path<i64>,
    Json(change): Json<Assignment>,
) -> Result<StatusCode, Error> {
    let category = name(&change.category)?;
    let rows = ledger
        .db
        .query(sql!("budget/categorize", [Text(category), Integer(id)]))
        .await?;
    if rows.is_empty() {
        return Err(Error::Invalid("Choose an available entry and category"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Review {
    reviewed: bool,
}

async fn review(
    State(ledger): State<Ledger>,
    Path(id): Path<i64>,
    Json(review): Json<Review>,
) -> Result<StatusCode, Error> {
    let changed = ledger
        .db
        .query(sql!(
            "budget/review",
            [Integer(i64::from(review.reviewed)), Integer(id)],
        ))
        .await?;
    if changed.is_empty() {
        return Err(Error::NotFound("Entry not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Payment {
    paid_on: String,
}

async fn pay(
    State(ledger): State<Ledger>,
    Path(id): Path<i64>,
    Json(payment): Json<Payment>,
) -> Result<StatusCode, Error> {
    validate_date(&payment.paid_on)?;
    if payment.paid_on > ledger.today() {
        return Err(Error::Invalid("Payment date cannot be in the future"));
    }
    // Paying a bill does not change the month in which it was due.
    let results = ledger
        .db
        .run(vec![
            sql!(
                "budget/record_payment",
                [Text(payment.paid_on), Integer(id)],
            ),
            sql!("budget/settle", [Integer(id)],),
        ])
        .await?;
    if results[0].is_empty() {
        return Err(Error::NotFound("Unpaid bill not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn skip(State(ledger): State<Ledger>, Path(id): Path<i64>) -> Result<StatusCode, Error> {
    let rows = ledger.db.query(sql!("budget/skip", [Integer(id)],)).await?;
    if rows.is_empty() {
        return Err(Error::NotFound("Unpaid bill not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}
