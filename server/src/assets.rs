use std::io;
use std::path::{Path, PathBuf};

use axum::Router;
use axum::body::Bytes;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::routing::get;

// The build is immutable for a process lifetime. Never resolve a request as a file path.
pub(super) fn router(web: Option<PathBuf>, origin: &str) -> io::Result<Router> {
    let root = match web {
        Some(path) => path,
        None if !Path::new("web/dist/index.html").exists() => return Ok(Router::new()),
        None => PathBuf::from("web/dist"),
    };
    let mut app = Router::new();
    for directory in ["", "assets"] {
        let cache = if directory.is_empty() {
            "no-cache"
        } else {
            "public, max-age=31536000, immutable"
        };
        for file in std::fs::read_dir(root.join(directory))? {
            let file = file?;
            if !file.file_type()?.is_file() {
                continue;
            }
            let path = file.path();
            let mime = match path.extension().and_then(|ext| ext.to_str()) {
                Some("html") => "text/html; charset=utf-8",
                Some("css") => "text/css",
                Some("js") => "text/javascript",
                Some("woff2") => "font/woff2",
                Some("webmanifest") => "application/manifest+json",
                Some("ico") => "image/x-icon",
                Some("png") => "image/png",
                Some("svg") => "image/svg+xml",
                _ => continue,
            };
            let relative = path.strip_prefix(&root).expect("file in web build");
            let shell = relative == Path::new("index.html");
            let bytes = if shell {
                // Link unfurlers need absolute metadata URLs. Never use the request host or query.
                let origin = origin.replace('&', "&amp;").replace('"', "&quot;");
                let html = std::fs::read_to_string(&path)?;
                Bytes::from(html.replace("content=\"/", &format!("content=\"{origin}/")))
            } else {
                Bytes::from(std::fs::read(&path)?)
            };
            let serve =
                get(move || async move { ([(CONTENT_TYPE, mime), (CACHE_CONTROL, cache)], bytes) });
            if shell {
                // Only the pages declared by this build share the shell. Missing files stay 404s.
                for route in std::fs::read_to_string(root.join("routes.txt"))?.lines() {
                    app = app.route(route, serve.clone());
                }
            } else {
                app = app.route(&format!("/{}", relative.display()), serve);
            }
        }
    }
    Ok(app)
}
