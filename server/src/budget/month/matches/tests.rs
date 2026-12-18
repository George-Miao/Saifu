use std::path::Path;

use axum::Router;
use axum::body::to_bytes;
use axum::http::Request;
use jiff::tz::TimeZone;
use serde_json::{Value, json};

use crate::budget::tests::{request, save, snapshot};
use crate::store::{Store, sql};
use crate::{Ledger, banks, budget};

#[compio::test]
async fn sqlite_matching() {
    contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_matching() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    contract(Store::test_postgres(&url).await.unwrap()).await;
}

fn entry<'a>(month: &'a Value, id: &str) -> &'a Value {
    month["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == id)
        .unwrap()
}

async fn contract(db: Store) {
    db.run(vec![
        sql!("tests/matches/connection", []),
        sql!("tests/matches/accounts", []),
        sql!("tests/matches/transactions", []),
    ])
    .await
    .unwrap();
    let ledger = Ledger {
        db,
        zone: TimeZone::UTC,
        options: Default::default(),
    };
    let app = budget::router(ledger.clone()).merge(banks::router(ledger.clone(), None).unwrap().0);
    transfers(&app).await;
    bills(&app).await;
    ledger
        .db
        .query(sql!("tests/matches/recurring", []))
        .await
        .unwrap();
    names_and_links(&app, &ledger.db).await;
    optional_criteria(&app, ledger).await;
    ranges(&app).await;
    overlapping_occurrences(&app).await;
}

async fn history(app: &Router, month: &str) -> Value {
    let response = request(
        app,
        Request::get(format!("/api/categories/history?month={month}")),
        Value::Null,
    )
    .await;
    serde_json::from_slice(&to_bytes(response.into_body(), 8192).await.unwrap()).unwrap()
}

