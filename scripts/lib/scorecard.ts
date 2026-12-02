import type { GateRun, Verdict } from "./results.ts";
import { verdict } from "./results.ts";

/**
 * A product scorecard keeps two kinds of evidence strictly apart:
 *  - objective: machine results from the quality gate (validated snapshot, never edited by hand)
 *  - qualitative: human or agent judgements with a named assessor, date and evidence
 * Qualitative scores can never turn a failing or missing objective verdict into a release.
 */
export const DIMENSIONS = ["product", "design", "engineering", "quality", "operations"] as const;

export interface QualitativeItem {
  id: string;
  dimension: (typeof DIMENSIONS)[number];
  criterion: string;
  /** 1 (poor) to 5 (excellent); null = not yet assessed. */
  score: number | null;
  assessor: string | null;
  evidence: string | null;
  date: string | null;
}

/** An explicit, attributable product decision that this product has no qualitative criteria. */
export interface NoQualitativeApproval {
  approvedBy: string;
  date: string;
  reason: string;
}

export interface ScorecardInput {
  schema: "beast.scorecard/v1";
  product: string;
  /** Gate steps that must pass; must include every step the release policy requires. */
  requiredSteps: string[];
  /** Minimum acceptable qualitative score per item (integer 1-5, default 3). */
  qualitativeFloor?: number;
  qualitative: QualitativeItem[];
  noQualitativeCriteria?: NoQualitativeApproval;
}

/** A qualitative criterion the release policy makes mandatory, with its exact wording. */
export interface RequiredCriterion {
  id: string;
  dimension: (typeof DIMENSIONS)[number];
  criterion: string;
}

/**
 * Release policy of an approved product profile, defined in code (scripts/lib/release-policy.ts)
 * and reviewed via CODEOWNERS, independent of any scorecard file.
 */
export interface ReleasePolicy {
  requiredSteps: readonly string[];
  /** Criteria a scorecard must contain unchanged (id, dimension and wording); scores come from the file. */
  requiredCriteria?: readonly RequiredCriterion[];
  /** Minimum qualitative score. A scorecard may raise it, never lower it. */
  qualitativeFloor?: number;
}

/** The floor that applies: the policy minimum, raised (never lowered) by the scorecard. Default 3. */
export function effectiveFloor(policy: ReleasePolicy, inputFloor: unknown): number {
  const fromInput = typeof inputFloor === "number" && Number.isInteger(inputFloor) ? inputFloor : undefined;
  const policyFloor = policy.qualitativeFloor ?? 1;
  return Math.max(policyFloor, fromInput ?? Math.max(policyFloor, 3));
}

export interface ScorecardReport {
  product: string;
  objectiveVerdict: Verdict | "INVALID";
  inputErrors: string[];
  evidenceErrors: string[];
  qualitativeIssues: string[];
  unassessed: string[];
  belowFloor: string[];
  releaseEligible: boolean;
  markdown: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export function validateQualitative(items: readonly QualitativeItem[]): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const q of items) {
    if (seen.has(q.id)) issues.push(`${q.id}: duplicate id`);
    seen.add(q.id);
    if (q.score === null) continue;
    if (!Number.isInteger(q.score) || q.score < 1 || q.score > 5) issues.push(`${q.id}: score must be an integer 1-5`);
    if (!q.assessor?.trim()) issues.push(`${q.id}: scored without a named assessor`);
    if (!q.evidence?.trim()) issues.push(`${q.id}: scored without evidence`);
    if (!q.date || Number.isNaN(Date.parse(q.date))) issues.push(`${q.id}: scored without a valid date`);
  }
  return issues;
}

