---
name: beast-operations
description: BEAST OPERATIONS competency. Use for CI workflows, environment setup, dependency updates, secrets handling, releases and incident response.
---

# BEAST OPERATIONS

## CI (GitHub Actions)

- Workflows in `.github/workflows/` declare `permissions: contents: read` at the top and
  grant more only per job when needed.
- Every job has `timeout-minutes`; every workflow has a `concurrency` group that cancels
  superseded runs.
- Third-party actions are pinned to a full commit SHA with the version in a comment.
- Results are published as the job summary and uploaded as artifacts
  (`reports/gate/`, Playwright report, Lighthouse results).
- No secrets are required for the quality gate. Do not add any.

## Environment

- `npm run doctor` (BEAST DOCTOR) is the first command in a new environment and the
  first diagnostic when something behaves differently between local and CI.
- Binaries that are not npm packages (gitleaks, the Impeccable engine) are installed and
  run only through `scripts/tool.ts`, which verifies SHA-256 and version before every run.
- Merge and release controls are GitHub settings (`docs/github-settings.md`); the
  `Release gate` workflow enforces the scorecard before a release.

## Dependencies

- Dependabot proposes updates weekly; each update must pass the full gate and respect the
  14-day minimum release age before merge.
- Remediation time frames (ASVS 15.1.1): critical 7 days, high 30 days, others at the
  next planned update.

## Secrets and credentials

- Never print, log, echo or commit a secret. Gitleaks runs on history and working tree.
- Request only the credential a task needs, through the platform's secret store.
- If a secret is exposed: revoke it first, then clean up, then record the incident in
  `docs/memory/LEARNINGS.md`.
