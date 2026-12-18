use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{Form, State};
use axum::http::header::{AUTHORIZATION, COOKIE, LOCATION, ORIGIN, SET_COOKIE};
use axum::http::request::Builder;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use compio::net::TcpListener;
use compio::runtime::JoinHandle;
use compio_oidc::{Auth, Config};
use ed25519_dalek::{Signer, SigningKey};
use openidconnect::url::Url;
use openidconnect::{PkceCodeChallenge, PkceCodeVerifier};
use serde::Deserialize;
use serde_json::{Value, json};
use tower::ServiceExt;

const SITE: &str = "https://wallet.example";
const CALLBACK: &str = "https://wallet.example/api/auth/callback";

#[derive(Deserialize)]
struct Grant {
    code: String,
    code_verifier: String,
    grant_type: String,
    redirect_uri: String,
}

async fn token(
    State(issuer): State<String>,
    headers: HeaderMap,
    Form(grant): Form<Grant>,
) -> Result<Json<Value>, StatusCode> {
    // The synthetic authorization code carries the request's nonce and challenge.
    let mut code = grant.code.split('.');
    let variant = code.next().unwrap();
    let nonce = code.next().ok_or(StatusCode::BAD_REQUEST)?;
    let challenge = code.next().ok_or(StatusCode::BAD_REQUEST)?;
    let verifier = PkceCodeVerifier::new(grant.code_verifier);
    let basic = format!("Basic {}", STANDARD.encode("app:synthetic"));
    if headers
        .get(AUTHORIZATION)
        .is_none_or(|value| value != basic.as_str())
        || grant.grant_type != "authorization_code"
        || grant.redirect_uri != CALLBACK
        || PkceCodeChallenge::from_code_verifier_sha256(&verifier).as_str() != challenge
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let mut claims = json!({
        "iss":issuer, "sub":"owner", "aud":"app", "iat":now, "exp":now + 600, "nonce":nonce
    });
    match variant {
        "expired" => claims["exp"] = json!(now - 1),
        "subject" => claims["sub"] = json!("someone else"),
        "audience" => claims["aud"] = json!("another client"),
        "issuer" => claims["iss"] = json!("https://other.example"),
        "nonce" => claims["nonce"] = json!("unrelated"),
        "party" => claims["azp"] = json!("another client"),
        _ => {}
    }
    let key = SigningKey::from_bytes(&[if variant == "signature" { 2 } else { 1 }; 32]);
    let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"EdDSA","kid":"test"}"#);
    let payload = URL_SAFE_NO_PAD.encode(claims.to_string());
    let input = format!("{header}.{payload}");
    let signature = URL_SAFE_NO_PAD.encode(key.sign(input.as_bytes()).to_bytes());
    Ok(Json(json!({
        "id_token":format!("{input}.{signature}"), "access_token":"unused", "token_type":"Bearer"
    })))
}

async fn app() -> (Router, JoinHandle<()>) {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let issuer = format!("http://{}", listener.local_addr().unwrap());
    let discovery = json!({
        "issuer":issuer, "authorization_endpoint":format!("{issuer}/authorize"),
        "token_endpoint":format!("{issuer}/token"), "jwks_uri":format!("{issuer}/keys"),
        "response_types_supported":["code"], "subject_types_supported":["public"],
        "id_token_signing_alg_values_supported":["EdDSA"]
    });
    let key = SigningKey::from_bytes(&[1; 32]).verifying_key();
    let keys = json!({"keys":[{
        "kid":"test", "kty":"OKP", "crv":"Ed25519", "x":URL_SAFE_NO_PAD.encode(key.as_bytes())
    }]});
    let provider = Router::new()
        .route("/.well-known/openid-configuration", get(Json(discovery)))
        .route("/keys", get(Json(keys)))
        .route("/token", post(token))
        .with_state(issuer.clone());
    let server = compio::runtime::spawn(async move {
        cyper_axum::serve(listener, provider).await.unwrap();
    });
    let config = Config {
        issuer,
        client_id: "app".into(),
        client_secret: "synthetic".into(),
        subject: "owner".into(),
        origin: SITE.into(),
        login_ttl: std::time::Duration::from_secs(240),
        session_ttl: std::time::Duration::from_secs(120),
    };
    let api = Router::new().route("/private", get(|| async {}).post(|| async {}));
    (Auth::discover(config).await.unwrap().protect(api), server)
}

