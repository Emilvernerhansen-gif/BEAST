---
name: beast-design
description: BEAST DESIGN competency. Use for any user-facing interface work - layout, copy, interaction, accessibility, visual quality - and before shipping UI changes.
---

# BEAST DESIGN

Design quality has a measured floor and a judged ceiling. Keep them apart.

## Measured floor (deterministic, blocking)

These run in the quality gate; a UI change is not done until they pass:

- **Accessibility:** axe-core with WCAG 2.0/2.1/2.2 A and AA tags in Playwright
  (`tests/e2e/`). Zero violations.
- **Lighthouse CI:** accessibility ≥ 0.95, best practices ≥ 0.95, SEO ≥ 0.9,
  performance ≥ 0.9 (`lighthouserc.json`).
- **Impeccable detector:** zero findings on shipped HTML/CSS (`design` gate step).
- Keyboard: every interactive element reachable and visibly focused; covered by an e2e test.

## Judged ceiling (qualitative, never counted as a test)

Use the vendored **Impeccable** skill rather than inventing a parallel process:

- `/impeccable shape` before building a new surface.
- `/impeccable critique <target>` for a scored UX review.
- `/impeccable audit <target>` for a technical design report.
- `/impeccable polish <target>` as the final pass.

Record the outcome in the scorecard's qualitative section with assessor, date and the path
of the critique file as evidence.

## Rules

- Product context comes from `PRODUCT.md` and `DESIGN.md` at the repository root once a
  real product exists (`/impeccable init` and `/impeccable document` create them).
- Do not use Impeccable live mode against a deployed site, and never weaken the CSP for it.
- Copy is part of design: plain language, the product owner's language (Danish unless told
  otherwise), no filler.
