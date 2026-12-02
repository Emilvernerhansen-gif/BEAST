// Release policies of approved product profiles. The profile is the scorecard's file
// name (scorecards/<profile>.json); a scorecard cannot choose or weaken its policy.
// Changing a policy is a reviewed change to this file (CODEOWNERS: /scripts/).
import { GATE_IDS } from "./evidence.ts";
import type { ReleasePolicy } from "./scorecard.ts";

export const RELEASE_POLICIES: Readonly<Record<string, ReleasePolicy>> = {
  foundation: {
    requiredSteps: GATE_IDS,
    qualitativeFloor: 3,
    requiredCriteria: [
      {
        id: "Q-PROD-1",
        dimension: "product",
        criterion: "The working standard is understandable to a non-technical product owner",
      },
      {
        id: "Q-ENG-1",
        dimension: "engineering",
        criterion: "Independent code review (Codex) found no blocking defects in the foundation",
      },
      {
        id: "Q-OPS-1",
        dimension: "operations",
        criterion: "CI results on GitHub are readable and actionable from the PR page",
      },
    ],
  },
};

/** Applied to a scorecard without an approved profile, in addition to rejecting it. */
export const STRICTEST_FALLBACK: ReleasePolicy = { requiredSteps: GATE_IDS };

export function policyFor(profile: string): { policy: ReleasePolicy; errors: string[] } {
  const policy = Object.hasOwn(RELEASE_POLICIES, profile) ? RELEASE_POLICIES[profile] : undefined;
  if (policy) return { policy, errors: [] };
  return {
    policy: STRICTEST_FALLBACK,
    errors: [
      `no approved release policy for product profile "${profile}" (approved: ${Object.keys(RELEASE_POLICIES).join(", ")})`,
    ],
  };
}
