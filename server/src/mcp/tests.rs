use std::net::Ipv4Addr;
use std::path::Path;
use std::time::Duration;

use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::header;
use axum::http::request::Builder;
use axum::routing::get;
use base64::{Engine, engine::general_purpose::STANDARD};
use compio::net::TcpListener;
use compio_oidc::{Auth, Config};
use tower::ServiceExt;

use super::*;
use crate::store::{Store, sql};
use crate::{Ledger, banks, budget};

async fn send(app: &Router, builder: Builder, message: Value) -> Response {
    let request = builder
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCEPT, "application/json, text/event-stream")
        .body(Body::from(message.to_string()))
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}

async fn response(body: Response) -> Value {
    assert_eq!(body.status(), StatusCode::OK);
    serde_json::from_slice(&to_bytes(body.into_body(), 65536).await.unwrap()).unwrap()
}

const SETTINGS: &str = "/api/settings/mcp";

fn bearer(token: &str) -> Builder {
    Request::post(PATH).header(header::AUTHORIZATION, format!("Bearer {token}"))
}

async fn issue(app: &Router, revision: i64) -> String {
    let change = json!({"action":"issue","revision":revision});
    let result = response(send(app, Request::post(SETTINGS), change).await).await;
    result["token"].as_str().unwrap().into()
}

