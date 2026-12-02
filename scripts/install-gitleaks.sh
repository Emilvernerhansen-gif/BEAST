#!/usr/bin/env bash
# Installs the gitleaks version pinned in third_party/lock.json into tools/bin, verifying
# the release archive and the extracted binary against their pinned SHA-256. Idempotent.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/tool.ts" install gitleaks
