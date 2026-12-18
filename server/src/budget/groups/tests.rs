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
        ("categories", json!([""])),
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

    let delete = || Request::delete("/api/categories");
    let before = snapshot(&app, JAN).await;
    for data in [
        json!({"name":"Commute"}),
        json!({"name":"","replacement":"Rent"}),
        json!({"name":"Commute","replacement":" Commute "}),
        json!({"name":"Commute","replacement":" "}),
        json!({"name":"Commute","replacement":"Missing"}),
        json!({"name":"Missing","replacement":"Rent"}),
        json!({"name":"Rent","replacement":"Missing"}),
    ] {
        assert!(
            request(&app, delete(), data)
                .await
                .status()
                .is_client_error()
        );
        assert_eq!(snapshot(&app, JAN).await, before);
    }

    save(
        &app,
        delete(),
        json!({"name":"Commute","replacement":"Rent"}),
    )
    .await;
    let moved = snapshot(&app, JAN).await;
    assert_eq!(moved["entries"][0]["category"], "Rent");
    assert_eq!(moved["groups"][0], before["groups"][0]);
    assert_eq!(moved["groups"][1]["categories"], json!(["Fuel", "Parking"]));
    assert_eq!(moved["categories"], json!([]));

    save(&app, delete(), json!({"name":"Rent","replacement":""})).await;
    let cleared = snapshot(&app, JAN).await;
    assert_eq!(cleared["groups"], json!([moved["groups"][1]]));
    assert_eq!(cleared["entries"][0]["category"], "");
    // The empty group must not keep its name reserved.
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Garden","limit":750}),
    )
    .await;
    save(
        &app,
        Request::post(GROUPS),
        json!({"name":"Home","categories":["Garden"]}),
    )
    .await;
}
