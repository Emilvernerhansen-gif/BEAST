# State

Last updated: 2026-12-02 · Phase 1 foundation + fixes for the eight P1 findings of the
independent review of PR #1 (reviewed at `9ec6666`) · branch `beast-pr1-p1-fixes`

## What exists

No product yet. Working standard (`AGENTS.md`, `CLAUDE.md`), 12 BEAST skills, vendored
Impeccable (skill-v4.9.1), Superpowers 7.0.2 via the harness plugin, an 11-step
deterministic quality gate with identity-bound evidence and one exit-code contract,
a gate self-test, BEAST DOCTOR, a validated product scorecard with a release policy in
code, pinned and checksum-verified binaries (`scripts/tool.ts`), ASVS v5.0.0 security
instructions, CI (quality gate, self-test, release gate), CODEOWNERS and branch-ruleset
templates, and a minimal gate fixture in `web/`.

## Verification

Evidence for the branch head (gate, self-test, before/after runs of every P1 regression
test) is recorded in the pull request for `beast-pr1-p1-fixes`, because a file in the
repository cannot contain the results for the commit that contains it.

## Not verified / open

- **`main` is not protected.** The ruleset templates are not applied
  (`docs/github-settings.md`); until they are, the gate is evidence, not a merge control.
  Single-maintainer limitation: GitHub does not let a PR author approve their own PR.
- `audit` has no fault-injection case.
- Harness loading of skills (Codex/Claude) is not tested by the gate (structure only).
- Superpowers activation is reported from plugin manifests, not verified via the harness.
- Open P2/P3 findings of the review not addressed in this branch: upstream verification
  of the vendored manifest, Codex Cloud bootstrap, skill-pack installation contract,
  Impeccable live-mode rule for Codex, structured header tests, symlink-safe file
  serving, automatic repair wording, runtime/size optimisation.
- macOS/Windows not run.
- Scorecard qualitative items are unassessed: not release eligible by its own rules.
