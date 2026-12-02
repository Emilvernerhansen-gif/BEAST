# GitHub settings that enforce the gate

The workflows prove that the checks **ran** for a commit. Only repository settings make
them **merge requirements**, and only settings outside the repository cannot be changed
by a pull request. Until these are active, a green gate is evidence, not a control.

> **Merge protection: OPEN (not active).** Checked 2026-12-02 with
> `gh api repos/Emilvernerhansen-gif/BEAST/rules/branches/main` → `[]` and
> `gh api repos/Emilvernerhansen-gif/BEAST/branches/main --jq .protected` → `false`.
> No agent has changed these settings. Until the product owner activates a ruleset and
> the verification below succeeds, nothing technically prevents merging a red change
> into `main`; the doctor reports this as `branch-protection` WARN. Update this line
> (date + command output) when it changes.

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

## Verifying and activating the checks for the combined change

The change under review is stacked: PR #1 (`ccr-dc70372c-b6r474` → `main`), PR #2
(`beast-pr1-p1-fixes` → PR #1's branch) and the re-check fixes (`beast-pr2-recheck-fixes`
→ PR #2's branch). Only the pull request whose base is `main` is governed by the `main`
ruleset; pull requests into the stacked branches are not. What reaches `main` must be
checked as **one** combined head commit.

1. **Bring the combined change into one pull request to `main`.** Either merge the stack
   top-down (re-check fixes → PR #2's branch → PR #1's branch, so PR #1's head becomes the
   combined commit), or open one pull request from `beast-pr2-recheck-fixes` to `main`
   and close the stacked ones. Write down the head SHA shown on that pull request.
2. **Activate the ruleset before merging**, so the merge itself is subject to it:
   `bash scripts/apply-github-ruleset.sh .github/rulesets/main-solo.json` (or `main.json`,
   see the single-maintainer limitation above), or import the JSON in Settings → Rules.
3. **Verify the ruleset is effective on `main`:**
   ```bash
   gh api repos/Emilvernerhansen-gif/BEAST/rules/branches/main \
     --jq '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
   # must print: Gate  and  Self-test
   npm run doctor   # branch-protection must be OK
   ```
4. **Verify both required checks passed on the exact head SHA** of the pull request to `main`:
   ```bash
   SHA=<head sha of the pull request to main>
   gh api "repos/Emilvernerhansen-gif/BEAST/commits/$SHA/check-runs" \
     --jq '.check_runs[] | select(.name=="Gate" or .name=="Self-test") | "\(.name) \(.conclusion) \(.head_sha)"'
   # must print: Gate success <SHA>  and  Self-test success <SHA>
   ```
   On the pull request page both appear as **Required** and green, and the merge button
   is blocked while either is missing, pending or red. A check that ran on an earlier
   commit does not count: with "branch up to date" required, a new push re-runs both.
5. **Release** is a separate, later step: run the `Release gate` workflow on the merged
   commit (it exists on `main` only after the merge). It fails until the scorecard's
   mandatory qualitative criteria are assessed.

Only after step 3 prints both checks may the status line at the top of this page be
changed from OPEN, with the date and the command output.
