import type { GateRun, Verdict } from "./results.ts";
import { verdict } from "./results.ts";

/**
 * A product scorecard keeps two kinds of evidence strictly apart:
 *  - objective: machine results from the quality gate (pass/fail, never edited by hand)
 *  - qualitative: human or agent judgements with a named assessor and evidence
 * Qualitative scores can never turn a failing objective verdict into a release.
 */
export interface QualitativeItem {
  id: string;
  dimension: "product" | "design" | "engineering" | "quality" | "operations";
  criterion: string;
  /** 1 (poor) to 5 (excellent); null = not yet assessed. */
  score: number | null;
  assessor: string | null;
  evidence: string | null;
  date: string | null;
}

export interface ScorecardInput {
  schema: "beast.scorecard/v1";
  product: string;
  /** Gate steps that must pass for this product. */
  requiredSteps: string[];
  /** Minimum acceptable qualitative score per item (default 3). */
  qualitativeFloor?: number;
  qualitative: QualitativeItem[];
}

export interface ScorecardReport {
  product: string;
  objectiveVerdict: Verdict;
  qualitativeIssues: string[];
  unassessed: string[];
  belowFloor: string[];
  releaseEligible: boolean;
  markdown: string;
}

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

export function buildScorecard(input: ScorecardInput, gate: GateRun | null): ScorecardReport {
  const floor = input.qualitativeFloor ?? 3;
  const steps = gate?.steps ?? [];
  const objectiveVerdict = gate ? verdict(steps, input.requiredSteps) : "INCOMPLETE";
  const qualitativeIssues = validateQualitative(input.qualitative);
  const unassessed = input.qualitative.filter((q) => q.score === null).map((q) => q.id);
  const belowFloor = input.qualitative.filter((q) => q.score !== null && q.score < floor).map((q) => q.id);
  const releaseEligible =
    objectiveVerdict === "PASS" && qualitativeIssues.length === 0 && unassessed.length === 0 && belowFloor.length === 0;

  const objRows = input.requiredSteps.map((id) => {
    const s = steps.find((x) => x.id === id);
    return `| ${id} | ${s ? s.status.toUpperCase() : "NOT RUN"} | ${s?.exitCode ?? "-"} | ${s?.log ?? "-"} |`;
  });
  const qRows = input.qualitative.map(
    (q) =>
      `| ${q.id} | ${q.dimension} | ${q.criterion} | ${q.score ?? "not assessed"} | ${q.assessor ?? "-"} | ${q.evidence ?? "-"} |`,
  );
  const markdown = [
    `# Scorecard: ${input.product}`,
    "",
    `Release eligible: **${releaseEligible ? "YES" : "NO"}**`,
    "",
    "## A. Objective results (measured by the quality gate)",
    "",
    `Gate verdict: **${objectiveVerdict}**${gate ? ` · commit \`${gate.commit ?? "unknown"}\` · ${gate.finishedAt}` : " · no gate results found"}`,
    "",
    "| Step | Result | Exit | Log |",
    "| --- | --- | --- | --- |",
    ...objRows,
    "",
    "## B. Qualitative assessments (judgement, not measurement)",
    "",
    `These are opinions with named assessors and evidence. They are never counted as test results. Floor: ${floor}/5.`,
    "",
    "| ID | Dimension | Criterion | Score | Assessor | Evidence |",
    "| --- | --- | --- | --- | --- | --- |",
    ...qRows,
    "",
    ...(qualitativeIssues.length ? ["Invalid assessments:", ...qualitativeIssues.map((i) => `- ${i}`), ""] : []),
    ...(unassessed.length ? [`Not yet assessed: ${unassessed.join(", ")}`, ""] : []),
    ...(belowFloor.length ? [`Below floor: ${belowFloor.join(", ")}`, ""] : []),
  ].join("\n");
  return {
    product: input.product,
    objectiveVerdict,
    qualitativeIssues,
    unassessed,
    belowFloor,
    releaseEligible,
    markdown,
  };
}
