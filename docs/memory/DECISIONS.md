# Decisions

Format: `D-<n> · date · decision` — context, reason, how to reverse.

## D-1 · 2026-12-01 · npm, Node 22, TypeScript run natively
Node 22 LTS runs `.ts` scripts directly (type stripping), so there is no build step.
npm is built in; no extra package manager. Reverse: add a bundler/tsx if non-erasable
TypeScript is ever needed.

## D-2 · 2026-12-01 · Agent instructions in English, owner-facing summaries in Danish
Skills and AGENTS.md are read by several agent tools whose own documentation and skills
are English; English keeps them unambiguous. README summary, acceptance status and PR
descriptions are in Danish for the product owner. Reverse: translate the files; the skill
checker does not depend on language.

## D-3 · 2026-12-01 · Canonical skills in `.agents/skills`, symlinked into `.claude/skills`
Codex reads `.agents/skills`, Claude Code reads `.claude/skills`. One source of truth,
enforced by the `skills` gate step. Reverse: replace links with a copy step plus a sync
check.

## D-4 · 2026-12-01 · Superpowers as harness plugin, Impeccable vendored
Superpowers is already provided by the Claude Code plugin directory (identical to the
v7.0.2 tag); vendoring it too would load its skills twice. Impeccable is not provided by
the harness, so a pinned, checksummed copy is vendored without hooks. See
`docs/third-party.md`. Reverse: install either as plugin/vendored copy and update the lock.

## D-5 · 2026-12-01 · Minimum release age 14 days for all dependencies
Supply-chain hygiene. Consequence: Impeccable pinned at 4.9.1 (4.10–4.13 too new),
Biome 2.6.8, Vitest 5.1.0, Playwright 1.63.0 (also matches the preinstalled browser of the
cloud environment). Reverse: change the rule in AGENTS.md and re-pin.

## D-6 · 2026-12-01 · Gitleaks binary via checksum-verified script, not the GitHub Action
The gitleaks GitHub Action needs a licence key for organisation accounts (paid fallback
risk); the binary is MIT and free. Reverse: switch to the action for a personal account.

## D-7 · 2026-12-01 · Minimal static gate fixture in `web/`
Browser gates (Playwright, axe-core, Lighthouse, Impeccable detector) need a real page to
prove they work. The fixture is one page with a form and a dependency-free server that
implements the ASVS header controls. It is not a product and is replaced by the first
real product. Reverse: point the configs at the product and delete `web/`.

## D-8 · 2026-12-01 · Impeccable hooks not installed; detector runs as a gate step
Hooks run on every edit inside one harness only; the gate step runs everywhere including
CI and is visible in results. Reverse: `npx impeccable install` (re-review first).

## D-9 · 2026-12-01 · No retries in Playwright, no MCP servers
Retries hide flakiness (no test manipulation). All tooling is CLI; MCP servers would
duplicate it.
