---
name: beast-evolve
description: BEAST EVOLVE workflow. Use when changing, extending or refactoring existing behaviour without breaking what already works.
---

# BEAST EVOLVE

1. **Baseline.** Run `npm run gate` before touching anything and save the verdict. If it
   is not PASS, stop and use `beast-repair` first: never evolve on a red baseline.
2. **Pin current behaviour.** Find the tests covering the area. Where behaviour that
   must stay is untested, add characterisation tests first and see them pass.
3. **Change the criteria.** Update the affected acceptance criteria in `docs/acceptance/`
   and mark superseded ones instead of deleting them.
4. **Change the code** in small steps (`beast-engineering`), keeping the gate green
   between steps where possible.
5. **Compare.** Run the full gate again. Report the before/after verdicts and any change
   in Lighthouse scores or coverage.
6. **Record** the change and its reason in `docs/memory/DECISIONS.md`.
