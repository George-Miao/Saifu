use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use jiff::tz::TimeZone;

use super::*;
use crate::{config::Options, store::Store};

#[compio::test]
async fn sqlite_account_startup() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_account_startup() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn contract(db: Store) {
    db.run(vec![
        sql!("tests/worker/connection", []),
        sql!("tests/worker/accounts", []),
        sql!("tests/worker/transaction", []),
    ])
    .await
    .unwrap();
    let start = |backfill_until| {
        let ledger = Ledger {
            db: db.clone(),
            zone: TimeZone::UTC,
            options: Options {
                backfill_until,
                ..Default::default()
            },
        };
        let accounts = BTreeMap::from([
            (
                "new".into(),
                Choice {
                    selected: true,
                    kind: "savings".into(),
                    replace: Some("old".into()),
                },
            ),
            (
                "other".into(),
                Choice {
                    selected: true,
                    kind: "checking".into(),
                    replace: None,
                },
            ),
        ]);
        let config = Banking {
            key: STANDARD.encode([6; 32]),
            accounts,
            tokens: vec![],
        };
        Worker::new(ledger, config, flume::bounded(1).1).unwrap()
    };
    start(-1).configure().await.unwrap();
    db.query(sql!("tests/worker/progress", [],)).await.unwrap();
    let mut paused = start(-1);
    paused.configure().await.unwrap();
    let mut row = db
        .query(sql!("tests/worker/relinked", []))
        .await
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(row.text(), "current");
    assert_eq!(row.text(), "savings");
    assert_eq!(row.number(), 20);
    assert_eq!(row.text(), "Purchase");
    assert_eq!(row.number(), 1735689699);
    let progress = row.number();
    assert!(!paused.ledger.options.backfilling(progress));
    assert!(Options::default().backfilling(progress));

    start(1704067200).configure().await.unwrap();
    let mut row = db
        .query(sql!("tests/worker/history", [],))
        .await
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(row.number(), 1704067200);
    assert_eq!(row.number(), 1735689600);
    db.query(sql!("tests/worker/issue", [],)).await.unwrap();
    paused
        .execute(Action::Disconnect("c".into()))
        .await
        .unwrap();
    assert!(
        db.query(sql!("tests/worker/last_issue", []))
            .await
            .unwrap()
            .is_empty()
    );
    db.query(sql!("tests/worker/deselect", [])).await.unwrap();
    start(1704067200).configure().await.unwrap();
    let mut row = db
        .query(sql!("tests/worker/selection", []))
        .await
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(row.number(), 0);
    assert_eq!(row.number(), -1);
}
