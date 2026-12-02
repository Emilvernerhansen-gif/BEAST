# AGENTS.md — BEAST working standard

This file is the single authoritative working standard for every coding agent in this
repository (Codex, Claude Code and others). Tool-specific files such as `CLAUDE.md` only
add harness details; they never override this file.

## 1. Roles

- **Product owner (the user)** decides *what* and *why*: goals, priorities, acceptance.
  The product owner is not expected to review code or operate tooling.
- **The agent** is responsible for *how*: design, implementation, verification and honest
  reporting. Make reversible technical decisions yourself and record them in
  `docs/memory/DECISIONS.md`. Ask the product owner only for decisions that are theirs:
  scope, priorities, money, irreversible or outward-facing actions.

## 2. Non-negotiable rules

1. **No false completion.** Never say done, fixed or passing without fresh command output
   that proves it. Report exactly what is implemented, what is verified, and what is not.
2. **No test manipulation.** Never weaken, skip, delete or special-case a test, threshold,
   lint rule or budget to get green. If a check is wrong, fix it in its own commit and say why.
3. **Deterministic first.** If a script or CLI can check it, use the script, not an AI
   judgement. AI judgement goes in the *qualitative* part of the scorecard, labelled as such.
4. **No paid fallback.** Never add a paid API, subscription or paid tier, and never fall
   back to one automatically. Everything must run on free, cloud-hosted tooling.
5. **Least credentials.** Use only the credentials a task needs. Never read, print, copy or
   commit secrets. CI workflows get the minimum `permissions:`.
6. **Branches only.** Work on a feature branch. Never push to or merge into `main`.
   Merging is the product owner's decision after independent review.
7. **No decoration.** Build nothing that lacks a practical purpose. No overlapping
   frameworks, no MCP servers or plugins that duplicate existing capability.
8. **Pinned and reviewed third parties.** Every dependency is pinned to an exact version
   that has been public for at least 14 days, with licence checked. See
   `docs/third-party.md`.

## 3. Definition of done

A change is done only when all of these hold:

- `npm run gate` reports **PASS** (every step run, none skipped) for the exact commit and
  inputs, locally or in CI. Exit codes and evidence rules: `docs/quality-gates.md`.
- Each acceptance criterion it touches has recorded evidence (`docs/acceptance/`).
- The scorecard's objective part is generated from gate results, never typed by hand
  (`docs/scorecard.md`).
- `docs/memory/STATE.md` reflects the new state; new decisions and learnings are logged.
- The final report lists: implemented · verified (with command) · not verified (with reason).

## 4. Repository map

| Path | Purpose |
| --- | --- |
| `AGENTS.md` / `CLAUDE.md` | Working standard / Claude Code entry point |
| `.agents/skills/` | Canonical skills (Codex reads these) |
| `.claude/skills/` | Claude Code skills: symlinks to `.agents/skills/beast-*`, plus vendored Impeccable |
| `scripts/` | Gate runner, BEAST DOCTOR, scorecard, skill check, installers |
| `tests/unit/`, `tests/e2e/` | Vitest unit tests, Playwright end-to-end tests |
| `web/` | Gate fixture: the minimal real page the browser gates run against |
| `scorecards/` | Qualitative assessment inputs per product |
| `docs/memory/` | Project memory: state, decisions, learnings |
| `docs/acceptance/` | Acceptance criteria with verification method and evidence |
| `docs/security/asvs.md` | Security instructions mapped to OWASP ASVS v5.0.0 |
| `third_party/` | Pin lock, licences and integrity manifest for vendored code |
| `.github/workflows/` | CI quality gate, gate self-test, release gate |
| `docs/github-settings.md` | Repository settings that make the gate a merge requirement |

## 5. Commands

```bash
npm ci                      # install exact pinned dependencies
npm run doctor              # BEAST DOCTOR: diagnose this environment
npm run gate                # full quality gate → reports/gate/{results.json,summary.md}; exit 0 only on PASS
node scripts/gate.ts --only lint,unit   # subset while iterating: exit 2 INCOMPLETE, never a PASS
node scripts/tool.ts install gitleaks   # pinned, checksum-verified binaries (also: impeccable)
npm run gate:self-test      # prove each gate fails on an injected fault and passes after repair
npm run scorecard           # scorecard from gate results + scorecards/foundation.json
```

Adding or upgrading npm dependencies requires npm ≥ 11 (npm 10.9 has an arborist bug with
optional peers, see `docs/memory/LEARNINGS.md`); `npm ci` works on npm 10.

## 6. Skills

Load the skill that matches the work. Competency skills hold standards; workflow skills
hold procedures and call the competencies.

| Skill | Use when |
| --- | --- |
| `beast-product` | Framing a problem, scope, acceptance criteria |
| `beast-design` | Any user-facing interface work |
| `beast-engineering` | Writing or changing code |
| `beast-quality` | Tests, gates, verification, scorecards |
| `beast-operations` | CI, environments, releases, dependencies, security operations |
| `beast-build` | Building a new capability from an approved goal |
| `beast-evolve` | Changing existing behaviour |
| `beast-repair` | Fixing a defect or a failing gate |
| `beast-polish` | Final quality pass before review |
| `beast-audit` | Independent assessment of the current state |
| `beast-release` | Preparing a release candidate for the product owner |
| `beast-doctor` | Diagnosing the environment |

Third-party skills complement these and are not re-implemented:

- **Superpowers** (process: brainstorming, plans, TDD, systematic debugging, verification).
  BEAST workflow skills name the Superpowers skill to use at each step.
- **Impeccable** (design vocabulary, critique, audit, deterministic anti-pattern detector).
  `beast-design`, `beast-polish` and `beast-audit` delegate design work to it.

## 7. Security

Follow `docs/security/asvs.md`. It lists the OWASP ASVS v5.0.0 requirements that apply to
this repository, which are enforced by a test or tool, and which are reviewed manually.

## 8. Project memory

`docs/memory/` is the shared memory across agents and sessions. Read `STATE.md` at the
start of a task. Before finishing, update `STATE.md`, append decisions to `DECISIONS.md`
(dated, with reason and how to reverse) and append surprises to `LEARNINGS.md`. Memory is
facts with dates and evidence, never plans presented as done.

## 9. Reporting

End every task with:

```
Implemented: …
Verified: … (command → result)
Not verified: … (why)
Open risks / decisions for the product owner: …
```
