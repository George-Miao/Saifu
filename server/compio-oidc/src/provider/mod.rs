use std::error::Error;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use openidconnect::core::{CoreAuthenticationFlow, CoreClient, CoreClientAuthMethod};
use openidconnect::url::Url;
use openidconnect::{
    AccessTokenHash, AuthType, AuthorizationCode, ClientId, ClientSecret, CsrfToken,
    EndpointMaybeSet, EndpointNotSet, EndpointSet, IssuerUrl, Nonce, OAuth2TokenResponse,
    PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, TokenResponse,
};

mod http;
pub(super) mod oauth;

/// One confidential client and the only subject allowed to sign in at this issuer.
pub struct Config {
    pub issuer: String,
    pub client_id: String,
    pub client_secret: String,
    pub subject: String,
    pub origin: String,
    pub login_ttl: Duration,
    pub session_ttl: Duration,
}

type Client = CoreClient<
    EndpointSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointSet,
    EndpointMaybeSet,
>;

pub(super) struct Provider {
    client: Client,
    transport: http::Transport,
    subject: String,
    pub issuer: IssuerUrl,
    pub origin: String,
    pub oauth: Option<Arc<oauth::OAuth>>,
}

pub(super) struct Login {
    pub state: CsrfToken,
    nonce: Nonce,
    verifier: PkceCodeVerifier,
}

fn auth_type(methods: Option<&Vec<CoreClientAuthMethod>>) -> Option<AuthType> {
    match methods {
        None => Some(AuthType::BasicAuth),
        Some(methods) if methods.contains(&CoreClientAuthMethod::ClientSecretBasic) => {
            Some(AuthType::BasicAuth)
        }
        Some(methods) if methods.contains(&CoreClientAuthMethod::ClientSecretPost) => {
            Some(AuthType::RequestBody)
        }
        Some(_) => None,
    }
}

impl Provider {
    pub async fn discover(config: Config, callback: &str) -> Result<Self, Box<dyn Error>> {
        if config.client_id.trim().is_empty()
            || config.client_secret.trim().is_empty()
            || config.subject.trim().is_empty()
        {
            return Err("OIDC client ID, secret and owner subject are required".into());
        }
        let origin = Url::parse(&config.origin)?;
        if !http::allowed(&origin, true) || origin.path() != "/" || origin.query().is_some() {
            return Err("Invalid application origin; use HTTPS or loopback HTTP".into());
        }
        let origin = origin.origin().ascii_serialization();
        let redirect = RedirectUrl::new(format!("{origin}{callback}"))?;
        let issuer = IssuerUrl::new(config.issuer)?;
        if !http::allowed(issuer.url(), true) || issuer.url().query().is_some() {
            return Err("Invalid OIDC issuer; use HTTPS or loopback HTTP".into());
        }
        let loopback_http = issuer.url().scheme() == "http";
        let transport = http::Transport::new(loopback_http)?;
        let metadata = oauth::Metadata::discover_async(issuer.clone(), &transport.client()?)
            .await
            .map_err(|_| "OIDC discovery or signing key retrieval failed")?;
        let token = metadata
            .token_endpoint()
            .ok_or("Missing OIDC token endpoint")?;
        if !http::allowed(metadata.authorization_endpoint().url(), loopback_http)
            || !http::allowed(token.url(), loopback_http)
        {
            return Err("Invalid OIDC authorization or token endpoint".into());
        }
        let auth = auth_type(metadata.token_endpoint_auth_methods_supported())
            .ok_or("OIDC provider does not accept client secrets")?;
        let oauth = metadata
            .additional_metadata()
            .verifier(
                &config.client_id,
                &config.client_secret,
                &config.subject,
                &issuer,
                &transport,
            )
            .map(Arc::new);
        let token = token.clone();
        let client = CoreClient::from_provider_metadata(
            metadata,
            ClientId::new(config.client_id),
            Some(ClientSecret::new(config.client_secret)),
        )
        .set_token_uri(token)
        .set_auth_type(auth)
        .set_redirect_uri(redirect);
        Ok(Self {
            client,
            transport,
            subject: config.subject,
            issuer,
            origin,
            oauth,
        })
    }

    pub fn start(&self) -> (Url, Login) {
        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let (url, state, nonce) = self
            .client
            .authorize_url(
                CoreAuthenticationFlow::AuthorizationCode,
                CsrfToken::new_random,
                Nonce::new_random,
            )
            .set_pkce_challenge(challenge)
            .url();
        let login = Login {
            state,
            nonce,
            verifier,
        };
        (url, login)
    }

    pub async fn verify(&self, code: AuthorizationCode, login: Login) -> Option<Duration> {
        let tokens = self
            .client
            .exchange_code(code)
            .set_pkce_verifier(login.verifier)
            .request_async(&self.transport.client().ok()?)
            .await
            .ok()?;
        let id = tokens.id_token()?;
        let verifier = self.client.id_token_verifier();
        let claims = id.claims(&verifier, &login.nonce).ok()?;
        if claims.subject().as_str() != self.subject
            || claims
                .authorized_party()
                .is_some_and(|party| party != self.client.client_id())
        {
            return None;
        }
        if let Some(expected) = claims.access_token_hash() {
            let actual = AccessTokenHash::from_token(
                tokens.access_token(),
                id.signing_alg().ok()?,
                id.signing_key(&verifier).ok()?,
            )
            .ok()?;
            if actual != *expected {
                return None;
            }
        }
        let remaining = SystemTime::from(claims.expiration())
            .duration_since(SystemTime::now())
            .ok()?;
        (remaining.as_secs() > 0).then_some(remaining)
    }
}
