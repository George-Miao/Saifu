//! Read-only SimpleFIN Bridge v2 requests on a local Compio runtime.

#![forbid(unsafe_code)]

mod bridge;
mod feed;

pub use bridge::{Error, Failure, Request, Token};
pub use feed::{Account, Errors, Feed, Transaction};
