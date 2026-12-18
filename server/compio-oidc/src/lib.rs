//! Single-owner OpenID Connect for Axum routers served on Compio.

mod browser;
mod provider;
mod routes;

pub use provider::Config;
pub use provider::oauth::{Denial, OAuth};
pub use routes::Auth;
