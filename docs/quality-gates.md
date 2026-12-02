# Quality gates

`npm run gate` (source `scripts/gate.ts`, steps in `scripts/lib/gate-steps.ts`) runs each
step as a plain process without a shell and judges it **only by exit code**. No AI
judgement is part of the gate.

| Step | Tool | Fails when |
| --- | --- | --- |
| `skills` | `scripts/check-skills.ts` | **Structure validation only**: a skill lacks valid frontmatter, a name/directory mismatch, a BEAST skill is not linked for Claude Code, a link dangles, a required skill is missing, `CLAUDE.md` does not import `AGENTS.md`, or a doc references a missing repository path. It does not test that a harness loads or follows the skills |
| `third-party` | `scripts/third-party-manifest.ts` | Any vendored Impeccable file differs from `third_party/impeccable.sha256` |
| `lint` | Biome 2.6.8 (`biome ci --error-on-warnings`, recommended rules) | Any lint error or warning, unformatted TS/JS/JSON/CSS (Markdown is not formatted: Biome would rewrite skill frontmatter) |
| `typecheck` | TypeScript 7.0.2 strict | Type error |
| `unit` | Vitest 5.1.0 + V8 coverage | Failing test or coverage below thresholds in `vitest.config.ts` (lines/functions/statements 85 %, branches 75 %) |
| `regression` | Vitest, `tests/regression/` | A black-box regression test fails. These drive the real CLIs in isolated git copies and keep the reproduced review findings fixed |
| `secrets` | Gitleaks 8.30.1 (`scripts/run-gitleaks.sh`) | A secret in the git history, the **raw staged blobs of the Git index** (read with `git cat-file`, so checkout filters cannot hide content; each stage exported under its own `stageN/` root with Git paths kept verbatim, never overwriting: `scripts/lib/index-export.ts`) or the working tree |
| `audit` | `npm audit --audit-level=high` | Known high/critical advisory in dependencies |
| `design` | Impeccable detector, engine 0.1.24 (`scripts/run-design-check.ts`) | Any anti-pattern finding in the source of `web/public` or in the page rendered by the step's **own** server process at 1280×800 and 390×844, in the pinned Playwright Chromium. The server is stopped on every exit path, including browser failures |
| `e2e` | Playwright 1.63.0 + axe-core 4.14.0 | Behaviour test fails, any WCAG 2.0/2.1/2.2 A/AA axe violation, missing ASVS headers, console errors, on desktop and mobile viewports |
| `lighthouse` | Lighthouse CI 0.16.1 (`scripts/run-lighthouse.ts`) | Median of 3 runs below: performance 0.9, accessibility 0.95, best practices 0.95, SEO 0.9, audited on the step's own server process |

## Evidence identity

Every result is bound to a **run identity**: run id, commit SHA and an input digest
(SHA-256 over the commit, Node version and platform, the staged diff, the unstaged diff
and every untracked, non-ignored file). The identity is recorded before the first step
and checked again before reporting. Results are never merged across runs, commits or
inputs: a mismatch is rejected (`scripts/lib/identity.ts`, `scripts/lib/run-store.ts`).

Readers (`--summarize`, `scripts/scorecard.ts`) validate the report at runtime
(`validateRun` in `scripts/lib/results.ts`): schema version, identity present and equal
to the **current** commit and inputs, known and unique step ids, and consistency between
status and exit code (`passed` ⇔ exit 0). Anything else is **INVALID evidence**.

A new run first removes the published snapshot; the new snapshot is written atomically
(temporary file + rename) only when the run is complete. An interrupted run therefore
leaves no report to inherit.

Runs are **immutable** (`scripts/lib/run-store.ts`):

- A run id is used once. `gate.ts` and `gate.ts --only …` always start a new run;
  reusing an existing id (for example of a completed run) is refused with exit 3.
