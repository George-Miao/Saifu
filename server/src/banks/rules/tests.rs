use std::path::Path;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::request::Builder;
use axum::http::{Request, StatusCode};
use axum::response::Response;
use compio_simplefin::{Account, Feed, Transaction};
use jiff::tz::TimeZone;
use serde_json::{Value, json};
use tower::ServiceExt;

use crate::banks::sync::{Window, apply, received};
use crate::store::{Store, sql};
use crate::{Ledger, banks, budget};

const RULES: &str = "/api/banks/rules";
const MATCHES: &str = "/api/banks/rules/matches";
const MONTH: &str = "/api/month?month=2000-01";
const POSTED: i64 = 946_684_800; // 2000-01-01 UTC

async fn request(app: &Router, builder: Builder, data: Value) -> Response {
    let body = if data.is_null() {
        Body::empty()
    } else {
        Body::from(data.to_string())
    };
    let request = builder
        .header("Content-Type", "application/json")
        .body(body)
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}

async fn save(app: &Router, builder: Builder, data: Value) {
    let response = request(app, builder, data).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
}

async fn read(app: &Router, builder: Builder, data: Value) -> Value {
    let response = request(app, builder, data).await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = to_bytes(response.into_body(), 65536).await.unwrap();
    serde_json::from_slice(&body).unwrap()
}

async fn import(ledger: &Ledger, items: &[(&str, &str, i64)]) {
    let feed = Feed {
        warnings: vec![],
        errors: Default::default(),
        accounts: vec![Account {
            id: "rules-remote".into(),
            name: "Everyday".into(),
            institution: "Example".into(),
            type_hints: Vec::new(),
            balance: 50000,
            balance_at: POSTED,
            transactions: items
                .iter()
                .map(|&(id, name, amount)| Transaction {
                    id: id.into(),
                    name: name.into(),
                    amount,
                    posted: POSTED,
                    pending: false,
                })
                .collect(),
        }],
    };
    let now = POSTED + 3600;
    apply(
        ledger,
        "rules-bank",
        feed,
        Window::latest(0, 0, now),
        now,
        &banks::Vault::test(),
    )
    .await
    .unwrap();
}

fn entry<'a>(month: &'a Value, name: &str) -> &'a Value {
    month["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["name"] == name)
        .unwrap()
}

