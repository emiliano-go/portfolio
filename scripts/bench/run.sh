#!/bin/sh
# Load-speed comparison between two builds, in headless Chromium.
#
# Serves each build through the same gzip server, throttles to Slow 4G plus 4x
# CPU, disables the cache, and reports the median of RUNS navigations per page.
#
#   sh scripts/bench/run.sh [--against <other-dist>] [--pages /en/,/es/] [--runs 5]
#
# With no --against, only the current build is measured (a single baseline).
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OTHER=""
PAGES="${PAGES:-/en/,/en/projects/,/en/work/easeo/,/es/}"
RUNS="${RUNS:-5}"

while [ $# -gt 0 ]; do
  case "$1" in
    --against) OTHER="$2"; shift 2 ;;
    --pages) PAGES="$2"; shift 2 ;;
    --runs) RUNS="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$OTHER" ]; then
  echo "bench: pass --against <dist> to compare two builds" >&2
  exit 2
fi

node "$ROOT/scripts/bench/server.mjs" "$OTHER" 8130 >/dev/null 2>&1 & A=$!
node "$ROOT/scripts/bench/server.mjs" "$ROOT/dist" 8131 >/dev/null 2>&1 & B=$!
trap 'kill $A $B 2>/dev/null || true' EXIT INT TERM
sleep 2
cd "$ROOT"
RUNS="$RUNS" PAGES="$PAGES" node scripts/bench/bench.mjs
