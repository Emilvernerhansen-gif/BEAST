#!/usr/bin/env bash
# Kept as a stable entry point; the implementation is scripts/run-design-check.ts.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/run-design-check.ts" "$@"