#[compio::test]
async fn sqlite_rule_contract() {
    rule_contract(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires PostgreSQL 19 in SAIFU_TEST_POSTGRES"]
async fn postgres_rule_contract() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    rule_contract(Store::test_postgres(&url).await.unwrap()).await;
}

async fn rule_contract(db: Store) {
    let ledger = Ledger {
        db,
        zone: TimeZone::UTC,
        options: Default::default(),
    };
    let (api, _) = banks::router(ledger.clone(), None).unwrap();
    let app = budget::router(ledger.clone()).merge(api);
    ledger
        .db
        .run(vec![
            sql!("tests/rules/connection", []),
            sql!("tests/rules/accounts", []),
        ])
        .await
        .unwrap();
    save(
        &app,
        Request::post("/api/categories"),
        json!({"name":"Dining", "limit":1200, "emoji":"🍽️"}),
    )
    .await;
    let listing = read(&app, Request::get(RULES), Value::Null).await;
    assert_eq!(listing["categories"], json!(["Dining"]));

    for (merchant, exact, category, nickname) in [
        ("café", false, "Coffee", "Cafe"),
        ("PORT CAFÉ", false, "Other", " "),
        (" Café Port ", false, "Dining", "Harbor"),
        ("Café Port 12", true, "Lunch", " Pier 12 "),
    ] {
        save(
            &app,
            Request::post(RULES),
            json!({"merchant":merchant, "exact":exact, "category":category,"nickname":nickname}),
        )
        .await;
    }
    for invalid in [
        json!({"merchant":"CAFÉ PORT", "exact":false, "category":"Duplicate"}),
        json!({"merchant":"Bakery", "exact":true, "category":"Dining", "emoji":"🍣"}),
        json!({"merchant":"  ", "exact":false, "category":"All"}),
        json!({"merchant":"Bakery", "exact":true, "category":"bad\nname"}),
        json!({"merchant":"Bake","exact":true,"category":"Dining","nickname":"bad\nname"}),
        json!({"merchant":"Bake","exact":true,"category":"Dining","nickname":"a".repeat(101)}),
    ] {
        let response = request(&app, Request::post(RULES), invalid).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }
    let listing = read(&app, Request::get(RULES), Value::Null).await;
    let rules = listing["rules"].as_array().unwrap();
    assert_eq!(
        rules
            .iter()
            .map(|r| r["category"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Lunch", "Dining", "Other", "Coffee"]
    );
    assert_eq!(rules[0]["nickname"], "Pier 12");
    assert!(rules[2].get("nickname").is_none());
    let exact = rules[0]["id"].as_str().unwrap();
    import(
        &ledger,
        &[
            ("one", "CAFÉ PORT 12", -111),
            ("two", "Port Café Port", -222),
            ("three", "Café East", -333),
            ("four", "Café Credit", 444),
        ],
    )
    .await;
    let month = read(&app, Request::get(MONTH), Value::Null).await;
    assert_eq!(month["categories"], json!([{"name":"Dining","limit":1200}]));
    assert_eq!(month["catalog"]["Dining"], "🍽️");
    assert_eq!(month["catalog"].get("Coffee"), Some(&Value::Null));
    assert!(month["catalog"].get("Duplicate").is_none());
    let lunch = entry(&month, "CAFÉ PORT 12");
    assert_eq!(lunch["category"], "Lunch");
    assert_eq!(lunch["bank"]["byRule"], true);
    assert_eq!(lunch["bank"]["nickname"], "Pier 12");
    assert_eq!(
        entry(&month, "Port Café Port")["bank"]["nickname"],
        "Harbor"
    );
    assert_eq!(entry(&month, "Café Credit")["bank"]["nickname"], "Cafe");
    assert_eq!(lunch["reviewed"], false);
    assert_eq!(entry(&month, "Port Café Port")["category"], "Dining");
    assert_eq!(entry(&month, "Café East")["category"], "Coffee");
    assert_eq!(entry(&month, "Café Credit")["category"], "");

    save(
        &app,
        Request::delete(format!("{RULES}/{exact}")),
        Value::Null,
    )
    .await;
    import(
        &ledger,
        &[
            ("one", "Café Port 12", -111),
            ("five", "CAFÉ PORT 12", -555),
        ],
    )
    .await;
    let month = read(&app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&month, "Café Port 12")["category"], "Lunch");
    assert_eq!(entry(&month, "Café Port 12")["bank"]["nickname"], "Harbor");
    assert_eq!(entry(&month, "CAFÉ PORT 12")["category"], "Dining");

    let rules = super::Rules::load(&ledger.db).await.unwrap();
    let tx = Transaction {
        id: "in-flight".into(),
        name: "Café Port 24".into(),
        amount: -675,
        posted: POSTED,
        pending: false,
    };
    let rule = rules.matching(&tx.name, tx.amount);
    let pending = received("rules-a", tx, "2000-01-01".into(), rule);
    save(
        &app,
        Request::put("/api/categories"),
        json!({
            "previous":"Dining","name":"Takeout","emoji":"🍱"
        }),
    )
    .await;
    ledger.db.query(pending).await.unwrap();
    let renamed = read(&app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&renamed, "CAFÉ PORT 12")["category"], "Takeout");
    assert_eq!(entry(&renamed, "Café Port 24")["category"], "Takeout");
    let updated = read(&app, Request::get(RULES), Value::Null).await;
    assert_eq!(updated["rules"][0]["category"], "Takeout");

    type_contract(&ledger, &app).await;
    history_contract(&ledger.db, &app).await;
    edit_contract(&ledger, &app).await;
    all_months(&ledger.db, &app).await;
    delete_category(&ledger, &app).await;
}

async fn edit_contract(ledger: &Ledger, app: &Router) {
    let rules = super::Rules::load(&ledger.db).await.unwrap();
    let matched = rules.matching("Aster", -1).unwrap();
    let path = format!("{RULES}/{}", matched.0);
    let edit = || Request::put(&path);
    // The old, more specific Aster rule must not compete with its own replacement.
    let proposed = read(
        app,
        Request::post(MATCHES),
        json!({"merchant":"Ast","exact":false,"kind":"expense","editing":matched.0}),
    )
    .await;
    let names: Vec<_> = proposed
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Aster Deli"));
    assert!(!names.contains(&"Aster News"));
    let before = read(app, Request::get(RULES), Value::Null).await;
    for (request_path, merchant) in [
        (edit(), "ASTER NEWS"),
        (Request::put(format!("{RULES}/missing")), "Bakery"),
    ] {
        let response = request(
            app,
            request_path,
            json!({"merchant":merchant,"exact":true,"kind":"expense","category":"Conflict"}),
        )
        .await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }
    assert_eq!(read(app, Request::get(RULES), Value::Null).await, before);

    save(
        app,
        edit(),
        json!({"merchant":" Aster Deli ","exact":true,"kind":"expense","category":"Lunches","nickname":" Deli "}),
    )
    .await;
    let month = read(app, Request::get(MONTH), Value::Null).await;
    assert!(month["catalog"].get("Lunches").is_some());
    assert_eq!(entry(&month, "Aster Deli")["category"], "Lunches");
    assert_eq!(entry(&month, "Aster Deli")["bank"]["nickname"], "Deli");
    assert_eq!(entry(&month, "Aster Market")["category"], "Books");

    let tx = Transaction {
        id: "in-flight-edit".into(),
        name: "Aster Kiosk".into(),
        amount: -375,
        posted: POSTED,
        pending: false,
    };
    let pending = received("rules-a", tx, "2000-01-01".into(), Some(matched));
    save(
        app,
        edit(),
        json!({"merchant":"Payroll","exact":false,"kind":"income"}),
    )
    .await;
    ledger.db.query(pending).await.unwrap();
    import(ledger, &[("pay", "Payroll deposit", 9876)]).await;
    let month = read(app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&month, "Payroll deposit")["kind"], "income");
    assert_eq!(entry(&month, "Aster Kiosk")["bank"]["byRule"], false);
    assert!(
        entry(&month, "Aster Deli")["bank"]
            .get("nickname")
            .is_none()
    );
    let listing = read(app, Request::get(RULES), Value::Null).await;
    assert!(
        listing["rules"]
            .as_array()
            .unwrap()
            .contains(&json!({"id":matched.0,"merchant":"Payroll","exact":false,"kind":"income"}))
    );
}

