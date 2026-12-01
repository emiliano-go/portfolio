//! Serves the built site from `dist/`: the first unit of the port.
//!
//! Every header here was read off the recorded contract in `rust/app-cases/http`,
//! which was captured from the nginx image this project deploys today. Content
//! negotiation for Markdown mirrors the `text/markdown` rewrite the old server
//! does: a request that asks for Markdown gets the prebuilt `.md` twin.

use std::path::{Path, PathBuf};

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};

use crate::original::{self, Original};

const CSP: &str = "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com";
const LINK: &str = "</.well-known/api-catalog>; rel=\"api-catalog\"; type=\"application/linkset+json\", </.well-known/ai-catalog.json>; rel=\"describedby\"; type=\"application/json\", </openapi.json>; rel=\"service-desc\"; type=\"application/vnd.oai.openapi+json\", </api.md>; rel=\"service-doc\"; type=\"text/markdown\", </.well-known/mcp/server-card.json>; rel=\"service-meta\"; type=\"application/mcp-server-card+json\", </llms.txt>; rel=\"alternate\"; type=\"text/markdown\"";
const HSTS: &str = "max-age=31536000; includeSubDomains; preload";

/// Content types the old server compresses, so they carry `Accept-Encoding` in `Vary`.
fn is_compressible(content_type: &str) -> bool {
    matches!(
        content_type,
        "text/html" | "text/css" | "application/javascript" | "application/json" | "image/svg+xml"
    )
}

fn content_type(path: &Path) -> &'static str {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name == "api-catalog" {
        return "application/linkset+json";
    }
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html",
        "css" => "text/css",
        "js" | "mjs" => "application/javascript",
        "json" => "application/json",
        // nginx's mime.types does not know these two, and serves them as shown.
        "webmanifest" => "application/octet-stream",
        "xml" => "text/xml",
        "txt" => "text/plain",
        "md" => "text/markdown",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn site_root() -> PathBuf {
    std::env::var_os("SITE_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("dist"))
}

fn http_date(meta: &std::fs::Metadata) -> String {
    // Last-Modified is compared as a wildcard; a real HTTP date keeps it honest.
    let modified = meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH);
    let secs = modified
        .duration_since(std::time::SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    httpdate_from_unix(secs)
}

fn httpdate_from_unix(secs: u64) -> String {
    // Days since the epoch to a civil date, so we need no date dependency.
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let (y, mo, d) = civil_from_days(days as i64);
    const WDAY: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
    const MON: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    format!(
        "{}, {:02} {} {:04} {:02}:{:02}:{:02} GMT",
        WDAY[(days % 7) as usize],
        d,
        MON[(mo - 1) as usize],
        y,
        h,
        m,
        s
    )
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn common_headers(response: &mut Response) {
    let headers = response.headers_mut();
    let set = |h: &mut axum::http::HeaderMap, name: header::HeaderName, value: &str| {
        if let Ok(v) = HeaderValue::from_str(value) {
            h.insert(name, v);
        }
    };
    set(headers, header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    set(headers, header::CONTENT_SECURITY_POLICY, CSP);
    set(headers, header::LINK, LINK);
    set(
        headers,
        header::HeaderName::from_static("permissions-policy"),
        "camera=(), microphone=(), geolocation=(), payment=()",
    );
    set(headers, header::REFERRER_POLICY, "strict-origin-when-cross-origin");
    set(headers, header::STRICT_TRANSPORT_SECURITY, HSTS);
    set(headers, header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    set(headers, header::X_FRAME_OPTIONS, "DENY");
}

fn not_found(root: &Path) -> Response {
    // The old server answers every miss with the English 404 page, for every
    // locale: `error_page 404 /en/404/index.html` in its nginx.conf. It carries
    // an ETag but no Last-Modified or Accept-Ranges, so neither do we.
    let page = root.join("en/404/index.html");
    let body = std::fs::read(&page).unwrap_or_default();
    let len = body.len();
    let mut response = (StatusCode::NOT_FOUND, Body::from(body)).into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html"));
    headers.insert(header::VARY, HeaderValue::from_static("Accept-Encoding, Accept"));
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&format!("\"{len:x}-404\"")).unwrap(),
    );
    common_headers(&mut response);
    response
}

fn wants_markdown(req: &Request) -> bool {
    req.headers()
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.to_ascii_lowercase().contains("text/markdown"))
        .unwrap_or(false)
}

fn resolve(root: &Path, path: &str, markdown: bool) -> Option<PathBuf> {
    let rel = path.trim_start_matches('/');
    let base = root.join(rel);
    let directory = path.ends_with('/') || rel.is_empty();

    if markdown {
        // The Markdown twin sits next to the page's index.html, or beside a file.
        let twin = if directory {
            base.join("index.md")
        } else {
            base.with_extension("md")
        };
        return twin.is_file().then_some(twin);
    }

    if directory {
        let index = base.join("index.html");
        return index.is_file().then_some(index);
    }
    if base.is_file() {
        return Some(base);
    }
    let index = base.join("index.html");
    index.is_file().then_some(index)
}

pub async fn serve(State(original): State<Original>, req: Request) -> Response {
    let root = site_root();
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let markdown = wants_markdown(&req);

    let Some(file) = resolve(&root, &path, markdown) else {
        // Kept as a safety net for deployments that opt in; replay runs without it.
        if std::env::var_os("KEEP_FALLBACK").is_some() {
            return original::proxy(State(original), req).await;
        }
        return not_found(&root);
    };

    let Ok(meta) = std::fs::metadata(&file) else {
        return not_found(&root);
    };
    let Ok(bytes) = std::fs::read(&file) else {
        return not_found(&root);
    };

    let kind = content_type(&file);
    let vary = if is_compressible(kind) {
        "Accept-Encoding, Accept"
    } else {
        "Accept"
    };

    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from(bytes)
    };
    let mut response = (StatusCode::OK, body).into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    headers.insert(header::VARY, HeaderValue::from_static(vary));
    headers.insert(
        header::ACCEPT_RANGES,
        HeaderValue::from_static("bytes"),
    );
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&format!("\"{:x}-{:x}\"", meta.len(), 0)).unwrap(),
    );
    if let Ok(v) = HeaderValue::from_str(&http_date(&meta)) {
        headers.insert(header::LAST_MODIFIED, v);
    }
    if method == Method::HEAD {
        headers.insert(
            header::CONTENT_LENGTH,
            HeaderValue::from_str(&meta.len().to_string()).unwrap(),
        );
    }
    common_headers(&mut response);
    response
}
