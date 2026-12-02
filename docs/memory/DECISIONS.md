# Decisions

Format: `D-<n> · date · decision` — context, reason, how to reverse.

## D-1 · 2026-12-01 · npm, Node 22, TypeScript run natively
Node 22 LTS runs `.ts` scripts directly (type stripping), so there is no build step.
npm is built in; no extra package manager. Reverse: add a bundler/tsx if non-erasable
TypeScript is ever needed.

## D-2 · 2026-12-01 · Agent instructions in English, owner-facing summaries in Danish
Skills and AGENTS.md are read by several agent tools whose own documentation and skills
are English; English keeps them unambiguous. README summary, acceptance status and PR
descriptions are in Danish for the product owner. Reverse: translate the files; the skill
checker does not depend on language.

## D-3 · 2026-12-01 · Canonical skills in `.agents/skills`, symlinked into `.claude/skills`
Codex reads `.agents/skills`, Claude Code reads `.claude/skills`. One source of truth,
enforced by the `skills` gate step. Reverse: replace links with a copy step plus a sync
check.

## D-4 · 2026-12-01 · Superpowers as harness plugin, Impeccable vendored
Superpowers is already provided by the Claude Code plugin directory (identical to the
v7.0.2 tag); vendoring it too would load its skills twice. Impeccable is not provided by
the harness, so a pinned, checksummed copy is vendored without hooks. See
`docs/third-party.md`. Reverse: install either as plugin/vendored copy and update the lock.

## D-5 · 2026-12-01 · Minimum release age 14 days for all dependencies
Supply-chain hygiene. Consequence: Impeccable pinned at 4.9.1 (4.10–4.13 too new),
Biome 2.6.8, Vitest 5.1.0, Playwright 1.63.0 (also matches the preinstalled browser of the
cloud environment). Reverse: change the rule in AGENTS.md and re-pin.

## D-6 · 2026-12-01 · Gitleaks binary via checksum-verified script, not the GitHub Action
The gitleaks GitHub Action needs a licence key for organisation accounts (paid fallback
risk); the binary is MIT and free. Reverse: switch to the action for a personal account.

## D-7 · 2026-12-01 · Minimal static gate fixture in `web/`
Browser gates (Playwright, axe-core, Lighthouse, Impeccable detector) need a real page to
prove they work. The fixture is one page with a form and a dependency-free server that
implements the ASVS header controls. It is not a product and is replaced by the first
real product. Reverse: point the configs at the product and delete `web/`.

## D-8 · 2026-12-01 · Impeccable hooks not installed; detector runs as a gate step
Hooks run on every edit inside one harness only; the gate step runs everywhere including
CI and is visible in results. Reverse: `npx impeccable install` (re-review first).

## D-9 · 2026-12-01 · No retries in Playwright, no MCP servers
Retries hide flakiness (no test manipulation). All tooling is CLI; MCP servers would
duplicate it.

## D-10 · 2026-12-02 · Gate results are bound to a run identity; `--merge` removed
Review of PR #1 (P1-1/2/3) showed results from one commit being reported under another
and partial runs exiting 0. Results now carry run id + commit + input digest, are
recorded per run and never merged across identities; one exit-code table for all entry
points (0 PASS, 1 FAIL, 2 INCOMPLETE, 3 INVALID, 64 usage); CI uses `step`/`finalize`.
Reverse: none recommended; the old behaviour produced false evidence.

## D-11 · 2026-12-02 · Release policy in code, scorecard files validated
P1-4: an empty scorecard was release eligible. The release policy (all gate steps) is
defined in `scripts/scorecard.ts`, independent of the input file; an empty criteria list
needs an explicit, attributed `noQualitativeCriteria` decision.

## D-12 · 2026-12-02 · Pinned binaries only through `scripts/tool.ts`
P1-7: the Impeccable launcher could execute an engine from an override, the user cache or
PATH; gitleaks was trusted if present. Both now run only from `tools/bin` after SHA-256
and version verification on every run. Reverse: none recommended.

## D-13 · 2026-12-02 · Browser steps start and verify their own server
P1-6: the design step scanned whatever answered on a fixed port. Design and Lighthouse
now start the fixture on a free port, read the address from their own child and require
its instance header. Playwright already refuses an occupied port (`reuseExistingServer: false`).

