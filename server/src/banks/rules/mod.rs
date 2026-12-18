use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Banks, Error};
use crate::store::{
    Row, Statement, Store, Value,
    Value::{Integer, Null, Text},
    sql,
};

mod history;

#[cfg(test)]
mod tests;

pub(super) fn router() -> Router<Banks> {
    Router::new()
        .route("/api/banks/rules", get(list).post(create))
        .route("/api/banks/rules/matches", post(history::matches))
        .route("/api/banks/rules/{id}", put(update).delete(remove))
        .route("/api/banks/rules/{id}/nickname", put(rename))
}

#[derive(Serialize)]
struct Rule {
    id: String,
    merchant: String,
    exact: bool,
    kind: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    category: Option<String>,

    #[serde(skip)]
    needle: String,

    #[serde(skip)]
    revision: i64,

    #[serde(skip_serializing_if = "Option::is_none")]
    nickname: Option<String>,
}

impl Rule {
    fn matches(&self, needle: &str) -> bool {
        if self.exact {
            needle == self.needle
        } else {
            needle.contains(&self.needle)
        }
    }

    fn accepts(&self, amount: i64) -> bool {
        match self.kind.as_str() {
            "expense" => amount < 0,
            "income" | "refund" => amount > 0,
            "transfer" | "duplicate" => amount != 0,
            _ => unreachable!("rule types are constrained by the database"),
        }
    }
}

#[derive(Serialize)]
struct Listing {
    rules: Vec<Rule>,
    categories: Vec<String>,
}

#[derive(Default)]
pub(crate) struct Rules {
    ordered: Vec<Rule>,
    has_nicknames: bool,
}

impl Rules {
    pub(crate) fn query() -> Statement {
        sql!("banks/rules/list", [])
    }

    pub(crate) fn read(rows: Vec<Row>) -> Self {
        let ordered: Vec<_> = rows
            .into_iter()
            .map(|mut row| Rule {
                id: row.text(),
                merchant: row.text(),
                exact: row.number() != 0,
                kind: row.text(),
                category: row.optional(),
                needle: row.text(),
                revision: row.number(),
                nickname: row.optional(),
            })
            .collect();
        Self {
            has_nicknames: ordered.iter().any(|rule| rule.nickname.is_some()),
            ordered,
        }
    }

    pub(super) async fn load(db: &Store) -> Result<Self, Error> {
        Ok(Self::read(db.query(Self::query()).await?))
    }

    fn winner(&self, needle: &str, amount: i64) -> Option<&Rule> {
        self.ordered
            .iter()
            .find(|rule| rule.accepts(amount) && rule.matches(needle))
    }

    pub(crate) fn nickname(&self, name: &str, amount: i64) -> Option<String> {
        if !self.has_nicknames {
            return None;
        }
        let needle = name.trim().to_lowercase();
        // A merchant nickname covers both directions unless they have separate rules.
        self.winner(&needle, amount)
            .or_else(|| self.ordered.iter().find(|rule| rule.matches(&needle)))?
            .nickname
            .clone()
    }

    pub(super) fn matching(&self, name: &str, amount: i64) -> Option<(&str, i64)> {
        if self.ordered.is_empty() {
            return None;
        }
        let rule = self.winner(&name.trim().to_lowercase(), amount)?;
        Some((&rule.id, rule.revision))
    }
}

