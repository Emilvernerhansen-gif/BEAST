---
name: beast-engineering
description: BEAST ENGINEERING competency. Use whenever writing, changing or reviewing code, choosing dependencies, or structuring modules.
---

# BEAST ENGINEERING

## Standards

1. **Test first.** Follow the Superpowers `test-driven-development` skill: a failing test
   that shows the behaviour, then the code, then refactor.
2. **Simple, typed, explicit.** TypeScript strict mode (`tsconfig.json`), no `any`
   without a comment explaining why. Prefer the standard library and small functions with
   pure logic separated from I/O so it can be unit-tested.
3. **Runs on Node 22 natively.** Scripts are `.ts` files executed by Node's type
   stripping: only erasable syntax (`erasableSyntaxOnly`), explicit `.ts` import
   extensions, no build step.
4. **Dependencies are a cost.** Add one only when it removes real complexity. Exact pin,
   released ≥ 14 days ago, licence compatible (MIT/Apache-2.0/BSD/ISC), recorded in
   `docs/third-party.md` if it is agent tooling. Use npm ≥ 11 to add packages.
5. **One tool per job.** Biome for lint and format, Vitest for unit tests, Playwright
   for browser tests. Do not add overlapping tools (no ESLint/Prettier/Jest).
6. **Security by default.** Apply `docs/security/asvs.md` while writing code, not after.
7. **Small commits** with messages that say why. Never commit generated reports,
   `node_modules`, `tools/bin` or secrets.

## Before you say a change is done

Run `npm run gate` and quote its verdict line. If a step fails, use `beast-repair`.
