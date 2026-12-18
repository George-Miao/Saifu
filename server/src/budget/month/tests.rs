use std::collections::BTreeMap;
use std::path::Path;

use axum::Router;
use axum::body::to_bytes;
use axum::http::{Request, StatusCode};
use jiff::{
    ToSpan,
    civil::{Date, date},
    tz::{TimeZone, offset},
};
use serde_json::{Value, json};

use super::Preset;
use crate::budget::tests::{request, save, snapshot};
use crate::store::{Store, Value::Text, sql};
use crate::{Ledger, budget};

#[test]
fn trailing_year_advances_after_constraining_the_anniversary() {
    for (end, start) in [
        (date(2024, 2, 29), date(2023, 3, 1)),
        (date(2025, 2, 28), date(2024, 2, 29)),
        (date(2024, 12, 31), date(2024, 1, 1)),
    ] {
        assert_eq!(Preset::Year.lower_bound(end), start);
    }
}

#[compio::test]
async fn sqlite_ranges() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_ranges() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn range(app: &Router, key: &str) -> Value {
    let get = Request::get(format!("/api/month?range={key}"));
    let response = request(app, get, Value::Null).await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 65536).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

fn entries(snapshot: &Value) -> BTreeMap<&str, &Value> {
    let mut indexed = BTreeMap::new();
    for entry in snapshot["entries"].as_array().unwrap() {
        let id = entry["id"].as_str().unwrap();
        assert!(indexed.insert(id, entry).is_none(), "duplicate entry {id}");
    }
    indexed
}

async fn contract(db: Store) {
    let ledger = Ledger {
        db,
        zone: TimeZone::fixed(offset(-7)),
        options: Default::default(),
    };
    let app = budget::router(ledger.clone());
    for query in [
        "",
        "?range=",
        "?range=YEAR",
        "?range=month",
        "?month=2024-02&range=all",
        "?month=2024-02&month=2024-03",
        "?range=all&range=ytd",
        "?range=year&start=2024-01-01",
    ] {
        let get = Request::get(format!("/api/month{query}"));
        assert!(
            request(&app, get, Value::Null)
                .await
                .status()
                .is_client_error(),
            "{query}"
        );
    }
    let today = ledger.today();
    let end: Date = today.parse().unwrap();
    let month = &today[..7];
    let january = date(end.year(), 1, 1);
    let december = (january - 1.days()).to_string();
    let anniversary = end - 1.years();
    let first = (anniversary + 1.days()).to_string();
    let tomorrow = (end + 1.days()).to_string();
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Home","limit":9000}),
    )
    .await;
    save(
        &app,
        Request::post("/api/category-groups"),
        json!({
            "name":"Fixed", "categories":["Home"], "unassigned":500
        }),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Skipped", "date":"1960-05-01", "amount":90, "category":"Home", "kind":"bill"
        }),
    )
    .await;
    let skipped = snapshot(&app, "1960-05").await;
    let id = skipped["entries"][0]["id"].as_str().unwrap();
    save(
        &app,
        Request::put(format!("/api/entries/{id}/skip")),
        json!({}),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Future", "date":tomorrow, "amount":10, "category":"Home", "kind":"expense"
        }),
    )
    .await;
    let empty = range(&app, "all").await;
    assert_eq!(empty["entries"], json!([]));
    assert_eq!(
        empty["range"],
        json!({"key":"all","start":format!("{month}-01"),"end":today})
    );

    ledger
        .db
        .run(vec![
            sql!("tests/budget/connection", []),
            sql!("tests/budget/accounts", []),
            sql!(
                "tests/budget/ranges",
                [
                    Text(today.clone()),
                    Text(tomorrow),
                    Text(january.to_string()),
                    Text(december.clone()),
                    Text(first.clone()),
                    Text(anniversary.to_string()),
                ]
            ),
        ])
        .await
        .unwrap();
    let imported = range(&app, "all").await;
    assert_eq!(imported["range"]["start"], "2001-02-01");
    let bank = entries(&imported);
    assert!(!bank.contains_key("hidden"));
    assert!(!bank.contains_key("future"));
    assert_eq!(bank["credit"]["reviewed"], false);

    // The first real allocation precedes the oldest posting, but the skipped
    // anchor must not contribute an extra year of budget.
    save(&app, Request::post("/api/schedules"), json!({
        "name":"Rent", "amount":8000, "category":"Home", "start":"2000-01-31", "frequency":"yearly"
    })).await;
    let initial = snapshot(&app, "2000-01").await;
    let anchor = initial["entries"][0]["id"].as_str().unwrap();
    let (schedule, _) = anchor.split_once(':').unwrap();
    save(
        &app,
        Request::put(format!("/api/schedules/{anchor}/skip")),
        json!({}),
    )
    .await;

    // One payment lands in the year with an old allocation; the other is
    // allocated to January but was already paid in December.
    let late = format!("{schedule}:2002-01-31");
    save(
        &app,
        Request::put(format!("/api/schedules/{late}/pay")),
        json!({"paidOn":january.to_string()}),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Gas", "date":january.to_string(), "amount":650, "category":"Home", "kind":"bill"
        }),
    )
    .await;
    let due = snapshot(&app, &january.to_string()[..7]).await;
    let gas = due["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["name"] == "Gas")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    save(
        &app,
        Request::put(format!("/api/entries/{gas}/pay")),
        json!({"paidOn":december}),
    )
    .await;

    let ytd = range(&app, "ytd").await;
    assert_eq!(ytd["month"], month);
    assert_eq!(
        ytd["range"],
        json!({"key":"ytd","start":january.to_string(),"end":today})
    );
    let current = entries(&ytd);
    assert!(current.contains_key("january"));
    assert!(!current.contains_key("december"));
    assert_eq!(current[gas]["date"], december);
    assert_eq!(current[gas]["dueDate"], january.to_string());
    assert_eq!(current[late.as_str()]["date"], january.to_string());
    assert_eq!(current[late.as_str()]["dueDate"], "2002-01-31");

    let year = range(&app, "year").await;
    assert_eq!(
        year["range"],
        json!({"key":"year","start":first,"end":today})
    );
    let trailing = entries(&year);
    assert!(trailing.contains_key("first"));
    assert!(!trailing.contains_key("before"));
    assert_eq!(trailing["credit"]["date"], today);
    assert!(!trailing.contains_key("future"));

    let all = range(&app, "all").await;
    assert_eq!(
        all["range"],
        json!({"key":"all","start":"2001-01-01","end":today})
    );
    assert_eq!(all["categories"], json!([{"name":"Home","limit":9000}]));
    assert_eq!(all["groups"][0]["unassigned"], 500);
    let history = entries(&all);
    assert!(!history.contains_key(anchor));
    assert!(!history.contains_key(format!("{schedule}:2001-01-31").as_str()));
    assert_eq!(history["rent"]["dueDate"], "2001-01-31");
    assert_eq!(history["rent"]["category"], "Home");
    assert_eq!(history["rent"]["reviewed"], true);
    assert_eq!(history[gas], current[gas]);
    assert_eq!(history[late.as_str()], current[late.as_str()]);
    assert!(
        history
            .values()
            .all(|e| e["date"].as_str().unwrap() <= today.as_str())
    );
}