async fn type_contract(ledger: &Ledger, app: &Router) {
    import(
        ledger,
        &[
            ("salary", "ACME PAY", 11500),
            ("debit", "Acme debit", -1250),
            ("credit", "Acme credit", 1251),
            ("move-in", "Sweep in", 4300),
            ("move-out", "Sweep out", -4400),
        ],
    )
    .await;
    for rule in [
        json!({"merchant":"Acme","exact":false,"kind":"expense","category":"Work","nickname":"Supplies"}),
        json!({"merchant":"Acme","exact":false,"kind":"refund","category":"Work","nickname":"Return"}),
        json!({"merchant":"Acme Pay","exact":true,"kind":"income"}),
        json!({"merchant":"Acme credit","exact":true,"kind":"expense","category":"Work"}),
        json!({"merchant":"Sweep","exact":false,"kind":"transfer"}),
        json!({"merchant":"Repeat","exact":false,"kind":"duplicate"}),
    ] {
        save(app, Request::post(RULES), rule).await;
    }
    for invalid in [
        json!({"merchant":"ACME","exact":false,"kind":"income"}),
        json!({"merchant":"Sweep","exact":false,"kind":"expense","category":"Wrong"}),
        json!({"merchant":"Orchard","exact":true,"kind":"income","category":"Wrong"}),
        json!({"merchant":"Orchard","exact":true,"kind":"hold"}),
        json!({"merchant":"Orchard","exact":true}),
    ] {
        let response = request(app, Request::post(RULES), invalid).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    let listing = read(app, Request::get(RULES), Value::Null).await;
    let rules = listing["rules"].as_array().unwrap();
    for (kind, merchant, amounts) in [
        ("expense", "Acme", vec![-1250]),
        ("refund", "Acme", vec![1251]),
        ("income", "Acme Pay", vec![11500]),
        ("transfer", "Sweep", vec![-4400, 4300]),
    ] {
        let rule = rules
            .iter()
            .find(|r| r["merchant"] == merchant && r["kind"] == kind)
            .unwrap();
        let matches = read(
            app,
            Request::post(MATCHES),
            json!({"merchant":merchant,"exact":rule["exact"],"kind":kind,"editing":rule["id"]}),
        )
        .await;
        let mut signed: Vec<_> = matches
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["amount"].as_i64().unwrap())
            .collect();
        signed.sort_unstable();
        assert_eq!(signed, amounts);
    }

    import(
        ledger,
        &[
            ("new-salary", "Acme Pay", 8750),
            ("return", "ACME CREDIT", 730),
            ("new-move", "Sweep Card", -810),
            ("copy", "Repeat purchase", -920),
            ("copy-credit", "Repeat credit", 925),
            ("held", "Repeat reissue", -920),
        ],
    )
    .await;
    let month = read(app, Request::get(MONTH), Value::Null).await;
    assert!(month["catalog"].get("Wrong").is_none());
    assert!(month["catalog"].get("").is_none());
    for (name, kind, category) in [
        ("Acme debit", "expense", "Work"),
        ("Acme credit", "refund", "Work"),
        ("ACME CREDIT", "refund", "Work"),
        ("ACME PAY", "income", ""),
        ("Acme Pay", "income", ""),
        ("Sweep in", "transfer", ""),
        ("Sweep out", "transfer", ""),
        ("Sweep Card", "transfer", ""),
        ("Repeat purchase", "duplicate", ""),
        ("Repeat credit", "duplicate", ""),
    ] {
        let item = entry(&month, name);
        assert_eq!(item["kind"], kind, "{name}");
        assert_eq!(item["category"], category, "{name}");
        assert_eq!(item["bank"]["byRule"], true, "{name}");
    }
    assert_eq!(entry(&month, "Acme debit")["bank"]["nickname"], "Supplies");
    assert_eq!(entry(&month, "Acme credit")["bank"]["nickname"], "Return");
    let held = entry(&month, "Repeat reissue");
    assert_eq!(held["kind"], "hold");
    assert_eq!(held["bank"]["byRule"], false);

    let id = entry(&month, "Acme Pay")["id"].as_str().unwrap();
    save(
        app,
        Request::put(format!("/api/banks/items/{id}")),
        json!({"kind":"transfer","category":""}),
    )
    .await;
    import(ledger, &[("new-salary", "Acme Pay", 8850)]).await;
    let corrected = read(app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&corrected, "Acme Pay")["kind"], "transfer");
    assert_eq!(entry(&corrected, "Acme Pay")["bank"]["byRule"], false);
    import(ledger, &[("return", "ACME CREDIT", -730)]).await;
    let reversed = read(app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&reversed, "ACME CREDIT")["kind"], "hold");
    assert_eq!(entry(&reversed, "ACME CREDIT")["bank"]["byRule"], false);
}