async fn lifecycle(db: Store) {
    let owner = settings(db.clone());
    let app = router(Router::new(), db.clone(), None);
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":0});
    let status =
        || async { response(send(&owner, Request::get(SETTINGS), Value::Null).await).await };
    let initial = status().await;
    assert_eq!(initial["enabled"], false);
    assert_eq!(initial["path"], PATH);
    assert_eq!(
        send(&app, bearer("saifu_mcp_not_issued"), ping.clone())
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let first = issue(&owner, initial["revision"].as_i64().unwrap()).await;
    let current = status().await;
    assert_eq!(current["enabled"], true);
    assert!(current.get("token").is_none());
    assert!(current.get("fingerprint").is_none());
    assert_eq!(
        send(&app, bearer(&first), ping.clone()).await.status(),
        StatusCode::OK
    );

    let revision = current["revision"].as_i64().unwrap();
    let second = issue(&owner, revision).await;
    for action in ["issue", "revoke"] {
        let stale = json!({"revision":revision, "action":action});
        assert_eq!(
            send(&owner, Request::post(SETTINGS), stale).await.status(),
            StatusCode::CONFLICT
        );
    }
    assert_eq!(
        send(&app, bearer(&first), ping.clone()).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(&app, bearer(&second), ping.clone()).await.status(),
        StatusCode::OK
    );

    let revoke = json!({"action":"revoke","revision":status().await["revision"]});
    let revoked = response(send(&owner, Request::post(SETTINGS), revoke).await).await;
    assert!(revoked["token"].is_null());
    assert_eq!(status().await["enabled"], false);
    assert_eq!(
        send(&app, bearer(&second), ping).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[compio::test]
async fn rotation_replaces_the_only_token_and_rejects_stale_edits() {
    lifecycle(Store::sqlite(Path::new(":memory:")).await.unwrap()).await;
}

#[compio::test]
#[ignore = "requires a disposable PostgreSQL 19 database in SAIFU_TEST_POSTGRES"]
async fn postgres_token_lifecycle() {
    let url = std::env::var("SAIFU_TEST_POSTGRES").unwrap();
    lifecycle(Store::test_postgres(&url).await.unwrap()).await;
}

#[compio::test]
async fn only_the_issued_bearer_survives_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ledger.sqlite");
    let token = {
        let owner = settings(Store::sqlite(&path).await.unwrap());
        let supplied = json!({"action":"issue","revision":0,"token":"synthetic password"});
        assert_eq!(
            send(&owner, Request::post(SETTINGS), supplied)
                .await
                .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        issue(&owner, 0).await
    };
    let db = Store::sqlite(&path).await.unwrap();
    let app = router(Router::new(), db, None);
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":0});
    let password = "synthetic-passphrase";
    let basic = STANDARD.encode(format!("saifu:{password}"));
    for builder in [
        Request::post(PATH),
        Request::post(PATH).header(header::COOKIE, "oidc_session=browser"),
        Request::post(format!("{PATH}?access_token={token}")),
        Request::post(PATH).header(header::AUTHORIZATION, format!("Basic {basic}")),
        Request::post(PATH).header(header::AUTHORIZATION, format!("Basic {token}")),
        bearer(password),
        bearer(&basic),
        bearer("saifu_mcp_wrong"),
        bearer(&token).header(header::AUTHORIZATION, "Bearer second"),
    ] {
        let denied = send(&app, builder, ping.clone()).await;
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
        assert!(
            denied.headers()[header::WWW_AUTHENTICATE]
                .to_str()
                .unwrap()
                .starts_with("Bearer ")
        );
    }
    let local = || bearer(&token).header(header::HOST, "localhost:5190");
    let origin = "http://localhost:5190";
    for builder in [
        local().header(header::ORIGIN, "http://localhost:1234"),
        local()
            .header(header::ORIGIN, origin)
            .header(header::ORIGIN, origin),
    ] {
        assert_eq!(
            send(&app, builder, ping.clone()).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    let bad_version = local().header("mcp-protocol-version", "unknown");
    assert_eq!(
        send(&app, bad_version, ping.clone()).await.status(),
        StatusCode::BAD_REQUEST
    );
    let reply = response(send(&app, local().header(header::ORIGIN, origin), ping).await).await;
    assert_eq!(reply, json!({"jsonrpc":"2.0","id":0,"result":{}}));
}

#[compio::test]
async fn bearer_cannot_manage_tokens_or_bypass_the_hosted_origin() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let issuer = format!("http://{}", listener.local_addr().unwrap());
    let discovery = json!({
        "issuer":issuer, "authorization_endpoint":format!("{issuer}/authorize"),
        "token_endpoint":format!("{issuer}/token"), "jwks_uri":format!("{issuer}/keys"),
        "response_types_supported":["code"], "subject_types_supported":["public"],
        "id_token_signing_alg_values_supported":["EdDSA"]
    });
    let provider = Router::new()
        .route("/.well-known/openid-configuration", get(Json(discovery)))
        .route("/keys", get(Json(json!({"keys":[]}))));
    let _server = compio::runtime::spawn(async move {
        cyper_axum::serve(listener, provider).await.unwrap();
    });
    let site = "https://budget.example";
    let auth = Auth::discover(Config {
        issuer,
        client_id: "web".into(),
        client_secret: "synthetic".into(),
        subject: "owner".into(),
        origin: format!("{site}/"),
        login_ttl: Duration::from_secs(240),
        session_ttl: Duration::from_secs(120),
    })
    .await
    .unwrap();
    let db = Store::sqlite(Path::new(":memory:")).await.unwrap();
    let owner = settings(db.clone());
    let token = issue(&owner, 0).await;
    let endpoint = router(Router::new(), db, Some(auth.origin()));
    let app = auth.protect(owner).merge(endpoint);
    for builder in [Request::get(SETTINGS), Request::post(SETTINGS)] {
        let request = builder
            .header(header::ORIGIN, site)
            .header(header::AUTHORIZATION, format!("Bearer {token}"));
        let edit = json!({"action":"issue","revision":1});
        assert_eq!(
            send(&app, request, edit).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":1});
    let foreign = bearer(&token).header(header::ORIGIN, "https://other.example");
    assert_eq!(
        send(&app, foreign, ping.clone()).await.status(),
        StatusCode::FORBIDDEN
    );
    let allowed = bearer(&token).header(header::ORIGIN, site);
    assert_eq!(send(&app, allowed, ping).await.status(), StatusCode::OK);
}

async fn call(app: &Router, token: &str, name: &str, arguments: Value) -> Value {
    let request = json!({"jsonrpc":"2.0","id":"edit","method":"tools/call","params":{"name":name,"arguments":arguments}});
    let reply = response(send(app, bearer(token), request).await).await;
    assert_eq!(reply["id"], "edit");
    reply
}

#[compio::test]
async fn only_explicit_tool_requests_can_change_a_ledger() {
    let ledger = Ledger {
        db: Store::sqlite(Path::new(":memory:")).await.unwrap(),
        zone: jiff::tz::TimeZone::UTC,
        options: Default::default(),
    };
    ledger
        .db
        .run(vec![
            sql!("tests/matches/connection", []),
            sql!("tests/matches/accounts", []),
            sql!("tests/matches/transactions", []),
        ])
        .await
        .unwrap();
    let db = ledger.db.clone();
    let api = budget::router(ledger.clone()).merge(banks::router(ledger, None).unwrap().0);
    let token = issue(&settings(db.clone()), 0).await;
    let app = router(api.clone(), db, None);
    let category = json!({"name":"Food","limit":5000});
    let notification = json!({"jsonrpc":"2.0","method":"tools/call","params":{"name":"set_budget","arguments":category}});
    let reply = response(send(&app, bearer(&token), notification).await).await;
    assert_eq!(reply["error"]["code"], -32600);
    let month = || Request::get("/api/month?month=2022-01");
    let before = response(send(&api, month(), Value::Null).await).await;
    assert_eq!(before["categories"], json!([]));
    let invalid = call(
        &app,
        &token,
        "set_budget",
        json!({"name":"Food","limit":-1}),
    )
    .await;
    assert_eq!(invalid["result"]["isError"], true);
    let saved = call(&app, &token, "set_budget", category).await;
    assert_eq!(saved["result"]["isError"], false);
    let classify = |id: &str| json!({"id":id,"kind":"expense","category":"Food"});
    for id in [
        "",
        "food/review",
        "food?extra=1",
        "../rules",
        "food%2Freview",
    ] {
        let reply = call(&app, &token, "classify_transaction", classify(id)).await;
        assert_eq!(reply["error"]["code"], -32602);
    }
    let result = call(&app, &token, "classify_transaction", classify("food")).await;
    assert_eq!(result["result"]["isError"], false);
    let after = response(send(&api, month(), Value::Null).await).await;
    let food = after["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "food")
        .unwrap();
    assert_eq!(food["category"], "Food");
    assert_eq!(after["categories"], json!([{"name":"Food","limit":5000}]));
    let result = call(&app, &token, "get_month", json!({"month":"2022-01"})).await;
    let text = result["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(serde_json::from_str::<Value>(text).unwrap(), after);

    let mut rule = json!({"merchant":"market","exact":true,"kind":"expense"});
    let matches = call(&app, &token, "matching_transactions", rule.clone()).await;
    let text = matches["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(text).unwrap()[0]["name"],
        "Market"
    );
    rule["category"] = json!("Groceries");
    let result = call(&app, &token, "create_rule", rule).await;
    assert_eq!(result["result"]["isError"], false);
    let updated = response(send(&api, month(), Value::Null).await).await;
    let food = updated["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "food")
        .unwrap();
    assert_eq!(food["category"], "Groceries");
    assert_eq!(food["bank"]["byRule"], true);

    let remove = json!({"name":"Groceries","replacement":"Food"});
    let result = call(&app, &token, "delete_category", remove).await;
    assert_eq!(result["result"]["isError"], false);
    let moved = response(send(&api, month(), Value::Null).await).await;
    assert_eq!(moved["catalog"], after["catalog"]);
    let food = moved["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "food")
        .unwrap();
    assert_eq!(food["category"], "Food");
    assert_eq!(food["bank"]["byRule"], true);
}
