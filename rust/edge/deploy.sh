#!/bin/sh
# Publishes the Rust site to Cloudflare: builds the image, pins it to a tag,
# pushes it to the Cloudflare registry and rolls the Worker onto it.
#
#   TAG=$(git rev-parse --short HEAD) sh rust/edge/deploy.sh
#
# Cloudflare rejects the `latest` tag, so every deploy names its image.
set -eu
TAG="${1:-${TAG:-$(git rev-parse --short HEAD)}}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="registry.cloudflare.com/c1caf470929aad9f6c6f706be191847f/portfolio-rust:${TAG}"

echo "building portfolio-rust:$TAG" >&2
docker build -t "portfolio-rust:$TAG" "$REPO"

echo "pushing $IMAGE" >&2
wrangler containers push "portfolio-rust:$TAG"

# The Worker config names the image, and Cloudflare refuses floating tags, so the
# tag is written into it here.
sed -i "s|image = \"registry.cloudflare.com/[^\"]*\"|image = \"$IMAGE\"|" "$REPO/rust/edge/wrangler.toml"

echo "deploying worker" >&2
cd "$REPO/rust/edge" && wrangler deploy
