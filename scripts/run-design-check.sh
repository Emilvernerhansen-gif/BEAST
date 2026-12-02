#!/usr/bin/env bash
# Design gate: Impeccable's deterministic anti-pattern detector (no LLM).
# 1) source scan of web/public (parses HTML, pattern rules on CSS/JS)
# 2) rendered scan of the served page at desktop and mobile widths (computed styles,
#    contrast, text size), using Playwright's pinned Chromium.
# Exit 2 from the detector means findings; any non-zero fails the gate.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
export IMPECCABLE_NO_TELEMETRY=1 DO_NOT_TRACK=1
detect() { sh .claude/skills/impeccable/scripts/impeccable detect "$@"; }
if [ -z "${CHROME_PATH:-}" ]; then
  CHROME_PATH="$(node -e 'import("@playwright/test").then((m) => console.log(m.chromium.executablePath()))')"
  export CHROME_PATH
fi

echo "design: source scan of web/public"
detect web/public

port=4175
PORT=$port node web/server.ts > /dev/null &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  curl -fs -o /dev/null "http://127.0.0.1:$port/" && break
  sleep 0.1
done
for viewport in 1280x800 390x844; do
  echo "design: rendered scan at $viewport"
  detect --viewport "$viewport" "http://127.0.0.1:$port/"
done
echo "design: no anti-patterns found"
