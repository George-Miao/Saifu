use base64::{Engine, engine::general_purpose::STANDARD};

use super::*;
use crate::config::{Banking, Options};

#[compio::test]
async fn sqlite_account_types() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_account_types() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

fn account(listing: &Value, id: &str) -> Value {
    let item = listing["accounts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == id)
        .unwrap();
    json!([item["type"], item["typeSource"], item["selected"]])
}

async fn contract(db: Store) {
    let vault = Vault::test();
    db.run(vec![
        sql!("tests/typing/connection", []),
        sql!("tests/typing/accounts", []),
        sql!("tests/typing/manual_types", []),
    ])
    .await
    .unwrap();
    let mut ledger = Ledger {
        db,
        zone: TimeZone::UTC,
        options: Options {
            sync_hours: 0,
            ..Default::default()
        },
    };
    let config = Banking {
        key: STANDARD.encode([6; 32]),
        tokens: vec![],
        accounts: Default::default(),
    };
    let (app, worker) = router(ledger.clone(), Some(config)).unwrap();
    worker.unwrap().start().await.unwrap();
    let existing = snapshot(&app, "/api/banks").await;
    assert_eq!(account(&existing, "new"), json!(["savings", "name", false]));
    assert_eq!(
        account(&existing, "configured"),
        json!(["investment", "manual", false])
    );
    assert_eq!(
        account(&existing, "previous"),
        json!(["other", "manual", false])
    );
    assert_eq!(account(&existing, "vague"), json!([null, null, false]));

    let feed = |labels: &[&str]| {
        let mut feed = fixture(false);
        feed.accounts[0].name = "Rainy Day Savings".into();
        feed.accounts[0].type_hints = labels.iter().map(|s| s.to_string()).collect();
        feed
    };
    let latest = || Window::latest(0, 0, NOW);
    sync::apply(
        &ledger,
        "c",
        feed(&["depository", "CHECKING"]),
        latest(),
        NOW,
        &vault,
    )
    .await
    .unwrap();
    let listing = snapshot(&app, "/api/banks").await;
    assert_eq!(
        account(&listing, "new"),
        json!(["checking", "provider", false])
    );
    assert!(!listing.to_string().contains("depository"));
    sync::apply(&ledger, "c", feed(&[]), latest(), NOW, &vault)
        .await
        .unwrap();
    assert_eq!(
        account(&snapshot(&app, "/api/banks").await, "new"),
        json!(["checking", "provider", false])
    );
    sync::apply(
        &ledger,
        "c",
        feed(&["checking", "credit_card"]),
        latest(),
        NOW,
        &vault,
    )
    .await
    .unwrap();
    assert_eq!(
        account(&snapshot(&app, "/api/banks").await, "new"),
        json!([null, null, false])
    );
    let path = "/api/banks/c/accounts";
    assert_eq!(
        put(&app, path, json!({"new":{"selected":true,"type":""}})).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    sync::apply(&ledger, "c", feed(&["Credit_Card"]), latest(), NOW, &vault)
        .await
        .unwrap();
    assert_eq!(
        account(&snapshot(&app, "/api/banks").await, "new"),
        json!(["credit", "provider", false])
    );

    ledger.options.auto_account_types = false;
    let (disabled, _) = router(ledger.clone(), None).unwrap();
    let listing = snapshot(&disabled, "/api/banks").await;
    assert_eq!(account(&listing, "new"), json!([null, null, false]));
    assert_eq!(
        account(&listing, "configured"),
        json!(["investment", "manual", false])
    );
    ledger.options.auto_account_types = true;
    for kind in ["other", "loan"] {
        assert_eq!(
            put(&app, path, json!({"new":{"selected":false,"type":kind}})).await,
            StatusCode::NO_CONTENT
        );
        sync::apply(&ledger, "c", feed(&["brokerage"]), latest(), NOW, &vault)
            .await
            .unwrap();
        assert_eq!(
            account(&snapshot(&app, "/api/banks").await, "new"),
            json!([kind, "manual", false])
        );
    }
    assert!(
        ledger
            .db
            .query(sql!("tests/typing/transactions", []))
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        ledger
            .db
            .query(sql!("tests/typing/calls", []))
            .await
            .unwrap()
            .is_empty()
    );

    // Reject the whole selection, including valid rows that precede a bad one.
    let include = json!({"selected":true,"type":"checking"});
    let replace = json!({"selected":true,"type":"checking","replace":"previous"});
    ledger
        .db
        .run(vec![
            sql!("tests/typing/other_connection", []),
            sql!("tests/typing/other_account", []),
        ])
        .await
        .unwrap();
    let before = snapshot(&app, "/api/banks").await;
    for invalid in [
        json!({}),
        json!({"new":include,"outside":include}),
        json!({"new":include,"vague":{"selected":true,"type":"invalid"}}),
        json!({"new":replace,"vague":replace}),
        json!({"new":replace,"previous":include}),
        json!({"new":include,"vague":replace}),
    ] {
        assert_eq!(
            put(&app, path, invalid).await,
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(snapshot(&app, "/api/banks").await, before);
    }

    // The malformed synthetic URL fails locally after quota reservation, before any I/O.
    let access = Vault::new(&STANDARD.encode([6; 32]))
        .unwrap()
        .seal("c", "not a URL")
        .unwrap();
    ledger
        .db
        .query(sql!(
            "tests/typing/access",
            [crate::store::Value::Text(access)],
        ))
        .await
        .unwrap();
    let batch = json!({"new":include,"vague":{"selected":true,"type":"credit"}});
    for _ in 0..2 {
        assert_eq!(put(&app, path, batch.clone()).await, StatusCode::NO_CONTENT);
    }
    let selected = snapshot(&app, "/api/banks").await;
    assert_eq!(
        account(&selected, "new"),
        json!(["checking", "manual", true])
    );
    assert_eq!(
        account(&selected, "vague"),
        json!(["credit", "manual", true])
    );
    assert_eq!(account(&selected, "outside"), account(&before, "outside"));
    assert_eq!(
        put(
            &app,
            path,
            json!({
                "new":{"selected":false,"type":"checking"},
                "vague":{"selected":false,"type":"credit"}
            })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    let cleared = snapshot(&app, "/api/banks").await;
    assert_eq!(
        account(&cleared, "new"),
        json!(["checking", "manual", false])
    );
    assert_eq!(
        account(&cleared, "vague"),
        json!(["credit", "manual", false])
    );
    assert_eq!(
        ledger
            .db
            .query(sql!("tests/typing/call_times", []))
            .await
            .unwrap()
            .len(),
        1
    );
}
