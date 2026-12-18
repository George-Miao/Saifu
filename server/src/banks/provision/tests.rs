use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use jiff::tz::TimeZone;

use super::*;
use crate::{Ledger, banks, config::Banking};

const SLOT: &str = "SAIFU_SIMPLEFIN_TOKEN";

fn setup(key: &str) -> SetupToken {
    SetupToken::parse(&STANDARD.encode(format!(
        "https://bridge.simplefin.org/simplefin/claim/{key}"
    )))
    .unwrap()
}

#[compio::test]
async fn sqlite_enrollment() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("ledger.db");
    let db = Store::sqlite(&path).await.unwrap();
    contract(db, Some(&path)).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_enrollment() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap(), None).await;
}

async fn contract(mut db: Store, reopen: Option<&Path>) {
    let key = STANDARD.encode([5; 32]);
    let vault = Vault::new(&key).unwrap();
    let begin = |name: &str| Reservation::begin(&db, Some(SLOT), None, setup(name).fingerprint);
    // Losing the network response cannot trigger another claim on the next boot.
    let pending = begin("interrupted").await.unwrap().unwrap();
    assert!(begin("interrupted").await.is_err());
    drop(pending);
    let id = begin("initial")
        .await
        .unwrap()
        .unwrap()
        .save(&db, &vault, "synthetic first access")
        .await
        .unwrap();
    if let Some(path) = reopen {
        drop(db);
        db = Store::sqlite(path).await.unwrap();
    }
    assert!(
        connect(&db, &vault, Some(SLOT), None, setup("initial"))
            .await
            .unwrap()
            .is_none()
    );
    db.query(sql!("tests/provision/issue", [Text(id.clone())],))
        .await
        .unwrap();
    let replacement = Reservation::begin(&db, Some(SLOT), None, setup("replacement").fingerprint)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        replacement
            .save(&db, &vault, "synthetic new access")
            .await
            .unwrap(),
        id
    );
    assert!(
        db.query(sql!("tests/provision/last_issue", [Text(id.clone())]))
            .await
            .unwrap()
            .is_empty()
    );
    let mut active = db
        .query(sql!("tests/provision/connections", []))
        .await
        .unwrap();
    assert_eq!(active.len(), 1);
    let mut row = active.pop().unwrap();
    assert_eq!(row.text(), id);
    let cipher = row.text();
    assert!(!cipher.contains("synthetic"));
    assert_eq!(vault.open(&id, &cipher).unwrap(), "synthetic new access");
    let second = Reservation::begin(
        &db,
        Some("SAIFU_SIMPLEFIN_TOKEN_WORK"),
        None,
        setup("independent").fingerprint,
    )
    .await
    .unwrap()
    .unwrap();
    assert_ne!(second.id, id);
    db.query(sql!("tests/provision/disconnect", [Text(id.clone())],))
        .await
        .unwrap();
    // A token left in the environment does not undo a deliberate disconnect.
    let config = Banking {
        key,
        tokens: vec![(SLOT.into(), setup("replacement"))],
        accounts: Default::default(),
    };
    let ledger = Ledger {
        db: db.clone(),
        zone: TimeZone::UTC,
        options: Default::default(),
    };
    let (_api, worker) = banks::router(ledger, Some(config)).unwrap();
    worker.unwrap().start().await.unwrap();
    assert!(
        db.query(sql!("tests/provision/connected", []))
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        connect(&db, &vault, Some(SLOT), None, setup("interrupted"))
            .await
            .is_err()
    );
}
