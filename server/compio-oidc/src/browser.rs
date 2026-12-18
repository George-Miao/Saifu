use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue};
use axum::response::Response;
use openidconnect::CsrfToken;

// Separate limits keep abandoned logins from evicting authenticated sessions.
const LIMIT: usize = 128;

pub(super) struct Tickets<T> {
    name: String,
    attributes: String,
    entries: Mutex<HashMap<String, (Instant, T)>>,
}

impl<T> Tickets<T> {
    pub fn new(name: &str, same_site: &str, secure: bool) -> Self {
        let prefix = if secure { "__Host-" } else { "" };
        let flag = if secure { "; Secure" } else { "" };
        Self {
            name: format!("{prefix}{name}"),
            attributes: format!("Path=/; HttpOnly; SameSite={same_site}{flag}"),
            entries: Mutex::default(),
        }
    }

    fn id<'a>(&self, headers: &'a HeaderMap) -> Option<&'a str> {
        let mut ids = headers
            .get_all(COOKIE)
            .iter()
            .filter_map(|header| header.to_str().ok())
            .flat_map(|cookies| cookies.split(';'))
            .filter_map(|cookie| cookie.trim().split_once('='))
            .filter_map(|(name, value)| (name == self.name).then_some(value));
        let id = ids.next()?;
        ids.next().is_none().then_some(id)
    }

    fn set(&self, response: &mut Response, id: &str, ttl: Duration) {
        let mut value = HeaderValue::from_maybe_shared(format!(
            "{}={id}; {}; Max-Age={}",
            self.name,
            self.attributes,
            ttl.as_secs()
        ))
        .expect("Cookie names, attributes and base64url IDs are header-safe");
        value.set_sensitive(true);
        response.headers_mut().append(SET_COOKIE, value);
    }

    pub fn issue(&self, headers: &HeaderMap, response: &mut Response, ttl: Duration, value: T) {
        let id = CsrfToken::new_random_len(32).into_secret();
        self.set(response, &id, ttl);
        let mut entries = self.entries.lock().unwrap();
        let now = Instant::now();
        if let Some(previous) = self.id(headers) {
            entries.remove(previous);
        }
        entries.retain(|_, (expires, _)| *expires > now);
        if entries.len() == LIMIT {
            let first = entries
                .iter()
                .min_by_key(|(_, (expires, _))| expires)
                .unwrap();
            let key = first.0.clone();
            entries.remove(&key);
        }
        entries.insert(id, (now + ttl, value));
    }

    pub fn valid(&self, headers: &HeaderMap) -> bool {
        let Some(id) = self.id(headers) else {
            return false;
        };
        self.entries
            .lock()
            .unwrap()
            .get(id)
            .is_some_and(|(expires, _)| *expires > Instant::now())
    }

    pub fn take(&self, headers: &HeaderMap) -> Option<T> {
        let id = self.id(headers)?;
        let (expires, value) = self.entries.lock().unwrap().remove(id)?;
        (expires > Instant::now()).then_some(value)
    }

    pub fn clear(&self, headers: &HeaderMap, response: &mut Response) {
        self.take(headers);
        self.set(response, "", Duration::ZERO);
    }
}