/** Runtime validation of a scorecard file against the known gate steps and the release policy. */
export function validateScorecardInput(value: unknown, known: readonly string[], policy: ReleasePolicy): string[] {
  if (!isObject(value)) return ["scorecard is not a JSON object"];
  const errors: string[] = [];
  if (value.schema !== "beast.scorecard/v1")
    errors.push(`schema is ${JSON.stringify(value.schema ?? null)}, expected "beast.scorecard/v1"`);
  if (!nonEmpty(value.product)) errors.push("product is missing");
  if (!Array.isArray(value.requiredSteps) || value.requiredSteps.length === 0) {
    errors.push("requiredSteps must be a non-empty list");
  } else {
    const seen = new Set<string>();
    for (const s of value.requiredSteps) {
      if (typeof s !== "string" || !known.includes(s)) errors.push(`requiredSteps: unknown step ${JSON.stringify(s)}`);
      else if (seen.has(s)) errors.push(`requiredSteps: duplicate step "${s}"`);
      seen.add(String(s));
    }
    const missing = policy.requiredSteps.filter((s) => !seen.has(s));
    if (missing.length) errors.push(`requiredSteps omits steps the release policy requires: ${missing.join(", ")}`);
  }
  if (value.qualitativeFloor !== undefined) {
    const f = value.qualitativeFloor;
    if (typeof f !== "number" || !Number.isInteger(f) || f < 1 || f > 5)
      errors.push("qualitativeFloor must be an integer 1-5");
  }
  if (
    policy.qualitativeFloor !== undefined &&
    typeof value.qualitativeFloor === "number" &&
    value.qualitativeFloor < policy.qualitativeFloor
  ) {
    errors.push(
      `qualitativeFloor ${value.qualitativeFloor} is below the release policy minimum ${policy.qualitativeFloor}; the scorecard cannot lower it`,
    );
  }
  if (!Array.isArray(value.qualitative)) errors.push("qualitative must be a list");
  else {
    const required = policy.requiredCriteria ?? [];
    for (const r of required) {
      const hit = value.qualitative.find((q) => isObject(q) && q.id === r.id);
      if (!isObject(hit)) {
        errors.push(`mandatory criterion ${r.id} (release policy) is missing`);
      } else if (hit.dimension !== r.dimension || hit.criterion !== r.criterion) {
        errors.push(`mandatory criterion ${r.id} is altered; the release policy fixes its dimension and wording`);
      }
    }
    if (required.length > 0 && value.noQualitativeCriteria !== undefined) {
      errors.push("noQualitativeCriteria is not allowed: the release policy defines mandatory criteria");
    }
    if (value.qualitative.length === 0 && required.length === 0) {
      const a = value.noQualitativeCriteria;
      if (
        !isObject(a) ||
        !nonEmpty(a.approvedBy) ||
        !nonEmpty(a.reason) ||
        !nonEmpty(a.date) ||
        Number.isNaN(Date.parse(String(a.date)))
      ) {
        errors.push(
          "qualitative is empty: an explicit noQualitativeCriteria decision (approvedBy, date, reason) is required",
        );
      }
    }
    value.qualitative.forEach((q, i) => {
      if (!isObject(q)) {
        errors.push(`qualitative[${i}]: not an object`);
        return;
      }
      if (!nonEmpty(q.id)) errors.push(`qualitative[${i}]: id is missing`);
      if (!nonEmpty(q.criterion)) errors.push(`qualitative[${i}]: criterion is missing`);
      if (!DIMENSIONS.includes(q.dimension as (typeof DIMENSIONS)[number]))
        errors.push(`qualitative[${i}]: unknown dimension ${JSON.stringify(q.dimension)}`);
      if (q.score !== null && typeof q.score !== "number")
        errors.push(`qualitative[${i}]: score must be a number or null`);
    });
  }
  return errors;
}

export interface GateEvidence {
  run: GateRun | null;
  errors: string[];
}