async fn request(app: &Router, builder: Builder) -> Response {
    app.clone()
        .oneshot(builder.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

fn cookie(response: &Response, policy: &str) -> String {
    let cookie = response
        .headers()
        .get_all(SET_COOKIE)
        .iter()
        .map(|header| header.to_str().unwrap())
        .find(|value| !value.contains("Max-Age=0"))
        .unwrap();
    assert!(cookie.starts_with("__Host-"));
    for flag in ["Secure", "HttpOnly", policy, "Path=/", "Max-Age="] {
        assert!(cookie.contains(flag));
    }
    cookie.split_once(';').unwrap().0.to_owned()
}

async fn start(app: &Router, variant: &str, path: &str) -> (String, String) {
    let response = request(app, Request::get(path)).await;
    assert!(
        response.headers()[SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=240")
    );
    let location = Url::parse(response.headers()[LOCATION].to_str().unwrap()).unwrap();
    let params: HashMap<_, _> = location.query_pairs().collect();
    assert_eq!(params["redirect_uri"], CALLBACK);
    assert_eq!(params["code_challenge_method"], "S256");
    let code = format!("{variant}.{}.{}", params["nonce"], params["code_challenge"]);
    let uri = format!("/api/auth/callback?code={code}&state={}", params["state"]);
    (uri, cookie(&response, "SameSite=Lax"))
}

#[compio::test]
async fn owner_session_requires_the_same_browser_and_is_revoked_on_logout() {
    let (app, _server) = app().await;
    let read = || Request::get("/private");
    let denied = request(&app, read()).await;
    assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
    assert!(!denied.headers().contains_key(LOCATION));

    let (uri, browser) = start(&app, "owner", "/api/auth/login").await;
    let (_, other) = start(&app, "owner", "/api/auth/login").await;
    let callback = |id: &str| Request::get(&uri).header(COOKIE, id);
    let wrong = request(&app, callback(&other)).await;
    assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);
    let signed_in = request(&app, callback(&browser)).await;
    assert_eq!(signed_in.headers()[LOCATION], "/");
    assert!(
        signed_in
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .any(|cookie| cookie.to_str().unwrap().contains("Max-Age=120"))
    );
    let session = cookie(&signed_in, "SameSite=Strict");
    let replay = request(&app, callback(&browser)).await;
    assert_eq!(replay.status(), StatusCode::UNAUTHORIZED);

    let read = || read().header(COOKIE, &session);
    let write = |path: &str| Request::post(path).header(COOKIE, &session);
    assert_eq!(request(&app, read()).await.status(), StatusCode::OK);
    for path in ["/private", "/api/auth/logout"] {
        let cross_site = write(path).header(ORIGIN, "https://other.example");
        assert_eq!(
            request(&app, cross_site).await.status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            request(&app, write(path)).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    let save = write("/private").header(ORIGIN, SITE);
    assert_eq!(request(&app, save).await.status(), StatusCode::OK);
    let logout = write("/api/auth/logout").header(ORIGIN, SITE);
    assert_eq!(request(&app, logout).await.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        request(&app, read()).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[compio::test]
async fn sign_in_returns_to_the_requested_local_page_only() {
    let (app, _server) = app().await;
    for (next, expected) in [
        ("%2Faccounts", "/accounts"),
        ("%2Ftransactions%3Freview%3D1", "/transactions?review=1"),
        ("https%3A%2F%2Fother.example", "/"),
        ("%2F%2Fother.example", "/"),
        ("%2F%5Cother.example", "/"),
        ("%2Fapi%2Fauth%2Flogin", "/"),
    ] {
        let path = format!("/api/auth/login?next={next}");
        let (uri, browser) = start(&app, "owner", &path).await;
        let response = request(&app, Request::get(uri).header(COOKIE, browser)).await;
        assert_eq!(response.headers()[LOCATION], expected, "{next}");
    }
}

#[compio::test]
async fn rejects_untrusted_identity_tokens() {
    let (app, _server) = app().await;
    for variant in [
        "subject",
        "nonce",
        "signature",
        "issuer",
        "audience",
        "party",
        "expired",
    ] {
        let (uri, browser) = start(&app, variant, "/api/auth/login").await;
        let response = request(&app, Request::get(uri).header(COOKIE, browser)).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{variant}");
        assert!(!response.headers().contains_key(SET_COOKIE));
    }
}
