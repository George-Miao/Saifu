use std::path::Path;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::header::CONTENT_TYPE;
use axum::http::request::Builder;
use axum::http::{Request, StatusCode};
use axum::response::Response;
use serde_json::{Value, json};
use tower::ServiceExt;

use crate::{Ledger, store::Store};

async fn router(path: &Path) -> Result<Router, crate::store::OpenError> {
    Ok(super::router(Ledger {
        db: Store::sqlite(path).await?,
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    }))
}

pub(super) async fn request(app: &Router, builder: Builder, data: Value) -> Response {
    let body = if data.is_null() {
        Body::empty()
    } else {
        Body::from(data.to_string())
    };
    let request = builder
        .header(CONTENT_TYPE, "application/json")
        .body(body)
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}

pub(super) async fn save(app: &Router, builder: Builder, data: Value) {
    let response = request(app, builder, data).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
}

pub(super) async fn snapshot(app: &Router, month: &str) -> Value {
    let get = Request::get(format!("/api/month?month={month}"));
    let response = request(app, get, Value::Null).await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 8192).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[compio::test]
async fn renaming_a_category_preserves_its_budget_and_expenses_after_reopening() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("budget.sqlite3");
    let app = router(&path).await.unwrap();
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Transit","emoji":"🚆","limit":8500}),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({"name":"Train","amount":450,"date":"2025-02-08","category":"Transit","kind":"expense"}),
    )
    .await;
    assert_eq!(
        snapshot(&app, "2025-03").await["catalog"],
        json!({"Transit":"🚆"})
    );
    save(
        &app,
        Request::put("/api/categories"),
        json!({"previous":"Transit","name":"Commuting","emoji":"🚌"}),
    )
    .await;
    drop(app);
    let app = router(&path).await.unwrap();
    let february = snapshot(&app, "2025-02").await;
    assert_eq!(february["catalog"], json!({"Commuting":"🚌"}));
    assert_eq!(
        february["categories"],
        json!([{"name":"Commuting","limit":8500}])
    );
    assert_eq!(february["entries"][0]["category"], "Commuting");
}

#[compio::test]
async fn budgets_span_all_months_but_transactions_do_not() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("budget.sqlite3");
    let app = router(&path).await.unwrap();
    for limit in [300, 0, 1200] {
        save(
            &app,
            Request::post("/api/categories"),
            json!({"name":" Transit ", "limit":limit}),
        )
        .await;
        for month in ["2025-12", "2026-01", "2027-09"] {
            assert_eq!(
                snapshot(&app, month).await["categories"],
                json!([{"name":"Transit","limit":limit}])
            );
        }
    }
    save(&app, Request::post("/api/entries"), json!({
        "name":" Train ", "amount":525, "date":"2025-12-31", "category":"Transit", "kind":"expense"
    })).await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Pay", "amount":120001, "date":"2026-01-01", "category":"", "kind":"income"
        }),
    )
    .await;
    drop(app);

    let app = router(&path).await.unwrap();
    let december = snapshot(&app, "2025-12").await;
    assert_eq!(
        december["categories"],
        json!([{"name":"Transit", "limit":1200}])
    );
    assert_eq!(december["entries"].as_array().unwrap().len(), 1);
    assert_eq!(december["entries"][0]["name"], "Train");
    assert_eq!(december["entries"][0]["amount"], 525);
    let january = snapshot(&app, "2026-01").await;
    assert_eq!(january["categories"], december["categories"]);
    assert_eq!(january["entries"].as_array().unwrap().len(), 1);
    assert_eq!(january["entries"][0]["category"], "");
    assert_eq!(january["entries"][0]["kind"], "income");
    assert_eq!(
        snapshot(&app, "2026-02").await,
        json!({
            "month":"2026-02", "catalog":{"Transit":null},
            "categories":[{"name":"Transit","limit":1200}], "entries":[]
        })
    );
}

#[compio::test]
async fn paying_once_preserves_the_due_date_and_never_clobbers_a_later_review() {
    let app = router(Path::new(":memory:")).await.unwrap();
    payment_contract(app).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_payment_contract() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    let ledger = Ledger {
        db: Store::test_postgres(&url).await.unwrap(),
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    };
    let app = super::router(ledger);
    payment_contract(app).await;
}

