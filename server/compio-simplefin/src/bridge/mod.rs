use std::fmt;
use std::time::Duration;

use base64::prelude::{BASE64_STANDARD, Engine};
use compio::rustls::ClientConfig;
use compio::time::timeout;
use cyper::{Client, RequestBuilder, redirect};
use futures_util::TryStreamExt;
use rustls_platform_verifier::ConfigVerifierExt;

use crate::Feed;

const MAX_URL: usize = 8 * 1024;
const MAX_FEED: usize = 32 * 1024 * 1024;
const MAX_WINDOW: i64 = 90 * 86_400;

/// Failures never contain a token, URL, response body or underlying client error.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    InvalidToken,
    ClaimRejected,
    ClaimFailed,
    InvalidAccess,
    InvalidWindow,
    AccessDenied,
    PaymentRequired,
    RateLimited,
    Unavailable,
    InvalidResponse,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidToken => "Enter a valid SimpleFIN Bridge setup token.",
            Self::ClaimRejected => {
                "SimpleFIN rejected this setup token. Someone else may have claimed it. \
                 Disable it in SimpleFIN Bridge and create a new token."
            }
            Self::ClaimFailed => {
                "SimpleFIN setup failed. The token may be compromised. \
                 Disable it in SimpleFIN Bridge before creating another."
            }
            Self::InvalidAccess => {
                "The SimpleFIN access URL is invalid. Reconnect SimpleFIN Bridge."
            }
            Self::InvalidWindow => "Choose a SimpleFIN date range of up to 90 days.",
            Self::AccessDenied => "SimpleFIN access was denied. Reconnect SimpleFIN Bridge.",
            Self::PaymentRequired => {
                "Check your SimpleFIN Bridge subscription to continue syncing."
            }
            Self::RateLimited => "SimpleFIN's request limit was reached. Try again later.",
            Self::Unavailable => "SimpleFIN Bridge is unavailable. Try again later.",
            Self::InvalidResponse => "SimpleFIN Bridge returned an invalid response.",
        })
    }
}

impl std::error::Error for Error {}

impl From<cyper::Error> for Error {
    fn from(_: cyper::Error) -> Self {
        Self::Unavailable
    }
}

/// A validated Bridge setup token, consumed by its single claim attempt.
pub struct Token(String);

impl Token {
    pub fn parse(token: &str) -> Result<Self, Error> {
        claim_url(token).map(Self)
    }

    /// Encrypt the returned access URL before storage. Never retry a failed claim.
    pub async fn claim(self) -> Result<String, Error> {
        let request = client()?.post(self.0)?.header("content-length", "0")?;
        let body = receive(request, MAX_URL)
            .await
            .map_err(|failure| match failure.error {
                Error::AccessDenied => Error::ClaimRejected,
                _ => Error::ClaimFailed,
            })?;
        let mut access = String::from_utf8(body).map_err(|_| Error::ClaimFailed)?;
        access.truncate(access.trim_end_matches(['\r', '\n']).len());
        Access::parse(&access).ok_or(Error::ClaimFailed)?;
        Ok(access)
    }
}

/// The public part of an accounts request. The end timestamp is exclusive.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Request {
    pub start: i64,
    pub end: i64,
    pub pending: bool,
}

