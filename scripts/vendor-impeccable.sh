#!/usr/bin/env bash
# Reproducibly vendors the Impeccable skill at the commit pinned in third_party/lock.json.
# Usage: bash scripts/vendor-impeccable.sh
# Copies the per-harness builds (Claude Code: .claude/skills, Codex: .agents/skills) plus
# LICENSE and NOTICE, then rewrites the integrity manifest. Refuses on commit mismatch.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
repo=$(node -e 'console.log(require("./third_party/lock.json").impeccable.repository)')
tag=$(node -e 'console.log(require("./third_party/lock.json").impeccable.tag)')
commit=$(node -e 'console.log(require("./third_party/lock.json").impeccable.commit)')
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$tag" "$repo" "$work/src"
actual=$(git -C "$work/src" rev-parse HEAD)
if [ "$actual" != "$commit" ]; then
  echo "vendor-impeccable: tag $tag resolves to $actual, lock pins $commit. Refusing." >&2
  exit 1
fi
for dest in .claude/skills/impeccable .agents/skills/impeccable; do
  rm -rf "$dest"
  mkdir -p "$(dirname "$dest")"
  cp -R "$work/src/$dest" "$dest"
done
mkdir -p third_party/impeccable
cp "$work/src/LICENSE" third_party/impeccable/LICENSE
cp "$work/src/NOTICE.md" third_party/impeccable/NOTICE.md
node scripts/third-party-manifest.ts --write
echo "vendor-impeccable: vendored $tag ($commit)"
