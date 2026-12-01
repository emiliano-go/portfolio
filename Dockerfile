# Build stage: the site itself. Astro still generates the HTML, CSS, Markdown
# twins and fonts here; the Rust server below is what serves them.
FROM node:22-slim AS builder

ARG KATIB_GITHUB_TOKEN
ENV KATIB_GITHUB_TOKEN=$KATIB_GITHUB_TOKEN

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY requirements-seo.txt ./
RUN python3 -m pip install --no-cache-dir --break-system-packages -r requirements-seo.txt

COPY . .
# `npm run seo` and `scripts/postbuild.sh` regenerate the manifest, the sitemap,
# the Markdown twins and the fonts; the build fails on any SEO payload problem.
RUN npm run build
RUN find dist -name '*.html' -print0 | xargs -0 python3 scripts/validate_html.py

# Rust stage: the server that answers every request.
FROM rust:1-slim AS server

WORKDIR /src
COPY rust/app ./rust/app
RUN cargo build --release --manifest-path rust/app/Cargo.toml

FROM debian:bookworm-slim

COPY --from=server /src/rust/app/target/release/serve-original /usr/local/bin/site
COPY --from=builder /app/dist /srv/site

ENV SITE_DIR=/srv/site \
    SELF_CONTAINED=1 \
    PORT=80

EXPOSE 80

CMD ["site"]
