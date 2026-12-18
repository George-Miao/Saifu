use std::borrow::Cow;
use std::fmt;
use std::ops::Range;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Eq, PartialEq)]
pub struct Feed {
    pub accounts: Vec<Account>,

    /// Nonempty means the snapshot may be incomplete. Never infer deletions from it.
    pub warnings: Vec<String>,

    /// Private provider errors, separate from the safe, user-facing warnings.
    pub errors: Errors,
}

#[derive(Debug, Eq, PartialEq)]
pub struct Account {
    /// Opaque identity scoped to the upstream connection.
    pub id: String,

    pub name: String,
    pub institution: String,

    /// Optional provider labels, not standardized by SimpleFIN.
    pub type_hints: Vec<String>,

    /// Signed USD cents as of `balance_at` (Unix seconds).
    pub balance: i64,

    pub balance_at: i64,
    pub transactions: Vec<Transaction>,
}

#[derive(Debug, Eq, PartialEq)]
pub struct Transaction {
    /// Opaque identity scoped to the account.
    pub id: String,

    pub name: String,

    /// Signed USD cents. Deposits are positive.
    pub amount: i64,

    /// Unix seconds. May be zero for a pending transaction.
    pub posted: i64,

    pub pending: bool,
}

#[derive(Deserialize)]
struct AccountSet<'a> {
    errlist: Vec<Issue>,

    #[serde(borrow)]
    connections: Vec<Connection<'a>>,

    #[serde(borrow)]
    accounts: Vec<SourceAccount<'a>>,
}

// Project the error fields only. Never retain the surrounding feed or identifier fields.
#[derive(Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct Errors {
    errlist: Vec<Issue>,
}

impl fmt::Debug for Errors {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Errors")
            .field("errlist", &self.errlist.len())
            .finish()
    }
}

impl Errors {
    pub fn is_empty(&self) -> bool {
        self.errlist.is_empty()
    }
}

#[derive(Deserialize, Eq, PartialEq, Serialize)]
struct Issue {
    code: String,

    #[serde(default)]
    msg: Option<String>,
}

impl Issue {
    // Codes and messages are untrusted. Only expose known meanings and literal codes.
    fn message(&self) -> &'static str {
        match self.code.as_str() {
            "gen.api" => {
                let message = self.msg.as_deref().unwrap_or_default().to_ascii_lowercase();
                if message.contains("date range exceeds recommended range") {
                    "SimpleFIN recommends a shorter date range for each request. (gen.api)"
                } else if message.contains("date range")
                    && (message.contains("days in the future")
                        || message.contains("too far in the future"))
                {
                    "SimpleFIN says the requested dates are too far in the future. Check the server clock. (gen.api)"
                } else {
                    "SimpleFIN reported an API request problem. Some data may be missing. (gen.api)"
                }
            }
            "gen.auth" => {
                "SimpleFIN access needs attention. Reconnect SimpleFIN Bridge. (gen.auth)"
            }
            "con.auth" => "Reconnect an institution in SimpleFIN Bridge. (con.auth)",
            "act.missingdata" => {
                "SimpleFIN reported missing transactions. Try again later. (act.missingdata)"
            }
            "act.failed" => "SimpleFIN could not fully refresh an account. (act.failed)",
            code if code.starts_with("con.") => "SimpleFIN could not refresh an institution.",
            code if code.starts_with("act.") => "SimpleFIN could not fully refresh an account.",
            _ => "SimpleFIN reported a problem. Some data may be missing.",
        }
    }
}

#[derive(Deserialize)]
struct Connection<'a> {
    #[serde(borrow)]
    conn_id: Cow<'a, str>,

    #[serde(borrow)]
    name: Cow<'a, str>,
}

#[derive(Deserialize)]
struct SourceAccount<'a> {
    #[serde(borrow)]
    conn_id: Cow<'a, str>,

    #[serde(borrow)]
    id: Cow<'a, str>,

    name: String,

    #[serde(default, rename = "type")]
    kind: Value,

    #[serde(default)]
    subtype: Value,

    #[serde(default)]
    extra: Value,

    #[serde(borrow)]
    currency: Cow<'a, str>,

    #[serde(borrow)]
    balance: Cow<'a, str>,

    #[serde(rename = "balance-date")]
    balance_at: i64,

    #[serde(borrow, default)]
    transactions: Vec<SourceTransaction<'a>>,
}

