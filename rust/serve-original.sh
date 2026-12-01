#!/bin/sh
# Starts the ORIGINAL site, the one this port is measured against.
#
# The original is the nginx image from the last commit before the Rust server
# replaced it, so re-recording still compares against what production used to do
# instead of against the port itself. rust-anything passes the port as the first
# argument (from {port}) or in PORT.
set -eu
PORT="${1:-${PORT:-8080}}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
REV="${ORIGINAL_REV:-ac88ad1}"

if ! docker image inspect portfolio-orig >/dev/null 2>&1; then
  echo "serve-original: building portfolio-orig from $REV (first run only)" >&2
  STAGE="$(mktemp -d)"
  trap 'rm -rf "$STAGE"' EXIT
  git -C "$REPO" archive "$REV" | tar -x -C "$STAGE"
  docker build -t portfolio-orig "$STAGE" >&2
fi

exec docker run --rm -p "127.0.0.1:${PORT}:80" portfolio-orig
