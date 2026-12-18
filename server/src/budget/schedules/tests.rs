use std::path::Path;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::header::CONTENT_TYPE;
use axum::http::request::Builder;
use axum::http::{Request, StatusCode};
use serde_json::{Value, json};
use time::Duration;
use tower::ServiceExt;

use super::cadence::{Cadence, date};
use super::{Matching, Occurrence, Window, merchant, occurrences, queries};
use crate::Ledger;
use crate::store::{Store, Value::Text, sql};

#[test]
fn short_months_do_not_move_the_anchor() {
    let dates = |frequency, anchor, from, to| {
        Cadence::parse(frequency)
            .unwrap()
            .dates(date(anchor), date(from), date(to))
            .map(|day| day.to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        dates("monthly", "1900-01-31", "2023-02-01", "2023-03-31"),
        ["2023-02-28", "2023-03-31"]
    );
    assert_eq!(
        dates("quarterly", "2023-11-30", "2024-02-01", "2024-05-31"),
        ["2024-02-29", "2024-05-30"]
    );
    assert_eq!(
        dates("yearly", "2024-02-29", "2027-01-01", "2028-02-29"),
        ["2027-02-28", "2028-02-29"]
    );
    assert_eq!(
        dates("biweekly", "2024-01-25", "2024-01-01", "2024-02-22"),
        ["2024-01-25", "2024-02-08", "2024-02-22"]
    );
    assert_eq!(
        Cadence::infer(date("2024-01-31"), date("2024-02-29")),
        Some(("monthly", date("2024-03-31")))
    );
}

#[test]
fn quarterly_projection_omits_dues_just_outside_the_window() {
    let dates = Cadence::parse("quarterly").unwrap().dates(
        date("2023-11-30"),
        date("2024-03-01"),
        date("2024-08-29"),
    );
    assert_eq!(dates.collect::<Vec<_>>(), [date("2024-05-30")]);
}

#[test]
fn suggestions_recover_the_anchor_only_when_february_was_clamped() {
    assert_eq!(
        Cadence::infer(date("2024-02-29"), date("2024-03-31")),
        Some(("monthly", date("2024-04-30")))
    );
    assert_eq!(
        Cadence::infer(date("2023-02-28"), date("2023-05-31")),
        Some(("quarterly", date("2023-08-31")))
    );
    assert_eq!(Cadence::infer(date("2024-02-28"), date("2024-03-31")), None);
}

#[test]
fn punctuation_only_bill_names_do_not_match_unrelated_charges() {
    for mode in ["exact", "partial"] {
        let matching: Matching = serde_json::from_value(json!({"name":mode})).unwrap();
        let rule = matching.rule("***", 2500, None).unwrap();
        assert!(!rule.accepts(2500, &merchant("---")));
        assert!(!rule.accepts(2500, &merchant("Coffee")));
    }
}

#[test]
fn any_amount_still_requires_a_positive_charge_and_the_specified_merchant() {
    let matching: Matching = serde_json::from_value(json!({
        "amount":"any","name":"exact","pattern":"CAFÉ-42"
    }))
    .unwrap();
    let rule = matching.rule("Lunch", 2500, None).unwrap();
    let cafe = merchant("Café / 42");
    assert!(rule.accepts(1, &cafe));
    assert!(!rule.accepts(0, &cafe));
    assert!(!rule.accepts(-2500, &cafe));
    assert!(!rule.accepts(2500, &merchant("Lunch")));
    assert!(!rule.accepts(2500, &merchant("Café42")));
}

async fn write(app: &Router, builder: Builder, value: Value) -> StatusCode {
    let request = builder
        .header(CONTENT_TYPE, "application/json")
        .body(Body::from(value.to_string()))
        .unwrap();
    app.clone().oneshot(request).await.unwrap().status()
}

async fn list(app: &Router) -> Value {
    let request = Request::get("/api/schedules").body(Body::empty()).unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 65536).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

async fn project(db: &Store, start: &str, end: &str) -> Vec<Occurrence> {
    let window = Window {
        normal: (start.into(), end.into()),
        extended: (start.into(), end.into()),
    };
    let results = db.run(queries(&window).into()).await.unwrap();
    occurrences(results.into_iter())
}

#[compio::test]
async fn sqlite_schedules() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_schedules() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn contract(db: Store) {
    let ledger = Ledger {
        db: db.clone(),
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    };
    let app = crate::budget::router(ledger.clone());
    let bill = json!({"name":" Internet ","amount":4900,"category":" Utilities ",
        "start":"2000-01-31","frequency":"monthly","emoji":"📡"});
    for (key, value) in [
        ("start", json!("2000-02-30")),
        ("amount", json!(0)),
        ("amount", json!(1.1)),
        ("amount", json!(9007199254740992_u64)),
        ("category", json!(" ")),
        ("frequency", json!("daily")),
        ("kind", json!("income")),
    ] {
        let mut invalid = bill.clone();
        invalid[key] = value;
        assert!(
            write(&app, Request::post("/api/schedules"), invalid)
                .await
                .is_client_error()
        );
    }
    assert_eq!(
        write(&app, Request::post("/api/schedules"), bill).await,
        StatusCode::NO_CONTENT
    );
    let february = crate::budget::tests::snapshot(&app, "2000-02").await;
    assert_eq!(february["catalog"], json!({"Utilities":"📡"}));
    assert_eq!(february["entries"][0]["category"], "Utilities");
    let saved = list(&app).await;
    let id = saved["schedules"][0]["id"].as_str().unwrap();
    assert_eq!(
        saved["schedules"],
        json!([{"id":id,"name":"Internet","amount":4900,
        "category":"Utilities","start":"2000-01-31","frequency":"monthly","status":"active"}])
    );
    let put = |date, action| Request::put(format!("/api/schedules/{id}:{date}/{action}"));
    let paid = json!({"paidOn":"2001-09-09"});
    let review = json!({"reviewed":true});
    for bad in ["1999-12-31", "2000-02-28", "2000-02-30"] {
        assert!(
            write(&app, put(bad, "skip"), json!({}))
                .await
                .is_client_error()
        );
    }
    for bad in ["2000-02-30", "9999-12-31"] {
        assert!(
            write(&app, put("2000-02-29", "pay"), json!({"paidOn":bad}))
                .await
                .is_client_error()
        );
    }
    assert_eq!(
        write(&app, put("2000-01-31", "skip"), json!({})).await,
        StatusCode::NO_CONTENT
    );
    assert!(
        write(&app, put("2000-01-31", "pay"), paid.clone())
            .await
            .is_client_error()
    );
    assert_eq!(
        write(&app, put("2000-02-29", "review"), review.clone()).await,
        StatusCode::NO_CONTENT
    );
    let rows = project(&db, "2000-01-31", "2000-02-29").await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, format!("{id}:2000-02-29"));
    assert!(rows[0].reviewed && rows[0].paid_on.is_none());
    assert_eq!(
        write(&app, put("2000-02-29", "pay"), paid.clone()).await,
        StatusCode::NO_CONTENT
    );
    let rows = project(&db, "2000-02-29", "2000-03-31").await;
    assert_eq!(rows.len(), 2);
    assert!(
        !rows
            .iter()
            .find(|row| row.due == "2000-02-29")
            .unwrap()
            .reviewed
    );
    assert!(
        rows.iter()
            .any(|row| row.due == "2000-03-31" && row.paid_on.is_none())
    );
    assert_eq!(
        write(&app, put("2000-02-29", "review"), review.clone()).await,
        StatusCode::NO_CONTENT
    );
    assert!(
        write(
            &app,
            put("2000-02-29", "pay"),
            json!({"paidOn":"2000-03-01"})
        )
        .await
        .is_client_error()
    );
    assert!(
        write(&app, put("2000-02-29", "skip"), json!({}))
            .await
            .is_client_error()
    );
    let rows = project(&db, "2001-09-09", "2001-09-09").await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].due, "2000-02-29");
    assert_eq!(rows[0].paid_on.as_deref(), Some("2001-09-09"));
    assert!(rows[0].reviewed);

    // Two clients can both see the unpaid bill, but only one can settle it.
    let racer = app.clone();
    let skip = put("2000-03-31", "skip");
    let task = compio::runtime::spawn(async move { write(&racer, skip, json!({})).await });
    let pay = write(
        &app,
        put("2000-03-31", "pay"),
        json!({"paidOn":"2000-03-30"}),
    )
    .await;
    let skip = task.await.unwrap();
    assert!(matches!(
        (pay, skip),
        (StatusCode::NO_CONTENT, StatusCode::NOT_FOUND)
            | (StatusCode::NOT_FOUND, StatusCode::NO_CONTENT)
    ));
    let rows = project(&db, "2000-03-30", "2000-03-31").await;
    if pay == StatusCode::NO_CONTENT {
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].paid_on.as_deref(), Some("2000-03-30"));
    } else {
        assert!(rows.is_empty());
    }

    let status = || Request::put(format!("/api/schedules/{id}"));
    assert_eq!(
        write(&app, status(), json!({"action":"pause"})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(list(&app).await["schedules"][0]["status"], "paused");
    assert!(project(&db, "9999-10-31", "9999-10-31").await.is_empty());
    assert!(
        write(&app, put("9999-10-31", "pay"), paid.clone())
            .await
            .is_client_error()
    );
    // Move the pause into the past to exercise resumption after a closed interval.
    db.query(sql!("tests/schedules/pause", [Text(id.into())],))
        .await
        .unwrap();
    assert_eq!(
        write(&app, status(), json!({"action":"resume"})).await,
        StatusCode::NO_CONTENT
    );
    assert!(project(&db, "2001-01-31", "2001-02-28").await.is_empty());
    assert!(
        write(&app, put("2001-01-31", "skip"), json!({}))
            .await
            .is_client_error()
    );
    assert_eq!(
        write(&app, put("9999-12-31", "pay"), paid).await,
        StatusCode::NO_CONTENT
    );
    db.run(vec![
        sql!("tests/schedules/connection", []),
        sql!("tests/schedules/accounts", []),
        sql!("tests/schedules/transactions", []),
        sql!(
            "tests/schedules/linked_bill",
            [Text(format!("{id}:9999-11-30"))]
        ),
    ])
    .await
    .unwrap();
    assert!(
        write(
            &app,
            put("9999-11-30", "pay"),
            json!({"paidOn":"2002-01-15"})
        )
        .await
        .is_client_error()
    );
    assert!(
        write(&app, put("9999-11-30", "skip"), json!({}))
            .await
            .is_client_error()
    );
    assert_eq!(
        write(&app, status(), json!({"action":"archive"})).await,
        StatusCode::NO_CONTENT
    );
    assert!(
        write(&app, status(), json!({"action":"resume"}))
            .await
            .is_client_error()
    );
    assert_eq!(list(&app).await["schedules"][0]["status"], "archived");
    let rows = project(&db, "9999-10-31", "9999-11-30").await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].due, "9999-11-30");
    assert!(rows[0].paid_on.is_none());
    assert_eq!(
        project(&db, "2002-01-15", "2002-01-15").await[0].id,
        rows[0].id
    );
    assert_eq!(
        write(&app, put("9999-12-31", "review"), review).await,
        StatusCode::NO_CONTENT
    );
    let rows = project(&db, "9999-12-31", "9999-12-31").await;
    assert!(rows[0].reviewed);
    assert_eq!(rows[0].paid_on.as_deref(), Some("2001-09-09"));
    assert_eq!(
        project(&db, "2000-12-31", "2000-12-31").await[0].due,
        "2000-12-31"
    );
    let remove = || Request::delete(format!("/api/schedules/{id}"));
    assert_eq!(
        write(&app, remove(), Value::Null).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(list(&app).await["schedules"], json!([]));
    assert_eq!(
        write(&app, remove(), Value::Null).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        write(&app, status(), json!({"action":"resume"})).await,
        StatusCode::NOT_FOUND
    );
    assert!(project(&db, "2000-12-01", "2000-12-31").await.is_empty());
    let stale = crate::budget::tests::snapshot(&app, "9999-11").await;
    assert_eq!(stale["entries"], json!([]));
    assert_eq!(
        write(
            &app,
            put("2000-12-31", "pay"),
            json!({"paidOn":"2000-12-30"})
        )
        .await,
        StatusCode::NOT_FOUND
    );
    let recorded = project(&db, "2000-02-01", "2000-02-29").await;
    assert_eq!(recorded[0].paid_on.as_deref(), Some("2001-09-09"));
    assert!(recorded[0].reviewed);
    assert!(recorded[0].frequency.is_none());
    assert_eq!(
        write(&app, put("2000-02-29", "review"), json!({"reviewed":false})).await,
        StatusCode::NO_CONTENT
    );
    assert!(!project(&db, "2000-02-29", "2000-02-29").await[0].reviewed);
    suggestions(&app, &ledger).await;
    matching(ledger.clone()).await;
    edit_details(&app, &db).await;
}

