use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::Deserialize;

use super::cadence::{Cadence, date};
use crate::Ledger;
use crate::budget::{Assignment, Error, Payment, Review, name, validate_date};
use crate::store::{
    Value::{Integer, Null, Text},
    sql,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Skip {}

pub(super) async fn skip(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(_): Json<Skip>,
) -> Result<StatusCode, Error> {
    apply(ledger, &id, Action::Skip).await
}

pub(super) async fn pay(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(payment): Json<Payment>,
) -> Result<StatusCode, Error> {
    validate_date(&payment.paid_on)?;
    if payment.paid_on > ledger.today() {
        return Err(Error::Invalid("Payment date cannot be in the future"));
    }
    apply(ledger, &id, Action::Pay(payment.paid_on)).await
}

pub(super) async fn review(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(review): Json<Review>,
) -> Result<StatusCode, Error> {
    apply(ledger, &id, Action::Review(review.reviewed)).await
}

pub(super) async fn categorize(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(change): Json<Assignment>,
) -> Result<StatusCode, Error> {
    apply(ledger, &id, Action::Categorize(name(&change.category)?)).await
}

enum Action {
    Skip,
    Pay(String),
    Review(bool),
    Categorize(String),
}

const MISSING: Error = Error::NotFound("Scheduled bill not available");

async fn apply(ledger: Ledger, id: &str, action: Action) -> Result<StatusCode, Error> {
    let (schedule, due) = id.split_once(':').ok_or(MISSING)?;
    validate_date(due)?;
    let day = date(due);
    // The anchor and frequency are immutable. All mutable eligibility checks belong
    // in the write so a concurrent payment, skip or pause cannot be overwritten.
    let mut row = ledger
        .db
        .query(sql!("budget/schedules/recurrence", [Text(schedule.into())],))
        .await?
        .pop()
        .ok_or(MISSING)?;
    let anchor = date(&row.text());
    let cadence = Cadence::parse(&row.text()).expect("validated schedule frequency");
    if cadence.dates(anchor, day, day).next().is_none() {
        return Err(MISSING);
    }

    let (paid_on, skipped, reviewed, category) = match action {
        Action::Skip => (Null, 1, 0, Null),
        Action::Pay(paid_on) => (Text(paid_on), 0, 0, Null),
        Action::Review(reviewed) => (Null, 0, i64::from(reviewed), Null),
        Action::Categorize(category) => (Null, 0, 0, Text(category)),
    };
    let rows = ledger
        .db
        .query(sql!(
            "budget/schedules/record_occurrence",
            [
                Text(due.into()),
                paid_on,
                Integer(skipped),
                Integer(reviewed),
                category,
                Text(schedule.into()),
            ],
        ))
        .await?;
    if rows.is_empty() {
        return Err(MISSING);
    }
    Ok(StatusCode::NO_CONTENT)
}
