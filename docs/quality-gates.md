# Quality gates

`npm run gate` (source `scripts/gate.ts`, steps in `scripts/lib/gate-steps.ts`) runs each
step as a plain process without a shell and judges it **only by exit code**. No AI
judgement is part of the gate.

| Step | Tool | Fails when |
| --- | --- | --- |
| `skills` | `scripts/check-skills.ts` | A skill lacks valid frontmatter, a name/directory mismatch, a BEAST skill is not linked for Claude Code, a link dangles, a required skill is missing, `CLAUDE.md` does not import `AGENTS.md`, or a doc references a repository path that does not exist |
| `third-party` | `scripts/third-party-manifest.ts` | Any vendored Impeccable file differs from `third_party/impeccable.sha256` |
| `lint` | Biome 2.6.8 (`biome ci --error-on-warnings`, recommended rules) | Any lint error or warning, unformatted TS/JS/JSON/CSS (Markdown is not formatted: Biome would rewrite skill frontmatter) |
| `typecheck` | TypeScript 7.0.2 strict | Type error |
| `unit` | Vitest 5.1.0 + V8 coverage | Failing test or coverage below thresholds in `vitest.config.ts` (lines/functions/statements 85 %, branches 75 %) |
| `secrets` | Gitleaks 8.30.1 | A secret in git history **or** the working tree (staged or not) |
| `audit` | `npm audit --audit-level=high` | Known high/critical advisory in dependencies |
| `design` | Impeccable detector, engine 0.1.24 (`scripts/run-design-check.sh`) | Any anti-pattern finding in the source of `web/public` or in the rendered page at 1280×800 and 390×844 |
| `e2e` | Playwright 1.63.0 + axe-core 4.14.0 | Behaviour test fails, any WCAG 2.0/2.1/2.2 A/AA axe violation, missing ASVS headers, console errors, on desktop and mobile viewports |
| `lighthouse` | Lighthouse CI 0.16.1 | Median of 3 runs below: performance 0.9, accessibility 0.95, best practices 0.95, SEO 0.9 |

## Verdicts

- **PASS** — every step ran and exited 0.
- **FAIL** — at least one step failed.
- **INCOMPLETE** — no failure, but a step was skipped or not run. Never reported as PASS.

`node scripts/gate.ts` exits 1 on failure and 2 when steps were skipped with `--skip`.

## Outputs (git-ignored, uploaded as CI artifacts)

- `reports/gate/results.json` — schema `beast.gate-results/v1`: per step status, exit
  code, duration, command, log path, plus commit and environment.
- `reports/gate/summary.md` — the same as a table (also the CI job summary).
- `reports/gate/<step>.log` — full output per step.
- `reports/coverage/`, `reports/playwright/`, `reports/lighthouse/`, gitleaks SARIF.

## Proving the gate works

`npm run gate:self-test` (`scripts/gate-self-test.sh`) copies the repository to a
temporary directory and, for each step, injects a realistic fault, runs that step and
requires it to **fail**, then restores the file and requires it to **pass**. It never
touches the working tree. CI runs it whenever gate code changes and weekly.

## Changing a gate

Thresholds only go up. Changing what a step checks is its own commit with the reason in
`docs/memory/DECISIONS.md`, and the self-test must still show the step failing on a real
fault.