async fn catalog_contract(app: &Router) {
    let put = || Request::put("/api/categories");
    save(
        app,
        put(),
        json!({"name":" Travel ","emoji":"🧳","limit":8000}),
    )
    .await;
    let later = snapshot(app, "2027-10").await;
    assert_eq!(later["catalog"]["Travel"], "🧳");
    assert_eq!(
        later["categories"],
        json!([{"name":"Home","limit":10100},{"name":"Travel","limit":8000}])
    );

    save(
        app,
        Request::post("/api/entries"),
        json!({
            "kind":"expense","name":"Train","date":"2027-10-04","amount":4100,"category":"Travel"
        }),
    )
    .await;
    save(app, Request::post("/api/schedules"), json!({
        "name":"Pass","start":"2027-11-05","amount":5900,"category":"Travel","frequency":"monthly"
    })).await;
    let before = snapshot(app, "2027-10").await;
    for invalid in [
        json!({"name":"Travel","emoji":"🛸"}),
        json!({"previous":"Travel","name":"Home","emoji":"🚀","limit":9900}),
        json!({"previous":"Travel","name":"Trips","limit":-1}),
        json!({"previous":"Travel","name":"Trips","limit":9007199254740992_u64}),
    ] {
        let response = request(app, put(), invalid).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(snapshot(app, "2027-10").await, before);
    }
    save(
        app,
        put(),
        json!({"previous":"Travel","name":"Trips","emoji":"🚄","limit":12550}),
    )
    .await;
    let shared = json!([{"name":"Home","limit":10100},{"name":"Trips","limit":12550}]);
    assert_eq!(snapshot(app, "2027-09").await["categories"], shared);
    let october = snapshot(app, "2027-10").await;
    assert!(october["catalog"].get("Travel").is_none());
    assert_eq!(october["catalog"]["Trips"], "🚄");
    assert_eq!(october["categories"], shared);
    assert_eq!(october["entries"][0]["category"], "Trips");
    let next = snapshot(app, "2027-11").await;
    assert_eq!(next["categories"], shared);
    assert_eq!(next["entries"][0]["category"], "Trips");
    assert_eq!(next["entries"][0]["amount"], 5900);

    let stale = json!({"previous":"Travel","name":"Trips","limit":0});
    let response = request(app, put(), stale).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(snapshot(app, "2027-11").await, next);
}

