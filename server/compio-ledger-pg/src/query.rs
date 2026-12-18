use compio_postgres::types::{Oid, Parameter};
use compio_postgres::{
    Connection, Error, Executor, PreparedStatementStorage, ResultFormats, RowView, WireTransport,
};

use crate::{Statement, Value};

pub(super) type Results = Vec<Vec<Vec<Value>>>;

pub(super) enum Command {
    Run(Vec<Statement>),
    Batch(&'static str),
}

impl Command {
    pub(super) async fn execute(
        self,
        connection: &mut Connection<impl WireTransport>,
    ) -> Result<Results, Error> {
        let mut tx = connection.begin().await?;
        let result = match self {
            Self::Run(statements) => run(&mut tx, &statements).await,
            Self::Batch(sql) => tx.simple_collect(sql).await.map(|_| Vec::new()),
        };
        match result {
            Ok(rows) => {
                tx.commit().await?;
                Ok(rows)
            }
            Err(primary) => {
                // Dropping a Compio transaction does not send ROLLBACK.
                if let Err(cleanup) = tx.rollback().await {
                    return Err(Error::Cleanup {
                        primary: Box::new(primary),
                        cleanup: Box::new(cleanup),
                    });
                }
                Err(primary)
            }
        }
    }
}

async fn run(tx: &mut impl Executor, statements: &[Statement]) -> Result<Results, Error> {
    let mut results = Vec::with_capacity(statements.len());
    let mut params = Vec::new();
    let mut types = Vec::new();
    for statement in statements {
        params.clear();
        types.clear();
        params.extend(statement.params.iter().map(|value| match value {
            Value::Text(text) => Parameter::from(text),
            Value::Integer(n) => Parameter::from(*n),
            Value::Null => Parameter::null(Oid::TEXT),
        }));
        types.extend(params.iter().map(Parameter::oid));
        // Unnamed statements replace each other instead of accumulating on the connection.
        let prepared = tx
            .prepare_with(
                statement.sql,
                &types,
                PreparedStatementStorage::Unnamed,
                ResultFormats::BINARY,
            )
            .await?;
        let mut rows = Vec::new();
        tx.query_for_each(&prepared, &params, |row| {
            rows.push(decode(row)?);
            Ok(())
        })
        .await?;
        results.push(rows);
    }
    Ok(results)
}

fn decode(row: RowView<'_>) -> Result<Vec<Value>, Error> {
    let mut values = Vec::with_capacity(row.len());
    for field in row {
        values.push(match field.oid {
            Oid::INT8 => Value::Integer(field.decode()?),
            Oid::TEXT => field
                .decode::<Option<String>>()?
                .map_or(Value::Null, Value::Text),
            _ => return Err(Error::Unsupported("expected a TEXT or BIGINT column")),
        });
    }
    Ok(values)
}
