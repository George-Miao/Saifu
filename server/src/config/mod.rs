use std::collections::BTreeMap;
use std::env;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use jiff::{civil::Date, tz::TimeZone};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::banks::{Choice, SetupToken};
use crate::store::Store;

mod initial;

#[cfg(test)]
mod tests;

// Only non-secret runtime settings travel with a ledger handle.
#[derive(Clone, Copy)]
pub(crate) struct Options {
    pub match_days: i64,
    pub auto_match: bool,
    pub auto_account_types: bool,
    pub suggest_bills: bool,
    pub stale_hours: i64,
    pub pending: bool,
    pub sync_hours: i64,
    pub backfill_hours: i64,
    pub backfill_until: i64,
    pub daily_limit: i64,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            match_days: 3,
            auto_match: true,
            auto_account_types: true,
            suggest_bills: true,
            stale_hours: 24,
            pending: true,
            sync_hours: 6,
            backfill_hours: 2,
            backfill_until: 0,
            daily_limit: 20,
        }
    }
}

impl Options {
    // Zero is an unfinished automatic import. Pausing automatic imports must
    // not discard progress or stop an explicit, dated history request.
    pub(crate) fn backfilling(&self, target: i64) -> bool {
        target > 0 || (target == 0 && self.backfill_until >= 0)
    }
}

pub(crate) struct Banking {
    pub key: String,
    pub tokens: Vec<(String, SetupToken)>,
    pub accounts: BTreeMap<String, Choice>,
}

pub(crate) enum Database {
    Sqlite(PathBuf),
    Postgres(String),
}

impl Database {
    pub async fn open(self) -> Result<Store, Box<dyn std::error::Error>> {
        let result = match self {
            Self::Sqlite(path) => {
                std::fs::create_dir_all(
                    path.parent().ok_or("SAIFU_DB must name a database file")?,
                )?;
                Store::sqlite(&path).await
            }
            Self::Postgres(url) => Store::postgres(&url).await,
        };
        result.map_err(|error| error as Box<dyn std::error::Error>)
    }
}

pub(crate) struct Config {
    pub bind: SocketAddr,
    pub web: Option<PathBuf>,
    pub identity: Option<compio_oidc::Config>,
    pub mcp_password: Option<crate::mcp::Password>,
    pub database: Database,
    pub zone: TimeZone,
    pub banking: Option<Banking>,
    pub options: Options,
    pub theme: String,
    pub hide_numbers: bool,
    pub initial: initial::Initial,
}

struct Env(BTreeMap<String, String>);

impl Env {
    fn take(&mut self, key: &str) -> Option<String> {
        self.0.remove(key)
    }
    fn required(&mut self, key: &str) -> Result<String, String> {
        self.take(key)
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| format!("Missing {key}"))
    }
    fn number(&mut self, key: &str, default: i64, min: i64, max: i64) -> Result<i64, String> {
        let Some(value) = self.take(key) else {
            return Ok(default);
        };
        value
            .parse()
            .ok()
            .filter(|number| (min..=max).contains(number))
            .ok_or_else(|| format!("{key} must be a whole number from {min} to {max}"))
    }
    fn flag(&mut self, key: &str, default: bool) -> Result<bool, String> {
        match self.take(key).as_deref() {
            None => Ok(default),
            Some("1" | "true") => Ok(true),
            Some("0" | "false") => Ok(false),
            _ => Err(format!("{key} must be true or false")),
        }
    }
    fn json<T: for<'a> Deserialize<'a> + Default>(&mut self, key: &str) -> Result<T, String> {
        match self.take(key) {
            Some(value) => {
                serde_json::from_str(&value).map_err(|_| format!("Invalid JSON or fields in {key}"))
            }
            None => Ok(T::default()),
        }
    }
    fn identity(&mut self, bind: SocketAddr) -> Result<Option<compio_oidc::Config>, String> {
        if self.flag("SAIFU_LOCAL", false)? {
            if !bind.ip().is_loopback() {
                return Err("Unauthenticated development is restricted to loopback".into());
            }
            if self
                .0
                .keys()
                .any(|name| name.starts_with("SAIFU_OIDC_") || name == "SAIFU_ORIGIN")
            {
                return Err("Use SAIFU_LOCAL=1 only without OIDC or a public origin".into());
            }
            return Ok(None);
        }
        Ok(Some(compio_oidc::Config {
            issuer: self.required("SAIFU_OIDC_ISSUER")?,
            client_id: self.required("SAIFU_OIDC_CLIENT_ID")?,
            client_secret: self.required("SAIFU_OIDC_CLIENT_SECRET")?,
            subject: self.required("SAIFU_OIDC_SUBJECT")?,
            origin: self.required("SAIFU_ORIGIN")?,
            login_ttl: Duration::from_mins(
                self.number("SAIFU_OIDC_LOGIN_MINUTES", 5, 1, 15)? as u64
            ),
            session_ttl: Duration::from_mins(self.number(
                "SAIFU_OIDC_SESSION_MINUTES",
                480,
                1,
                1440,
            )? as u64),
        }))
    }
    fn options(&mut self, zone: &TimeZone) -> Result<Options, String> {
        let mut o = Options::default();
        o.match_days = self.number("SAIFU_MATCH_DAYS", o.match_days, 0, 7)?;
        o.auto_match = self.flag("SAIFU_AUTO_MATCH", o.auto_match)?;
        o.auto_account_types = self.flag("SAIFU_AUTO_ACCOUNT_TYPES", o.auto_account_types)?;
        o.suggest_bills = self.flag("SAIFU_BILL_SUGGESTIONS", o.suggest_bills)?;
        o.sync_hours = self.number("SAIFU_SYNC_HOURS", o.sync_hours, 0, 168)?;
        o.stale_hours = self.number("SAIFU_STALE_HOURS", o.stale_hours, 1, 8760)?;
        o.backfill_hours = self.number("SAIFU_BACKFILL_HOURS", o.backfill_hours, 1, 168)?;
        o.pending = self.flag("SAIFU_SIMPLEFIN_PENDING", o.pending)?;
        o.daily_limit = self.number("SAIFU_SIMPLEFIN_DAILY_LIMIT", o.daily_limit, 2, 24)?;
        o.backfill_until = match self.take("SAIFU_BACKFILL").as_deref() {
            None | Some("auto") => 0,
            Some("off") => -1,
            Some(value) => value
                .parse::<Date>()
                .ok()
                .filter(|d| d.to_string() == value)
                .and_then(|d| d.at(0, 0, 0, 0).to_zoned(zone.clone()).ok())
                .map(|z| z.timestamp().as_second())
                .filter(|s| *s > 0 && *s <= jiff::Timestamp::now().as_second())
                .ok_or("SAIFU_BACKFILL must be auto, off, or a past date after 1970-01-01")?,
        };
        Ok(o)
    }
    fn banking(&mut self) -> Result<Option<Banking>, String> {
        let mut tokens = Vec::new();
        for (key, value) in &self.0 {
            let Some(suffix) = key.strip_prefix("SAIFU_SIMPLEFIN_TOKEN") else {
                continue;
            };
            if !suffix.is_empty()
                && (!suffix.starts_with('_')
                    || suffix.len() < 2
                    || !suffix
                        .bytes()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_'))
            {
                return Err("Use SAIFU_SIMPLEFIN_TOKEN or SAIFU_SIMPLEFIN_TOKEN_<NAME>".into());
            }
            let token = SetupToken::parse(value)
                .map_err(|_| format!("Invalid SimpleFIN setup token in {key}"))?;
            if tokens
                .iter()
                .any(|(_, prior): &(String, SetupToken)| prior.fingerprint == token.fingerprint)
            {
                return Err("The same SimpleFIN setup token was configured twice".into());
            }
            tokens.push((key.clone(), token));
        }
        let accounts: BTreeMap<String, Choice> = self.json("SAIFU_SIMPLEFIN_ACCOUNTS")?;
        for (id, choice) in &accounts {
            if uuid::Uuid::parse_str(id).is_err()
                || !choice.valid()
                || choice.replace.as_ref().is_some_and(|old| {
                    uuid::Uuid::parse_str(old).is_err() || accounts.contains_key(old)
                })
            {
                return Err("Invalid account ID or type in SAIFU_SIMPLEFIN_ACCOUNTS".into());
            }
        }
        let Some(key) = self.take("SAIFU_BANK_KEY") else {
            if !tokens.is_empty() || !accounts.is_empty() {
                return Err("SAIFU_BANK_KEY is required for SimpleFIN configuration".into());
            }
            return Ok(None);
        };
        Ok(Some(Banking {
            key,
            tokens,
            accounts,
        }))
    }
}