#[derive(Deserialize)]
struct SourceTransaction<'a> {
    #[serde(borrow)]
    id: Cow<'a, str>,

    description: String,
    posted: i64,
    transacted_at: Option<i64>,

    #[serde(borrow)]
    amount: Cow<'a, str>,

    #[serde(default)]
    pending: bool,
}

impl Feed {
    pub(super) fn parse(body: &[u8], window: Range<i64>) -> serde_json::Result<Self> {
        let set: AccountSet<'_> = serde_json::from_slice(body)?;
        let mut feed = Self {
            accounts: Vec::with_capacity(set.accounts.len()),
            warnings: Vec::new(),
            errors: Errors::default(),
        };
        for issue in &set.errlist {
            feed.warn(issue.message());
        }
        feed.errors.errlist = set.errlist;
        for account in set.accounts {
            if account.currency != "USD" {
                feed.warn("Only USD is supported. Accounts in other currencies were skipped.");
                continue;
            }
            let connection = set
                .connections
                .iter()
                .find(|c| c.conn_id == account.conn_id);
            let (Some(connection), Some(balance)) = (connection, cents(&account.balance)) else {
                feed.warn("SimpleFIN returned incomplete account data. An account was skipped.");
                continue;
            };
            if account.conn_id.is_empty() || account.id.is_empty() {
                feed.warn("SimpleFIN returned an account without an ID. It was skipped.");
                continue;
            }
            let id = scoped(&account.conn_id, &account.id);
            let mut transactions = Vec::with_capacity(account.transactions.len());
            for row in account.transactions {
                // Bridge filters by day. Keep undated pending rows without inventing a post date.
                let date = if row.pending && row.posted == 0 {
                    row.transacted_at.unwrap_or(0)
                } else {
                    row.posted
                };
                if (date == 0 && !row.pending) || row.id.is_empty() {
                    feed.warn("A SimpleFIN transaction was skipped because it was incomplete.");
                    continue;
                }
                if date != 0 && !window.contains(&date) {
                    continue;
                }
                let Some(amount) = cents(&row.amount) else {
                    feed.warn("A SimpleFIN transaction could not be represented in USD cents.");
                    continue;
                };
                transactions.push(Transaction {
                    id: scoped(&id, &row.id),
                    name: row.description,
                    amount,
                    posted: row.posted,
                    pending: row.pending,
                });
            }
            feed.accounts.push(Account {
                id,
                name: account.name,
                institution: connection.name.to_string(),
                type_hints: type_hints(account.kind, account.subtype, account.extra),
                balance,
                balance_at: account.balance_at,
                transactions,
            });
        }
        Ok(feed)
    }

    fn warn(&mut self, message: &'static str) {
        if !self.warnings.iter().any(|warning| warning == message) {
            self.warnings.push(message.to_owned());
        }
    }
}

// Providers use different field names. Ignore unknown or malformed extensions
// rather than failing an otherwise valid feed or keeping the entire `extra` object.
fn type_hints(kind: Value, subtype: Value, extra: Value) -> Vec<String> {
    let mut hints = Vec::new();
    let mut add = |value| {
        if let Value::String(label) = value {
            hints.push(label);
        }
    };
    add(kind);
    add(subtype);
    if let Value::Object(fields) = extra {
        for (key, value) in fields {
            match key.as_str() {
                "type" | "account_type" | "account-type" | "accountType" | "subtype"
                | "subType" | "account_subtype" | "account-subtype" | "accountSubtype" => {
                    add(value)
                }
                _ => {}
            }
        }
    }
    hints
}

// IDs are opaque and can contain delimiters. A byte length makes the pair unambiguous.
fn scoped(parent: &str, id: &str) -> String {
    format!("{}:{parent}:{id}", parent.len())
}

fn cents(value: &str) -> Option<i64> {
    let (units, fraction) = match value.split_once('.') {
        Some((_, "")) => return None,
        Some((units, fraction)) => (units, fraction.trim_end_matches('0')),
        None => (value, ""),
    };
    let fraction = match fraction.as_bytes() {
        [] => 0,
        [a @ b'0'..=b'9'] => 10 * (a - b'0'),
        [a @ b'0'..=b'9', b @ b'0'..=b'9'] => 10 * (a - b'0') + (b - b'0'),
        _ => return None,
    };
    let whole = units.parse::<i64>().ok()?.checked_mul(100)?;
    // Preserve the sign of -0.xx and accept i64::MIN without negating its magnitude.
    if units.starts_with('-') {
        whole.checked_sub(i64::from(fraction))
    } else {
        whole.checked_add(i64::from(fraction))
    }
}

#[cfg(test)]
mod tests;
