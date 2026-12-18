use std::io::ErrorKind;
use std::net::SocketAddr;

use compio::net::ToSocketAddrsAsync;
use compio_postgres::{
    AuthenticationPolicy, Connection, ConnectionOptions, Error, QueryLimits, TcpConfig, TcpOptions,
    TlsConfig, TlsConnectConfig, TlsOptions, WireTransport,
};
use percent_encoding::percent_decode_str;
use url::Url;

use crate::Client;

const INVALID_URL: Error = Error::InvalidInput("expected postgres://user:password@host:port/db");

pub(super) async fn open(raw: &str) -> Result<Client, Error> {
    let url = Url::parse(raw).map_err(|_| INVALID_URL)?;
    if !matches!(url.scheme(), "postgres" | "postgresql") || url.fragment().is_some() {
        return Err(INVALID_URL);
    }
    let host = url.host_str().ok_or(INVALID_URL)?.trim_matches(['[', ']']);
    let port = url.port().unwrap_or(5432);
    let database = url.path().strip_prefix('/').ok_or(INVALID_URL)?;
    if database.contains('/') || port == 0 {
        return Err(INVALID_URL);
    }
    let user = decode(url.username())?;
    let database = decode(database)?;
    let auth = AuthenticationPolicy::scram_sha256_auto(decode(url.password().ok_or(INVALID_URL)?)?);
    let tls = tls(&url, host).await?;
    let mut addresses = (host, port).to_socket_addrs_async().await?;
    let first = addresses
        .next()
        .ok_or(Error::InvalidInput("unresolved PostgreSQL host"))?;
    let tcp = TcpOptions::low_latency();
    let options =
        ConnectionOptions::internet_service().with_query_limits(QueryLimits::large_results());
    if let Some(tls) = tls {
        let mut config = TlsConnectConfig::new(first, user, database, auth, tls, tcp, options);
        dial(first, addresses, async |endpoint| {
            config.endpoint = endpoint;
            Connection::connect_tls(&config).await
        })
        .await
    } else {
        let mut config = TcpConfig::new(first, user, database, auth, tcp, options);
        dial(first, addresses, async |endpoint| {
            config.endpoint = endpoint;
            Connection::connect_tcp(&config).await
        })
        .await
    }
}

fn decode(value: &str) -> Result<String, Error> {
    if value.is_empty() {
        return Err(INVALID_URL);
    }
    percent_decode_str(value)
        .decode_utf8()
        .map(|value| value.into_owned())
        .map_err(|_| INVALID_URL)
}

async fn tls(url: &Url, host: &str) -> Result<Option<TlsConfig>, Error> {
    let mut mode = None;
    let mut root = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "sslmode" if mode.is_none() => mode = Some(value),
            "sslrootcert" if root.is_none() => root = Some(value),
            _ => {
                return Err(Error::InvalidInput(
                    "unknown or duplicate PostgreSQL option",
                ));
            }
        }
    }
    let path = match (mode.as_deref(), root) {
        (None | Some("disable"), None) => return Ok(None),
        (None | Some("verify-full"), Some(path)) if !path.is_empty() => path,
        _ => {
            return Err(Error::InvalidInput(
                "use sslmode=disable or verify-full with sslrootcert",
            ));
        }
    };
    let pem = compio::fs::read(path.as_ref()).await?;
    TlsConfig::from_ca_pem_with_provider(
        rustls::crypto::aws_lc_rs::default_provider().into(),
        host,
        &pem,
        TlsOptions::standard(),
    )
    .map(Some)
}

async fn dial<T: WireTransport>(
    mut endpoint: SocketAddr,
    mut remaining: impl Iterator<Item = SocketAddr>,
    mut connect: impl AsyncFnMut(SocketAddr) -> Result<Connection<T>, Error>,
) -> Result<Client, Error> {
    loop {
        match connect(endpoint).await {
            Ok(connection) => return Ok(Client::start(connection)),
            Err(Error::Io(error))
                if matches!(
                    error.kind(),
                    ErrorKind::ConnectionRefused
                        | ErrorKind::NetworkUnreachable
                        | ErrorKind::HostUnreachable
                ) =>
            {
                endpoint = remaining.next().ok_or(Error::Io(error))?;
            }
            Err(error) => return Err(error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[compio::test]
    async fn ambiguous_or_incomplete_tls_settings_never_downgrade() {
        for query in [
            "sslmode=verify-full",
            "sslmode=verify-full&sslrootcert=",
            "sslmode=disable&sslmode=verify-full",
            "sslmode=disable&sslrootcert=ca.pem",
            "sslmode=prefer",
            "ssl_mode=verify-full",
        ] {
            let url = Url::parse(&format!("postgres://localhost/db?{query}")).unwrap();
            assert!(matches!(
                tls(&url, "localhost").await,
                Err(Error::InvalidInput(_))
            ));
        }
    }
}