async fn history_contract(db: &Store, app: &Router) {
    db.run(vec![
        sql!("tests/rules/more_accounts", []),
        sql!("tests/rules/transactions", []),
        sql!("tests/rules/bill", []),
    ])
    .await
    .unwrap();
    save(
        app,
        Request::post(RULES),
        json!({"merchant":"Aster News","exact":true,"category":"News"}),
    )
    .await;
    let draft = json!({"merchant":" AStER ","exact":false,"kind":"expense"});
    let proposed = read(app, Request::post(MATCHES), draft).await;
    let transactions = proposed.as_array().unwrap();
    assert_eq!(
        transactions
            .iter()
            .map(|x| x["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        [
            "Aster Market",
            "Aster Cafe",
            "Aster Deli",
            "Aster Books",
            "Aster Lunch",
            "Aster Move",
            "Aster Manual",
            "Aster Prior",
        ]
    );
    assert_eq!(
        transactions[0],
        json!({"name":"Aster Market", "date":"2000-01-03", "amount":-401, "reviewed":true})
    );

    let before = read(app, Request::get(MONTH), Value::Null).await;
    assert_eq!(entry(&before, "Aster Market")["category"], "");
    assert_eq!(entry(&before, "Aster Prior")["category"], "Other");
    assert_eq!(entry(&before, "Aster Manual")["bank"]["byRule"], false);

    // Save uses the latest matches, including new accounts and prior manual decisions.
    save(
        app,
        Request::put("/api/banks/items/h2"),
        json!({"kind":"expense", "category":""}),
    )
    .await;
    save(
        app,
        Request::put("/api/banks/items/h5/review"),
        json!({"reviewed":true}),
    )
    .await;
    save(
        app,
        Request::post(RULES),
        json!({"merchant":"Aster Books", "exact":true, "category":"New"}),
    )
    .await;
    db.run(vec![
        sql!("tests/rules/adjust_amount", []),
        sql!("tests/rules/transfer", [],),
        sql!("tests/rules/select_account", []),
    ])
    .await
    .unwrap();
    save(
        app,
        Request::post(RULES),
        json!({"merchant":"Aster","exact":false,"category":"Books"}),
    )
    .await;
    db.run(vec![
        sql!("tests/rules/unlink_transfer", []),
        sql!("tests/rules/unlink_bill", []),
    ])
    .await
    .unwrap();

    let listing = read(app, Request::get(RULES), Value::Null).await;
    let rule = listing["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["merchant"] == "Aster")
        .unwrap();
    let path = format!("{RULES}/{}", rule["id"].as_str().unwrap());
    let rename = || Request::put(format!("{path}/nickname"));
    save(app, rename(), json!({"nickname":" Market "})).await;
    let invalid = request(app, rename(), json!({"nickname":"bad\nname"})).await;
    assert_eq!(invalid.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let month = read(app, Request::get(MONTH), Value::Null).await;
    let market = entry(&month, "Aster Market");
    assert_eq!(market["category"], "Books");
    assert_eq!(market["reviewed"], true);
    assert_eq!(market["bank"]["nickname"], "Market");
    save(app, rename(), json!({"nickname":""})).await;
    let cleared = read(app, Request::get(MONTH), Value::Null).await;
    let original = entry(&cleared, "Aster Market");
    assert!(original["bank"].get("nickname").is_none());
    assert_eq!(original["category"], "Books");
    assert_eq!(entry(&month, "Aster Lunch")["reviewed"], true);
    assert_eq!(entry(&month, "Aster Deli")["amount"], 503);
    assert_eq!(entry(&month, "Aster Books")["category"], "New");
    assert_eq!(entry(&month, "Aster News")["category"], "News");
    assert!(
        entry(&month, "Aster News")["bank"]
            .get("nickname")
            .is_none()
    );
    for name in [
        "Aster Cafe",
        "Aster Deli",
        "Aster Lunch",
        "Aster Hidden",
        "Aster Prior",
        "Aster Manual",
    ] {
        let row = entry(&month, name);
        assert_eq!(row["category"], "Books", "{name}");
        assert_eq!(row["bank"]["byRule"], true, "{name}");
        assert_eq!(row["bank"]["nickname"], "Market", "{name}");
    }
    for name in ["Aster Bill", "Aster Move", "Aster Hold", "Aster Credit"] {
        assert_eq!(entry(&month, name)["category"], "", "{name}");
        assert_eq!(entry(&month, name)["bank"]["byRule"], false, "{name}");
    }
}

async fn delete_category(ledger: &Ledger, app: &Router) {
    let rule = json!({"merchant":"Bakery stop","exact":true,"kind":"expense","category":"Treats","nickname":"Bakery"});
    save(app, Request::post(RULES), rule).await;
    import(ledger, &[("first-stop", "Bakery stop", -900)]).await;
    save(
        app,
        Request::put("/api/categories"),
        json!({"name":"Cafes"}),
    )
    .await;
    for (name, replacement, id, amount) in [
        ("Treats", "Cafes", "second-stop", -950),
        ("Cafes", "", "third-stop", -990),
    ] {
        save(
            app,
            Request::delete("/api/categories"),
            json!({"name":name,"replacement":replacement}),
        )
        .await;
        let listing = read(app, Request::get(RULES), Value::Null).await;
        let choices = listing["categories"].as_array().unwrap();
        assert!(!choices.iter().any(|c| c == name || c == ""));
        let saved = listing["rules"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["merchant"] == "Bakery stop")
            .unwrap();
        assert_eq!(saved["category"].as_str().unwrap_or_default(), replacement);
        assert_eq!(saved["nickname"], "Bakery");

        import(ledger, &[(id, "Bakery stop", amount)]).await;
        let month = read(app, Request::get(MONTH), Value::Null).await;
        let purchases: Vec<_> = month["entries"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["name"] == "Bakery stop")
            .collect();
        assert_eq!(purchases.len(), if replacement.is_empty() { 3 } else { 2 });
        for purchase in purchases {
            assert_eq!(purchase["category"], replacement);
            assert_eq!(purchase["bank"]["byRule"], true);
        }
    }
}

async fn all_months(db: &Store, app: &Router) {
    db.query(sql!("tests/rules/history", [])).await.unwrap();
    let mut draft = json!({"merchant":"ÉTOILE","exact":false,"kind":"expense"});
    let rows = read(app, Request::post(MATCHES), draft.clone()).await;
    let rows = rows.as_array().unwrap();
    assert_eq!(rows.len(), 64);
    assert_eq!(rows.first().unwrap()["date"], "2000-01-01");
    assert_eq!(rows.last().unwrap()["date"], "1999-12-01");
    draft["category"] = json!("Bakery");
    save(app, Request::post(RULES), draft).await;

    let listing = read(app, Request::get(RULES), Value::Null).await;
    let id = listing["rules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|rule| rule["merchant"] == "ÉTOILE")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    for category in ["Bakery", "Pastries"] {
        if category == "Pastries" {
            save(
                app,
                Request::put(format!("{RULES}/{id}")),
                json!({"merchant":"étoile","exact":false,"kind":"expense","category":category}),
            )
            .await;
        }
        for period in ["1999-12", "2000-01"] {
            let month = read(
                app,
                Request::get(format!("/api/month?month={period}")),
                Value::Null,
            )
            .await;
            let affected = month["entries"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|item| item["category"] == category)
                .count();
            assert_eq!(affected, 32, "{category} in {period}");
        }
    }
}
