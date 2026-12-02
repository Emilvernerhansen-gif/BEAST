---
name: beast-polish
description: BEAST POLISH workflow. Use for the final quality pass on a working slice before it goes to review - edge cases, copy, accessibility, design finish, documentation.
---

# BEAST POLISH

Polish starts only when `npm run gate` is PASS. It removes rough edges; it does not add
features.

1. **Edge cases.** Empty, error, long-text, slow-network and keyboard-only states. Add an
   e2e test for each state that matters.
2. **Design finish.** Run Impeccable `/impeccable polish <target>` (and `harden` for
   error/overflow/i18n states). Accept only changes that keep the gate green.
3. **Copy.** Plain language in the product owner's language; remove filler.
4. **Docs.** README and acceptance evidence match reality; no stale instructions.
5. **Re-verify.** Full `npm run gate`; update the scorecard's qualitative design item
   with the critique as evidence.
