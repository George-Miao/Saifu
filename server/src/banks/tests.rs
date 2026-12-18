use std::path::Path;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use compio_simplefin::{Account, Feed, Transaction};
use jiff::tz::TimeZone;
use serde_json::{Value, json};
use tower::ServiceExt;

use super::{sync::Window, *};

mod account_types;

const NOW: i64 = 1_735_776_000; // 2025-01-02 UTC

fn fixture(pending: bool) -> Feed {
    Feed {
        warnings: vec![],
        errors: Default::default(),
        accounts: vec![Account {
            id: "provider-account".into(),
            name: "Daily".into(),
            institution: "Bank".into(),
            type_hints: Vec::new(),
            balance: 20000,
            balance_at: NOW - 100,
            transactions: vec![Transaction {
                id: "item".into(),
                name: "Shop".into(),
                amount: -1205,
                posted: if pending { 0 } else { NOW - 100 },
                pending,
            }],
        }],
    }
}

async fn snapshot(app: &Router, uri: &str) -> Value {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = to_bytes(response.into_body(), 65536).await.unwrap();
    serde_json::from_slice(&body).unwrap()
}

async fn put(app: &Router, uri: &str, value: Value) -> StatusCode {
    app.clone()
        .oneshot(
            Request::put(uri)
                .header("Content-Type", "application/json")
                .body(Body::from(value.to_string()))
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

#[test]
fn discovery_and_backfill_stay_within_the_warning_free_bridge_range() {
    let latest = Window::latest(0, 0, NOW).request(true);
    let earlier = Window::earlier(latest.start, 0, 0, NOW).request(true);
    for request in [latest, earlier] {
        assert!(request.end - request.start <= 45 * 86_400);
    }
    assert_eq!(latest.end, NOW + 1);
    assert!(earlier.start < latest.start);
    assert_eq!(earlier.end, latest.start + 5 * 86_400);
    assert!(!earlier.pending);
}

#[compio::test]
async fn sqlite_feed_contract() {
    feed_contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_feed_contract() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    feed_contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn feed_contract(db: Store) {
    let vault = Vault::test();
    let ledger = Ledger {
        db,
        zone: TimeZone::UTC,
        options: Default::default(),
    };
    let (api, _) = router(ledger.clone(), None).unwrap();
    let app = crate::budget::router(ledger.clone()).merge(api);
    let month = "/api/month?month=2025-01";
    ledger
        .db
        .query(sql!("tests/sync/connection", [],))
        .await
        .unwrap();
    let initial = || Window::latest(0, 0, NOW);
    sync::apply(&ledger, "c", fixture(false), initial(), NOW, &vault)
        .await
        .unwrap();
    let discovery = snapshot(&app, "/api/banks").await;
    assert_eq!(discovery["accounts"][0]["selected"], false);
    assert!(!discovery.to_string().contains("ciphertext"));
    assert_eq!(snapshot(&app, month).await["entries"], json!([]));
    ledger
        .db
        .query(sql!("tests/sync/select_all", [],))
        .await
        .unwrap();
    sync::apply(&ledger, "c", fixture(true), initial(), NOW, &vault)
        .await
        .unwrap();
    let pending = snapshot(&app, "/api/banks").await;
    assert_eq!(pending["accounts"][0]["pending"][0]["amount"], -1205);
    assert_eq!(snapshot(&app, month).await["entries"], json!([]));

    let mut invalid = fixture(true);
    let transactions = &mut invalid.accounts[0].transactions;
    transactions[0].amount = -700;
    transactions.push(Transaction {
        id: "oversized".into(),
        name: "Out of range".into(),
        amount: i64::MAX,
        posted: NOW - 10,
        pending: false,
    });
    sync::apply(&ledger, "c", invalid, initial(), NOW, &vault)
        .await
        .unwrap();
    let partial = snapshot(&app, "/api/banks").await;
    assert_eq!(
        partial["accounts"][0]["pending"],
        pending["accounts"][0]["pending"]
    );
    assert!(partial["connections"][0]["warning"].is_string());

    ledger
        .db
        .query(sql!("tests/sync/second_account", [],))
        .await
        .unwrap();
    let mut missing = fixture(false);
    missing.accounts[0].transactions.clear();
    sync::apply(&ledger, "c", missing, initial(), NOW, &vault)
        .await
        .unwrap();
    let partial = snapshot(&app, "/api/banks").await;
    assert_eq!(partial["accounts"][1]["missing"], true);
    assert_eq!(
        partial["accounts"][0]["pending"],
        pending["accounts"][0]["pending"]
    );
    ledger
        .db
        .query(sql!("tests/sync/deselect", []))
        .await
        .unwrap();

    sync::apply(&ledger, "c", fixture(false), initial(), NOW, &vault)
        .await
        .unwrap();
    let posted = snapshot(&app, month).await;
    let item = &posted["entries"][0];
    assert_eq!(item["amount"], 1205);
    assert_eq!(item["date"], "2025-01-01");
    assert_eq!(item["kind"], "expense");
    let uri = format!("/api/banks/items/{}", item["id"].as_str().unwrap());
    assert_eq!(
        put(
            &app,
            "/api/categories",
            json!({"name":"Groceries","emoji":"🥬"})
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        put(&app, &uri, json!({"kind":"expense","category":"Groceries"})).await,
        StatusCode::NO_CONTENT
    );
    let categorized = snapshot(&app, month).await;
    assert_eq!(categorized["entries"][0]["category"], "Groceries");
    assert_eq!(categorized["categories"], json!([]));
    assert_eq!(
        put(&app, &uri, json!({"kind":"income","category":""})).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        put(&app, &uri, json!({"kind":"transfer","category":""})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        put(&app, &format!("{uri}/review"), json!({"reviewed":true})).await,
        StatusCode::NO_CONTENT
    );
    let mut overlap = fixture(false);
    overlap.accounts[0].transactions.push(Transaction {
        id: "reissued".into(),
        name: "Shop".into(),
        amount: -1205,
        posted: NOW - 100,
        pending: false,
    });
    sync::apply(&ledger, "c", overlap, initial(), NOW, &vault)
        .await
        .unwrap();
    let data = snapshot(&app, month).await;
    let items = data["entries"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert!(
        items
            .iter()
            .any(|row| row["kind"] == "transfer" && row["reviewed"] == true)
    );
    assert!(
        items
            .iter()
            .any(|row| row["kind"] == "hold" && row["reviewed"] == false)
    );
    let accounts = snapshot(&app, "/api/banks").await;
    assert_eq!(accounts["accounts"][0]["pending"], json!([]));
    assert_eq!(
        accounts["accounts"][0]["history"],
        json!([{"at":NOW-100,"balance":20000}])
    );

    // Failed windows cannot mark history complete or erase already imported activity.
    let latest = initial().start;
    let earlier = || Window::earlier(latest, 0, 0, NOW);
    sync::apply(
        &ledger,
        "c",
        Feed {
            accounts: vec![],
            warnings: vec!["Incomplete".into()],
            errors: serde_json::from_value(json!({
                "errlist": [{"code":"gen.api","msg":"private provider text"}]
            }))
            .unwrap(),
        },
        earlier(),
        NOW,
        &vault,
    )
    .await
    .unwrap();
    let partial = snapshot(&app, "/api/banks").await;
    assert_eq!(
        partial["connections"][0]["oldest"],
        accounts["connections"][0]["oldest"]
    );
    assert_eq!(snapshot(&app, month).await["entries"], data["entries"]);
    let issue = &partial["connections"][0]["lastIssue"];
    assert_eq!(issue["status"], 200);
    assert_eq!(issue["at"], NOW);
    assert_eq!(
        issue["request"],
        format!("GET {}", earlier().request(false))
    );
    assert!(!issue["request"].as_str().unwrap().contains("pending"));
    assert!(!partial.to_string().contains("private provider text"));
    let sealed = ledger
        .db
        .query(sql!("tests/sync/errors", [],))
        .await
        .unwrap()
        .pop()
        .unwrap()
        .text();
    assert!(!partial.to_string().contains(&sealed));
    assert!(vault.open("c", &sealed).is_err());
    let detail: Value =
        serde_json::from_str(&vault.open("sync-error:c", &sealed).unwrap()).unwrap();
    assert_eq!(detail["errlist"][0]["msg"], "private provider text");
    let mut blank = fixture(false);
    blank.accounts[0].transactions.clear();
    let mut first = earlier();
    let second = Window::earlier(first.start, 0, 1, NOW);
    let stop = second.start;
    first.end = latest;
    sync::apply(&ledger, "c", fixture(true), first, NOW, &vault)
        .await
        .unwrap();
    assert_eq!(
        snapshot(&app, "/api/banks").await["connections"][0]["backfilling"],
        true
    );
    sync::apply(&ledger, "c", blank, second, NOW, &vault)
        .await
        .unwrap();
    let recovered = snapshot(&app, "/api/banks").await;
    assert!(recovered["connections"][0]["warning"].is_null());
    assert_eq!(&recovered["connections"][0]["lastIssue"], issue);
    for status in [Some(503), None] {
        let failure = compio_simplefin::Failure {
            status,
            error: compio_simplefin::Error::Unavailable,
        };
        sync::failed(&ledger, "c", initial().request(true), NOW + 1, failure)
            .await
            .unwrap();
        let failed = snapshot(&app, "/api/banks").await;
        let issue = &failed["connections"][0]["lastIssue"];
        assert_eq!(issue["status"], json!(status));
        assert_eq!(issue["at"], NOW + 1);
        assert!(issue["request"].as_str().unwrap().contains("pending=1"));
        assert_eq!(issue["response"], failure.error.to_string());
    }
    assert_eq!(
        snapshot(&app, "/api/banks").await["connections"][0]["backfilling"],
        false
    );
    let target = stop - 5000;
    let earlier = Window::earlier(stop, target, 0, NOW);
    assert_eq!(earlier.start, target);

    // A long pause needs multiple requests. Only the current page owns pending charges.
    let recent = Window::latest(NOW, stop, NOW);
    sync::apply(&ledger, "c", fixture(true), recent, NOW, &vault)
        .await
        .unwrap();
    let later = NOW + 60 * 86_400;
    let gap = || Window::latest(NOW, stop, later);
    let request = gap().request(true);
    assert!(!request.pending);
    assert!(request.start <= NOW);
    assert!(request.end - request.start <= 45 * 86_400);
    let mut incomplete = fixture(false);
    incomplete.warnings.push("Incomplete".into());
    assert!(
        sync::apply(&ledger, "c", incomplete, gap(), later, &vault)
            .await
            .unwrap()
            .is_none()
    );
    let interrupted = snapshot(&app, "/api/banks").await;
    assert_eq!(interrupted["connections"][0]["lastSync"], NOW);
    let mut missed = fixture(false);
    let purchase = &mut missed.accounts[0].transactions[0];
    purchase.id = "missed".into();
    purchase.posted = NOW + 8 * 86_400;
    let through = sync::apply(&ledger, "c", missed, gap(), later, &vault)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(through, request.end - 1);
    let progress = snapshot(&app, "/api/banks").await;
    assert_eq!(progress["connections"][0]["lastSync"], through);
    assert_eq!(progress["accounts"][0]["pending"][0]["amount"], -1205);
    let current = Window::latest(through, stop, later);
    assert_eq!(current.start, request.end - 5 * 86_400);
    assert_eq!(current.end, later + 1);
    assert!(current.request(true).pending);
    assert!(
        sync::apply(&ledger, "c", fixture(false), current, later, &vault)
            .await
            .unwrap()
            .is_none()
    );
    let done = snapshot(&app, "/api/banks").await;
    assert_eq!(done["connections"][0]["lastSync"], later);
    assert_eq!(done["accounts"][0]["pending"], json!([]));
    assert!(
        snapshot(&app, month).await["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["date"] == "2025-01-10" && entry["amount"] == 1205)
    );
}
