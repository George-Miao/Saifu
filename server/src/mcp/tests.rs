use std::net::Ipv4Addr;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::{Body, to_bytes};
use axum::extract::{Form, Request};
use axum::http::request::Builder;
use axum::http::{HeaderMap, header};
use axum::routing::{get, post};
use base64::{Engine, engine::general_purpose::STANDARD};
use compio::net::TcpListener;
use compio_oidc::{Auth, Config};
use serde::Deserialize;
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

const PASSWORD: &str = "synthetic: café passphrase";
const SITE: &str = "https://budget.example";

fn basic() -> Builder {
    let value = STANDARD.encode(format!("saifu:{PASSWORD}"));
    Request::post(PATH).header(header::AUTHORIZATION, format!("Basic {value}"))
}

#[compio::test]
async fn local_mcp_requires_the_dedicated_password() {
    let disabled = Access::new(None, None).router(Router::new());
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":0});
    assert_eq!(
        send(&disabled, Request::post(PATH), ping.clone())
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let access = Access::new(None, Some(Password::new(PASSWORD).unwrap()));
    assert_eq!(
        serde_json::to_value(access.info()).unwrap(),
        json!({"path":"/api/mcp","access":"password"})
    );
    let app = access.router(Router::new());
    let credentials = |value: &str| {
        Request::post(PATH).header(
            header::AUTHORIZATION,
            format!("Basic {}", STANDARD.encode(value)),
        )
    };
    for builder in [
        Request::post(PATH),
        Request::post(PATH).header(header::COOKIE, "oidc_session=browser"),
        Request::post(format!("{PATH}?password=ignored")),
        Request::post(PATH).header(header::AUTHORIZATION, "Bearer ignored"),
        credentials("saifu:wrong"),
        credentials(&format!("other:{PASSWORD}")),
        basic().header(header::AUTHORIZATION, "Basic second"),
    ] {
        let denied = send(&app, builder, ping.clone()).await;
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
        assert!(
            denied.headers()[header::WWW_AUTHENTICATE]
                .to_str()
                .unwrap()
                .starts_with("Basic ")
        );
    }
    let local = || basic().header(header::HOST, "localhost:5190");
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
    let bad_version = basic().header("mcp-protocol-version", "unknown");
    assert_eq!(
        send(&app, bad_version, ping.clone()).await.status(),
        StatusCode::BAD_REQUEST
    );
    let reply = response(send(&app, local().header(header::ORIGIN, origin), ping).await).await;
    assert_eq!(reply, json!({"jsonrpc":"2.0","id":0,"result":{}}));
}

#[derive(Deserialize)]
struct Introspect {
    token: String,
    token_type_hint: String,
}

async fn introspect(
    State(issuer): State<String>,
    headers: HeaderMap,
    Form(form): Form<Introspect>,
) -> Result<Json<Value>, StatusCode> {
    let basic = format!("Basic {}", STANDARD.encode("web:synthetic"));
    if headers
        .get(header::AUTHORIZATION)
        .is_none_or(|h| h != basic.as_str())
        || form.token_type_hint != "access_token"
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let mut claims = json!({
        "active": true, "token_type": "Bearer", "iss": issuer, "sub": "owner",
        "aud": [format!("{SITE}{PATH}")], "scope": "openid saifu:mcp", "exp": now + 600
    });
    match form.token.as_str() {
        "owner" => {}
        "revoked" => claims["active"] = json!(false),
        "expired" => claims["exp"] = json!(now - 60),
        "future" => claims["nbf"] = json!(now + 600),
        "wrong-subject" => claims["sub"] = json!("other"),
        "wrong-audience" => claims["aud"] = json!(SITE),
        "wrong-issuer" => claims["iss"] = json!("https://other.example"),
        "wrong-type" => claims["token_type"] = json!("refresh_token"),
        "wrong-scope" => claims["scope"] = json!("saifu:mcp:other"),
        "outage" => return Err(StatusCode::SERVICE_UNAVAILABLE),
        _ => return Ok(Json(json!({"active":false}))),
    }
    Ok(Json(claims))
}

#[compio::test]
async fn oauth_discovery_and_tokens_are_bound_to_the_owner_and_mcp_resource() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let issuer = format!("http://{}", listener.local_addr().unwrap());
    let discovery = json!({
        "issuer":issuer, "authorization_endpoint":format!("{issuer}/authorize"),
        "token_endpoint":format!("{issuer}/token"), "jwks_uri":format!("{issuer}/keys"),
        "introspection_endpoint":format!("{issuer}/introspect"),
        "response_types_supported":["code"], "subject_types_supported":["public"],
        "id_token_signing_alg_values_supported":["EdDSA"]
    });
    let provider = Router::new()
        .route("/.well-known/openid-configuration", get(Json(discovery)))
        .route("/keys", get(Json(json!({"keys":[]}))))
        .route("/introspect", post(introspect))
        .with_state(issuer.clone());
    let _server = compio::runtime::spawn(async move {
        cyper_axum::serve(listener, provider).await.unwrap();
    });
    let auth = Auth::discover(Config {
        issuer: issuer.clone(),
        client_id: "web".into(),
        client_secret: "synthetic".into(),
        subject: "owner".into(),
        origin: format!("{SITE}/"),
        login_ttl: Duration::from_secs(240),
        session_ttl: Duration::from_secs(120),
    })
    .await
    .unwrap();
    let access = Access::new(Some(&auth), None);
    assert_eq!(
        serde_json::to_value(access.info()).unwrap(),
        json!({"path":PATH,"access":"oauth"})
    );
    let app = access.router(Router::new());
    let ping = json!({"jsonrpc":"2.0","method":"ping","id":1});
    let metadata = "/.well-known/oauth-protected-resource/api/mcp";
    let challenge = format!(r#"Bearer resource_metadata="{SITE}{metadata}", scope="saifu:mcp""#);
    let bearer =
        |token: &str| Request::post(PATH).header(header::AUTHORIZATION, format!("Bearer {token}"));
    for builder in [
        Request::post(PATH),
        basic(),
        Request::post(PATH).header(header::COOKIE, "oidc_session=browser"),
        Request::post(format!("{PATH}?access_token=owner")),
        bearer("owner").header(header::AUTHORIZATION, "Bearer owner"),
    ] {
        let denied = send(&app, builder, ping.clone()).await;
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(denied.headers()[header::WWW_AUTHENTICATE], challenge);
    }
    let document = response(send(&app, Request::get(metadata), Value::Null).await).await;
    assert_eq!(document["authorization_servers"], json!([issuer]));
    assert_eq!(document["resource"], format!("{SITE}{PATH}"));
    assert_eq!(document["scopes_supported"], json!(["saifu:mcp"]));
    for token in [
        "revoked",
        "expired",
        "future",
        "wrong-subject",
        "wrong-audience",
        "wrong-issuer",
        "wrong-type",
        "unknown",
    ] {
        let denied = send(&app, bearer(token), ping.clone()).await;
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED, "{token}");
        assert!(
            denied.headers()[header::WWW_AUTHENTICATE]
                .to_str()
                .unwrap()
                .contains("invalid_token")
        );
    }
    let limited = send(&app, bearer("wrong-scope"), ping.clone()).await;
    assert_eq!(limited.status(), StatusCode::FORBIDDEN);
    assert!(
        limited.headers()[header::WWW_AUTHENTICATE]
            .to_str()
            .unwrap()
            .contains("insufficient_scope")
    );
    let unavailable = send(&app, bearer("outage"), ping.clone()).await;
    assert_eq!(unavailable.status(), StatusCode::SERVICE_UNAVAILABLE);
    let cross_origin = bearer("owner").header(header::ORIGIN, "https://other.example");
    assert_eq!(
        send(&app, cross_origin, ping.clone()).await.status(),
        StatusCode::FORBIDDEN
    );
    let allowed = bearer("owner").header(header::ORIGIN, SITE);
    assert_eq!(
        response(send(&app, allowed, ping.clone()).await).await["result"],
        json!({})
    );

    let app =
        Access::new(Some(&auth), Some(Password::new(PASSWORD).unwrap())).router(Router::new());
    assert_eq!(
        send(&app, bearer("owner"), ping.clone()).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(&app, Request::get(metadata), Value::Null)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(send(&app, basic(), ping).await.status(), StatusCode::OK);
}

async fn call(app: &Router, name: &str, arguments: Value) -> Value {
    let request = json!({"jsonrpc":"2.0","id":"edit","method":"tools/call","params":{"name":name,"arguments":arguments}});
    let reply = response(send(app, basic(), request).await).await;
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
    let app = Access::new(None, Some(Password::new(PASSWORD).unwrap())).router(api.clone());
    let category = json!({"name":"Food","limit":5000});
    let notification = json!({"jsonrpc":"2.0","method":"tools/call","params":{"name":"set_budget","arguments":category}});
    let reply = response(send(&app, basic(), notification).await).await;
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