## D-14 · 2026-12-02 · Merge/release controls documented, not applied by the agent
P1-8: the token in this session has admin rights, but changing branch protection is an
outward-facing setting that affects the owner's own merge flow. Ruleset templates, a
CODEOWNERS file, a `Release gate` workflow and `docs/github-settings.md` are provided;
applying a ruleset is the product owner's decision (single-maintainer limitation
documented there). Self-test runs on every PR so it can be a required check.

## D-15 · 2026-12-02 · Gate runs are immutable and superseded runs cannot publish
Re-check of PR #2 (R1): reusing a completed run id produced PASS from a partial run, and
an older run could publish after a newer one started. Run ids are single-use for gate
runs, finalize seals, steps are recorded once, and a `current-run` pointer plus an
exclusive lock decide who may record and publish.

## D-16 · 2026-12-02 · Release policy per approved profile, including mandatory criteria
R2: the foundation's qualitative criteria are fixed in `scripts/lib/release-policy.ts`
(id, dimension, exact wording). The profile is the scorecard's file name; a file without
an approved profile is rejected.

## D-17 · 2026-12-02 · Browser steps use the pinned Playwright Chromium explicitly
While fixing R5 it turned out the design step ran whatever `PUPPETEER_EXECUTABLE_PATH`
the environment set (here a wrapper around the same Chromium adding `--no-sandbox`).
Design now sets `IMPECCABLE_BROWSER` to Playwright's pinned Chromium and, only when
running as root, `PUPPETEER_DANGEROUS_NO_SANDBOX=true` (same as Playwright's default and
lighthouserc's flags); Lighthouse sets `CHROME_PATH` to the same binary.

## D-18 · 2026-12-02 · Merge protection stays open; activation is the owner's step
R6: the agent changed no GitHub settings. `docs/github-settings.md` marks merge
protection as OPEN and describes how to verify and activate the required checks for the
combined (stacked) change against `main`.

## D-19 · 2026-12-02 · Evidence only from the current, sealed run
PR #3 re-check (F1): an interrupted start could leave an older green report readable.
Startup now withdraws the report before registering the run, and readers require the
snapshot to be the sealed result of `current-run` with identical content.

## D-20 · 2026-12-02 · Process-owned lock, never broken by age
F2: a lock older than 30 s was broken even if its owner was alive and still writing.
The lock now records pid/host/token, is created atomically (`link`), and is cleared only
when its owner is provably dead, by one breaker at a time. Trade-off: if a process dies
while holding the break mutex (a window of microseconds), waiters time out with a message
asking to remove `reports/gate/.lock.break`, instead of risking two writers.

## D-21 · 2026-12-02 · Index export keeps (path, stage) unique
F3: the `path~stageN` naming let a real path collide with a conflict stage. Stages are
exported under separate roots with verbatim paths, and files are created exclusively.

## D-22 · 2026-12-02 · The release policy fixes the minimum score
F4: the foundation policy sets `qualitativeFloor: 3`; a lower input floor is rejected
and the policy floor applies regardless.

## D-23 · 2026-12-02 · BEAST PR-STATUS v1: read-only CLI, KLAR only on positive proof
First product function (scope approved by the product owner with three clarifications).
One CLI command for one PR in this repository, GET-only through `gh api` with an endpoint
allowlist and one 10-second deadline. KLAR requires K1–K6 to be confirmed; check runs are
identified via workflow + job and confirmed through `check-runs/{id}` (head SHA or
GitHub's test-merge commit); the latest decisive review counts; `unstable` alone is not a
breach; a revision change, deadline, access or rate-limit failure always gives
KAN IKKE AFGØRES. Reverse: delete `scripts/pr-status.ts` and `scripts/lib/pr-status/`.

## D-24 · 2026-12-02 · Runs bound to the PR via `pull_requests`, else head branch + repo
Recorded responses showed `pull_requests: []` on runs of a merged PR. A run counts for a
PR if its `pull_requests` lists the PR, or — only when that list is empty — if its head
branch and head repository match the PR's.
