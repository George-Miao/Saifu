use super::*;

#[test]
fn sqlite_adopts_unversioned_entries_and_does_not_replay_backfills() -> Result<(), OpenError> {
    let mut db = Connection::open_in_memory()?;
    db.execute_batch(sql!("migrations/sqlite/0001_ledger"))?;
    db.execute_batch(sql!("tests/migrations/legacy"))?;
    sqlite(&mut db)?;
    let allocation = db.query_row(sql!("tests/migrations/allocation"), [], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    assert_eq!(allocation, ("Train".into(), 475, 6500, "Transit".into()));

    db.execute(sql!("budget/set_limit"), (0_i64, "Transit", 1_i64))?;
    sqlite(&mut db)?;
    let limit: i64 = db.query_row(sql!("tests/migrations/allocation"), [], |row| row.get(2))?;
    assert_eq!(limit, 0);
    Ok(())
}

#[test]
fn sqlite_consolidates_months_without_losing_payment_or_group_links() -> Result<(), OpenError> {
    let mut db = Connection::open_in_memory()?;
    db.execute_batch(sql!("store/sqlite"))?;
    db.execute_batch(sql!("store/journal"))?;
    db.execute_batch(SQLITE[0].script)?;
    db.execute_batch(sql!("tests/migrations/legacy"))?;
    for step in &SQLITE[1..16] {
        db.execute_batch(step.script)?;
    }
    db.execute_batch(sql!("tests/migrations/monthly"))?;
    sqlite(&mut db)?;
    let upgraded = db.query_row(sql!("tests/migrations/shared"), [], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, i64>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, i64>(6)?,
            row.get::<_, i64>(7)?,
        ))
    })?;
    assert_eq!(
        upgraded,
        (
            6500,
            500,
            "Pass".into(),
            1,
            "2024-03-01".into(),
            "Ticket".into(),
            3200,
            3200
        )
    );
    Ok(())
}

#[test]
fn sqlite_rolls_back_the_schema_when_the_journal_write_fails() -> Result<(), OpenError> {
    let mut db = Connection::open_in_memory()?;
    db.execute_batch(sql!("store/journal"))?;
    db.execute_batch(SQLITE[0].script)?;
    db.execute_batch(sql!("tests/migrations/interrupt"))?;
    let error = sqlite(&mut db).unwrap_err();
    assert!(error.to_string().contains("0002_payments"));
    assert!(!db.table_exists(None, "payments")?);
    db.execute_batch(sql!("tests/migrations/resume"))?;
    sqlite(&mut db)?;
    assert!(db.table_exists(None, "payments")?);
    Ok(())
}

#[test]
fn sqlite_refuses_edited_missing_or_unknown_steps() -> Result<(), OpenError> {
    for change in [
        sql!("tests/migrations/change_history"),
        sql!("tests/migrations/remove_history"),
        sql!("tests/migrations/future"),
    ] {
        let mut db = Connection::open_in_memory()?;
        sqlite(&mut db)?;
        db.execute_batch(change)?;
        let error = sqlite(&mut db).unwrap_err().to_string();
        assert!(
            error.contains("0001_ledger") || error.contains("99999"),
            "{error}"
        );
    }
    Ok(())
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_upgrades_a_partial_ledger_and_rejects_drift() -> Result<(), OpenError> {
    let db = Postgres::connect(&std::env::var("SAIFU_TEST_POSTGRES")?).await?;
    db.batch(sql!("tests/postgres/session")).await?;
    db.batch(sql!("store/journal")).await?;
    db.batch(POSTGRES[0].script).await?;
    db.batch(sql!("tests/migrations/legacy")).await?;
    for step in &POSTGRES[1..16] {
        db.batch(step.script).await?;
    }
    db.batch(sql!("tests/migrations/monthly")).await?;
    postgres(&db).await?;
    postgres(&db).await?;
    let shared = db.run(vec![sql!("tests/migrations/shared", [])]).await?;
    assert_eq!(
        shared,
        vec![vec![vec![
            Integer(6500),
            Integer(500),
            Text("Pass".into()),
            Integer(1),
            Text("2024-03-01".into()),
            Text("Ticket".into()),
            Integer(3200),
            Integer(3200),
        ]]]
    );
    let rows = db
        .run(vec![sql!("tests/migrations/allocation", [])])
        .await?;
    assert_eq!(
        rows,
        vec![vec![vec![
            Text("Train".into()),
            Integer(475),
            Integer(6500),
            Text("Transit".into())
        ]]]
    );
    db.batch(sql!("tests/migrations/change_history")).await?;
    assert!(
        postgres(&db)
            .await
            .unwrap_err()
            .to_string()
            .contains("0001_ledger")
    );
    Ok(())
}
