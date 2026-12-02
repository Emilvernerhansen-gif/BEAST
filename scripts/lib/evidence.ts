// The one way to read gate evidence: the published snapshot, validated at runtime and
// required to be for exactly the current commit and inputs. Used by summary and scorecard.
import { GATE_STEPS } from "./gate-steps.ts";
import { currentInputs } from "./identity.ts";
import { type GateRun, validateRun } from "./results.ts";
import { readSnapshot } from "./run-store.ts";

export const GATE_IDS: readonly string[] = GATE_STEPS.map((s) => s.id);

export function loadCurrentEvidence(root: string): { run: GateRun | null; errors: string[] } {
  const { value, errors } = readSnapshot(root);
  if (errors.length > 0) return { run: null, errors };
  return validateRun(value, GATE_IDS, currentInputs(root));
}
