---
name: beast-quality
description: BEAST QUALITY competency. Use when writing tests, running or changing quality gates, verifying a claim, or producing a product scorecard.
---

# BEAST QUALITY

## The gate

`npm run gate` runs these deterministic steps and judges each only by exit code
(definitions in `scripts/lib/gate-steps.ts`, documentation in `docs/quality-gates.md`):

skills · third-party · lint · typecheck · unit · secrets · audit · design · e2e · lighthouse

- Verdict **PASS** requires every step to run and pass. A skipped step makes the verdict
  **INCOMPLETE**, never PASS.
- Results: `reports/gate/results.json` (machine), `reports/gate/summary.md` (human),
  one log per step.

## Rules

1. **Never manipulate a check.** Do not lower thresholds, add skips, broaden ignores or
   edit expected values to make something pass. Changing a check needs its own commit,
   a reason, and a note in `docs/memory/DECISIONS.md`.
2. **Prove the gate can fail.** When adding or changing a gate step, extend
   `scripts/gate-self-test.sh` so the step is shown to fail on an injected fault and to
   pass after repair.
3. **Coverage thresholds** live in `vitest.config.ts` and only go up.
4. **Scorecards** (`docs/scorecard.md`): the objective part is generated from gate
   results by `npm run scorecard`; the qualitative part needs assessor, date and evidence
   for every score. Qualitative scores never override an objective failure.
5. **Evidence over assertion.** A verification claim quotes the command and the result.
