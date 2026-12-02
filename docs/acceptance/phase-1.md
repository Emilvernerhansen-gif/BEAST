# Phase 1 — Production foundation: acceptance criteria

Format: `docs/acceptance/README.md`. Evidence was recorded in the cloud session that built
the foundation (Node 22.23.5, linux-x64) on 2026-12-01/02; CI evidence from GitHub Actions on
PR #1 is included.

| ID | Criterion | Method | Evidence | Status |
| --- | --- | --- | --- | --- |
| AC-STD-1 | `AGENTS.md` is the single authoritative standard; `CLAUDE.md` imports it and adds only Claude specifics | automated: `skills` step (`checkAgentDocs`) + inspection | `npm run gate` → PASS 10/10 | verified |
| AC-STD-2 | Every repository path referenced in `AGENTS.md`, `CLAUDE.md` and BEAST skills exists | automated: `skills` step | gate PASS; the first gate run failed with "references missing path" before the docs existed | verified |
| AC-SKL-1 | Five competency skills exist (PRODUCT, DESIGN, ENGINEERING, QUALITY, OPERATIONS) | automated: `skills` step (`REQUIRED_SKILLS`) | gate PASS | verified |
| AC-SKL-2 | Workflow skills BUILD, EVOLVE, REPAIR, POLISH, AUDIT, RELEASE (+ DOCTOR) exist | automated: `skills` step | gate PASS | verified |
| AC-SKL-3 | Skills are valid for Codex (`.agents/skills`) and Claude Code (`.claude/skills` symlinks) | automated: `skills` step | gate PASS | verified (structure). Loading inside a live Codex session is **not verified** |
| AC-TP-1 | Superpowers is integrated by a verified method at a pinned version with licence reviewed | inspection: `docs/third-party.md`; automated: doctor `superpowers` check | `diff -r` of installed plugin vs tag `v7.0.2`: skills/ and hooks/ identical; doctor → `Superpowers 7.0.2 installed (pinned 7.0.2)` | verified in this environment |
| AC-TP-2 | Impeccable is vendored at a pinned commit, licence/notice kept, integrity enforced, telemetry and agent-bypass disabled | automated: `third-party` step; inspection: `.claude/settings.json` | gate PASS; self-test: tampering → exit 1, restore → exit 0 | verified |
| AC-MEM-1 | Project memory exists with rules for state, decisions and learnings | inspection: `docs/memory/` | files present | verified |
| AC-GATE-1 | Gate runs Biome, TypeScript, Vitest, Gitleaks, npm audit, Impeccable detector, Playwright + axe-core and Lighthouse CI, judged by exit code | automated: `npm run gate` | 10/10 PASS on 2026-12-02 | verified |
| AC-GATE-2 | A skipped step can never produce PASS | automated: unit tests `verdict` / `renderSummary` | `npx vitest run` PASS | verified |
| AC-GATE-3 | Every gate step except `audit` fails on an injected fault (for the expected reason) and passes after repair | automated: `npm run gate:self-test` | 9/9 OK on 2026-12-02 (skills, third-party, lint, typecheck, unit, secrets, design, e2e, lighthouse) | verified; `audit` **not verified** by fault injection |
| AC-CI-1 | CI workflows use read-only permissions, timeouts, concurrency and SHA-pinned actions, and publish results | inspection: `.github/workflows/`; automated: Actions runs | PR #1 @ `aa673fd`: Quality gate run 46776431228 success (10/10 steps + verdict), Gate self-test run 46776430922 success | verified |
| AC-SC-1 | Scorecard separates objective gate results from qualitative assessments; qualitative scores need assessor/date/evidence and cannot override a failure | automated: `tests/unit/scorecard.test.ts` | vitest PASS | verified |
| AC-SEC-1 | Security instructions map applicable OWASP ASVS v5.0.0 requirements to enforcement | inspection: `docs/security/asvs.md`; automated: e2e header/traversal tests, gitleaks, npm audit | gate PASS | verified (for the enforced items) |
| AC-DOC-1 | BEAST DOCTOR diagnoses the real environment and exits non-zero on failures | automated: `tests/unit/doctor.test.ts`; manual run | `npm run doctor` → 12 OK, 0 fail; failed correctly on missing skills before they existed | verified |
