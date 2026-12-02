# Product scorecard

The scorecard answers "is this ready?" while keeping **measurement** and **judgement**
strictly apart. Source: `scripts/lib/scorecard.ts`; run with `npm run scorecard` or
`node scripts/scorecard.ts scorecards/<product>.json`.

## A. Objective results (measured)

Read from `reports/gate/results.json`, never typed by hand. Each required gate step is
PASS, FAIL, SKIPPED or NOT RUN. The verdict uses the same rules as the gate: anything not
run means INCOMPLETE.

## B. Qualitative assessments (judged)

Written in `scorecards/<product>.json`. Each item has a dimension (product, design,
engineering, quality, operations), a criterion, and once assessed: score 1–5, named
assessor (person or agent, e.g. "Codex review of PR #1"), date and evidence (a file, PR
comment or report). A score without assessor, date or evidence is **invalid**.

## Release eligibility

Eligible only if **all** hold: objective verdict PASS; no invalid assessments; every item
assessed; every score ≥ the floor (default 3). Qualitative scores can block a release but
can never compensate for an objective failure.

`node scripts/scorecard.ts` writes `reports/scorecard-<product>.md` and exits 0 only when
eligible.

## Using it for a new product

1. Copy `scorecards/foundation.json` to `scorecards/<product>.json`.
2. Set `requiredSteps` (normally all gate steps).
3. Add one qualitative item per `judgement` acceptance criterion
   (`docs/acceptance/README.md`), leaving `score: null` until assessed.
