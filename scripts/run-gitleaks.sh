#!/usr/bin/env bash
# Secret scan of every snapshot that can reach a commit:
#   1) the full git history,
#   2) the Git index: the raw staged blobs (exactly what the next commit will contain),
#      read with git cat-file, so checkout/smudge filters cannot hide content,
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

echo "gitleaks: index (raw staged blobs, no checkout filters)"
index="$(mktemp -d)"
trap 'rm -rf "$index"' EXIT
node scripts/export-index.ts "$index"
gl dir "${common[@]}" --report-path reports/gate/gitleaks-index.sarif "$index"

echo "gitleaks: working tree"
gl dir "${common[@]}" --report-path reports/gate/gitleaks-tree.sarif .
echo "gitleaks: no secrets found in history, index or working tree"