- Finalizing seals a run: no further step can be recorded and it cannot be finalized again.
- Each step is recorded at most once per run.
- `reports/gate/current-run` names the most recently started run. Starting a run makes
  every older run **superseded**: it can no longer record steps or publish a report.
- Starting a run, recording a step and sealing/publishing happen under an exclusive
  lock file (`reports/gate/.lock`), so the "is this run current?" check and the write
  cannot interleave with another gate process. The lock is owned by a process (pid,
  host, random token), created atomically with its content, and **never broken because
  of its age**: a slow owner keeps it while it is alive. Only the lock of an owner that
  provably no longer exists (same host, pid gone) is cleared, by one breaker at a time
  under `reports/gate/.lock.break`. A waiter that cannot get the lock times out with the
  owner's pid instead of breaking it.
- Starting a run first withdraws the published report, then registers the new run.
  Readers (`--summarize`, scorecard) accept the snapshot only if it is the **sealed
  result of the current run** (`reports/gate/current-run`) with identical content, so a
  report that survived an interrupted start is rejected.

## Exit status contract

One translation for every entry point (`EXIT` in `scripts/lib/results.ts`):

| Exit | Meaning |
| --- | --- |
| 0 | **PASS** — the full gate ran and every step passed |
| 1 | **FAIL** — at least one step failed |
| 2 | **INCOMPLETE** — no failure, but steps were skipped or not run (`--only`, `--skip`) |
| 3 | **INVALID evidence** — stale, inconsistent or foreign results, inputs changed during the run |
| 64 | Usage error |

Commands:

```bash
node scripts/gate.ts                        # full gate: 0 only on PASS
node scripts/gate.ts --only lint,unit       # subset while iterating: at best 2, never 0
node scripts/gate.ts step <id> --run <id>   # STEP contract: 0 step passed, 1 step failed, 3 identity mismatch
node scripts/gate.ts finalize --run <id>    # assemble + validate + publish run <id>; exit by the table above
node scripts/gate.ts --summarize            # validate + render the published snapshot; exit by the table above
```

CI and the self-test use the step contract (each step is its own CI step, so all run
and are visible) and get the verdict only from `finalize`.

## Pinned binaries

Gitleaks and the Impeccable engine run only through `scripts/tool.ts`, which verifies the
copy in `tools/bin/` (regular file, SHA-256 from `third_party/lock.json`, reported
version) before every execution. PATH, `~/.impeccable` and overrides such as
`IMPECCABLE_BIN` are never used; an override is refused as a developer setting that
cannot produce gate evidence. Install with `node scripts/tool.ts install <gitleaks|impeccable>`.

## Outputs (git-ignored, uploaded as CI artifacts)

- `reports/gate/results.json` — published snapshot, schema `beast.gate-results/v2`.
- `reports/gate/summary.md` — the same as a table (also the CI job summary).
- `reports/gate/runs/<run-id>/` — the run's identity (`run.json`), one record per step
  (`steps/<id>.json`), one log per step (`<id>.log`) and the run's `results.json`.
- `reports/coverage/`, `reports/playwright/`, `reports/lighthouse/`, gitleaks SARIF.

## Proving the gate works

`npm run gate:self-test` (`scripts/gate-self-test.sh`) copies the repository to a
temporary directory and, for each step except `audit`, injects a realistic fault, runs
that step through the step contract and requires **exit 1 with the expected reason in
the output**, then restores the file and requires **exit 0**. It never touches the
working tree. Exit 2 if no case ran. Each run writes `reports/gate-self-test/<run-id>.md`
and publishes it atomically as `reports/gate-self-test.md`. CI runs it on every pull
request and weekly. `audit` has no fault-injection case (it would need a vulnerable
package) and is reported as omitted.

## Merge and release controls

See `docs/github-settings.md`. The gate is a merge requirement only once the branch
ruleset is active.

## Changing a gate

Thresholds only go up. Changing what a step checks is its own commit with the reason in
`docs/memory/DECISIONS.md`, and the self-test must still show the step failing on a real
fault.
