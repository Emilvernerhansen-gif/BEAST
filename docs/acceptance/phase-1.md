# Phase 1 — Production foundation: acceptance criteria

Format: `docs/acceptance/README.md`. Evidence was recorded in the cloud session that built
the foundation (Node 22.23.5, linux-x64) on 2026-12-01/02; CI evidence from GitHub Actions on
PR #1 is included.

| ID | Criterion | Method | Evidence | Status |
| --- | --- | --- | --- | --- |
| AC-STD-1 | `AGENTS.md` is the single authoritative standard; `CLAUDE.md` imports it and adds only Claude specifics | automated: `skills` step (`checkAgentDocs`) + inspection | `npm run gate` → PASS 10/10 | verified |
| AC-STD-2 | Every repository path referenced in `AGENTS.md`, `CLAUDE.md` and BEAST skills exists | automated: `skills` step | gate PASS; the first gate run failed with "references missing path" before the docs existed | verified |
| AC-SKL-1 | Five competency skills exist (PRODUCT, DESIGN, ENGINEERING, QUALITY, OPERATIONS) | automated: `skills` step (`REQUIRED_SKILLS`) | gate PASS | verified |
| AC-SKL-2 | Workflow skills BUILD, EVOLVE, REPAIR, POLISH, AUDIT, RELEASE (+ DOCTOR) exist | automated: `skills` step | gate PASS | verified |
| AC-SKL-3 | Skills are valid for Codex (`.agents/skills`) and Claude Code (`.claude/skills` symlinks) | automated: `skills` step | gate PASS | verified (structure). Loading inside a live Codex session is **not verified** |
| AC-TP-1 | Superpowers is integrated by a verified method at a pinned version with licence reviewed | inspection: `docs/third-party.md`; automated: doctor `superpowers` check | `diff -r` of installed plugin vs tag `v7.0.2`: skills/ and hooks/ identical; doctor → `Superpowers 7.0.2 installed (pinned 7.0.2)` | verified in this environment |
| AC-TP-2 | Impeccable is vendored at a pinned commit, licence/notice kept, integrity enforced, telemetry and agent-bypass disabled | automated: `third-party` step; inspection: `.claude/settings.json` | gate PASS; self-test: tampering → exit 1, restore → exit 0 | verified |
| AC-MEM-1 | Project memory exists with rules for state, decisions and learnings | inspection: `docs/memory/` | files present | verified |
| AC-GATE-1 | Gate runs Biome, TypeScript, Vitest, Gitleaks, npm audit, Impeccable detector, Playwright + axe-core and Lighthouse CI, judged by exit code | automated: `npm run gate` | 10/10 PASS on 2026-12-02 | verified |
| AC-GATE-2 | A skipped step can never produce PASS | automated: unit tests `verdict` / `renderSummary` | `npx vitest run` PASS | verified |
| AC-GATE-3 | Every gate step except `audit` fails on an injected fault (for the expected reason) and passes after repair | automated: `npm run gate:self-test` | 9/9 OK on 2026-12-02 (skills, third-party, lint, typecheck, unit, secrets, design, e2e, lighthouse) | verified; `audit` **not verified** by fault injection |
| AC-CI-1 | CI workflows use read-only permissions, timeouts, concurrency and SHA-pinned actions, and publish results | inspection: `.github/workflows/`; automated: Actions runs | PR #1 @ `aa673fd`: Quality gate run 46776431228 success (10/10 steps + verdict), Gate self-test run 46776430922 success | verified |
| AC-SC-1 | Scorecard separates objective gate results from qualitative assessments; qualitative scores need assessor/date/evidence and cannot override a failure | automated: `tests/unit/scorecard.test.ts` | vitest PASS | verified |
| AC-SEC-1 | Security instructions map applicable OWASP ASVS v5.0.0 requirements to enforcement | inspection: `docs/security/asvs.md`; automated: e2e header/traversal tests, gitleaks, npm audit | gate PASS | verified (for the enforced items) |
| AC-DOC-1 | BEAST DOCTOR diagnoses the real environment and exits non-zero on failures | automated: `tests/unit/doctor.test.ts`; manual run | `npm run doctor` → 12 OK, 0 fail; failed correctly on missing skills before they existed | verified |

## Fixes for the PR #1 review (P1 findings)

