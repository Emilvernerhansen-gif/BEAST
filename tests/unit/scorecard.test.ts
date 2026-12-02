import { describe, expect, it } from "vitest";
import { GATE_SCHEMA, type GateRun } from "../../scripts/lib/results.ts";
import {
  buildScorecard,
  type QualitativeItem,
  type ReleasePolicy,
  validateQualitative,
  validateScorecardInput,
} from "../../scripts/lib/scorecard.ts";

const KNOWN = ["unit", "lint"];
const POLICY: ReleasePolicy = { requiredSteps: ["unit"] };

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

const gate = (status: "passed" | "failed"): { run: GateRun; errors: string[] } => ({
  run: {
    schema: GATE_SCHEMA,
    identity: { runId: "r1", commit: "a".repeat(40), inputDigest: "b".repeat(64) },
    startedAt: "2026-12-01T00:00:00Z",
    finishedAt: "2026-12-01T00:01:00Z",
    environment: { node: "v22", platform: "linux-x64", ci: true },
    steps: [
      {
        id: "unit",
        title: "unit",
        status,
        exitCode: status === "passed" ? 0 : 1,
        durationMs: 1,
        command: "x",
        log: "l",
      },
    ],
  },
  errors: [],
});

const input = (items: unknown[], over: Record<string, unknown> = {}) => ({
  schema: "beast.scorecard/v1",
  product: "demo",
  requiredSteps: ["unit"],
  qualitative: items,
  ...over,
});

const build = (raw: unknown, g: { run: GateRun | null; errors: string[] }) => buildScorecard(raw, g, KNOWN, POLICY);

