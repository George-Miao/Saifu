use std::error::Error;

use axum::extract::Request;
use axum::http::{StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use compio::net::TcpListener;
use serde::Serialize;

use ledger::Ledger;

mod assets;
mod banks;
mod budget;
mod config;
mod ledger;
mod mcp;
mod store;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    version: &'static str,
    today: String,
    oidc: bool,
    theme: String,
    hide_numbers: bool,
}

async fn local(request: Request, next: Next) -> Response {
    let headers = request.headers();
    let loopback = |host: &str| matches!(host.split(':').next(), Some("localhost" | "127.0.0.1"));
    if !headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .is_some_and(loopback)
        || headers.get(header::ORIGIN).is_some_and(|origin| {
            !origin
                .to_str()
                .ok()
                .and_then(|s| s.strip_prefix("http://"))
                .is_some_and(loopback)
        })
        || headers
            .get("sec-fetch-site")
            .is_some_and(|v| v == "cross-site")
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    next.run(request).await
}

#[compio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let config::Config {
        bind,
        web,
        identity,
        database,
        zone,
        options,
        banking,
        theme,
        hide_numbers,
        initial,
    } = config::Config::load()?;
    let ledger = Ledger {
        db: database.open().await?,
        zone,
        options,
    };
    let db = ledger.db.clone();
    let (bank_api, worker) = banks::router(ledger.clone(), banking)?;
    let auth = match identity {
        Some(config) => Some(compio_oidc::Auth::discover(config).await?),
        None => None,
    };
    let oidc = auth.is_some();
    let api = budget::router(ledger.clone()).merge(bank_api).route(
        "/api/session",
        get(move || async move {
            Json(Session {
                version: env!("CARGO_PKG_VERSION"),
                today: ledger.today(),
                oidc,
                theme,
                hide_numbers,
            })
        }),
    );
    let origin = auth.as_ref().map(|a| a.origin());
    let site = match origin {
        Some(origin) => assets::router(web, origin)?,
        None => assets::router(web, &format!("http://{bind}"))?,
    };
    // Keep token management behind browser sign-in and outside the MCP tool router.
    let endpoint = mcp::router(api.clone(), db.clone(), origin);
    let api = api.merge(mcp::settings(db.clone()));
    let api = if let Some(auth) = auth {
        auth.protect(api).merge(endpoint)
    } else {
        eprintln!("Local development only: web sign-in is off. Do not expose through a proxy.");
        api.merge(endpoint).layer(middleware::from_fn(local))
    };
    let api = api.layer(middleware::map_response(
        |mut response: Response| async move {
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                header::HeaderValue::from_static("no-store"),
            );
            response
        },
    ));
    let app: Router = api.merge(site);
    let listener = TcpListener::bind(bind).await?;
    initial.apply(&db).await?;
    if let Some(worker) = worker {
        worker.start().await?;
    }
    println!("Saifu API listening on http://{}", listener.local_addr()?);
    cyper_axum::serve(listener, app).await?;
    Ok(())
}
