#!/bin/sh
# Starts the original site the way production serves it: the nginx image built
# from this repository, which is what scripts/bench and the recording compare
# against. rust-anything passes the port as the first argument (from {port})
# or in PORT.
set -eu
PORT="${1:-${PORT:-8080}}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if ! docker image inspect portfolio-orig >/dev/null 2>&1; then
  echo "serve-original: building portfolio-orig (first run only)" >&2
  docker build -t portfolio-orig "$REPO" >&2
fi

exec docker run --rm -p "127.0.0.1:${PORT}:80" portfolio-orig