describe("validateQualitative", () => {
  it("accepts a complete assessment and unassessed items", () => {
    expect(
      validateQualitative([q(), q({ id: "Q2", score: null, assessor: null, evidence: null, date: null })]),
    ).toEqual([]);
  });
  it("rejects scores without assessor, evidence or date", () => {
    expect(validateQualitative([q({ assessor: "", evidence: null, date: "not a date" })])).toEqual([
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

describe("validateScorecardInput", () => {
  it("accepts a valid scorecard", () => {
    expect(validateScorecardInput(input([q()]), KNOWN, POLICY)).toEqual([]);
  });
  it("rejects empty, unknown, duplicate and policy-violating step lists", () => {
    expect(validateScorecardInput(input([q()], { requiredSteps: [] }), KNOWN, POLICY)).toContain(
      "requiredSteps must be a non-empty list",
    );
    const errs = validateScorecardInput(input([q()], { requiredSteps: ["lint", "lint", "made-up"] }), KNOWN, POLICY);
    expect(errs).toEqual([
      'requiredSteps: duplicate step "lint"',
      'requiredSteps: unknown step "made-up"',
      "requiredSteps omits steps the release policy requires: unit",
    ]);
  });
  it("rejects an empty criteria list without an explicit, attributable decision", () => {
    expect(validateScorecardInput(input([]), KNOWN, POLICY)[0]).toMatch(/explicit noQualitativeCriteria decision/);
    expect(
      validateScorecardInput(
        input([], { noQualitativeCriteria: { approvedBy: "Owner", date: "2026-12-01", reason: "internal tool" } }),
        KNOWN,
        POLICY,
      ),
    ).toEqual([]);
  });
  it("rejects bad schema, product, floor and items", () => {
    const errs = validateScorecardInput(
      {
        schema: "x",
        product: "",
        requiredSteps: ["unit"],
        qualitativeFloor: 0,
        qualitative: [5, { id: "", dimension: "fun", criterion: "", score: "4" }],
      },
      KNOWN,
      POLICY,
    );
    expect(errs).toEqual([
      'schema is "x", expected "beast.scorecard/v1"',
      "product is missing",
      "qualitativeFloor must be an integer 1-5",
      "qualitative[0]: not an object",
      "qualitative[1]: id is missing",
      "qualitative[1]: criterion is missing",
      'qualitative[1]: unknown dimension "fun"',
      "qualitative[1]: score must be a number or null",
    ]);
    expect(validateScorecardInput(null, KNOWN, POLICY)).toEqual(["scorecard is not a JSON object"]);
    expect(validateScorecardInput(input([], { qualitative: "x" }), KNOWN, POLICY)).toContain(
      "qualitative must be a list",
    );
  });
});

describe("buildScorecard", () => {
  it("is release eligible only with valid input, valid evidence, objective PASS and assessments at floor", () => {
    const r = build(input([q()]), gate("passed"));
    expect(r.objectiveVerdict).toBe("PASS");
    expect(r.releaseEligible).toBe(true);
    expect(r.markdown).toContain("Release eligible: **YES**");
  });
  it("never lets high qualitative scores override an objective failure", () => {
    const r = build(input([q({ score: 5 })]), gate("failed"));
    expect(r.objectiveVerdict).toBe("FAIL");
    expect(r.releaseEligible).toBe(false);
  });
  it("rejects missing or invalid gate evidence", () => {
    const r = build(input([q()]), { run: null, errors: ["stale: report is for commit x"] });
    expect(r.objectiveVerdict).toBe("INVALID");
    expect(r.releaseEligible).toBe(false);
    expect(r.markdown).toContain("Gate evidence rejected:\n- stale: report is for commit x");
    expect(build(input([q()]), { run: null, errors: [] }).evidenceErrors).toEqual(["no gate evidence"]);
  });
  it("is not eligible for an empty or invalid scorecard even with green evidence", () => {
    const r = build(input([], { requiredSteps: [] }), gate("passed"));
    expect(r.releaseEligible).toBe(false);
    expect(r.markdown).toContain("Invalid scorecard:");
    expect(build("garbage", gate("passed")).releaseEligible).toBe(false);
  });
  it("applies the release policy even when the file lists fewer steps", () => {
    const g = gate("passed");
    (g.run as GateRun).steps = [];
    const r = build(input([q()], { requiredSteps: ["lint"] }), g);
    expect(r.objectiveVerdict).toBe("INCOMPLETE");
    expect(r.releaseEligible).toBe(false);
  });
  it("blocks release on unassessed and below-floor items and keeps sections separate", () => {
    const r = build(
      input([q({ id: "A", score: null, assessor: null, evidence: null, date: null }), q({ id: "B", score: 2 })]),
      gate("passed"),
    );
    expect(r.unassessed).toEqual(["A"]);
    expect(r.belowFloor).toEqual(["B"]);
    expect(r.releaseEligible).toBe(false);
    expect(r.markdown.indexOf("## B. Qualitative")).toBeGreaterThan(r.markdown.indexOf("## A. Objective"));
    expect(r.markdown).toContain("never counted as test results");
  });
  it("reports invalid assessments and shows an approved no-criteria decision", () => {
    expect(build(input([q({ evidence: "" })]), gate("passed")).qualitativeIssues).toEqual([
      "Q1: scored without evidence",
    ]);
    const r = build(
      input([], { noQualitativeCriteria: { approvedBy: "Owner", date: "2026-12-01", reason: "tool" } }),
      gate("passed"),
    );
    expect(r.releaseEligible).toBe(true);
    expect(r.markdown).toContain("No qualitative criteria, by decision of Owner");
  });
});

describe("release policy: mandatory qualitative criteria", () => {
  const REQ: ReleasePolicy = {
    requiredSteps: ["unit"],
    requiredCriteria: [{ id: "Q1", dimension: "design", criterion: "Looks considered" }],
  };
  const b = (raw: unknown) => buildScorecard(raw, gate("passed"), KNOWN, REQ);

  it("is eligible when the mandatory criteria are present unchanged and assessed", () => {
    expect(b(input([q()])).releaseEligible).toBe(true);
  });
  it("is not eligible, even with PASS evidence, when the criteria are replaced, reworded or waived", () => {
    const replaced = b(input([q({ id: "QX" })]));
    expect(replaced.releaseEligible).toBe(false);
    expect(replaced.inputErrors).toContain("mandatory criterion Q1 (release policy) is missing");
    expect(b(input([q({ criterion: "Fine" })])).inputErrors).toContain(
      "mandatory criterion Q1 is altered; the release policy fixes its dimension and wording",
    );
    expect(b(input([q({ dimension: "product" })])).releaseEligible).toBe(false);
    const waived = b(input([], { noQualitativeCriteria: { approvedBy: "x", date: "2026-12-02", reason: "r" } }));
    expect(waived.inputErrors).toContain(
      "noQualitativeCriteria is not allowed: the release policy defines mandatory criteria",
    );
  });
  it("selects policies by approved profile only", async () => {
    const { policyFor, RELEASE_POLICIES } = await import("../../scripts/lib/release-policy.ts");
    expect(policyFor("foundation").errors).toEqual([]);
    expect(RELEASE_POLICIES.foundation?.requiredCriteria?.map((c) => c.id)).toEqual(["Q-PROD-1", "Q-ENG-1", "Q-OPS-1"]);
    const unknown = policyFor("card");
    expect(unknown.errors[0]).toMatch(/no approved release policy for product profile "card"/);
    expect(policyFor("toString").errors).toHaveLength(1);
    expect(buildScorecard(input([q()]), gate("passed"), KNOWN, POLICY, unknown.errors).releaseEligible).toBe(false);
  });
  it("the repository's foundation scorecard satisfies its policy", async () => {
    const { readFileSync } = await import("node:fs");
    const { policyFor } = await import("../../scripts/lib/release-policy.ts");
    const { GATE_IDS } = await import("../../scripts/lib/evidence.ts");
    const raw = JSON.parse(readFileSync("scorecards/foundation.json", "utf8"));
    expect(validateScorecardInput(raw, GATE_IDS, policyFor("foundation").policy)).toEqual([]);
  });
});

describe("release policy: minimum score", () => {
  const FLOORED: ReleasePolicy = {
    requiredSteps: ["unit"],
    requiredCriteria: [{ id: "Q1", dimension: "design", criterion: "Looks considered" }],
    qualitativeFloor: 3,
  };
  it("a scorecard cannot lower the policy minimum", async () => {
    const { effectiveFloor } = await import("../../scripts/lib/scorecard.ts");
    expect(effectiveFloor(FLOORED, 1)).toBe(3);
    expect(effectiveFloor(FLOORED, undefined)).toBe(3);
    expect(effectiveFloor(FLOORED, 4)).toBe(4);
    expect(effectiveFloor({ requiredSteps: [] }, undefined)).toBe(3);
    const r = buildScorecard(input([q({ score: 1 })], { qualitativeFloor: 1 }), gate("passed"), KNOWN, FLOORED);
    expect(r.releaseEligible).toBe(false);
    expect(r.belowFloor).toEqual(["Q1"]);
    expect(r.inputErrors).toContain(
      "qualitativeFloor 1 is below the release policy minimum 3; the scorecard cannot lower it",
    );
    expect(r.markdown).toContain("Floor: 3/5");
  });
  it("the foundation policy fixes the minimum at 3", async () => {
    const { RELEASE_POLICIES } = await import("../../scripts/lib/release-policy.ts");
    expect(RELEASE_POLICIES.foundation?.qualitativeFloor).toBe(3);
  });
});
