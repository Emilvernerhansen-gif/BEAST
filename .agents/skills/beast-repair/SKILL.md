---
name: beast-repair
description: BEAST REPAIR workflow. Use when a gate step fails, a test breaks, a bug is reported, or behaviour differs between environments.
---

# BEAST REPAIR

1. **Reproduce.** Run the failing step alone: `node scripts/gate.ts step <id> --run repair-1`
   (exit 0 passed, 1 failed) and read `reports/gate/runs/repair-1/<id>.log`. If it only fails in CI, run `npm run doctor` and
   compare with the CI environment section of the job summary.
2. **Find the root cause** with Superpowers `systematic-debugging`. No fix before the
   cause is understood and stated in one sentence.
3. **Write the failing test** that captures the defect (when it is a code defect).
4. **Fix the cause**, not the symptom. Forbidden: weakening the check, adding skips,
   broadening ignore lists, retry loops that hide flakiness.
5. **Verify** with the single step, then the full `npm run gate`.
6. **Learn.** Append to `docs/memory/LEARNINGS.md`: symptom, cause, fix, how to detect
   it earlier.

If the check itself is wrong, fixing the check is a separate commit with the reason, and
`scripts/gate-self-test.sh` must still show the step failing on a real fault.
