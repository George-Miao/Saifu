use std::error::Error;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::{Query, Request, State};
use axum::http::header::{CACHE_CONTROL, LOCATION, ORIGIN, REFERRER_POLICY};
use axum::http::uri::PathAndQuery;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use openidconnect::{AuthorizationCode, CsrfToken};
use serde::Deserialize;

use crate::browser::Tickets;
use crate::provider::{Login, Provider};
use crate::{Config, OAuth};

const CALLBACK: &str = "/api/auth/callback";

/// A discovered single-owner issuer with independent browser and OAuth credentials.
pub struct Auth {
    provider: Provider,
    logins: Tickets<(Login, Redirect)>,
    sessions: Tickets<()>,
    login_ttl: Duration,
    session_ttl: Duration,
}

impl Auth {
    /// Discover the issuer and signing keys before exposing any protected routes.
    pub async fn discover(config: Config) -> Result<Self, Box<dyn Error>> {
        let login_ttl = config.login_ttl;
        let session_ttl = config.session_ttl;
        let provider = Provider::discover(config, CALLBACK).await?;
        let secure = provider.origin.starts_with("https://");
        Ok(Self {
            provider,
            login_ttl,
            session_ttl,
            logins: Tickets::new("oidc_login", "Lax", secure),
            sessions: Tickets::new("oidc_session", "Strict", secure),
        })
    }

    pub fn origin(&self) -> &str {
        &self.provider.origin
    }

    /// Available only if the issuer advertises a supported introspection endpoint.
    pub fn oauth(&self) -> Option<Arc<OAuth>> {
        self.provider.oauth.clone()
    }

    /// Guard browser routes with process-local sessions and same-origin writes.
    pub fn protect(self, api: Router) -> Router {
        let auth = Arc::new(self);
        let api = api.layer(middleware::from_fn_with_state(
            auth.clone(),
            require_session,
        ));
        let routes = Router::new()
            .route("/api/auth/login", get(login))
            .route(CALLBACK, get(callback))
            .route("/api/auth/logout", post(logout))
            .with_state(auth);
        api.merge(routes).layer(middleware::map_response(private))
    }

    fn same_origin(&self, headers: &HeaderMap) -> bool {
        let mut values = headers.get_all(ORIGIN).iter();
        values
            .next()
            .is_some_and(|v| v == self.provider.origin.as_str())
            && values.next().is_none()
    }
}

async fn private(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    if let Some(location) = headers.get_mut(LOCATION) {
        location.set_sensitive(true);
    }
    response
}

async fn require_session(State(auth): State<Arc<Auth>>, request: Request, next: Next) -> Response {
    if !auth.sessions.valid(request.headers()) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if !request.method().is_safe() && !auth.same_origin(request.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    next.run(request).await
}

#[derive(Deserialize)]
struct Landing {
    next: Option<String>,
}

impl Landing {
    fn redirect(&self) -> Redirect {
        // Only a single local page slug and its query may survive sign-in.
        let page = self
            .next
            .as_deref()
            .and_then(|next| next.parse::<PathAndQuery>().ok())
            .filter(|next| {
                next.path().strip_prefix('/').is_some_and(|slug| {
                    slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                })
            });
        Redirect::to(page.as_ref().map_or("/", PathAndQuery::as_str))
    }
}

async fn login(
    State(auth): State<Arc<Auth>>,
    Query(landing): Query<Landing>,
    request: Request,
) -> Response {
    let (url, login) = auth.provider.start();
    let mut response = Redirect::to(url.as_str()).into_response();
    auth.logins.issue(
        request.headers(),
        &mut response,
        auth.login_ttl,
        (login, landing.redirect()),
    );
    response
}

#[derive(Deserialize)]
struct Callback {
    state: CsrfToken,
    code: AuthorizationCode,
    iss: Option<String>,
    error: Option<String>,
}

async fn callback(State(auth): State<Arc<Auth>>, request: Request) -> Result<Response, StatusCode> {
    let Query(reply) =
        Query::<Callback>::try_from_uri(request.uri()).map_err(|_| StatusCode::UNAUTHORIZED)?;
    if reply.error.is_some()
        || reply.code.secret().is_empty()
        || reply
            .iss
            .is_some_and(|iss| iss != auth.provider.issuer.as_str())
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let (login, landing) = auth
        .logins
        .take(request.headers())
        .filter(|(login, _)| login.state == reply.state)
        .ok_or(StatusCode::UNAUTHORIZED)?;

    // Cyper's I/O stays local to Compio. Axum only awaits the Send join handle.
    let owner = auth.clone();
    let ttl = compio::runtime::spawn(async move { owner.provider.verify(reply.code, login).await })
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let mut response = landing.into_response();
    auth.logins.clear(request.headers(), &mut response);
    auth.sessions.issue(
        request.headers(),
        &mut response,
        ttl.min(auth.session_ttl),
        (),
    );
    Ok(response)
}

async fn logout(State(auth): State<Arc<Auth>>, request: Request) -> Response {
    if !auth.same_origin(request.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    auth.sessions.clear(request.headers(), &mut response);
    auth.logins.clear(request.headers(), &mut response);
    response
}
