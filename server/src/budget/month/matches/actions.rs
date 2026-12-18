use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::Deserialize;

use super::super::{Error, item};
use crate::{
    Ledger,
    store::{
        Value::{Integer, Text},
        sql,
    },
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase", tag = "action")]
pub(in crate::budget::month) enum Choice {
    Automatic,
    Link { other: String },
}

pub(in crate::budget::month) async fn choose(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(choice): Json<Choice>,
) -> Result<StatusCode, Error> {
    let db = &ledger.db;
    let Choice::Link { other } = choice else {
        db.query(sql!("budget/matches/restore", [Text(id)])).await?;
        return Ok(StatusCode::NO_CONTENT);
    };
    let current = item(&ledger, &id).await?;
    let bank = current.bank.unwrap();
    let candidate = bank
        .candidates
        .iter()
        .find(|c| c.id == other)
        .ok_or(Error::Invalid(
            "This match is no longer available. Refresh your activity.",
        ))?;
    let write = if candidate.account.is_some() {
        let (debit, credit) = if bank.credit {
            (other, id)
        } else {
            (id, other)
        };
        sql!(
            "budget/matches/transfer",
            [Text(debit), Text(credit), Integer(current.amount)],
        )
    } else {
        sql!(
            "budget/matches/bill",
            [Text(other), Text(id), Integer(-current.amount)],
        )
    };
    if db.query(write).await?.is_empty() {
        return Err(Error::Invalid(
            "The items changed. Refresh before choosing a match.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub(in crate::budget::month) async fn undo(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
) -> Result<StatusCode, Error> {
    // Suppress re-pairing on this item, including after an overlapping feed refresh.
    let changes = ledger
        .db
        .run(vec![
            sql!("budget/matches/unlink_transfer", [Text(id.clone())]),
            sql!("budget/matches/unlink_bill", [Text(id.clone())]),
            sql!("budget/matches/ignore", [Text(id)]),
        ])
        .await?;
    if changes.iter().all(Vec::is_empty) {
        return Err(Error::Invalid(
            "This item is no longer eligible for matching.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
