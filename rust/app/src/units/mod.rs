//! Routes served by Rust. Everything not listed here still falls through to the
//! original in `original.rs`, which the replay keeps honest.

pub mod static_site;

use axum::Router;

use crate::original::Original;

pub fn router() -> Router<Original> {
    Router::new().fallback(static_site::serve)
}
