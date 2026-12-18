use serde_json::json;

use super::*;

#[test]
fn decimal_cents_preserve_sign_precision_and_both_integer_limits() {
    for (amount, expected) in [
        ("0", 0),
        ("-0.01", -1),
        ("-0.10", -10),
        ("-33293.43", -3_329_343),
        ("100.5", 10_050),
        ("2.29000", 229),
        ("90071992547409.93", 9_007_199_254_740_993),
        ("92233720368547758.07", i64::MAX),
        ("-92233720368547758.08", i64::MIN),
    ] {
        assert_eq!(cents(amount), Some(expected));
    }
    for amount in [
        "",
        "1.",
        "-0.005",
        "7.2.0",
        "1e5",
        "1,000",
        "12. 5",
        "92233720368547758.08",
        "-92233720368547758.09",
        "9223372036854775807",
    ] {
        assert_eq!(cents(amount), None);
    }
}

#[test]
fn pending_and_posted_rows_observe_the_half_open_window() {
    let body = br#"{
        "errlist": [],
        "connections": [{"conn_id": "c", "name": "Test Bank"}],
        "accounts": [{
            "id": "a", "conn_id": "c", "name": "Checking", "currency": "USD",
            "balance": "-0.09", "balance-date": 215,
            "transactions": [
                {"id": "1", "description": "Before", "posted": 99, "amount": "2"},
                {"id": "2", "description": "Purchase", "posted": 100, "amount": "-4.29"},
                {"id": "3", "description": "Hold", "posted": 0, "pending": true,
                 "transacted_at": 199, "amount": "-0.01"},
                {"id": "4", "description": "Undated", "posted": 0, "pending": true,
                 "amount": "-5"},
                {"id": "5", "description": "Later", "posted": 200, "amount": "1"},
                {"id": "6", "description": "Old hold", "posted": 0, "pending": true,
                 "transacted_at": 98, "amount": "-2"}
            ]
        }]
    }"#;
    let feed = Feed::parse(body, 100..200).unwrap();
    assert!(feed.warnings.is_empty());
    let account = &feed.accounts[0];
    assert_eq!(account.institution, "Test Bank");
    assert_eq!((account.balance, account.balance_at), (-9, 215));
    let rows = account
        .transactions
        .iter()
        .map(|row| (row.name.as_str(), row.amount, row.posted, row.pending))
        .collect::<Vec<_>>();
    assert_eq!(
        rows,
        [
            ("Purchase", -429, 100, false),
            ("Hold", -1, 0, true),
            ("Undated", -500, 0, true),
        ]
    );
}

#[test]
fn account_metadata_is_optional_and_only_type_labels_leave_the_feed() {
    let body = br#"{
        "errlist": [],
        "connections": [{"conn_id": "c", "name": "Bank"}],
        "accounts": [
            {"id":"a","conn_id":"c","name":"One","currency":"USD","balance":"0","balance-date":10,
             "type":"depository","extra":{"account_subtype":"checking","notes":"private","type":{}}},
            {"id":"b","conn_id":"c","name":"Two","currency":"USD","balance":"0","balance-date":10,
             "extra":{"accountType":"credit_card"}},
            {"id":"c","conn_id":"c","name":"Three","currency":"USD","balance":"0","balance-date":10,
             "subtype":"brokerage","extra":null},
            {"id":"d","conn_id":"c","name":"Four","currency":"USD","balance":"0","balance-date":10,
             "type":42,"extra":["private"]}
        ]
    }"#;
    let feed = Feed::parse(body, 0..20).unwrap();
    assert!(feed.warnings.is_empty());
    assert_eq!(feed.accounts[0].type_hints, ["depository", "checking"]);
    assert_eq!(feed.accounts[1].type_hints, ["credit_card"]);
    assert_eq!(feed.accounts[2].type_hints, ["brokerage"]);
    assert!(feed.accounts[3].type_hints.is_empty());
}