async fn list(State(b): State<Banks>) -> Result<Json<Listing>, Error> {
    let rules = Rules::load(&b.db).await?.ordered;
    let categories =
        b.db.query(sql!("banks/rules/categories", []))
            .await?
            .into_iter()
            .map(|mut row| row.text())
            .collect();
    Ok(Json(Listing { rules, categories }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuleInput {
    merchant: String,
    exact: bool,
    kind: Option<String>,
    category: Option<String>,
    nickname: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rename {
    nickname: String,
}

fn printable(value: &str, limit: usize) -> bool {
    !value.is_empty() && value.chars().count() <= limit && !value.chars().any(char::is_control)
}

fn nickname(value: &str) -> Result<Value, Error> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(Null);
    }
    if !printable(value, 100) {
        return Err(Error::Invalid(
            "Use up to 100 printable characters for the nickname.",
        ));
    }
    Ok(Text(value.into()))
}

const CONFLICT: Error =
    Error::Invalid("A rule already matches this name and transaction direction.");

async fn create(State(b): State<Banks>, Json(rule): Json<RuleInput>) -> Result<StatusCode, Error> {
    let results = b.db.run(writes(rule, None, Some(&b.db))?).await?;
    if results[0].is_empty() {
        return Err(CONFLICT);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn update(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(rule): Json<RuleInput>,
) -> Result<StatusCode, Error> {
    match b.db.run(writes(rule, Some(id), Some(&b.db))?).await {
        Err(err) if err.unique() => Err(CONFLICT),
        Err(err) => Err(err.into()),
        Ok(results) if results[0].is_empty() => Err(Error::Invalid("This rule no longer exists.")),
        Ok(_) => Ok(StatusCode::NO_CONTENT),
    }
}

pub(crate) fn seed(value: serde_json::Value) -> Option<Vec<Statement>> {
    // Startup declarations are not an instruction to reclassify the ledger.
    writes(serde_json::from_value(value).ok()?, None, None).ok()
}

fn needle(merchant: &str) -> Result<String, Error> {
    let merchant = merchant.trim();
    if !printable(merchant, 256) {
        return Err(Error::Invalid(
            "Use 1 to 256 printable characters for the merchant.",
        ));
    }
    Ok(merchant.to_lowercase())
}

fn kind(value: Option<&str>, categorized: bool) -> Result<&str, Error> {
    match value {
        None if categorized => Ok("expense"),
        Some(kind @ ("expense" | "refund")) => Ok(kind),
        Some(kind @ ("income" | "transfer" | "duplicate")) if !categorized => Ok(kind),
        _ => Err(Error::Invalid(
            "Choose a valid transaction type and category.",
        )),
    }
}

fn writes(
    rule: RuleInput,
    id: Option<String>,
    history: Option<&Store>,
) -> Result<Vec<Statement>, Error> {
    let merchant = rule.merchant.trim();
    let category = rule.category.as_deref().unwrap_or_default().trim();
    let kind = kind(rule.kind.as_deref(), !category.is_empty())?;
    let category = if category.is_empty() {
        Null
    } else if printable(category, 100) {
        Text(category.into())
    } else {
        return Err(Error::Invalid(
            "Use 1 to 100 printable characters for the category.",
        ));
    };
    let (query, id) = match id {
        Some(id) => (sql!("banks/rules/update"), id),
        None => (sql!("banks/rules/create"), Uuid::new_v4().to_string()),
    };
    let mut writes = vec![
        sql!(
            query,
            [
                Text(merchant.into()),
                Text(needle(merchant)?),
                Integer(rule.exact.into()),
                Text(kind.into()),
                category,
                nickname(rule.nickname.as_deref().unwrap_or_default())?,
                Text(id.clone()),
            ],
        ),
        sql!("banks/rules/register_category", [Text(id.clone())]),
    ];
    if let Some(db) = history {
        writes.push(history::classify(db, id));
    }
    Ok(writes)
}

async fn rename(
    State(b): State<Banks>,
    Path(id): Path<String>,
    Json(edit): Json<Rename>,
) -> Result<StatusCode, Error> {
    let rows =
        b.db.query(sql!(
            "banks/rules/nickname",
            [nickname(&edit.nickname)?, Text(id)],
        ))
        .await?;
    if rows.is_empty() {
        return Err(Error::Invalid("This rule no longer exists."));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(State(b): State<Banks>, Path(id): Path<String>) -> Result<StatusCode, Error> {
    let rows = b.db.query(sql!("banks/rules/remove", [Text(id)],)).await?;
    if rows.is_empty() {
        return Err(Error::Invalid("This rule no longer exists."));
    }
    Ok(StatusCode::NO_CONTENT)
}