async fn matching(mut ledger: Ledger) {
    ledger.options.match_days = 6;
    let app = crate::budget::router(ledger.clone());
    let mut bill = json!({
        "name":"Water","amount":2000,"category":"Utilities",
        "start":"2000-01-01","frequency":"monthly"
    });
    let today = ledger.today();
    for invalid in [
        json!({"days":-1}),
        json!({"days":32}),
        json!({"days":0.5}),
        json!({"days":null}),
        json!({"amount":"variable"}),
        json!({"amount":"range","min":1000}),
        json!({"amount":"range","max":1000}),
        json!({"amount":"range","min":0,"max":500}),
        json!({"amount":"range","min":1001,"max":1000}),
        json!({"amount":"range","min":1000,"max":9007199254740992_u64}),
        json!({"amount":"range","min":1000,"max":1000.5}),
        json!({"amount":"any","min":1,"max":100}),
        json!({"name":"contains"}),
        json!({"name":"any","pattern":"Water"}),
        json!({"pattern":"Wat\ner"}),
        json!({"pattern":"a".repeat(257)}),
        json!({"unknown":true}),
    ] {
        bill["matching"] = invalid;
        assert!(super::seed(bill.clone(), &today).is_none());
        assert!(
            write(&app, Request::post("/api/schedules"), bill.clone())
                .await
                .is_client_error()
        );
    }

    let matching = json!({"days":31,"amount":"range","min":1500,"max":2300,
        "name":"partial","pattern":"Water Works"});
    bill["matching"] = matching.clone();
    bill["matching"]["pattern"] = json!("  Water Works  ");
    ledger
        .db
        .run(super::seed(bill, &today).unwrap())
        .await
        .unwrap();
    let saved = list(&app).await;
    assert_eq!(saved["matchDays"], 6);
    fn water(listing: &Value) -> &Value {
        listing["schedules"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["name"] == "Water")
            .unwrap()
    }
    let schedule = water(&saved);
    assert_eq!(schedule["matching"], matching);
    let id = schedule["id"].as_str().unwrap();
    let edit = || Request::put(format!("/api/schedules/{id}/matching"));
    let status = || Request::put(format!("/api/schedules/{id}"));
    for invalid in [
        json!({"action":"edit","amount":0}),
        json!({"action":"edit","amount":-1}),
        json!({"action":"edit","amount":25.5}),
        json!({"action":"edit","amount":9007199254740992_u64}),
        json!({"action":"edit","amount":3100,"matching":{"amount":"range"}}),
        json!({"action":"pause","amount":3100}),
    ] {
        assert!(write(&app, status(), invalid).await.is_client_error());
    }
    assert_eq!(water(&list(&app).await), schedule);
    let pay = Request::put(format!("/api/schedules/{id}:2000-01-01/pay"));
    assert_eq!(
        write(&app, pay, json!({"paidOn":"2000-01-02"})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        write(&app, status(), json!({"action":"edit","amount":2205})).await,
        StatusCode::NO_CONTENT
    );
    let paid = project(&ledger.db, "2000-01-01", "2000-01-01").await;
    assert_eq!(paid[0].amount, 2000);
    let unpaid = project(&ledger.db, "2000-02-01", "2000-02-01").await;
    assert_eq!(unpaid[0].amount, 2205);
    assert_eq!(water(&list(&app).await)["matching"], matching);
    assert!(
        write(&app, edit(), json!({"amount":"range"}))
            .await
            .is_client_error()
    );
    assert_eq!(water(&list(&app).await)["matching"], matching);
    assert_eq!(
        write(&app, status(), json!({"action":"pause"})).await,
        StatusCode::NO_CONTENT
    );
    let update = json!({"action":"edit","amount":3025,"matching":{"days":2}});
    assert_eq!(write(&app, status(), update).await, StatusCode::NO_CONTENT);
    let paused = list(&app).await;
    assert_eq!(water(&paused)["amount"], 3025);
    assert_eq!(water(&paused)["matching"], json!({"days":2}));
    assert_eq!(water(&paused)["status"], "paused");
    assert_eq!(
        write(&app, edit(), json!({"days":0,"pattern":"  "})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(water(&list(&app).await)["matching"], json!({"days":0}));
    assert_eq!(write(&app, edit(), json!({})).await, StatusCode::NO_CONTENT);
    assert!(water(&list(&app).await).get("matching").is_none());
    assert_eq!(
        write(&app, status(), json!({"action":"archive"})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(write(&app, edit(), matching).await, StatusCode::NOT_FOUND);
    assert_eq!(
        write(&app, status(), json!({"action":"edit","amount":2500})).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(water(&list(&app).await)["amount"], 3025);
    assert!(water(&list(&app).await).get("matching").is_none());
}

async fn edit_details(app: &Router, db: &Store) {
    let original = json!({
        "name":"School","category":"Lessons","amount":8800,
        "start":"1999-03-15","frequency":"monthly"
    });
    let create = Request::post("/api/schedules");
    assert_eq!(write(app, create, original).await, StatusCode::NO_CONTENT);
    let rows = project(db, "1999-03-15", "1999-03-15").await;
    let id = rows[0].id.split_once(':').unwrap().0;
    let item = |action| Request::put(format!("/api/schedules/{id}:1999-03-15/{action}"));
    let edit = || Request::put(format!("/api/schedules/{id}"));
    assert_eq!(
        write(app, item("pay"), json!({"paidOn":"1999-03-14"})).await,
        StatusCode::NO_CONTENT
    );
    let mut change = json!({
        "action":"edit","name":"Class","amount":1100,"category":"Study",
        "start":"1999-01-31","frequency":"quarterly","matching":{"days":1}
    });
    assert_eq!(
        write(app, edit(), change.clone()).await,
        StatusCode::NO_CONTENT
    );
    let early = project(db, "1999-01-31", "1999-01-31").await;
    assert_eq!(early[0].name, "Class");
    assert_eq!(early[0].amount, 1100);
    assert_eq!(early[0].category, "Study");
    assert_eq!(early[0].frequency.as_deref(), Some("quarterly"));
    assert!(project(db, "1999-02-01", "1999-02-28").await.is_empty());
    assert_eq!(
        project(db, "1999-04-01", "1999-04-30").await[0].due,
        "1999-04-30"
    );
    assert_eq!(
        write(app, item("review"), json!({"reviewed":true})).await,
        StatusCode::NO_CONTENT
    );
    let paid = project(db, "1999-03-01", "1999-03-31").await;
    assert_eq!(paid[0].name, "School");
    assert_eq!(paid[0].amount, 8800);
    assert!(paid[0].reviewed);
    assert_eq!(
        write(app, edit(), json!({"action":"archive"})).await,
        StatusCode::NO_CONTENT
    );
    change["category"] = json!("Stale");
    assert_eq!(write(app, edit(), change).await, StatusCode::NOT_FOUND);
    let snapshot = crate::budget::tests::snapshot(app, "1999-03").await;
    assert!(snapshot["catalog"].get("Study").is_some());
    assert!(snapshot["catalog"].get("Stale").is_none());
}

async fn suggestions(app: &Router, ledger: &Ledger) {
    let today = date(&ledger.today());
    let previous = (today - Duration::days(8)).to_string();
    let latest = (today - Duration::days(1)).to_string();
    let next = (today + Duration::days(6)).to_string();
    assert_eq!(
        write(
            app,
            Request::post("/api/categories"),
            json!({"name":"Lessons","limit":5000})
        )
        .await,
        StatusCode::NO_CONTENT
    );
    for day in [&previous, &latest] {
        for (name, kind) in [("Piano", "expense"), ("Unpaid", "bill")] {
            assert_eq!(
                write(
                    app,
                    Request::post("/api/entries"),
                    json!({
                        "name":name,"date":day,"amount":2000,"category":"Lessons","kind":kind
                    })
                )
                .await,
                StatusCode::NO_CONTENT
            );
        }
    }
    assert_eq!(
        write(
            app,
            Request::post("/api/entries"),
            json!({
                "name":"Bus","date":previous,"amount":600,"category":"Lessons","kind":"expense"
            })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    ledger
        .db
        .run(vec![
            sql!("tests/schedules/candidates", [Text(previous), Text(latest)]),
            sql!("tests/schedules/transfer", []),
        ])
        .await
        .unwrap();
    let before = list(app).await;
    assert_eq!(
        before["suggestions"],
        json!([
            {"name":"Bank only","amount":900,"category":"","start":next,"frequency":"weekly"},
            {"name":"BUS","amount":600,"category":"Lessons","start":next,"frequency":"weekly"},
            {"name":"Piano","amount":2000,"category":"Lessons","start":next,"frequency":"weekly"}
        ])
    );
    assert!(project(&ledger.db, &next, &next).await.is_empty());
    assert_eq!(
        write(
            app,
            Request::post("/api/schedules"),
            before["suggestions"][2].clone()
        )
        .await,
        StatusCode::NO_CONTENT
    );
    let rows = project(&ledger.db, &next, &next).await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].name, "Piano");
    assert!(rows[0].paid_on.is_none());
    assert!(
        !list(app).await["suggestions"]
            .as_array()
            .unwrap()
            .iter()
            .any(|bill| bill["name"] == "Piano")
    );
    assert_eq!(
        write(
            app,
            Request::post("/api/schedules"),
            json!({
                "name":"Service","amount":1000,"category":"Lessons","start":next,
                "frequency":"weekly","matching":{"days":0,"amount":"range","min":800,
                "max":900,"name":"partial","pattern":"BANK"}
            })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        list(app).await["suggestions"],
        json!([before["suggestions"][1]])
    );
    let dismiss = || Request::put("/api/schedules/dismiss");
    let saved = list(app).await;
    for invalid in [
        json!({"name":"","amount":600}),
        json!({"name":"BUS","amount":0}),
    ] {
        assert_eq!(
            write(app, dismiss(), invalid).await,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    assert_eq!(list(app).await, saved);
    for label in [" Bus ", "BUS"] {
        assert_eq!(
            write(app, dismiss(), json!({"name":label,"amount":600})).await,
            StatusCode::NO_CONTENT
        );
        let after = list(app).await;
        assert_eq!(after["suggestions"], json!([]));
        assert_eq!(after["schedules"], saved["schedules"]);
    }
}
