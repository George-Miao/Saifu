use std::io;
use std::sync::Arc;
use std::time::Duration;

use compio::rustls::ClientConfig;
use compio::time::timeout;
use futures_util::StreamExt;
use openidconnect::http::header::AUTHORIZATION;
use openidconnect::url::{Host, Url};
use openidconnect::{AsyncHttpClient, HttpRequest, HttpResponse};
use rustls_platform_verifier::ConfigVerifierExt;

const RESPONSE_LIMIT: usize = 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(10);

pub(super) fn allowed(url: &Url, loopback_http: bool) -> bool {
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return false;
    }
    match url.scheme() {
        "https" => url.has_host(),
        "http" if loopback_http => match url.host() {
            Some(Host::Domain("localhost")) => true,
            Some(Host::Ipv4(ip)) => ip.is_loopback(),
            Some(Host::Ipv6(ip)) => ip.is_loopback(),
            _ => false,
        },
        _ => false,
    }
}

#[derive(Clone)]
pub(super) struct Transport {
    tls: Arc<ClientConfig>,
    loopback_http: bool,
}

impl Transport {
    pub fn new(loopback_http: bool) -> Result<Self, compio::rustls::Error> {
        // Cyper's default TLS config also enables environment-driven key logging.
        let tls = ClientConfig::with_platform_verifier()?;
        Ok(Self {
            tls: Arc::new(tls),
            loopback_http,
        })
    }

    pub fn client(&self) -> cyper::Result<impl for<'a> AsyncHttpClient<'a, Error = io::Error>> {
        let client = cyper::Client::builder()
            .use_rustls(self.tls.clone())
            .no_proxy()
            .redirect(cyper::redirect::Policy::none())
            .build()?;
        let loopback_http = self.loopback_http;
        Ok(move |request| send(client.clone(), loopback_http, request))
    }
}

async fn send(
    client: cyper::Client,
    loopback_http: bool,
    request: HttpRequest,
) -> io::Result<HttpResponse> {
    let (mut parts, body) = request.into_parts();
    let url = Url::parse(&parts.uri.to_string()).map_err(io::Error::other)?;
    // Discovery fetches the advertised JWKS before returning the metadata.
    if !allowed(&url, loopback_http) {
        return Err(io::Error::other("Invalid OIDC endpoint"));
    }
    if let Some(value) = parts.headers.get_mut(AUTHORIZATION) {
        value.set_sensitive(true);
    }
    let mut request = cyper::Request::new(parts.method, url);
    *request.headers_mut() = parts.headers;
    *request.body_mut() = body.into();

    timeout(TIMEOUT, async {
        let mut response = client.execute(request).await.map_err(io::Error::other)?;
        let mut result = HttpResponse::default();
        *result.status_mut() = response.status();
        *result.headers_mut() = std::mem::take(response.headers_mut());
        while let Some(chunk) = response.next().await {
            let chunk = chunk.map_err(io::Error::other)?;
            if result.body().len() + chunk.len() > RESPONSE_LIMIT {
                return Err(io::Error::other("OIDC response too large"));
            }
            result.body_mut().extend_from_slice(&chunk);
        }
        Ok(result)
    })
    .await
    .map_err(|_| io::ErrorKind::TimedOut)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_is_only_permitted_on_loopback_without_a_tls_downgrade() {
        for host in ["localhost", "127.0.0.1", "[::1]"] {
            let url = Url::parse(&format!("http://{host}:8000/keys")).unwrap();
            assert!(allowed(&url, true));
            assert!(!allowed(&url, false));
        }
        for url in [
            "http://localhost.example",
            "http://192.0.2.1",
            "http://example.org@localhost",
            "https://user@example.org",
            "file:///keys",
        ] {
            assert!(!allowed(&Url::parse(url).unwrap(), true));
        }
    }
}
