# BEAST PR-STATUS v1 — acceptance criteria

Approved by the product owner on 2026-12-02 (scope with three clarifications).

## Outcome

The product owner gives BEAST a link to one pull request in
`Emilvernerhansen-gif/BEAST` and gets one Danish answer: **KLAR**, **BLOKERET** or
**KAN IKKE AFGØRES**, the revision it applies to, one reason per finding and exactly
one next step. BEAST only reads from GitHub.

Entry point: `npm run pr-status -- <PR-link>` (only entry point in v1).
Exit codes: 0 KLAR · 1 BLOKERET · 2 KAN IKKE AFGØRES · 64 usage error.
User guide and decision rules: `docs/pr-status.md`.

## Decision rules (summary)

KLAR requires all of:

- **K1** open, not draft, base `main`.
- **K2** head and base SHA (and state) identical at the first and the final read.
- **K3** the effective rules for `main` require the status checks `Gate` and `Self-test`.
- **K4** for each of them exactly one authoritative run: the expected workflow
  (`quality-gate.yml` / `gate-self-test.yml`), event `pull_request`, this PR and head
  SHA, latest run and attempt, exactly one job with the check's name, and the job's
  check run confirmed via `GET check-runs/{id}`: same name, source GitHub Actions (and
  the integration the rule requires), SHA equal to the PR head **or GitHub's test-merge
  commit**, completed with `success`.
- **K5** no reviewer's latest *decisive* review (approved / changes requested /
  dismissed) is "changes requested". Comments do not lift a request for changes.
- **K6** GitHub's own assessment: `mergeable: true`, `mergeable_state: clean`.

A confirmed breach gives BLOKERET. Missing, running, ambiguous or unverifiable evidence
gives KAN IKKE AFGØRES. `unstable` alone is not a confirmed breach. A change of head or
base during reading, a timeout before the final read, missing access and rate limits
always give KAN IKKE AFGØRES for the current revision. The next step for KLAR is
"Åbn PR'en og tag mergebeslutningen."

## Criteria

| ID | Criterion | Method | Evidence | Status |
| --- | --- | --- | --- | --- |
| AC-PRS-1 | For the ten situations below (with variants), built from recorded GitHub responses, verdict, SHA, findings and next step are exactly as expected | automated: `tests/unit/pr-status.test.ts` | see pull request | |
| AC-PRS-2 | No false KLAR: breaking any one of K1–K6 in the KLAR situation never yields KLAR | automated: `tests/unit/pr-status.test.ts` ("no false KLAR") | see pull request | |
| AC-PRS-3 | Read-only with a fixed deadline: every request is a GET to an allowlisted endpoint (others are refused before sending); exceeding the 10-second total deadline gives KAN IKKE AFGØRES with reason "tidsgrænse" | automated: unit tests at the HTTP boundary + CLI test with a fake `gh` that logs its arguments | see pull request | |
| AC-PRS-4 | A real run against an existing BEAST pull request answers within 10 s (time measured and attached); `npm run gate` is PASS on the implementation SHA | inspection: measured run + gate in CI | see pull request | |

## The ten situations

| # | Situation | Expected |
| --- | --- | --- |
| 1 | Open PR to `main`, K1–K6 hold. Variant: check runs reported on GitHub's test-merge commit | KLAR (both) |
| 2 | Draft, otherwise green | BLOKERET |
| 3 | Conflict (`dirty`) or behind (`behind`). Variant: mergeability not computed yet | BLOKERET; variant KAN IKKE AFGØRES |
| 4 | Green checks only on an older SHA. Variants: head or base changes during reading | KAN IKKE AFGØRES |
| 5 | Older run green, newest failed. Variants: newest running; ambiguous duplicates | BLOKERET; variants KAN IKKE AFGØRES |
| 6 | Only a manual (`workflow_dispatch`) run, wrong workflow, wrong source or SHA, or no PR check | KAN IKKE AFGØRES |
| 7 | Rules for `main` lack `Gate` or `Self-test`. Variant: classic protection that cannot be verified | BLOKERET; variant KAN IKKE AFGØRES |
| 8 | Active request for changes, also when followed by a comment. Variant: dismissed or superseded by approval | BLOKERET; variant KLAR |
| 9 | Missing access, rate limit, timeout (also: deadline passes before the final read) | KAN IKKE AFGØRES, separate reason each |
| 10 | Already merged, closed without merge, base other than `main` | BLOKERET, own next step each |

Also covered: `unstable` alone → KAN IKKE AFGØRES; `blocked` with green required checks
(e.g. missing approval) → BLOKERET; `blocked` while a required check is unresolved →
KAN IKKE AFGØRES.

## Out of scope (v1)

Chat entry point, web page or dashboard, several pull requests, history, notifications,
actions (merge, approve, re-run), other repositories, AI summaries of the change.