impl Config {
    pub fn load() -> Result<Self, String> {
        let mut vars = BTreeMap::new();
        for (key, value) in env::vars_os() {
            if !key.as_encoded_bytes().starts_with(b"SAIFU_") {
                continue;
            }
            let key = key.into_string().map_err(|_| "Invalid SAIFU option name")?;
            let value = value
                .into_string()
                .map_err(|_| format!("Invalid UTF-8 in {key}"))?;
            vars.insert(key, value);
        }
        Self::parse(Env(vars))
    }
    fn parse(mut env: Env) -> Result<Self, String> {
        let bind = env
            .take("SAIFU_BIND")
            .as_deref()
            .unwrap_or("127.0.0.1:5190")
            .parse()
            .map_err(|_| "Invalid SAIFU_BIND socket address")?;
        let identity = env.identity(bind)?;
        let mcp_password = env
            .take("SAIFU_MCP_PASSWORD")
            .as_deref()
            .map(crate::mcp::Password::new)
            .transpose()?;
        let zone = match env.take("SAIFU_TIME_ZONE") {
            Some(name) => TimeZone::get(&name).map_err(|_| "Invalid SAIFU_TIME_ZONE")?,
            None => TimeZone::system(),
        };
        let database = match (env.take("SAIFU_DB"), env.take("SAIFU_POSTGRES_URL")) {
            (Some(_), Some(_)) => return Err("Choose either SAIFU_DB or SAIFU_POSTGRES_URL".into()),
            (None, Some(url)) => Database::Postgres(url),
            (path, None) => {
                Database::Sqlite(path.unwrap_or_else(|| ".data/saifu.sqlite3".into()).into())
            }
        };
        let web = env.take("SAIFU_WEB").map(PathBuf::from);
        let theme = env.take("SAIFU_THEME").unwrap_or_else(|| "system".into());
        if !matches!(theme.as_str(), "system" | "light" | "dark") {
            return Err("SAIFU_THEME must be system, light or dark".into());
        }
        let hide_numbers = env.flag("SAIFU_HIDE_NUMBERS", false)?;
        let options = env.options(&zone)?;
        let banking = env.banking()?;
        let initial = initial::Initial::parse(&mut env, &zone)?;
        Ok(Self {
            bind,
            identity,
            mcp_password,
            zone,
            database,
            web,
            theme,
            hide_numbers,
            options,
            banking,
            initial,
        })
    }
}

pub(crate) fn fingerprint(input: &[u8]) -> String {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    URL_SAFE_NO_PAD.encode(Sha256::digest(input))
}