async fn payment_contract(app: Router) {
    save(
        &app,
        Request::post("/api/categories"),
        json!({
            "name":"Home", "limit":10200
        }),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Rent", "amount":9999, "date":"2024-02-29", "category":"Home", "kind":"bill"
        }),
    )
    .await;
    let before = snapshot(&app, "2024-02").await;
    let bill = &before["entries"][0];
    assert_eq!(bill["kind"], "bill");
    let id = bill["id"].as_str().unwrap();
    let review = format!("/api/entries/{id}/review");
    let pay = format!("/api/entries/{id}/pay");
    for emoji in ["house", "🏡🏡", "🏡 Home", ""] {
        let response = request(
            &app,
            Request::post("/api/categories"),
            json!({"name":"Home","limit":0,"emoji":emoji}),
        )
        .await;
        assert!(response.status().is_client_error());
    }
    assert_eq!(snapshot(&app, "2024-02").await, before);
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":" Home ","limit":10200,"emoji":"👨‍👩‍👧"}),
    )
    .await;
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Home","limit":10100}),
    )
    .await;
    save(&app, Request::put(&review), json!({"reviewed":true})).await;
    for invalid in [
        json!({}),
        json!({"paidOn":"2024-02-30"}),
        json!({"paidOn":"2024-03-1"}),
        json!({"paidOn":"9999-12-31"}),
    ] {
        let response = request(&app, Request::put(&pay), invalid).await;
        assert!(response.status().is_client_error());
    }
    save(&app, Request::put(&pay), json!({"paidOn":"2024-03-02"})).await;
    let paid = json!([{
        "id":id, "name":"Rent", "amount":9999, "date":"2024-03-02", "dueDate":"2024-02-29",
        "category":"Home", "kind":"expense", "reviewed":false
    }]);
    // The expense counts against February even though the payment posted in March.
    assert_eq!(snapshot(&app, "2024-02").await["entries"], paid);
    assert_eq!(snapshot(&app, "2024-03").await["entries"], paid);
    assert_eq!(snapshot(&app, "2024-04").await["entries"], json!([]));
    save(&app, Request::put(&review), json!({"reviewed":true})).await;
    assert!(
        request(&app, Request::put(&pay), json!({"paidOn":"2024-03-03"}))
            .await
            .status()
            .is_client_error()
    );
    let march = snapshot(&app, "2024-03").await;
    assert_eq!(march["catalog"], json!({"Home":"👨‍👩‍👧"}));
    assert_eq!(march["categories"], json!([{"name":"Home","limit":10100}]));
    assert_eq!(march["entries"][0]["reviewed"], true);
    assert_eq!(march["entries"][0]["date"], "2024-03-02");
    save(&app, Request::put(&review), json!({"reviewed":false})).await;
    assert_eq!(
        snapshot(&app, "2024-02").await["entries"][0]["reviewed"],
        false
    );
    catalog_contract(&app).await;

    // Reclassifying a paid bill does not change either category's budget.
    let assign = || Request::put(format!("/api/entries/{id}/category"));
    let missing = request(&app, assign(), json!({"category":"Missing"})).await;
    assert_eq!(missing.status(), StatusCode::UNPROCESSABLE_ENTITY);
    save(&app, assign(), json!({"category":"Trips"})).await;
    let february = snapshot(&app, "2024-02").await;
    assert_eq!(february["entries"][0]["category"], "Trips");
    assert_eq!(february["entries"][0]["date"], "2024-03-02");
    let march = snapshot(&app, "2024-03").await;
    assert_eq!(march["entries"], february["entries"]);
    assert_eq!(march["categories"], february["categories"]);
    assert_eq!(
        march["categories"],
        json!([{"name":"Home","limit":10100},{"name":"Trips","limit":12550}])
    );

    // An override must not reclassify every payment in the series or undo a review.
    save(
        &app,
        Request::post("/api/schedules"),
        json!({
            "name":"Rent","start":"2024-05-01","category":"Home","amount":5500,"frequency":"monthly"
        }),
    )
    .await;
    let may = snapshot(&app, "2024-05").await;
    let occurrence = may["entries"][0]["id"].as_str().unwrap();
    let path = |action| Request::put(format!("/api/schedules/{occurrence}/{action}"));
    save(&app, path("pay"), json!({"paidOn":"2024-05-02"})).await;
    save(&app, path("review"), json!({"reviewed":true})).await;
    save(&app, path("category"), json!({"category":"Trips"})).await;
    let may = snapshot(&app, "2024-05").await;
    assert_eq!(may["entries"][0]["category"], "Trips");
    assert_eq!(may["entries"][0]["reviewed"], true);
    assert_eq!(may["entries"][0]["date"], "2024-05-02");
    assert_eq!(
        snapshot(&app, "2024-06").await["entries"][0]["category"],
        "Home"
    );
    save(&app, path("review"), json!({"reviewed":false})).await;
    assert_eq!(
        snapshot(&app, "2024-05").await["entries"][0]["category"],
        "Trips"
    );

    // Moving then clearing categories must not erase payments or accidentally
    // turn the May override into an inherited Home allocation.
    save(
        &app,
        Request::put("/api/categories"),
        json!({"name":"Bus / Rail","limit":4600}),
    )
    .await;
    for (name, replacement) in [("Trips", "Bus / Rail"), ("Bus / Rail", "")] {
        save(
            &app,
            Request::delete("/api/categories"),
            json!({"name":name,"replacement":replacement}),
        )
        .await;
        let due = snapshot(&app, "2024-02").await;
        assert!(due["catalog"].get(name).is_none());
        assert!(due["catalog"].get("").is_none());
        if !replacement.is_empty() {
            assert_eq!(
                due["categories"][0],
                json!({"name":"Bus / Rail","limit":4600})
            );
        }
        let expense = &due["entries"][0];
        assert_eq!(expense["category"], replacement);
        assert_eq!(expense["dueDate"], "2024-02-29");
        assert_eq!(expense["date"], "2024-03-02");
        assert_eq!(snapshot(&app, "2024-03").await["entries"][0], *expense);
        assert_eq!(
            snapshot(&app, "2024-05").await["entries"][0]["category"],
            replacement
        );
        assert_eq!(
            snapshot(&app, "2024-06").await["entries"][0]["category"],
            "Home"
        );
        let future = snapshot(&app, "2027-11").await;
        let pass = future["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["name"] == "Pass")
            .unwrap();
        assert_eq!(pass["category"], replacement);
    }
}

