---
name: beast-product
description: BEAST PRODUCT competency. Use when framing a problem, deciding scope, writing or checking acceptance criteria, or translating a product owner's goal into verifiable work.
---

# BEAST PRODUCT

The product owner owns *what* and *why*. You turn that into work that can be verified.

## Standards

1. **Problem before solution.** State the user, the problem and the observable outcome in
   one paragraph each before proposing a solution.
2. **Every requirement is testable.** Write acceptance criteria as
   `AC-<area>-<n>: Given … when … then …` with a named verification method:
   `automated` (test or gate step that proves it), `inspection` (file or output to look
   at) or `judgement` (goes to the qualitative scorecard). Template and examples:
   `docs/acceptance/README.md`.
3. **Smallest valuable slice.** Cut scope until each slice delivers something the product
   owner can see working. List what is deliberately out of scope.
4. **No decorative features.** A feature without a user outcome is removed, not built.
5. **Decisions belong to the owner when they involve** scope, priority, money, external
   commitments, or anything irreversible. Ask with options and a recommendation.
   Everything else you decide and log in `docs/memory/DECISIONS.md`.

## Output

- `docs/acceptance/<slice>.md` with criteria, method and an empty evidence column.
- A qualitative entry in `scorecards/<product>.json` for each `judgement` criterion.

## Done when

Every criterion has a verification method, and the product owner could tell from the
evidence column alone whether the slice works.
