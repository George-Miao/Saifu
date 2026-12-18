use std::path::Path;

use axum::body::{Body, to_bytes};
use axum::http::request::Builder;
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

#[compio::test]
async fn hosted_access_is_opt_in_and_not_a_browser_session() {
    let origin = "https://budget.example";
    let token = "dedicated-synthetic-client-token-01";
    let disabled = Access::new(Some(origin), None)
        .unwrap()
        .router(Router::new());
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":0});
    assert_eq!(
        send(&disabled, Request::post(PATH), ping.clone())
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let access = Access::new(Some(origin), Some(token)).unwrap();
    assert_eq!(
        serde_json::to_value(access.info()).unwrap(),
        json!({"path":"/api/mcp","access":"token"})
    );
    let app = access.router(Router::new());
    let authorized =
        || Request::post(PATH).header(header::AUTHORIZATION, format!("Bearer {token}"));
    for builder in [
        Request::post(PATH).header(header::COOKIE, "oidc_session=browser"),
        Request::post(format!("{PATH}?token={token}")),
        Request::post(PATH).header(header::AUTHORIZATION, "Bearer incorrect"),
        authorized().header(header::AUTHORIZATION, "Bearer second"),
    ] {
        let denied = send(&app, builder, ping.clone()).await;
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
        assert!(denied.headers().contains_key(header::WWW_AUTHENTICATE));
    }
    for builder in [
        authorized().header(header::ORIGIN, "https://other.example"),
        authorized()
            .header(header::ORIGIN, origin)
            .header(header::ORIGIN, origin),
    ] {
        assert_eq!(
            send(&app, builder, ping.clone()).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    let bad_version = authorized().header("mcp-protocol-version", "unknown");
    assert_eq!(
        send(&app, bad_version, ping.clone()).await.status(),
        StatusCode::BAD_REQUEST
    );
    let reply = response(send(&app, authorized(), ping).await).await;
    assert_eq!(reply, json!({"jsonrpc":"2.0","id":0,"result":{}}));
}

async fn call(app: &Router, name: &str, arguments: Value) -> Value {
    let request = json!({"jsonrpc":"2.0","id":"edit","method":"tools/call","params":{"name":name,"arguments":arguments}});
    let reply = response(send(app, Request::post(PATH), request).await).await;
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
    let api = budget::router(ledger.clone()).merge(banks::router(ledger, None).unwrap().0);
    let app = Access::new(None, None).unwrap().router(api.clone());
    let category = json!({"name":"Food","limit":5000});
    let notification = json!({"jsonrpc":"2.0","method":"tools/call","params":{"name":"set_budget","arguments":category}});
    let reply = response(send(&app, Request::post(PATH), notification).await).await;
    assert_eq!(reply["error"]["code"], -32600);
    let month = || Request::get("/api/month?month=2022-01");
    let before = response(send(&api, month(), Value::Null).await).await;
    assert_eq!(before["categories"], json!([]));
    let invalid = call(&app, "set_budget", json!({"name":"Food","limit":-1})).await;
    assert_eq!(invalid["result"]["isError"], true);
    let saved = call(&app, "set_budget", category).await;
    assert_eq!(saved["result"]["isError"], false);
    let classify = |id: &str| json!({"id":id,"kind":"expense","category":"Food"});
    for id in [
        "",
        "food/review",
        "food?extra=1",
        "../rules",
        "food%2Freview",
    ] {
        let reply = call(&app, "classify_transaction", classify(id)).await;
        assert_eq!(reply["error"]["code"], -32602);
    }
    let result = call(&app, "classify_transaction", classify("food")).await;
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
    let result = call(&app, "get_month", json!({"month":"2022-01"})).await;
    let text = result["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(serde_json::from_str::<Value>(text).unwrap(), after);
}
