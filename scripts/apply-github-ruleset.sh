#!/usr/bin/env bash
# Applies a branch ruleset from .github/rulesets/ to this repository's default branch.
# Needs a token with repository administration rights. Prints the plan and asks first.
#   bash scripts/apply-github-ruleset.sh [.github/rulesets/main.json]
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:-.github/rulesets/main.json}"
remote="$(git remote get-url origin)"
slug="$(printf '%s' "$remote" | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')"
name="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).name)' "$file")"
echo "Repository: $slug"
echo "Ruleset:    $name ($file)"
existing="$(gh api "repos/$slug/rulesets" --jq ".[] | select(.name == \"$name\") | .id")"
if [ -n "$existing" ]; then echo "Action:     update ruleset $existing"; else echo "Action:     create"; fi
read -r -p "Apply? [y/N] " answer
[ "$answer" = "y" ] || { echo "aborted"; exit 1; }
if [ -n "$existing" ]; then
  gh api -X PUT "repos/$slug/rulesets/$existing" --input "$file" --jq '.id'
else
  gh api -X POST "repos/$slug/rulesets" --input "$file" --jq '.id'
fi
gh api "repos/$slug/rules/branches/main" --jq '.[].type'
