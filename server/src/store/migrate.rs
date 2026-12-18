use async_sqlite::rusqlite::{Connection, TransactionBehavior};
use compio_ledger_pg::Value::{Integer, Text};

use super::{OpenError, Postgres, sql};

struct Migration {
    version: i64,
    name: &'static str,
    checksum: &'static str,
    script: &'static str,
}

include!(concat!(env!("OUT_DIR"), "/migrations.rs"));

// Only a prefix of the embedded history is safe to extend.
fn verify(
    expected: Option<&Migration>,
    version: i64,
    name: &str,
    checksum: &str,
) -> Result<(), OpenError> {
    let Some(step) = expected else {
        return Err(
            format!("Unknown migration {version}: database is newer than this server").into(),
        );
    };
    if step.version != version || step.name != name || step.checksum != checksum {
        return Err(format!(
            "Migration history differs at {:04}_{}",
            step.version, step.name
        )
        .into());
    }
    Ok(())
}

pub(super) fn sqlite(conn: &mut Connection) -> Result<(), OpenError> {
    conn.execute_batch(sql!("store/sqlite"))?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch(sql!("store/journal"))?;
    let mut pending = SQLITE.iter();
    {
        let mut history = tx.prepare(sql!("store/history"))?;
        let mut rows = history.query([])?;
        while let Some(row) = rows.next()? {
            verify(
                pending.next(),
                row.get(0)?,
                row.get_ref(1)?.as_str()?,
                row.get_ref(2)?.as_str()?,
            )?;
        }
    }
    for step in pending {
        tx.execute_batch(step.script)
            .map_err(|err| format!("Migration {:04}_{}: {err}", step.version, step.name))?;
    }
    tx.commit()?;
    Ok(())
}

pub(super) async fn postgres(db: &Postgres) -> Result<(), OpenError> {
    // This session is private until startup succeeds. Closing it on error releases the lock.
    db.batch(sql!("store/lock")).await?;
    db.batch(sql!("store/journal")).await?;
    let history = db.run(vec![sql!("store/history", [])]).await?;
    let mut pending = POSTGRES.iter();
    for row in history.into_iter().flatten() {
        let [Integer(version), Text(name), Text(checksum)] = row.as_slice() else {
            return Err("Invalid migration history".into());
        };
        verify(pending.next(), *version, name, checksum)?;
    }
    for step in pending {
        db.batch(step.script)
            .await
            .map_err(|err| format!("Migration {:04}_{}: {err}", step.version, step.name))?;
    }
    db.batch(sql!("store/unlock")).await?;
    Ok(())
}

#[cfg(test)]
mod tests;
