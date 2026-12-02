#!/usr/bin/env bash
# Secret scan: full git history plus the current working tree (staged and
# unstaged files), so a secret is caught before it is ever committed.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
bin="tools/bin/gitleaks"
[ -x "$bin" ] || bash scripts/install-gitleaks.sh
mkdir -p reports/gate
"$bin" git --no-banner --redact --config .gitleaks.toml --report-format sarif --report-path reports/gate/gitleaks-history.sarif .
"$bin" dir --no-banner --redact --config .gitleaks.toml --report-format sarif --report-path reports/gate/gitleaks-tree.sarif .
echo "gitleaks: no secrets found in history or working tree"