async fn transfers(app: &Router) {
    let december = snapshot(app, "2021-12").await;
    let january = snapshot(app, "2022-01").await;
    let outgoing = entry(&december, "out");
    let incoming = entry(&january, "in");
    assert_eq!(outgoing["kind"], "transfer");
    assert_eq!(outgoing["bank"]["matched"]["account"], "Card");
    assert_eq!(incoming["kind"], "transfer");
    assert_eq!(incoming["bank"]["matched"]["id"], "out");
    assert_eq!(incoming["reviewed"], false);
    save(
        app,
        Request::put("/api/banks/items/in/review"),
        json!({"reviewed":true}),
    )
    .await;
    assert_eq!(
        entry(&snapshot(app, "2022-01").await, "in")["reviewed"],
        true
    );
    for id in ["food", "self", "far"] {
        assert_eq!(entry(&january, id)["kind"], "expense");
        assert!(entry(&january, id)["bank"]["matched"].is_null());
    }
    assert!(
        request(
            app,
            Request::put("/api/banks/items/deposit/review"),
            json!({"reviewed":true})
        )
        .await
        .status()
        .is_client_error()
    );
    save(
        app,
        Request::delete("/api/banks/items/out/match"),
        Value::Null,
    )
    .await;
    let separated = snapshot(app, "2021-12").await;
    assert_eq!(entry(&separated, "out")["kind"], "expense");
    assert_eq!(entry(&separated, "out")["bank"]["ignored"], true);
    let unpaired = snapshot(app, "2022-01").await;
    assert_eq!(entry(&unpaired, "in")["kind"], "credit");
    assert_eq!(entry(&unpaired, "in")["reviewed"], false);
    save(
        app,
        Request::put("/api/banks/items/out/match"),
        json!({"action":"automatic"}),
    )
    .await;
    assert_eq!(
        entry(&snapshot(app, "2021-12").await, "out")["kind"],
        "transfer"
    );
    let february = snapshot(app, "2022-02").await;
    assert_eq!(
        entry(&january, "ambiguous")["bank"]["candidates"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(entry(&february, "one")["kind"], "credit");
    assert_eq!(
        entry(&february, "two")["bank"]["candidates"][0]["id"],
        "ambiguous"
    );
    let link = "/api/banks/items/two/match";
    assert!(
        request(
            app,
            Request::put(link),
            json!({"action":"link","other":"food"})
        )
        .await
        .status()
        .is_client_error()
    );
    save(
        app,
        Request::put(link),
        json!({"action":"link","other":"ambiguous"}),
    )
    .await;
    let chosen = snapshot(app, "2022-02").await;
    assert_eq!(entry(&chosen, "two")["kind"], "transfer");
    assert_eq!(entry(&chosen, "one")["kind"], "credit");
    assert!(entry(&chosen, "one")["bank"]["candidates"].is_null());
    save(app, Request::delete(link), Value::Null).await;
    let undone = snapshot(app, "2022-02").await;
    assert_eq!(entry(&undone, "two")["kind"], "credit");
    assert_eq!(entry(&undone, "one")["kind"], "transfer");
}

async fn bills(app: &Router) {
    save(app,Request::post("/api/schedules"),json!({"name":"Mill house","amount":98000,"category":"Rent","frequency":"monthly","start":"2022-01-31"})).await;
    let jan = snapshot(app, "2022-01").await;
    let feb = snapshot(app, "2022-02").await;
    let paid = entry(&jan, "rent");
    assert_eq!(paid, entry(&feb, "rent"));
    assert_eq!(paid["date"], "2022-02-02");
    assert_eq!(paid["dueDate"], "2022-01-31");
    assert_eq!(paid["category"], "Rent");
    // The year view applies the same cross-month settlement and transfer decisions.
    let history = history(app, "2022-02").await;
    assert_eq!(history["2022-01"]["Rent"], 98000);
    assert!(history["2022-02"].get("Rent").is_none());
    assert!(history.get("2021-12").is_none());
    assert!(
        !jan["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["kind"] == "bill")
    );
    let next = feb["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["kind"] == "bill")
        .unwrap();
    assert_eq!(next["date"], "2022-02-28");
    save(
        app,
        Request::delete("/api/banks/items/rent/match"),
        Value::Null,
    )
    .await;
    let open = snapshot(app, "2022-01").await;
    let occurrence = paid["bank"]["matched"]["id"].as_str().unwrap();
    assert_eq!(entry(&open, occurrence)["kind"], "bill");
    save(
        app,
        Request::put(format!("/api/schedules/{occurrence}/pay")),
        json!({"paidOn":"2022-02-01"}),
    )
    .await;
    save(
        app,
        Request::put("/api/banks/items/rent/match"),
        json!({"action":"automatic"}),
    )
    .await;
    let feb = snapshot(app, "2022-02").await;
    assert_eq!(entry(&feb, "rent")["kind"], "hold");
    assert_eq!(entry(&feb, occurrence)["kind"], "expense");

    for date in ["2022-02-02", "2022-02-04"] {
        save(app,Request::post("/api/entries"),json!({"kind":"bill","name":"Fiber","amount":6100,"category":"Internet","date":date,"createCategory":true})).await;
    }
    let feb = snapshot(app, "2022-02").await;
    let candidates = entry(&feb, "internet")["bank"]["candidates"]
        .as_array()
        .unwrap();
    assert_eq!(candidates.len(), 2);
    let first = candidates[0]["id"].as_str().unwrap();
    let second = candidates[1]["id"].as_str().unwrap();
    assert_eq!(entry(&feb, first)["possiblePayment"], true);
    save(
        app,
        Request::put("/api/banks/items/internet/match"),
        json!({"action":"link","other":first}),
    )
    .await;
    let matched = snapshot(app, "2022-02").await;
    assert_eq!(
        entry(&matched, "internet")["dueDate"],
        candidates[0]["date"]
    );
    assert_eq!(entry(&matched, second)["kind"], "bill");
    assert!(
        request(
            app,
            Request::put(format!("/api/entries/{first}/skip")),
            json!({})
        )
        .await
        .status()
        .is_client_error()
    );
    save(
        app,
        Request::put(format!("/api/entries/{second}/skip")),
        json!({}),
    )
    .await;
    assert!(
        request(
            app,
            Request::put(format!("/api/entries/{second}/pay")),
            json!({"paidOn":"2022-02-04"})
        )
        .await
        .status()
        .is_client_error()
    );
    let after = snapshot(app, "2022-02").await;
    assert!(
        !after["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["id"] == second)
    );
}

async fn preview(app: &Router, draft: Value) -> Value {
    let response = request(app, Request::post("/api/schedules/matches"), draft).await;
    assert!(response.status().is_success());
    serde_json::from_slice(&to_bytes(response.into_body(), 8192).await.unwrap()).unwrap()
}

async fn names_and_links(app: &Router, db: &Store) {
    save(
        app,
        Request::post("/api/schedules"),
        json!({
            "name":"Fiber 27","amount":7000,"category":"Phone","start":"2011-04-01",
            "frequency":"yearly","matching":{"days":0,"name":"exact","amount":"exact"}
        }),
    )
    .await;
    let april = snapshot(app, "2011-04").await;
    let occurrence = entry(&april, "same")["bank"]["matched"]["id"]
        .as_str()
        .unwrap();
    let (id, _) = occurrence.split_once(':').unwrap();
    let edit = || Request::put(format!("/api/schedules/{id}/matching"));
    for id in ["extra", "late-fiber", "higher"] {
        assert!(entry(&april, id)["bank"]["matched"].is_null());
    }
    assert!(entry(&snapshot(app, "2011-03").await, "early")["bank"]["matched"].is_null());

    let draft = json!({
        "editing":id,"name":"Fiber 27","amount":7000,"start":"2011-04-01",
        "frequency":"yearly","matching":{"days":0,"name":"partial"}
    });
    // Both charges are candidates, but neither is included until a choice is made.
    assert_eq!(preview(app, draft.clone()).await, json!([]));
    assert_eq!(snapshot(app, "2011-04").await, april);

    save(app, edit(), json!({"days":0,"name":"partial"})).await;
    let ambiguous = snapshot(app, "2011-04").await;
    for id in ["same", "extra"] {
        let bank = &entry(&ambiguous, id)["bank"];
        assert!(bank["matched"].is_null());
        assert_eq!(bank["candidates"][0]["id"], occurrence);
    }
    assert_eq!(entry(&ambiguous, occurrence)["possiblePayment"], true);
    save(
        app,
        Request::put("/api/banks/items/extra/match"),
        json!({"action":"link","other":occurrence}),
    )
    .await;

    let mut with_choice = draft;
    with_choice["name"] = json!("Different merchant");
    with_choice["amount"] = json!(9999);
    let confirmed = preview(app, with_choice).await;
    assert_eq!(confirmed[0]["name"], "Fiber 27 monthly");
    assert_eq!(confirmed[0]["amount"], -7000);

    // A later rule edit does not revoke a choice. A corrected charge can make
    // that choice ineligible, but cannot move it to the other debit.
    save(
        app,
        Request::put(format!("/api/schedules/{id}")),
        json!({"action":"edit","amount":7100,"matching":{}}),
    )
    .await;
    let linked = snapshot(app, "2011-04").await;
    assert_eq!(entry(&linked, "extra")["bank"]["matched"]["id"], occurrence);
    assert_eq!(entry(&linked, "extra")["amount"], 7000);
    assert!(entry(&linked, "higher")["bank"]["matched"].is_null());
    let next = snapshot(app, "2012-04").await;
    assert_eq!(entry(&next, &format!("{id}:2012-04-01"))["amount"], 7100);
    assert!(entry(&linked, "same")["bank"]["matched"].is_null());
    db.query(sql!("tests/matches/correct", [])).await.unwrap();
    let corrected = snapshot(app, "2011-04").await;
    assert_eq!(entry(&corrected, occurrence)["kind"], "bill");
    assert!(entry(&corrected, "same")["bank"]["matched"].is_null());
    assert!(entry(&corrected, "extra")["bank"]["matched"].is_null());

    // Marking a date-only bill paid must not hide all charges on that day.
    save(
        app,
        Request::post("/api/schedules"),
        json!({
            "name":"Membership","amount":1200,"category":"Fees","start":"2011-04-01",
            "frequency":"yearly","matching":{"days":0,"amount":"any","name":"any"}
        }),
    )
    .await;
    let open = snapshot(app, "2011-04").await;
    let membership = entry(&open, "same")["bank"]["candidates"][0]["id"]
        .as_str()
        .unwrap();
    save(
        app,
        Request::put(format!("/api/schedules/{membership}/pay")),
        json!({"paidOn":"2011-04-01"}),
    )
    .await;
    let paid = snapshot(app, "2011-04").await;
    for id in ["same", "higher"] {
        assert_eq!(entry(&paid, id)["kind"], "expense");
    }
}

async fn optional_criteria(app: &Router, mut ledger: Ledger) {
    save(
        app,
        Request::post("/api/schedules"),
        json!({
            "name":"Summer fee","amount":9000,"category":"Summer","start":"2015-07-04",
            "frequency":"yearly","matching":{"amount":"any","name":"any"}
        }),
    )
    .await;
    let july = snapshot(app, "2015-07").await;
    let paid = entry(&july, "one-off");
    assert_eq!(paid["amount"], 12345);
    assert_eq!(paid["dueDate"], "2015-07-04");
    let occurrence = paid["bank"]["matched"]["id"].as_str().unwrap();
    let (id, _) = occurrence.split_once(':').unwrap();
    ledger.options.auto_match = false;
    let manual = budget::router(ledger.clone());
    let offered = snapshot(&manual, "2015-07").await;
    let draft = json!({
        "editing":id,"name":"Summer fee","amount":9000,"start":"2015-07-04",
        "frequency":"yearly","matching":{"amount":"any","name":"any"}
    });
    assert_eq!(preview(&manual, draft.clone()).await, json!([]));
    assert_eq!(
        entry(&offered, "one-off")["bank"]["candidates"][0]["id"],
        occurrence
    );
    assert_eq!(entry(&offered, occurrence)["amount"], 9000);

    ledger.options.auto_match = true;
    ledger.options.match_days = 2;
    let narrow = budget::router(ledger);
    let outside = snapshot(&narrow, "2015-07").await;
    assert_eq!(entry(&outside, occurrence)["kind"], "bill");
    assert!(entry(&outside, "one-off")["bank"]["matched"].is_null());
    save(
        app,
        Request::put(format!("/api/schedules/{id}/matching")),
        json!({
            "days":3,"name":"any","amount":"range","min":12345,"max":12345
        }),
    )
    .await;
    assert_eq!(
        entry(&snapshot(&narrow, "2015-07").await, "one-off")["dueDate"],
        "2015-07-04"
    );
    save(
        app,
        Request::put(format!("/api/schedules/{occurrence}/pay")),
        json!({"paidOn":"2015-07-15"}),
    )
    .await;
    let manual = snapshot(app, "2015-07").await;
    assert_eq!(entry(&manual, occurrence)["kind"], "expense");
    assert_eq!(entry(&manual, "one-off")["kind"], "hold");
    let recorded = preview(app, draft).await;
    assert_eq!(
        recorded,
        json!([{
            "name":"Summer fee","amount":-9000,"date":"2015-07-15","account":null,"reviewed":false
        }])
    );
}

async fn ranges(app: &Router) {
    for (merchant, nickname) in [
        ("South Power", "North Power"),
        ("NORTH-POWER 154", "Utility"),
    ] {
        save(
            app,
            Request::post("/api/banks/rules"),
            json!({
                "merchant":merchant,"exact":true,"category":"Labels","nickname":nickname
            }),
        )
        .await;
    }
    let mut draft = json!({
        "name":"Electricity","amount":10000,"start":"2017-01-01",
        "frequency":"yearly","matching":{"days":31,"name":"partial","pattern":"  north power ",
            "amount":"range","min":9801,"max":10599}
    });
    let expected = json!([
        {"name":"North Power *227","amount":-10599,"date":"2018-02-01","account":"Checking","reviewed":false},
        {"name":"NORTH-POWER 154","amount":-9801,"date":"2016-12-01","account":"Checking","reviewed":false}
    ]);
    assert_eq!(preview(app, draft.clone()).await, expected);
    assert!(entry(&snapshot(app, "2016-12").await, "power-early")["dueDate"].is_null());
    let mut bill = draft.clone();
    bill["category"] = json!("Power");
    save(app, Request::post("/api/schedules"), bill).await;
    let december = snapshot(app, "2016-12").await;
    let january = snapshot(app, "2017-01").await;
    let early = entry(&december, "power-early");
    assert_eq!(early, entry(&january, "power-early"));
    assert_eq!(early["bank"]["nickname"], "Utility");
    assert_eq!(early["dueDate"], "2017-01-01");
    let occurrence = early["bank"]["matched"]["id"].as_str().unwrap();
    draft["editing"] = json!(occurrence.split_once(':').unwrap().0);
    assert_eq!(preview(app, draft.clone()).await, expected);
    draft["matching"]["days"] = json!(30);
    assert_eq!(preview(app, draft).await, json!([]));
    assert_eq!(early["amount"], 9801);
    assert_eq!(early["category"], "Power");
    assert_eq!(entry(&january, "other")["bank"]["nickname"], "North Power");
    for id in ["other", "power-low", "power-high"] {
        let bank = &entry(&january, id)["bank"];
        assert!(bank["matched"].is_null() && bank["candidates"].is_null());
    }
    let due = snapshot(app, "2018-01").await;
    let february = snapshot(app, "2018-02").await;
    let late = entry(&february, "power-late");
    assert_eq!(late, entry(&due, "power-late"));
    assert_eq!(late["amount"], 10599);
    assert_eq!(late["dueDate"], "2018-01-01");
    let history = history(app, "2018-01").await;
    assert_eq!(history["2017-01"]["Power"], 9801);
    assert_eq!(history["2018-01"]["Power"], 10599);
    assert!(history["2016-12"]["Power"].is_null());
    assert!(history["2018-02"]["Power"].is_null());
    for (month, id) in [("2018-11", "before"), ("2019-02", "after")] {
        let outside = snapshot(app, month).await;
        let bank = &entry(&outside, id)["bank"];
        assert!(bank["matched"].is_null() && bank["candidates"].is_null());
    }
    // Extending a schedule's date range must not extend the transfer window.
    assert_eq!(
        entry(&snapshot(app, "2022-01").await, "far")["kind"],
        "expense"
    );
}

async fn overlapping_occurrences(app: &Router) {
    save(
        app,
        Request::post("/api/schedules"),
        json!({
            "name":"Metro","amount":1000,"category":"Transport","start":"2020-01-01",
            "frequency":"monthly","matching":{"days":31,"name":"partial","amount":"any"}
        }),
    )
    .await;
    let january = snapshot(app, "2020-01").await;
    let candidates = entry(&january, "metro")["bank"]["candidates"]
        .as_array()
        .unwrap();
    assert_eq!(candidates.len(), 2);
    let february = candidates
        .iter()
        .find(|c| c["date"] == "2020-02-01")
        .unwrap();
    let occurrence = february["id"].as_str().unwrap();
    assert_eq!(
        entry(&snapshot(app, "2020-02").await, occurrence)["possiblePayment"],
        true
    );
    save(
        app,
        Request::put("/api/banks/items/metro/match"),
        json!({"action":"link","other":occurrence}),
    )
    .await;
    let january = snapshot(app, "2020-01").await;
    let february = snapshot(app, "2020-02").await;
    let paid = entry(&january, "metro");
    assert_eq!(paid, entry(&february, "metro"));
    assert_eq!(paid["dueDate"], "2020-02-01");
    assert_eq!(paid["amount"], 803);
    let history = history(app, "2020-01").await;
    assert_eq!(history["2020-02"]["Transport"], 803);
    assert!(history["2020-01"]["Transport"].is_null());

    // Removing the rule must not orphan the confirmed cross-month payment.
    let (id, _) = occurrence.split_once(':').unwrap();
    save(
        app,
        Request::put(format!("/api/schedules/{id}")),
        json!({"action":"edit","name":"Updated ticket","start":"2021-03-02",
            "amount":700,"frequency":"yearly","category":"Transport","matching":{}}),
    )
    .await;
    let renamed = snapshot(app, "2020-02").await;
    assert_eq!(
        entry(&renamed, "metro")["bank"]["matched"]["id"],
        occurrence
    );
    save(
        app,
        Request::delete(format!("/api/schedules/{id}")),
        Value::Null,
    )
    .await;
    let deleted = snapshot(app, "2020-02").await;
    let payment = entry(&deleted, "metro");
    assert_eq!(payment["dueDate"], "2020-02-01");
    assert_eq!(payment["bank"]["matched"]["id"], occurrence);
    assert_eq!(payment["category"], "Transport");
    assert!(payment["frequency"].is_null());
    save(
        app,
        Request::delete("/api/banks/items/metro/match"),
        Value::Null,
    )
    .await;
    assert!(
        snapshot(app, "2020-02").await["entries"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let unlinked = snapshot(app, "2020-01").await;
    assert_eq!(entry(&unlinked, "metro")["amount"], 803);
    assert!(entry(&unlinked, "metro")["dueDate"].is_null());
}
