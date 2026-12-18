//! Sendable requests to one PostgreSQL 19+ connection on its owning Compio runtime.

mod client;
mod connect;
mod error;
mod query;

pub use client::Client;
pub use error::Error;

/// One parameterized statement. Placeholders start at `$1`.
pub struct Statement {
    pub sql: &'static str,
    pub params: Vec<Value>,
}

/// A PostgreSQL `TEXT` (possibly null) or `BIGINT` value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Value {
    Text(String),
    Integer(i64),
    Null,
}
