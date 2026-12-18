use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::{Engine, engine::general_purpose::STANDARD};
use compio_oidc::{Auth, Denial, OAuth};
use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use super::{PATH, VERSIONS, rpc};

const SCOPE: &str = "saifu:mcp";
const METADATA: &str = "/.well-known/oauth-protected-resource/api/mcp";

#[derive(Clone, Copy, Serialize)]
pub(crate) struct Info {
    path: &'static str,
    access: &'static str,
}

pub(crate) struct Password([u8; 32]);

impl Password {
    pub(crate) fn new(password: &str) -> Result<Self, &'static str> {
        if password.trim().chars().count() < 15 || password.chars().any(char::is_control) {
            return Err(
                "SAIFU_MCP_PASSWORD requires at least 15 characters without control characters",
            );
        }
        // Compare fixed-size fingerprints of the complete Basic credentials in memory only.
        let credentials = STANDARD.encode(format!("saifu:{password}"));
        Ok(Self(Sha256::digest(credentials).into()))
    }

    fn accepts(&self, value: &str) -> bool {
        let digest = Sha256::digest(value.as_bytes());
        bool::from(self.0[..].ct_eq(&digest[..]))
    }
}

// A password explicitly selects Basic instead of OAuth. No anonymous fallback,
// including on loopback, and no browser sessions on the MCP transport.
pub(crate) struct Access(Option<Gate>);

struct Gate {
    origin: Option<String>,
    method: Method,
}

enum Method {
    Password(Password),
    OAuth {
        verifier: Arc<OAuth>,
        audience: String,
        challenge: String,
    },
}

impl Access {
    pub(crate) fn new(auth: Option<&Auth>, password: Option<Password>) -> Self {
        let method = if let Some(password) = password {
            Method::Password(password)
        } else if let Some(auth) = auth
            && let Some(verifier) = auth.oauth()
        {
            let origin = auth.origin();
            Method::OAuth {
                verifier,
                audience: format!("{origin}{PATH}"),
                challenge: format!(
                    r#"Bearer resource_metadata="{origin}{METADATA}", scope="{SCOPE}""#
                ),
            }
        } else {
            return Self(None);
        };
        Self(Some(Gate {
            origin: auth.map(|a| a.origin().to_owned()),
            method,
        }))
    }

    pub(crate) fn info(&self) -> Info {
        let access = match self.0.as_ref().map(|gate| &gate.method) {
            None => "disabled",
            Some(Method::Password(_)) => "password",
            Some(Method::OAuth { .. }) => "oauth",
        };
        Info { path: PATH, access }
    }

    pub(crate) fn router(self, api: Router) -> Router {
        let Some(gate) = self.0.map(Arc::new) else {
            return Router::new();
        };
        let endpoint = Router::new()
            .route(PATH, post(rpc))
            .with_state(api)
            .route_layer(middleware::from_fn_with_state(gate.clone(), authorize));
        let Method::OAuth {
            verifier, audience, ..
        } = &gate.method
        else {
            return endpoint;
        };
        // RFC 9728 discovery is public, unlike the tool endpoint itself.
        let metadata = json!({
            "resource": audience,
            "authorization_servers": [verifier.issuer()],
            "scopes_supported": [SCOPE],
            "bearer_methods_supported": ["header"]
        });
        endpoint.route(METADATA, get(Json(metadata)))
    }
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

fn credential<'a>(headers: &'a HeaderMap, scheme: &str) -> Option<&'a str> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let (kind, value) = values.next()?.to_str().ok()?.split_once(' ')?;
    (values.next().is_none()
        && kind.eq_ignore_ascii_case(scheme)
        && !value.is_empty()
        && !value.contains([' ', '\t', ',']))
    .then_some(value)
}

async fn authorize(State(gate): State<Arc<Gate>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    if !gate.accepts_origin(headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match &gate.method {
        Method::Password(password) => {
            if !credential(headers, "Basic").is_some_and(|value| password.accepts(value)) {
                return (
                    StatusCode::UNAUTHORIZED,
                    [(
                        header::WWW_AUTHENTICATE,
                        r#"Basic realm="Saifu", charset="UTF-8""#,
                    )],
                )
                    .into_response();
            }
        }
        Method::OAuth {
            verifier,
            audience,
            challenge,
        } => {
            let Some(token) = credential(headers, "Bearer") else {
                return (
                    StatusCode::UNAUTHORIZED,
                    [(header::WWW_AUTHENTICATE, challenge.as_str())],
                )
                    .into_response();
            };
            if let Err(reason) = verifier.authorize(token, audience, SCOPE).await {
                let (status, error) = match reason {
                    Denial::InvalidToken => (StatusCode::UNAUTHORIZED, "invalid_token"),
                    Denial::InsufficientScope => (StatusCode::FORBIDDEN, "insufficient_scope"),
                    Denial::Unavailable => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
                };
                return (
                    status,
                    [(
                        header::WWW_AUTHENTICATE,
                        format!(r#"{challenge}, error="{error}""#),
                    )],
                )
                    .into_response();
            }
        }
    }
    if let Some(version) = headers.get("mcp-protocol-version")
        && !VERSIONS.iter().any(|v| version == *v)
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    next.run(request).await
}
