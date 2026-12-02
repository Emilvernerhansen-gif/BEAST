---
name: beast-build
description: BEAST BUILD workflow. Use when building a new capability or product slice from a goal the product owner has approved.
---

# BEAST BUILD

Procedure. Each step names the skill that carries it out.

1. **Orient.** Read `docs/memory/STATE.md`. Run `npm run doctor`; fix failures first.
2. **Frame.** `beast-product`: problem, outcome, scope, out-of-scope, acceptance criteria
   in `docs/acceptance/<slice>.md`. For open design questions use Superpowers
   `brainstorming`. Get the product owner's yes on scope if it is new.
3. **Plan.** Superpowers `writing-plans`: small steps, each with its test.
4. **Branch.** Work on a feature branch, never `main`.
5. **Implement.** `beast-engineering` with Superpowers `test-driven-development`.
   UI work also follows `beast-design` (Impeccable `shape` before building a new surface).
6. **Verify.** `beast-quality`: `npm run gate` must be PASS. Fill the evidence column of
   every acceptance criterion with the command and result.
7. **Score.** Add qualitative items for `judgement` criteria; run `npm run scorecard`.
8. **Remember.** Update `docs/memory/STATE.md`, `DECISIONS.md`, `LEARNINGS.md`.
9. **Report.** Implemented · Verified · Not verified · Open decisions (AGENTS.md §9).
   Open a pull request only when asked; never merge.
