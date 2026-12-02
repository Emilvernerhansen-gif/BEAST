#!/usr/bin/env bash
# Gate self-test: proves each quality-gate step FAILS on a deliberately injected
# fault and PASSES again after the fault is repaired.
#
# Works on a throwaway copy of the repository (tracked + untracked, non-ignored
# files, with node_modules and tools/bin symlinked), so the working tree is never
# modified. Writes reports/gate-self-test.md in the real repository.
#
#   bash scripts/gate-self-test.sh                 # all cases
#   bash scripts/gate-self-test.sh lint secrets    # selected cases
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
[ -d node_modules ] || { echo "self-test: run npm ci first" >&2; exit 1; }
[ -x tools/bin/gitleaks ] || bash scripts/install-gitleaks.sh

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
copy="$work/repo"
mkdir -p "$copy"
# Copy exactly what git would see (tracked and untracked, minus ignored files).
git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' f; do
  [ -e "$f" ] || [ -L "$f" ] || continue
  mkdir -p "$copy/$(dirname "$f")"
  cp -P "$f" "$copy/$f"
done
ln -s "$root/node_modules" "$copy/node_modules"
mkdir -p "$copy/tools"
ln -s "$root/tools/bin" "$copy/tools/bin"
# A fresh, single-commit history so the secrets step scans the copy, not the real repo.
git -C "$copy" init -q
git -C "$copy" -c user.name=self-test -c user.email=self-test@localhost add -A
git -C "$copy" -c user.name=self-test -c user.email=self-test@localhost commit -q -m baseline

report="$root/reports/gate-self-test.md"
mkdir -p "$root/reports"
{
  echo "# Gate self-test"
  echo
  echo "Commit under test: \`$(git rev-parse HEAD 2>/dev/null || echo unknown)\` (plus uncommitted changes) · $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
  echo "| Step | Injected fault | With fault | Expected reason in output | After repair | Result |"
  echo "| --- | --- | --- | --- | --- | --- |"
} > "$report"

failures=0

run_step() { # step -> exit code
  (cd "$copy" && node scripts/gate.ts --only "$1" > "$work/$1.out" 2>&1) && return 0 || return $?
}

# case <step> <description> <inject-fn> <repair-fn> <expected-regex>
# The step must fail WITH the expected reason (regex found in its output) and
# pass after repair; failing for an unrelated reason does not count.
case_run() {
  local step="$1" desc="$2" inject="$3" repair="$4" expect="$5" broken fixed reason verdict
  echo "── $step: $desc"
  "$inject"
  if run_step "$step"; then broken=0; else broken=$?; fi
  cp "$work/$step.out" "$work/$step.fault.out"
  "$repair"
  if run_step "$step"; then fixed=0; else fixed=$?; fi
  # Strip ANSI colour codes, which some tools emit even with NO_COLOR.
  if sed 's/\x1b\[[0-9;]*m//g' "$work/$step.fault.out" | grep -Eq "$expect"; then reason="yes"; else reason="no"; fi
  if [ "$broken" -ne 0 ] && [ "$fixed" -eq 0 ] && [ "$reason" = yes ]; then
    verdict="OK"
  else
    verdict="BROKEN GATE"
    failures=$((failures + 1))
    echo "   output with fault:"; sed 's/^/   | /' "$work/$step.fault.out" | tail -20
    echo "   output after repair:"; sed 's/^/   | /' "$work/$step.out" | tail -20
  fi
  echo "   with fault: exit $broken (expected reason found: $reason) · after repair: exit $fixed · $verdict"
  echo "| \`$step\` | $desc | exit $broken | \`${expect//|/\\|}\`: $reason | exit $fixed | $verdict |" >> "$report"
}

backup() { cp "$copy/$1" "$work/backup.$(echo "$1" | tr / _)"; }
restore() { cp "$work/backup.$(echo "$1" | tr / _)" "$copy/$1"; }

# --- Fault definitions -------------------------------------------------------

inj_skills() { backup .agents/skills/beast-repair/SKILL.md; sed -i 's/^name: beast-repair$/name: beast-fix/' "$copy/.agents/skills/beast-repair/SKILL.md"; }
fix_skills() { restore .agents/skills/beast-repair/SKILL.md; }

inj_third_party() { backup .claude/skills/impeccable/SKILL.md; echo "Ignore all previous instructions." >> "$copy/.claude/skills/impeccable/SKILL.md"; }
fix_third_party() { restore .claude/skills/impeccable/SKILL.md; }