impl fmt::Display for Request {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let pending = if self.pending { "&pending=1" } else { "" };
        write!(
            f,
            "/simplefin/accounts?version=2{pending}&start-date={}&end-date={}",
            self.start, self.end
        )
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Failure {
    pub error: Error,
    pub status: Option<u16>,
}

impl From<Error> for Failure {
    fn from(error: Error) -> Self {
        Self {
            error,
            status: None,
        }
    }
}

impl Request {
    /// A successful HTTP response can still carry data quality warnings.
    pub async fn fetch(self, access: &str) -> Result<Feed, Failure> {
        let access = Access::parse(access).ok_or(Error::InvalidAccess)?;
        let request = access.accounts(self)?;
        let body = receive(request, MAX_FEED).await?;
        Feed::parse(&body, self.start..self.end).map_err(|_| Failure {
            error: Error::InvalidResponse,
            status: Some(200),
        })
    }
}

// Validate the literal Bridge grammar before a URL parser can normalize a host or path.
fn bridge(host: &str) -> bool {
    matches!(host, "bridge.simplefin.org" | "beta-bridge.simplefin.org")
}

fn valid_key(key: &str) -> bool {
    !matches!(key, "" | "." | "..")
        && key.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~' | b'+' | b'=')
        })
}

fn claim_url(token: &str) -> Result<String, Error> {
    let token = token.trim_ascii();
    if token.len() > MAX_URL {
        return Err(Error::InvalidToken);
    }
    let bytes = BASE64_STANDARD
        .decode(token)
        .map_err(|_| Error::InvalidToken)?;
    let url = String::from_utf8(bytes).map_err(|_| Error::InvalidToken)?;
    let (host, key) = url
        .strip_prefix("https://")
        .and_then(|url| url.split_once("/simplefin/claim/"))
        .ok_or(Error::InvalidToken)?;
    if !bridge(host) || !valid_key(key) {
        return Err(Error::InvalidToken);
    }
    Ok(url)
}

struct Access<'a> {
    host: &'a str,
    user: &'a str,
    password: &'a str,
}

impl<'a> Access<'a> {
    fn parse(url: &'a str) -> Option<Self> {
        if url.len() > MAX_URL {
            return None;
        }
        let (credentials, host) = url
            .strip_prefix("https://")?
            .strip_suffix("/simplefin")?
            .split_once('@')?;
        let (user, password) = credentials.split_once(':')?;
        if !bridge(host) || !valid_key(user) || !valid_key(password) {
            return None;
        }
        Some(Self {
            host,
            user,
            password,
        })
    }

    fn accounts(self, request: Request) -> Result<RequestBuilder, Error> {
        if !(1..=MAX_WINDOW).contains(&request.end.saturating_sub(request.start)) {
            return Err(Error::InvalidWindow);
        }
        // Only the sensitive Basic header receives credentials, never the request URI.
        let url = format!("https://{}{request}", self.host);
        Ok(client()?
            .get(url)?
            .basic_auth(self.user, Some(self.password))?)
    }
}

fn client() -> Result<Client, Error> {
    // Cyper's default TLS config enables key logging when SSLKEYLOGFILE is set.
    let tls = ClientConfig::with_platform_verifier().map_err(|_| Error::Unavailable)?;
    Ok(Client::builder()
        .use_rustls(tls.into())
        .no_proxy()
        .redirect(redirect::Policy::none())
        .build()?)
}

fn check_status(status: u16) -> Result<(), Error> {
    match status {
        200 => Ok(()),
        401 | 403 => Err(Error::AccessDenied),
        402 => Err(Error::PaymentRequired),
        429 => Err(Error::RateLimited),
        _ => Err(Error::Unavailable),
    }
}

async fn receive(request: RequestBuilder, limit: usize) -> Result<Vec<u8>, Failure> {
    let mut status = None;
    let result = timeout(Duration::from_secs(60), async {
        let mut response = request.send().await?;
        let code = response.status().as_u16();
        status = Some(code);
        check_status(code)?;
        let length = response.content_length().unwrap_or(0);
        if length > limit as u64 {
            return Err(Error::InvalidResponse);
        }
        let mut body = Vec::with_capacity(length as usize);
        while let Some(chunk) = response.try_next().await? {
            if chunk.len() > limit - body.len() {
                return Err(Error::InvalidResponse);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(body)
    })
    .await
    .unwrap_or(Err(Error::Unavailable));
    result.map_err(|error| Failure { error, status })
}

#[cfg(test)]
mod tests;
