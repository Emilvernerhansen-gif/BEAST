#!/usr/bin/env bash
# Secret scan of every snapshot that can reach a commit:
#   1) the full git history,
#   2) the Git index (exactly what the next commit will contain),
#   3) the working tree (staged and unstaged files, untracked files).
# Only the pinned, checksum-verified gitleaks binary is run (scripts/tool.ts).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
gl() { node scripts/tool.ts run gitleaks -- "$@"; }
node scripts/tool.ts verify gitleaks
mkdir -p reports/gate
common=(--no-banner --redact --config .gitleaks.toml --report-format sarif)

echo "gitleaks: history"
gl git "${common[@]}" --report-path reports/gate/gitleaks-history.sarif .

echo "gitleaks: index"
index="$(mktemp -d)"
trap 'rm -rf "$index"' EXIT
git checkout-index --all --prefix="$index/"
gl dir "${common[@]}" --report-path reports/gate/gitleaks-index.sarif "$index"

echo "gitleaks: working tree"
gl dir "${common[@]}" --report-path reports/gate/gitleaks-tree.sarif .
echo "gitleaks: no secrets found in history, index or working tree"
