# Acceptance criteria

One file per slice: `docs/acceptance/<slice>.md`. Each criterion:

| Field | Content |
| --- | --- |
| ID | `AC-<area>-<n>`, never reused |
| Criterion | Given … when … then … (observable, one behaviour) |
| Method | `automated` (name the test or gate step) · `inspection` (name the file/output) · `judgement` (scorecard item ID) |
| Evidence | Command and result, commit SHA, or scorecard reference — filled only after it was actually observed |
| Status | `verified` · `not verified` (with reason) · `superseded by AC-…` |

Rules: a criterion without a method is not accepted. Evidence is never written in
advance. `judgement` criteria are never reported as tested.

## Example

| ID | Criterion | Method | Evidence | Status |
| --- | --- | --- | --- | --- |
| AC-FORM-1 | Given the form is empty, when the user submits, then an error is announced to screen readers | automated: `tests/e2e/fixture.spec.ts` "form validates empty input…" | `npx playwright test` → 12 passed @ `abc1234` | verified |
