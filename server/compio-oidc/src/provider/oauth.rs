use std::sync::Arc;
use std::time::SystemTime;

use openidconnect::core::{
    CoreAuthDisplay, CoreClaimName, CoreClaimType, CoreClient, CoreClientAuthMethod, CoreGrantType,
    CoreJsonWebKey, CoreJsonWebKeySet, CoreJweContentEncryptionAlgorithm,
    CoreJweKeyManagementAlgorithm, CoreResponseMode, CoreResponseType, CoreSubjectIdentifierType,
    CoreTokenIntrospectionResponse, CoreTokenType,
};
use openidconnect::{
    AccessToken, AdditionalProviderMetadata, ClientId, ClientSecret, EndpointNotSet, EndpointSet,
    IntrospectionUrl, IssuerUrl, ProviderMetadata, TokenIntrospectionResponse,
};
use serde::{Deserialize, Serialize};

use super::{auth_type, http};

// Extend the same discovery response used for browser login, not a client-supplied URL.
pub(super) type Metadata = ProviderMetadata<
    Introspection,
    CoreAuthDisplay,
    CoreClientAuthMethod,
    CoreClaimName,
    CoreClaimType,
    CoreGrantType,
    CoreJweContentEncryptionAlgorithm,
    CoreJweKeyManagementAlgorithm,
    CoreJsonWebKey,
    CoreResponseMode,
    CoreResponseType,
    CoreSubjectIdentifierType,
>;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Introspection {
    introspection_endpoint: Option<String>,
    introspection_endpoint_auth_methods_supported: Option<Vec<CoreClientAuthMethod>>,
}

impl AdditionalProviderMetadata for Introspection {}

impl Introspection {
    pub(super) fn verifier(
        &self,
        id: &str,
        secret: &str,
        subject: &str,
        issuer: &IssuerUrl,
        transport: &http::Transport,
    ) -> Option<OAuth> {
        let endpoint = IntrospectionUrl::new(self.introspection_endpoint.clone()?).ok()?;
        if !http::allowed(endpoint.url(), issuer.url().scheme() == "http") {
            return None;
        }
        let auth = auth_type(self.introspection_endpoint_auth_methods_supported.as_ref())?;
        let client = CoreClient::new(
            ClientId::new(id.to_owned()),
            issuer.clone(),
            CoreJsonWebKeySet::default(),
        )
        .set_client_secret(ClientSecret::new(secret.to_owned()))
        .set_introspection_url(endpoint)
        .set_auth_type(auth);
        Some(OAuth {
            client,
            transport: transport.clone(),
            issuer: issuer.clone(),
            subject: subject.to_owned(),
        })
    }
}

/// Verifies access tokens at the configured issuer, independently of browser sessions.
pub struct OAuth {
    client: CoreClient<EndpointNotSet, EndpointNotSet, EndpointSet>,
    transport: http::Transport,
    issuer: IssuerUrl,
    subject: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Denial {
    InvalidToken,
    InsufficientScope,
    Unavailable,
}

impl OAuth {
    pub fn issuer(&self) -> &str {
        self.issuer.as_str()
    }

    async fn introspect(
        &self,
        token: AccessToken,
    ) -> Result<CoreTokenIntrospectionResponse, Denial> {
        let client = self.transport.client().map_err(|_| Denial::Unavailable)?;
        self.client
            .introspect(&token)
            .set_token_type_hint("access_token")
            .request_async(&client)
            .await
            .map_err(|_| Denial::Unavailable)
    }

    /// Check every request so revocation takes effect without a local token cache.
    pub async fn authorize(
        self: &Arc<Self>,
        token: &str,
        audience: &str,
        scope: &str,
    ) -> Result<(), Denial> {
        let token = AccessToken::new(token.to_owned());
        let verifier = self.clone();
        let claims = compio::runtime::spawn(async move { verifier.introspect(token).await })
            .await
            .map_err(|_| Denial::Unavailable)??;
        let now = SystemTime::now();
        if !claims.active()
            || claims.token_type() != Some(&CoreTokenType::Bearer)
            || claims.iss() != Some(self.issuer())
            || claims.sub() != Some(self.subject.as_str())
            || !claims
                .aud()
                .is_some_and(|aud| aud.iter().any(|a| a == audience))
            || claims.exp().is_none_or(|exp| SystemTime::from(exp) <= now)
            || claims.nbf().is_some_and(|nbf| SystemTime::from(nbf) > now)
        {
            return Err(Denial::InvalidToken);
        }
        if !claims
            .scopes()
            .is_some_and(|scopes| scopes.iter().any(|s| s.as_str() == scope))
        {
            return Err(Denial::InsufficientScope);
        }
        Ok(())
    }
}
