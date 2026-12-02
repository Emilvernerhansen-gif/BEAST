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

## D-10 · 2026-12-02 · Gate results are bound to a run identity; `--merge` removed
Review of PR #1 (P1-1/2/3) showed results from one commit being reported under another
and partial runs exiting 0. Results now carry run id + commit + input digest, are
recorded per run and never merged across identities; one exit-code table for all entry
points (0 PASS, 1 FAIL, 2 INCOMPLETE, 3 INVALID, 64 usage); CI uses `step`/`finalize`.
Reverse: none recommended; the old behaviour produced false evidence.

## D-11 · 2026-12-02 · Release policy in code, scorecard files validated
P1-4: an empty scorecard was release eligible. The release policy (all gate steps) is
defined in `scripts/scorecard.ts`, independent of the input file; an empty criteria list
needs an explicit, attributed `noQualitativeCriteria` decision.

## D-12 · 2026-12-02 · Pinned binaries only through `scripts/tool.ts`
P1-7: the Impeccable launcher could execute an engine from an override, the user cache or
PATH; gitleaks was trusted if present. Both now run only from `tools/bin` after SHA-256
and version verification on every run. Reverse: none recommended.

## D-13 · 2026-12-02 · Browser steps start and verify their own server
P1-6: the design step scanned whatever answered on a fixed port. Design and Lighthouse
now start the fixture on a free port, read the address from their own child and require
its instance header. Playwright already refuses an occupied port (`reuseExistingServer: false`).

## D-14 · 2026-12-02 · Merge/release controls documented, not applied by the agent
P1-8: the token in this session has admin rights, but changing branch protection is an
outward-facing setting that affects the owner's own merge flow. Ruleset templates, a
CODEOWNERS file, a `Release gate` workflow and `docs/github-settings.md` are provided;
applying a ruleset is the product owner's decision (single-maintainer limitation
documented there). Self-test runs on every PR so it can be a required check.
