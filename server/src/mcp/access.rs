use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;

use super::{PATH, VERSIONS, rpc};
use crate::config::fingerprint;
use crate::store::{
    Store,
    Value::{Integer, Null, Text},
    sql,
};

const PREFIX: &str = "saifu_mcp_";

pub(crate) fn settings(db: Store) -> Router {
    Router::new()
        .route("/api/settings/mcp", get(status).post(change))
        .with_state(db)
}

struct Token {
    revision: i64,
    fingerprint: Option<String>,
}

impl Token {
    async fn load(db: &Store) -> Result<Self, StatusCode> {
        let mut row = db
            .query(sql!("mcp/current", []))
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
            .pop()
            .ok_or(StatusCode::INTERNAL_SERVER_ERROR)?;
        Ok(Self {
            revision: row.number(),
            fingerprint: row.optional(),
        })
    }

    fn accepts(&self, token: &str) -> bool {
        self.fingerprint.as_ref().is_some_and(|expected| {
            bool::from(
                expected
                    .as_bytes()
                    .ct_eq(fingerprint(token.as_bytes()).as_bytes()),
            )
        })
    }
}

async fn status(State(db): State<Store>) -> Result<Json<Value>, StatusCode> {
    let token = Token::load(&db).await?;
    Ok(Json(json!({
        "path": PATH,
        "revision": token.revision,
        "enabled": token.fingerprint.is_some(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Action {
    Issue,
    Revoke,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    revision: i64,
    action: Action,
}

#[derive(Serialize)]
struct Updated {
    revision: i64,
    token: Option<String>,
}

async fn change(
    State(db): State<Store>,
    Json(change): Json<Change>,
) -> Result<Json<Updated>, StatusCode> {
    let (token, digest) = match change.action {
        Action::Issue => {
            let mut bytes = [0; 32];
            getrandom::fill(&mut bytes).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            let mut token = String::with_capacity(PREFIX.len() + 43);
            token.push_str(PREFIX);
            URL_SAFE_NO_PAD.encode_string(bytes, &mut token);
            let digest = fingerprint(token.as_bytes());
            (Some(token), Text(digest))
        }
        Action::Revoke => (None, Null),
    };
    // A stale browser tab must not invalidate a token issued in another tab.
    let mut row = db
        .query(sql!("mcp/replace", [digest, Integer(change.revision)]))
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .pop()
        .ok_or(StatusCode::CONFLICT)?;
    Ok(Json(Updated {
        revision: row.number(),
        token,
    }))
}

struct Gate {
    db: Store,
    origin: Option<String>,
}

pub(crate) fn router(api: Router, db: Store, origin: Option<&str>) -> Router {
    let gate = Arc::new(Gate {
        db,
        origin: origin.map(str::to_owned),
    });
    Router::new()
        .route(PATH, post(rpc))
        .with_state(api)
        .route_layer(middleware::from_fn_with_state(gate, authorize))
}

impl Gate {
    fn accepts_origin(&self, headers: &HeaderMap) -> bool {
        let mut origins = headers.get_all(header::ORIGIN).iter();
        let Some(origin) = origins.next() else {
            return true;
        };
        if origins.next().is_some() {
            return false;
        }
        match &self.origin {
            Some(expected) => origin == expected.as_str(),
            // Local requests also pass through the server's loopback-only guard.
            None => headers.get(header::HOST).is_some_and(|host| {
                origin.as_bytes().strip_prefix(b"http://") == Some(host.as_bytes())
            }),
        }
    }
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let (kind, value) = values.next()?.to_str().ok()?.split_once(' ')?;
    (values.next().is_none() && kind.eq_ignore_ascii_case("Bearer") && value.starts_with(PREFIX))
        .then_some(value)
}

async fn authorize(State(gate): State<Arc<Gate>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    if !gate.accepts_origin(headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let denied = || {
        (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, r#"Bearer realm="Saifu""#)],
        )
            .into_response()
    };
    let Some(value) = bearer(headers) else {
        return denied();
    };
    // Read on every request so rotations apply across all processes immediately.
    match Token::load(&gate.db).await {
        Ok(token) if token.accepts(value) => {}
        Ok(_) => return denied(),
        Err(status) => return status.into_response(),
    }
    if let Some(version) = headers.get("mcp-protocol-version")
        && !VERSIONS.iter().any(|v| version == *v)
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    next.run(request).await
}
