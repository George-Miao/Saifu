use std::ops::RangeInclusive;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::{Deserialize, Deserializer, Serialize};

use super::{Error, MAX_CENTS};
use crate::Ledger;
use crate::store::{
    Row, Value,
    Value::{Integer, Null, Text},
    sql,
};

pub(in crate::budget) const MAX_DAYS: i64 = 31;

#[derive(Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Amount {
    Exact,
    Range,
    Any,
}

#[derive(Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Name {
    Exact,
    Partial,
    Any,
}

// Only omitted fields inherit a default. A supplied null is not a matching mode,
// a number of days, or an amount in cents.
fn supplied<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[derive(Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(default, deny_unknown_fields)]
pub(super) struct Matching {
    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    days: Option<i64>,

    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    amount: Option<Amount>,

    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    min: Option<i64>,

    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    max: Option<i64>,

    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    name: Option<Name>,

    #[serde(deserialize_with = "supplied", skip_serializing_if = "Option::is_none")]
    pattern: Option<String>,
}

impl Matching {
    pub(super) fn is_empty(&self) -> bool {
        self == &Self::default()
    }

    pub(super) fn read(row: &mut Row) -> Self {
        row.optional()
            .map(|json| serde_json::from_str(&json).expect("validated schedule matching"))
            .unwrap_or_default()
    }

    pub(super) fn store(mut self) -> Result<Value, Error> {
        if self
            .days
            .is_some_and(|days| !(0..=MAX_DAYS).contains(&days))
        {
            return Err(Error::Invalid("Use a window of 0 to 31 days"));
        }
        match (self.amount, self.min, self.max) {
            (Some(Amount::Range), Some(min), Some(max))
                if 0 < min && min <= max && max <= MAX_CENTS => {}
            (Some(Amount::Range), _, _) => {
                return Err(Error::Invalid(
                    "Use a positive minimum and maximum in ascending order",
                ));
            }
            (_, None, None) => {}
            _ => {
                return Err(Error::Invalid(
                    "Minimum and maximum require an amount range",
                ));
            }
        }
        if let Some(value) = self.pattern.as_deref() {
            let pattern = value.trim();
            if pattern.is_empty() {
                self.pattern = None;
            } else if self.name == Some(Name::Any) {
                return Err(Error::Invalid(
                    "A pattern requires a full or partial name match",
                ));
            } else if pattern.chars().count() > 256
                || pattern.chars().any(char::is_control)
                || !pattern.chars().any(char::is_alphanumeric)
            {
                return Err(Error::Invalid(
                    "Use up to 256 printable characters including a letter or number",
                ));
            } else if pattern.len() != value.len() {
                self.pattern = Some(pattern.into());
            }
        }
        Ok(if self.is_empty() {
            Value::Null
        } else {
            Text(serde_json::to_string(&self).expect("serializable schedule matching"))
        })
    }

    pub(super) fn rule(&self, bill: &str, amount: i64, linked: Option<String>) -> Option<Rule> {
        if self.is_empty() && linked.is_none() {
            return None;
        }
        let amounts = match self.amount.unwrap_or(Amount::Exact) {
            Amount::Exact => amount..=amount,
            Amount::Range => {
                self.min.expect("validated minimum")..=self.max.expect("validated maximum")
            }
            Amount::Any => 1..=i64::MAX,
        };
        let name = self.name.unwrap_or(Name::Exact);
        let pattern = match name {
            Name::Any => String::new(),
            _ => merchant(self.pattern.as_deref().unwrap_or(bill)),
        };
        Some(Rule {
            days: self.days,
            amounts,
            linked,
            name,
            pattern,
        })
    }
}

// Project the normalized criteria once per schedule, not once per posted debit.
pub(in crate::budget) struct Rule {
    pub days: Option<i64>,
    pub amounts: RangeInclusive<i64>,
    pub linked: Option<String>,
    name: Name,
    pattern: String,
}

impl Rule {
    pub fn accepts(&self, amount: i64, merchant: &str) -> bool {
        self.amounts.contains(&amount)
            && match self.name {
                Name::Exact => !self.pattern.is_empty() && merchant == self.pattern,
                Name::Partial => !self.pattern.is_empty() && merchant.contains(&self.pattern),
                Name::Any => true,
            }
    }
}

pub(in crate::budget) fn merchant(value: &str) -> String {
    let mut merchant = String::new();
    for word in value
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
    {
        if !merchant.is_empty() {
            merchant.push(' ');
        }
        merchant.extend(word.chars().flat_map(char::to_lowercase));
    }
    merchant
}

pub(super) async fn change(
    State(ledger): State<Ledger>,
    Path(id): Path<String>,
    Json(matching): Json<Matching>,
) -> Result<StatusCode, Error> {
    save(&ledger, id, None, Some(matching)).await
}

pub(super) async fn save(
    ledger: &Ledger,
    id: String,
    amount: Option<i64>,
    matching: Option<Matching>,
) -> Result<StatusCode, Error> {
    // Omitted criteria stay in place. An explicit empty rule resets the defaults.
    let matching = matching.map(Matching::store).transpose()?;
    let rows = ledger
        .db
        .query(sql!(
            "budget/schedules/matching",
            [
                amount.map_or(Null, Integer),
                Integer(i64::from(matching.is_some())),
                matching.unwrap_or(Null),
                Text(id),
            ],
        ))
        .await?;
    if rows.is_empty() {
        return Err(Error::NotFound("No schedule available for that change"));
    }
    Ok(StatusCode::NO_CONTENT)
}
