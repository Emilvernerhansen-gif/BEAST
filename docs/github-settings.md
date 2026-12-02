# GitHub settings that enforce the gate

The workflows prove that the checks **ran** for a commit. Only repository settings make
them **merge requirements**, and only settings outside the repository cannot be changed
by a pull request. Until these are active, a green gate is evidence, not a control.

Status on 2026-12-02: `main` is **not protected** (`protected: false`, effective rules
`[]`). The doctor reports this as `branch-protection` WARN.

## Required merge controls (ruleset on `main`)

Template: `.github/rulesets/main.json`. It requires, for the default branch:

| Rule | Why |
| --- | --- |
| Pull request before merging, 1 approving review | No direct pushes to `main` |
| Review from code owners (`.github/CODEOWNERS`) | Changes to workflows, gate code, policy, integrity files, standards and skills need the owner's review |
| Dismiss stale approvals, approve the last push, resolve all threads | An approval covers exactly what is merged |
| Required status checks **`Gate`** and **`Self-test`**, branch up to date | The quality gate and its self-test must pass on the merged commit |
| Block force pushes and deletion | History and evidence cannot be rewritten |
| No bypass actors | Nobody, including admins, skips the rules silently |

The check names are the job names in `.github/workflows/quality-gate.yml` and
`gate-self-test.yml`; a regression test keeps them in sync. Both workflows run on every
pull request (no path filters), because a path-filtered required check never reports.

### Single-maintainer limitation (decision for the product owner)

GitHub does not let the author of a pull request approve it. Pull requests created by an
agent with the owner's token are authored by the owner, so with `main.json` nobody can
approve them unless a **second identity** reviews (a second GitHub account or a reviewer
who is a collaborator). Choose one:

1. **Strict (recommended once a second reviewer exists):** `main.json`.
2. **Interim:** `main-solo.json` — the same, but 0 required approvals and no code-owner
   review. Status checks, no force push and no deletion are still enforced; the
   independent review (e.g. Codex) is then a process step, not a technical control.

## Release control

`Release gate` (`.github/workflows/release-gate.yml`, run manually on the commit to
release) runs the full gate and the scorecard and **fails unless the scorecard is release
eligible**. The scorecard preview in the PR workflow is informational only and says so.

## How to apply

In the browser: Settings → Rules → Rulesets → New branch ruleset → Import a ruleset
(choose the JSON file), then confirm the target is the default branch.

Or from a terminal with admin rights:

```bash
bash scripts/apply-github-ruleset.sh .github/rulesets/main-solo.json   # or main.json
```

Afterwards `npm run doctor` shows `branch-protection` OK, and
`gh api repos/<owner>/<repo>/rules/branches/main` lists the rules.

Also recommended: Settings → Actions → General → "Workflow permissions: Read repository
contents" (default token read-only), and Settings → Code security → enable private
vulnerability reporting (see `SECURITY.md`).
