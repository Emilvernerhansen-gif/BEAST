import { describe, expect, it } from "vitest";
import type { GateRun } from "../../scripts/lib/results.ts";
import {
  buildScorecard,
  type QualitativeItem,
  type ScorecardInput,
  validateQualitative,
} from "../../scripts/lib/scorecard.ts";

const q = (over: Partial<QualitativeItem> = {}): QualitativeItem => ({
  id: "Q1",
  dimension: "design",
  criterion: "Looks considered",
  score: 4,
  assessor: "Codex review",
  evidence: "reports/critique.md",
  date: "2026-12-01",
  ...over,
});

const gate = (status: "passed" | "failed"): GateRun => ({
  schema: "beast.gate-results/v1",
  startedAt: "2026-12-01T00:00:00Z",
  finishedAt: "2026-12-01T00:01:00Z",
  commit: "abc123",
  environment: { node: "v22", platform: "linux-x64", ci: true },
  steps: [
    {
      id: "unit",
      title: "unit",
      status,
      exitCode: status === "passed" ? 0 : 1,
      durationMs: 1,
      command: "x",
      log: "reports/gate/unit.log",
    },
  ],
});

const input = (items: QualitativeItem[]): ScorecardInput => ({
  schema: "beast.scorecard/v1",
  product: "demo",
  requiredSteps: ["unit"],
  qualitative: items,
});

describe("validateQualitative", () => {
  it("accepts a complete assessment and unassessed items", () => {
    expect(
      validateQualitative([q(), q({ id: "Q2", score: null, assessor: null, evidence: null, date: null })]),
    ).toEqual([]);
  });
  it("rejects scores without assessor, evidence or date", () => {
    const issues = validateQualitative([q({ assessor: "", evidence: null, date: "not a date" })]);
    expect(issues).toEqual([
      "Q1: scored without a named assessor",
      "Q1: scored without evidence",
      "Q1: scored without a valid date",
    ]);
  });
  it("rejects out-of-range scores and duplicate ids", () => {
    expect(validateQualitative([q({ score: 6 }), q({ score: 2.5 })])).toEqual([
      "Q1: score must be an integer 1-5",
      "Q1: duplicate id",
      "Q1: score must be an integer 1-5",
    ]);
  });
});

describe("buildScorecard", () => {
  it("is release eligible only with objective PASS and all assessments at or above floor", () => {
    const r = buildScorecard(input([q()]), gate("passed"));
    expect(r.objectiveVerdict).toBe("PASS");
    expect(r.releaseEligible).toBe(true);
    expect(r.markdown).toContain("Release eligible: **YES**");
  });
  it("never lets high qualitative scores override an objective failure", () => {
    const r = buildScorecard(input([q({ score: 5 })]), gate("failed"));
    expect(r.objectiveVerdict).toBe("FAIL");
    expect(r.releaseEligible).toBe(false);
  });
  it("is INCOMPLETE without gate results", () => {
    const r = buildScorecard(input([q()]), null);
    expect(r.objectiveVerdict).toBe("INCOMPLETE");
    expect(r.markdown).toContain("no gate results found");
    expect(r.markdown).toContain("| unit | NOT RUN |");
  });
  it("blocks release on unassessed and below-floor items and keeps sections separate", () => {
    const r = buildScorecard(
      input([q({ id: "A", score: null, assessor: null, evidence: null, date: null }), q({ id: "B", score: 2 })]),
      gate("passed"),
    );
    expect(r.unassessed).toEqual(["A"]);
    expect(r.belowFloor).toEqual(["B"]);
    expect(r.releaseEligible).toBe(false);
    const objective = r.markdown.indexOf("## A. Objective results");
    const qualitative = r.markdown.indexOf("## B. Qualitative assessments");
    expect(objective).toBeGreaterThan(-1);
    expect(qualitative).toBeGreaterThan(objective);
    expect(r.markdown).toContain("never counted as test results");
  });
  it("reports invalid assessments", () => {
    const r = buildScorecard(input([q({ evidence: "" })]), gate("passed"));
    expect(r.qualitativeIssues).toEqual(["Q1: scored without evidence"]);
    expect(r.markdown).toContain("Invalid assessments:");
    expect(r.releaseEligible).toBe(false);
  });
});