export function buildScorecard(
  raw: unknown,
  gate: GateEvidence,
  known: readonly string[],
  policy: ReleasePolicy,
  policyErrors: readonly string[] = [],
): ScorecardReport {
  const inputErrors = [...policyErrors, ...validateScorecardInput(raw, known, policy)];
  const input = (isObject(raw) ? raw : {}) as Partial<ScorecardInput>;
  const required = Array.isArray(input.requiredSteps) ? input.requiredSteps.map(String) : [];
  const qualitative = Array.isArray(input.qualitative)
    ? (input.qualitative.filter(isObject) as unknown as QualitativeItem[])
    : [];
  const floor = effectiveFloor(policy, input.qualitativeFloor);
  const evidenceErrors = gate.run ? [] : gate.errors.length ? gate.errors : ["no gate evidence"];
  const steps = gate.run?.steps ?? [];
  const objectiveVerdict: Verdict | "INVALID" = gate.run
    ? verdict(steps, [...new Set([...required, ...policy.requiredSteps])])
    : "INVALID";
  const qualitativeIssues = validateQualitative(qualitative);
  const unassessed = qualitative.filter((q) => q.score === null).map((q) => q.id);
  const belowFloor = qualitative.filter((q) => typeof q.score === "number" && q.score < floor).map((q) => q.id);
  const releaseEligible =
    inputErrors.length === 0 &&
    evidenceErrors.length === 0 &&
    objectiveVerdict === "PASS" &&
    qualitativeIssues.length === 0 &&
    unassessed.length === 0 &&
    belowFloor.length === 0;

  const objRows = required.map((id) => {
    const s = steps.find((x) => x.id === id);
    return `| ${id} | ${s ? s.status.toUpperCase() : "NOT RUN"} | ${s?.exitCode ?? "-"} | ${s?.log ?? "-"} |`;
  });
  const qRows = qualitative.map(
    (q) =>
      `| ${q.id} | ${q.dimension} | ${q.criterion} | ${q.score ?? "not assessed"} | ${q.assessor ?? "-"} | ${q.evidence ?? "-"} |`,
  );
  const id = gate.run?.identity;
  const markdown = [
    `# Scorecard: ${typeof input.product === "string" ? input.product : "(invalid)"}`,
    "",
    `Release eligible: **${releaseEligible ? "YES" : "NO"}**`,
    "",
    ...(inputErrors.length ? ["Invalid scorecard:", ...inputErrors.map((e) => `- ${e}`), ""] : []),
    "## A. Objective results (measured by the quality gate)",
    "",
    `Gate verdict: **${objectiveVerdict}**${id ? ` · commit \`${id.commit}\` · run \`${id.runId}\`` : ""}`,
    "",
    ...(evidenceErrors.length ? ["Gate evidence rejected:", ...evidenceErrors.map((e) => `- ${e}`), ""] : []),
    "| Step | Result | Exit | Log |",
    "| --- | --- | --- | --- |",
    ...objRows,
    "",
    "## B. Qualitative assessments (judgement, not measurement)",
    "",
    `These are opinions with named assessors and evidence. They are never counted as test results. Floor: ${floor}/5.`,
    "",
    ...(input.noQualitativeCriteria && qualitative.length === 0
      ? [
          `No qualitative criteria, by decision of ${input.noQualitativeCriteria.approvedBy} (${input.noQualitativeCriteria.date}): ${input.noQualitativeCriteria.reason}`,
          "",
        ]
      : []),
    "| ID | Dimension | Criterion | Score | Assessor | Evidence |",
    "| --- | --- | --- | --- | --- | --- |",
    ...qRows,
    "",
    ...(qualitativeIssues.length ? ["Invalid assessments:", ...qualitativeIssues.map((i) => `- ${i}`), ""] : []),
    ...(unassessed.length ? [`Not yet assessed: ${unassessed.join(", ")}`, ""] : []),
    ...(belowFloor.length ? [`Below floor: ${belowFloor.join(", ")}`, ""] : []),
  ].join("\n");
  return {
    product: typeof input.product === "string" ? input.product : "",
    objectiveVerdict,
    inputErrors,
    evidenceErrors,
    qualitativeIssues,
    unassessed,
    belowFloor,
    releaseEligible,
    markdown,
  };
}
