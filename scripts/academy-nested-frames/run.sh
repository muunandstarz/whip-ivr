#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO="${ACADEMY_REPO:-$HERE/../..}"
PORT="${ACADEMY_FIXTURE_PORT:-31421}"
OUTPUT="${TMPDIR:-/tmp}/academy-nested-frames"
while (($#)); do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --output-dir) OUTPUT="$2"; shift 2 ;;
    *) echo "Usage: $0 [--repo PATH] [--port APP_PORT] [--output-dir PATH]" >&2; exit 2 ;;
  esac
done
mkdir -p "$OUTPUT"
REPO="$(cd "$REPO" && pwd)"
# Separate, clean-environment local process: never inherit real credentials.
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test \
  "$REPO/node_modules/.bin/tsx" --tsconfig "$REPO/tsconfig.json" "$HERE/fixture.mts" --repo "$REPO" --port "$PORT" \
  > "$OUTPUT/fixture.log" 2>&1 &
PID=$!
cleanup() { kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM
for ((i=0;i<30;i++)); do
  if grep -q ACADEMY_FIXTURE_READY "$OUTPUT/fixture.log"; then
    python3 "$HERE/regression.py" --repo "$REPO" --port "$PORT" --output-dir "$OUTPUT" 2>&1 | tee "$OUTPUT/run.log"
    exit "${PIPESTATUS[0]}"
  fi
  if ! kill -0 "$PID" 2>/dev/null; then cat "$OUTPUT/fixture.log" >&2; exit 1; fi
  sleep 1
done
echo 'Fixture did not become ready; inspect fixture.log' >&2
exit 1