Black-box regression tests: `tests/regression/p1-reproductions.test.ts` (runs against
`9ec6666` unchanged to show the failure) and `tests/regression/run-contract.test.ts`
(new contract). Before/after outputs are in the pull request of `beast-pr1-p1-fixes`.

| ID | Criterion | Method | Status |
| --- | --- | --- | --- |
| AC-EVID-1 | A result is evidence only for the run, commit and inputs it was produced under; merging across them is rejected | automated: `regression` step (P1-1, run-contract) | verified (see PR) |
| AC-EVID-2 | Only a full PASS exits 0; partial runs have an explicit step contract | automated: `regression` (P1-2), unit `exit code contract` | verified (see PR) |
| AC-EVID-3 | Summary and scorecard reject stale, inconsistent and missing evidence; interrupted runs leave no snapshot | automated: `regression` (P1-3, run-contract) | verified (see PR) |
| AC-EVID-4 | Empty or invalid scorecards are never release evidence | automated: `regression` (P1-4), unit scorecard tests | verified (see PR) |
| AC-SEC-2 | The secret scan covers the Git index | automated: `regression` (P1-5) | verified (see PR) |
| AC-GATE-4 | Browser steps test their own server process and fail on bind/startup failure | automated: `regression` (P1-6), unit fixture-server tests | verified (see PR) |
| AC-TP-3 | Only the pinned, checksum-verified gitleaks and engine binaries run | automated: `regression` (P1-7), unit pinned-tools tests | verified (see PR) |
| AC-CI-2 | Merge and release controls are explicit and consistent with CI job names | automated: `regression` (P1-8); inspection: `docs/github-settings.md` | implemented; **active since 2026-12-02** (activated by the owner; `npm run doctor` → branch-protection OK) |

## Fixes for the re-check of PR #2 (open findings at `3794c85`)

Regression tests: `tests/regression/pr2-recheck.test.ts` (runs against `3794c85` unchanged
to show the failure). Before/after outputs are in the hand-off for `beast-pr2-recheck-fixes`.

| ID | Criterion | Method | Status |
| --- | --- | --- | --- |
| AC-EVID-5 | Completed runs are immutable; a reused run id never yields PASS; an older run cannot record or publish after a newer one started | automated: `regression` (R1), unit `immutability` | verified (see hand-off) |
| AC-EVID-6 | The foundation's mandatory qualitative criteria are fixed by the release policy; replaced or reworded criteria are rejected | automated: `regression` (R2), unit `release policy` | verified (see hand-off) |
| AC-SEC-3 | The secret scan reads the raw staged blobs, unaffected by checkout filters | automated: `regression` (R3), unit `exportIndex` | verified (see hand-off) |
| AC-TP-4 | A binary with a missing, empty or malformed pinned checksum is never executed, not even for the version probe | automated: `regression` (R4), unit `pinned digests` | verified (see hand-off) |
| AC-GATE-5 | The design step's server is stopped on every exit path, including a browser failure | automated: `regression` (R5) | verified (see hand-off) |
| AC-CI-3 | The owner can verify and activate the required checks for the combined change; merge protection is marked open until active | inspection: `docs/github-settings.md` | documented; **merge protection OPEN** |

## Fixes for the re-check of PR #3 (findings at `c7826b8`)

Regression tests: `tests/regression/pr3-recheck.test.ts` (runs against `c7826b8` unchanged
to show the failure). Before/after outputs are in the description of PR #3.

| ID | Criterion | Method | Status |
| --- | --- | --- | --- |
| AC-EVID-7 | Summary and scorecard accept only the sealed result of the current run; an older green report left by an interrupted start is rejected | automated: `regression` (F1) | verified (see PR #3) |
| AC-EVID-8 | The run lock is exclusive between real processes, also when the owner is slower than any stale limit; a dead owner's lock is cleared safely | automated: `regression` (F2, real processes), unit `never breaks a lock by age` | verified (see PR #3) |
| AC-SEC-4 | Different staged (path, stage) entries never overwrite each other during the index export | automated: `regression` (F3), unit `export names` | verified (see PR #3) |
| AC-EVID-9 | The foundation's minimum score 3 is fixed by the release policy; an input floor cannot lower it | automated: `regression` (F4), unit `minimum score` | verified (see PR #3) |
