use std::fmt;

/// A connection, transaction, or query failure.
#[derive(Debug)]
pub struct Error(pub(super) compio_postgres::Error);

impl Error {
    /// Whether PostgreSQL rejected a foreign key constraint, including at commit.
    pub fn is_foreign_key(&self) -> bool {
        self.0.sqlstate() == Some("23503")
    }

    /// Whether a primary key or unique constraint rejected a duplicate.
    pub fn is_unique(&self) -> bool {
        self.0.sqlstate() == Some("23505")
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Server messages can echo SQL parameters. Only expose the SQLSTATE.
        match self.0.sqlstate() {
            Some(state) => write!(f, "PostgreSQL error (SQLSTATE {state})"),
            None => self.0.fmt(f),
        }
    }
}

impl std::error::Error for Error {}