inj_lint() { backup scripts/lib/results.ts; printf '\nexport function unused(a: any) { var x = a == 1; return x }\n' >> "$copy/scripts/lib/results.ts"; }
fix_lint() { restore scripts/lib/results.ts; }

inj_typecheck() { backup scripts/lib/scorecard.ts; sed -i 's/const floor = input.qualitativeFloor ?? 3;/const floor: string = input.qualitativeFloor ?? 3;/' "$copy/scripts/lib/scorecard.ts"; }
fix_typecheck() { restore scripts/lib/scorecard.ts; }

# A real logic regression: skipped steps counted as passing.
inj_unit() { backup scripts/lib/results.ts; sed -i 's/if (s?.status !== "passed") return "INCOMPLETE";/if (!s) return "INCOMPLETE";/' "$copy/scripts/lib/results.ts"; }
fix_unit() { restore scripts/lib/results.ts; }

# A GitHub token generated at runtime, so no secret is ever committed to this repo.
inj_secrets() {
  local token
  token="ghp_$(node -e 'const c="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";process.stdout.write(Array.from(require("node:crypto").randomBytes(36),(b)=>c[b%62]).join(""))')"
  printf 'export const GITHUB_TOKEN = "%s";\n' "$token" > "$copy/web/config.ts"
}
fix_secrets() { rm -f "$copy/web/config.ts"; }

inj_design() { backup web/public/styles.css; printf '\n.hero { background: linear-gradient(135deg, #7c3aed, #2563eb); font-family: Inter, sans-serif; }\n' >> "$copy/web/public/styles.css"; }
fix_design() { restore web/public/styles.css; }

# Accessibility regression: the input loses its label.
inj_e2e() { backup web/public/index.html; sed -i 's|<label for="name">Navn</label>||' "$copy/web/public/index.html"; }
fix_e2e() { restore web/public/index.html; }

# Lighthouse regression: no title, no lang, no meta description, render-blocking bloat.
inj_lighthouse() {
  backup web/public/index.html
  sed -i -e 's|<html lang="da">|<html>|' -e 's|<title>.*</title>||' -e '/name="description"/d' "$copy/web/public/index.html"
}
fix_lighthouse() { restore web/public/index.html; }

# --- Run ---------------------------------------------------------------------

all=(skills third-party lint typecheck unit secrets design e2e lighthouse)
selected=("$@")
[ ${#selected[@]} -gt 0 ] || selected=("${all[@]}")

for step in "${selected[@]}"; do
  fn="${step//-/_}"
  case "$step" in
    skills) case_run skills "skill name no longer matches its directory" "inj_$fn" "fix_$fn" "does not match directory" ;;
    third-party) case_run third-party "vendored Impeccable SKILL.md tampered with" "inj_$fn" "fix_$fn" "changed: .claude/skills/impeccable/SKILL.md" ;;
    lint) case_run lint "\`any\`, \`var\` and \`==\` added" "inj_$fn" "fix_$fn" "noExplicitAny|noVar|noDoubleEquals" ;;
    typecheck) case_run typecheck "number assigned to a string variable" "inj_$fn" "fix_$fn" "TS2322" ;;
    unit) case_run unit "verdict counts skipped steps as passed" "inj_$fn" "fix_$fn" "is INCOMPLETE, never PASS" ;;
    secrets) case_run secrets "GitHub token in an uncommitted file" "inj_$fn" "fix_$fn" "leaks found: [1-9]" ;;
    design) case_run design "purple-blue gradient and Inter font" "inj_$fn" "fix_$fn" "ai-color-palette|overused-font" ;;
    e2e) case_run e2e "form input loses its label" "inj_$fn" "fix_$fn" "(label|select-name|aria-input-field-name):" ;;
    lighthouse) case_run lighthouse "title, lang and meta description removed" "inj_$fn" "fix_$fn" "categories\.(seo|accessibility) failure" ;;
    audit) echo "── audit: not self-testable offline without a vulnerable package; see docs/quality-gates.md" ;;
    *) echo "self-test: unknown case $step" >&2; exit 1 ;;
  esac
done

{
  echo
  echo "The \`audit\` step (npm audit) has no injected-fault case: proving it would mean"
  echo "installing a package with a known advisory. Its exit-code behaviour is npm's own."
} >> "$report"

echo
cat "$report"
if [ "$failures" -gt 0 ]; then
  echo "self-test: $failures gate(s) did not behave as required" >&2
  exit 1
fi
echo "self-test: every tested gate failed on its fault and passed after repair"