#[compio::test]
async fn history_nets_refunds_and_limits_spending_to_selected_accounts_and_five_calendar_years() {
    use crate::store::sql;
    let db = Store::sqlite(Path::new(":memory:")).await.unwrap();
    db.run(vec![
        sql!("tests/budget/connection", []),
        sql!("tests/budget/accounts", []),
        sql!("tests/budget/transactions", []),
    ])
    .await
    .unwrap();
    let app = super::router(Ledger {
        db,
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    });
    let response = request(
        &app,
        Request::get("/api/categories/history?month=2023-12"),
        Value::Null,
    )
    .await;
    let history: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 8192).await.unwrap()).unwrap();
    assert_eq!(history, json!({"2019-01":{"":100}, "2023-02":{"Food":410}}));
}

#[compio::test]
async fn rejects_invalid_dates_money_and_category_assignments_without_writing() {
    let app = router(Path::new(":memory:")).await.unwrap();
    for month in ["0000-01", "2025-00", "2025-1", "2025-13", "2025-01-01"] {
        let get = Request::get(format!("/api/month?month={month}"));
        assert!(
            request(&app, get, Value::Null)
                .await
                .status()
                .is_client_error(),
            "{month}"
        );
    }
    save(
        &app,
        Request::post("/api/categories"),
        json!({
            "name":"Food", "limit":3000
        }),
    )
    .await;
    let rejected = request(
        &app,
        Request::post("/api/entries"),
        json!({"name":"Meal","date":"2025-02-01","amount":500,"category":"Missing","emoji":"🥘","kind":"expense"}),
    )
    .await;
    assert!(rejected.status().is_client_error());
    assert_eq!(
        snapshot(&app, "2025-02").await["catalog"],
        json!({"Food":null})
    );
    for (field, value) in [
        ("date", json!("2025-02-29")),
        ("date", json!("2025-2-01")),
        ("amount", json!(0)),
        ("amount", json!(-1)),
        ("amount", json!(1.5)),
        ("amount", json!(9007199254740992_u64)),
        ("name", json!("   ")),
        ("kind", json!("income")),
        ("kind", json!("transfer")),
        ("category", json!("")),
        ("category", json!("Missing")),
    ] {
        let mut entry = json!({
            "name":"Lunch", "amount":1200, "date":"2025-02-01", "category":"Food", "kind":"expense"
        });
        entry[field] = value;
        let response = request(&app, Request::post("/api/entries"), entry).await;
        assert!(
            response.status().is_client_error(),
            "invalid {field}: {}",
            response.status()
        );
    }
    // Recording March spending must not clear the shared limit.
    save(
        &app,
        Request::post("/api/entries"),
        json!({
            "name":"Lunch","amount":1200,"date":"2025-03-01","category":"Food","kind":"expense"
        }),
    )
    .await;
    let march = snapshot(&app, "2025-03").await;
    assert_eq!(march["entries"][0]["category"], "Food");
    assert_eq!(march["categories"], json!([{"name":"Food","limit":3000}]));
    let february = snapshot(&app, "2025-02").await;
    assert_eq!(february["entries"], json!([]));
    assert_eq!(february["categories"][0]["limit"], 3000);
}
