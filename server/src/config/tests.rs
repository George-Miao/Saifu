use super::*;
use crate::store::sql;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::path::Path;

fn parse(values: &[(&str, &str)]) -> Result<Config, String> {
    let vars = values
        .iter()
        .map(|(name, value)| (format!("SAIFU_{name}"), value.to_string()))
        .collect();
    Config::parse(Env(vars))
}

#[test]
fn invalid_settings_never_fall_back_or_echo_secrets() {
    for values in [
        vec![("LOCAL", "1"), ("ORIGIN", "https://public.example")],
        vec![("LOCAL", "1"), ("BIND", "0.0.0.0:8080")],
        vec![("LOCAL", "1"), ("SIMPLEFIN_TOKEN", "private-value")],
        vec![("LOCAL", "1"), ("MCP_PASSWORD", "private-value")],
        vec![("LOCAL", "1"), ("MCP_PASSWORD", "")],
        vec![("LOCAL", "1"), ("MCP_PASSWORD", "                  ")],
        vec![("LOCAL", "1"), ("MCP_PASSWORD", "private-value\nextra")],
        vec![("LOCAL", "1"), ("SIMPLEFIN_DAILY_LIMIT", "25")],
        vec![("LOCAL", "1"), ("MATCH_DAYS", "-1")],
        vec![("LOCAL", "1"), ("THEME", "invalid")],
        vec![("LOCAL", "1"), ("HIDE_NUMBERS", "private-value")],
        vec![
            ("LOCAL", "1"),
            ("CATEGORIES", r#"[{"name":"Food","emoji":"private-value"}]"#),
        ],
        vec![
            ("LOCAL", "1"),
            ("POSTGRES_URL", "private-value"),
            ("DB", "local.sqlite"),
        ],
        vec![("LOCAL", "1"), ("BACKFILL", "2026-02-30")],
        vec![
            ("LOCAL", "1"),
            ("RULES", r#"[{"merchant":"private-value"}]"#),
        ],
        vec![
            ("LOCAL", "1"),
            ("BUDGETS", r#"[{"name":"Test","limit":-1}]"#),
        ],
        vec![
            ("LOCAL", "1"),
            (
                "SCHEDULES",
                r#"[{"name":"Test","category":"Home","amount":1,"frequency":"weekly","start":"2024-02-30"}]"#,
            ),
        ],
        vec![("OIDC_ISSUER", "https://public.example")],
    ] {
        let Err(reason) = parse(&values) else {
            panic!("Invalid deployment accepted")
        };
        assert!(reason.contains("SAIFU_") || reason.contains("loopback"));
        assert!(!reason.contains("private-value"));
    }
}

#[test]
fn provider_tokens_require_a_key_and_distinct_slots() {
    let token = STANDARD.encode("https://bridge.simplefin.org/simplefin/claim/example");
    let work = STANDARD.encode("https://bridge.simplefin.org/simplefin/claim/work");
    let key = STANDARD.encode([1; 32]);
    assert!(parse(&[("LOCAL", "1"), ("SIMPLEFIN_TOKEN", &token)]).is_err());
    assert!(
        parse(&[
            ("LOCAL", "1"),
            ("BANK_KEY", &key),
            ("SIMPLEFIN_TOKEN", &token),
            ("SIMPLEFIN_TOKEN_OTHER", &token)
        ])
        .is_err()
    );
    let config = parse(&[
        ("LOCAL", "1"),
        ("BANK_KEY", &key),
        ("SIMPLEFIN_TOKEN", &token),
        ("SIMPLEFIN_TOKEN_WORK", &work),
        (
            "SIMPLEFIN_ACCOUNTS",
            r#"{"00000000-0000-4000-8000-000000000003":{"selected":true,"type":"savings"}}"#,
        ),
    ])
    .unwrap();
    let bank = config.banking.unwrap();
    assert_eq!(bank.tokens.len(), 2);
    assert_eq!(bank.accounts.len(), 1);
}

#[test]
fn production_options_are_typed_and_bound_to_the_home_zone() {
    let config = parse(&[
        ("OIDC_ISSUER", "https://identity.example"),
        ("OIDC_CLIENT_ID", "app"),
        ("OIDC_CLIENT_SECRET", "synthetic"),
        ("OIDC_SUBJECT", "owner"),
        ("ORIGIN", "https://budget.example"),
        ("OIDC_SESSION_MINUTES", "90"),
        ("OIDC_LOGIN_MINUTES", "3"),
        ("TIME_ZONE", "America/New_York"),
        ("THEME", "dark"),
        ("HIDE_NUMBERS", "true"),
        ("BACKFILL", "2024-01-01"),
        ("SYNC_HOURS", "0"),
        ("SIMPLEFIN_PENDING", "false"),
        ("AUTO_MATCH", "false"),
        ("AUTO_ACCOUNT_TYPES", "false"),
        ("MATCH_DAYS", "2"),
        ("BILL_SUGGESTIONS", "false"),
    ])
    .unwrap();
    let oidc = config.identity.unwrap();
    assert_eq!(oidc.session_ttl.as_secs(), 5400);
    assert_eq!(oidc.login_ttl.as_secs(), 180);
    assert_eq!(config.options.backfill_until, 1704085200);
    assert_eq!(config.options.sync_hours, 0);
    assert!(!config.options.pending && !config.options.auto_match && !config.options.suggest_bills);
    assert!(!config.options.auto_account_types);
    assert_eq!(config.options.match_days, 2);
    assert_eq!(config.theme, "dark");
    assert!(config.hide_numbers);
}

#[compio::test]
async fn declarations_do_not_reset_owner_changes() {
    let db = Store::sqlite(Path::new(":memory:")).await.unwrap();
    let seed = || {
        parse(&[("LOCAL","1"),("RULES",r#"[{"merchant":"Market","exact":false,"category":"Food"}]"#),
        ("CATEGORIES",r#"[{"name":"Pets","emoji":"🐶"}]"#),
        ("BUDGETS",r#"[{"name":"Home","limit":35000,"emoji":"🏠"}]"#),
        ("SCHEDULES",r#"[{"name":"Rent","category":"Home","amount":15000,"frequency":"monthly","start":"2024-02-01"}]"#)]).unwrap().initial
    };
    seed().apply(&db).await.unwrap();
    let icon = || db.query(sql!("tests/config/home", [],));
    assert_eq!(icon().await.unwrap().pop().unwrap().text(), "🏠");
    let pet = db.query(sql!("tests/config/pets", [],)).await.unwrap();
    assert_eq!(pet.into_iter().next().unwrap().text(), "🐶");
    db.run(vec![
        sql!("tests/config/clear_rules", []),
        sql!("tests/config/change_emoji", [],),
        sql!("tests/config/change_limit", []),
        sql!("tests/config/pause_schedule", []),
    ])
    .await
    .unwrap();
    seed().apply(&db).await.unwrap();
    let mut row = db
        .query(sql!("tests/config/settings", []))
        .await
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(row.number(), 0);
    assert_eq!(row.number(), 1);
    assert_eq!(row.text(), "paused");
    assert_eq!(row.number(), 55000);
    assert_eq!(icon().await.unwrap().pop().unwrap().text(), "🏕️");
}