#[test]
fn scoped_ids_distinguish_connections_and_ignore_display_name_changes() {
    let account = |connection: &str, id: &str| {
        json!({
            "conn_id": connection, "id": id, "name": "Savings", "currency": "USD",
            "balance": "25", "balance-date": 100,
            "transactions": [{"id": "x", "description": "Deposit", "posted": 80, "amount": "25"}]
        })
    };
    let mut data = json!({
        "errlist": [],
        "connections": [{"conn_id": "a:b", "name": "First"}, {"conn_id": "a", "name": "Second"}],
        "accounts": [account("a:b", "c"), account("a", "b:c"), account("a", "c")]
    });
    let first = Feed::parse(&serde_json::to_vec(&data).unwrap(), 0..100).unwrap();
    let accounts = &first.accounts;
    assert_ne!(accounts[0].id, accounts[1].id);
    assert_ne!(accounts[0].id, accounts[2].id);
    assert_ne!(
        accounts[1].transactions[0].id,
        accounts[2].transactions[0].id
    );
    data["connections"][0]["name"] = json!("Renamed");
    data["accounts"][0]["name"] = json!("Vacation");
    let later = Feed::parse(&serde_json::to_vec(&data).unwrap(), 0..100).unwrap();
    assert_eq!(accounts[0].id, later.accounts[0].id);
    assert_eq!(accounts[0].transactions, later.accounts[0].transactions);
}

#[test]
fn partial_failures_keep_usable_data_without_echoing_provider_text() {
    let body = br#"{
        "errlist": [
            {"code": "con.auth", "msg": "private", "conn_id": "private"},
            {"code": "act.missingdata", "msg": "private"},
            {"code": "act.private", "msg": "<script>private</script>"}
        ],
        "connections": [{"conn_id": "c", "name": "Test Bank"}],
        "accounts": [
            {"id": "cad", "conn_id": "c", "name": "CAD", "currency": "CAD",
             "balance": "300", "balance-date": 23},
            {"id": "usd", "conn_id": "c", "name": "Checking", "currency": "USD",
             "balance": "200", "balance-date": 23, "transactions": [
                 {"id": "1", "description": "Valid", "posted": 12, "amount": "1.03"},
                 {"id": "2", "description": "Invalid", "posted": 13, "amount": "1.005"}
             ]}
        ]
    }"#;
    let feed = Feed::parse(body, 10..20).unwrap();
    assert_eq!(feed.accounts.len(), 1);
    let account = &feed.accounts[0];
    assert_eq!(account.name, "Checking");
    assert_eq!(account.transactions.len(), 1);
    assert_eq!(account.transactions[0].amount, 103);
    let warnings = feed.warnings.join(" ");
    assert!(!warnings.contains("private"));
    assert!(warnings.contains("Reconnect"));
    assert!(warnings.contains("missing transactions"));
    assert!(warnings.contains("account"));
    assert!(warnings.contains("Only USD"));
    assert!(warnings.contains("cents"));
}

#[test]
fn a_possible_future_cap_is_not_a_future_date() {
    let feed = Feed::parse(
        br#"{
            "errlist": [{
                "code": "gen.api",
                "msg": "Requested date range exceeds recommended range of 45 days. In the future, this may be capped. private"
            }],
            "accounts": [], "connections": []
        }"#,
        0..90 * 86_400,
    )
    .unwrap();
    let warning = &feed.warnings[0];
    assert!(warning.contains("shorter date range"));
    assert!(!warning.contains("clock"));
    assert!(!warning.contains("private"));
}

#[test]
fn future_dates_have_an_actionable_warning_without_leaking_the_provider_message() {
    let body = br#"{
        "errlist": [{"code":"gen.api","msg":"Requested date range exceeds allowed range of 7 days in the future. private","conn_id":"hidden"}],
        "errors": ["hidden"],
        "accounts": [], "connections": []
    }"#;
    let feed = Feed::parse(body, 0..100).unwrap();
    assert!(feed.warnings[0].contains("gen.api"));
    assert!(feed.warnings[0].contains("server clock"));
    assert!(!format!("{feed:?}").contains("private"));
    let detail = serde_json::to_value(&feed.errors).unwrap();
    assert_eq!(detail["errlist"][0]["code"], "gen.api");
    assert!(
        detail["errlist"][0]["msg"]
            .as_str()
            .unwrap()
            .contains("private")
    );
    assert!(!detail.to_string().contains("hidden"));
}

#[test]
fn incomplete_responses_are_not_mistaken_for_an_empty_feed() {
    assert!(Feed::parse(br#"{"errlist":[],"connections":[]}"#, 0..10).is_err());
    assert!(Feed::parse(br#"{"accounts":[],"connections":[],"errlist":["#, 0..10).is_err());
}
