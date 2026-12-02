---
name: beast-release
description: BEAST RELEASE workflow. Use when preparing a release candidate or pull request for the product owner's decision.
---

# BEAST RELEASE

The agent prepares; the product owner decides. Never merge to `main` yourself.

1. **Green gate on the exact commit.** `npm run gate` PASS locally and the CI
   `Quality gate` workflow green for the head commit.
2. **Scorecard.** `npm run scorecard`; release eligible requires a valid scorecard, valid
   gate evidence for the current commit, objective PASS and every qualitative item
   assessed at or above the floor. If not eligible, say so plainly.
   The controlled release step is the `Release gate` workflow on the exact commit.
3. **Self-test.** If gates changed since the last release, `npm run gate:self-test` must
   pass.
4. **Release notes** in the pull request: what changed for users, implemented · verified ·
   not verified, known risks, how to roll back.
5. **Independent review.** Request review (for example Codex) and resolve or answer every
   finding with Superpowers `receiving-code-review`.
6. **Memory.** `docs/memory/STATE.md` records the release candidate and its evidence.
