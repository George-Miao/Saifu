use std::path::Path;

use async_sqlite::{ClientBuilder, rusqlite};
use compio_ledger_pg::Client as Postgres;
use rusqlite::functions::FunctionFlags;
use rusqlite::types::{ToSql, ValueRef};

pub(crate) use compio_ledger_pg::{Statement, Value};

mod migrate;

pub(crate) type OpenError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Clone)]
pub(crate) enum Store {
    Sqlite(async_sqlite::Client),
    Postgres(Postgres),
}

#[derive(Debug)]
pub(crate) enum Error {
    Sqlite(async_sqlite::Error),
    Postgres(compio_ledger_pg::Error),
}

impl Error {
    pub fn unique(&self) -> bool {
        match self {
            Self::Sqlite(async_sqlite::Error::Rusqlite(rusqlite::Error::SqliteFailure(
                code,
                _,
            ))) => {
                matches!(
                    code.extended_code,
                    rusqlite::ffi::SQLITE_CONSTRAINT_PRIMARYKEY
                        | rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE
                )
            }
            Self::Postgres(err) => err.is_unique(),
            _ => false,
        }
    }

    pub fn foreign_key(&self) -> bool {
        match self {
            Self::Sqlite(async_sqlite::Error::Rusqlite(rusqlite::Error::SqliteFailure(
                code,
                _,
            ))) => code.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY,
            Self::Postgres(err) => err.is_foreign_key(),
            _ => false,
        }
    }
}

// PostgreSQL binds by number, SQLite by first occurrence. Always introduce $1, $2, ... in order.
macro_rules! sql {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../sql/",
            $path,
            ".sql"
        ))
    };
    ($path:literal, $params:expr $(,)?) => {
        $crate::store::sql!($crate::store::sql!($path), $params)
    };
    ($query:expr, $params:expr $(,)?) => {
        $crate::store::Statement {
            sql: $query,
            params: $params.into(),
        }
    };
}

pub(crate) use sql;

pub(crate) struct Row(std::vec::IntoIter<Value>);

impl Row {
    pub fn optional(&mut self) -> Option<String> {
        match self.0.next() {
            Some(Value::Text(s)) => Some(s),
            Some(Value::Null) => None,
            _ => panic!("expected a nullable text column"),
        }
    }

    pub fn text(&mut self) -> String {
        self.optional().expect("expected non-null text")
    }

    pub fn number(&mut self) -> i64 {
        let Some(Value::Integer(value)) = self.0.next() else {
            panic!("expected an integer column");
        };
        value
    }
}

impl Store {
    pub async fn sqlite(path: &Path) -> Result<Self, OpenError> {
        let db = ClientBuilder::new()
            .path(path)
            .queue_capacity(64)
            .open()
            .await?;
        db.conn_mut_and_then(|conn| -> Result<(), OpenError> {
            // SQLite's built-in lower() only folds ASCII. Match imported names as Rust does.
            conn.create_scalar_function(
                "saifu_fold",
                1,
                FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
                |ctx| {
                    let name = ctx.get_raw(0).as_str().map_err(|err| {
                        rusqlite::Error::FromSqlConversionFailure(
                            0,
                            rusqlite::types::Type::Text,
                            Box::new(err),
                        )
                    })?;
                    Ok(name.trim().to_lowercase())
                },
            )?;
            migrate::sqlite(conn)
        })
        .await?;
        Ok(Self::Sqlite(db))
    }

    pub async fn postgres(url: &str) -> Result<Self, OpenError> {
        let db = Postgres::connect(url).await?;
        migrate::postgres(&db).await?;
        Ok(Self::Postgres(db))
    }

    #[cfg(test)]
    pub async fn test_postgres(url: &str) -> Result<Self, OpenError> {
        let db = Postgres::connect(url).await?;
        db.batch(sql!("tests/postgres/session")).await?;
        migrate::postgres(&db).await?;
        Ok(Self::Postgres(db))
    }

    pub async fn run(&self, statements: Vec<Statement>) -> Result<Vec<Vec<Row>>, Error> {
        let results = match self {
            Self::Postgres(db) => db.run(statements).await.map_err(Error::Postgres)?,
            Self::Sqlite(db) => db
                .conn_mut(move |conn| {
                    let tx = conn.transaction()?;
                    let mut results = Vec::with_capacity(statements.len());
                    for statement in statements {
                        let mut query = tx.prepare_cached(statement.sql)?;
                        let params = statement.params.iter().map(|value| -> &dyn ToSql {
                            match value {
                                Value::Integer(n) => n,
                                Value::Text(s) => s,
                                Value::Null => &rusqlite::types::Null,
                            }
                        });
                        let columns = query.column_count();
                        let mut rows = query.query(rusqlite::params_from_iter(params))?;
                        let mut output = Vec::new();
                        while let Some(row) = rows.next()? {
                            let mut values = Vec::with_capacity(columns);
                            for index in 0..columns {
                                values.push(match row.get_ref(index)? {
                                    ValueRef::Null => Value::Null,
                                    ValueRef::Integer(n) => Value::Integer(n),
                                    ValueRef::Text(_) => Value::Text(row.get(index)?),
                                    _ => return Err(rusqlite::Error::InvalidQuery),
                                });
                            }
                            output.push(values);
                        }
                        results.push(output);
                    }
                    tx.commit()?;
                    Ok(results)
                })
                .await
                .map_err(Error::Sqlite)?,
        };
        Ok(results
            .into_iter()
            .map(|rows| rows.into_iter().map(|row| Row(row.into_iter())).collect())
            .collect())
    }

    pub async fn query(&self, statement: Statement) -> Result<Vec<Row>, Error> {
        Ok(self
            .run(vec![statement])
            .await?
            .pop()
            .expect("one result per statement"))
    }
}
