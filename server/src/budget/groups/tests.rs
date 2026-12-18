use std::path::Path;

use axum::http::{Request, StatusCode};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::Ledger;
use crate::budget::tests::{request, save, snapshot};
use crate::store::Store;

const GROUPS: &str = "/api/category-groups";
const JAN: &str = "2026-01";
const FEB: &str = "2026-02";

#[compio::test]
async fn sqlite_groups() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_groups() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn contract(db: Store) {
    let app = crate::budget::router(Ledger {
        db,
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    });
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Transit","limit":7000}),
    )
    .await;
    save(
        &app,
        Request::post("/api/entries"),
        json!({"name":"Bus","date":"2026-01-05","amount":250,"kind":"expense","category":"Transit"}),
    )
    .await;
    for name in ["Fuel", "Rent", "Parking"] {
        save(&app, Request::put("/api/categories"), json!({"name":name})).await;
    }

    let travel = json!({"name":"Travel","categories":["Transit"],"unassigned":500});
    for (key, value) in [
        ("name", json!(" ")),
        ("name", json!("A\nB")),
        ("name", json!("a".repeat(101))),
        ("unassigned", json!(-1)),
        ("unassigned", json!(0.5)),
        ("unassigned", json!(9007199254740992_u64)),
        ("categories", json!([])),
        ("categories", json!([" Transit "])),
        ("categories", json!(["Transit", "Transit"])),
        ("categories", json!(["Transit", "Unknown"])),
    ] {
        let mut invalid = travel.clone();
        invalid[key] = value;
        let response = request(&app, Request::post(GROUPS), invalid).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY, "{key}");
    }
    save(&app, Request::post(GROUPS), travel).await;
    let feb = snapshot(&app, FEB).await;
    let id = feb["groups"][0]["id"].as_str().unwrap();
    assert!(Uuid::try_parse(id).is_ok());
    assert_eq!(feb["groups"][0]["unassigned"], 500);
    let path = format!("{GROUPS}/{id}");
    let edit = json!({"name":"Road","categories":["Fuel","Transit"],"unassigned":800});
    save(&app, Request::put(&path), edit.clone()).await;
    save(
        &app,
        Request::put("/api/categories"),
        json!({"previous":"Transit","name":"Commute"}),
    )
    .await;
    for month in [JAN, FEB] {
        let ledger = snapshot(&app, month).await;
        assert_eq!(
            ledger["groups"],
            json!([{"id":id,"name":"Road","categories":["Commute","Fuel"],"unassigned":800}])
        );
        assert_eq!(
            ledger["categories"],
            json!([{"name":"Commute","limit":7000}])
        );
    }

    let home = json!({"name":"Home","categories":["Rent"]});
    save(&app, Request::post(GROUPS), home).await;
    let before = snapshot(&app, JAN).await;
    for (name, members) in [
        ("Home", json!(["Parking"])),
        ("New", json!(["Parking", "Rent"])),
    ] {
        let change = json!({"name":name,"categories":members,"unassigned":300});
        let response = request(&app, Request::put(&path), change).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(snapshot(&app, JAN).await, before);
    }

    let clear = json!({"name":"Road","categories":["Parking"],"unassigned":0});
    save(&app, Request::put(&path), clear).await;
    assert_eq!(snapshot(&app, FEB).await["groups"][1]["unassigned"], 0);
    assert_eq!(snapshot(&app, JAN).await["groups"][1]["unassigned"], 0);
    save(&app, Request::delete(&path), Value::Null).await;
    for (method, body) in [
        (Request::put(&path), edit),
        (Request::delete(&path), Value::Null),
    ] {
        let response = request(&app, method, body).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
    let after = snapshot(&app, JAN).await;
    assert_eq!(after["groups"], json!([before["groups"][0]]));
    for key in ["catalog", "categories", "entries"] {
        assert_eq!(after[key], before[key]);
    }
    save(
        &app,
        Request::post(GROUPS),
        json!({"name":"Road","categories":["Parking","Fuel","Commute"]}),
    )
    .await;
    assert_eq!(snapshot(&app, JAN).await["groups"][1]["unassigned"], 0);
}
