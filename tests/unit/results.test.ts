import { describe, expect, it } from "vitest";
import { GATE_STEPS, selectSteps } from "../../scripts/lib/gate-steps.ts";
import {
  EXIT,
  exitCodeFor,
  GATE_SCHEMA,
  type GateRun,
  renderInvalid,
  renderSummary,
  type StepResult,
  validateRun,
  validateStep,
  verdict,
} from "../../scripts/lib/results.ts";

const KNOWN = GATE_STEPS.map((s) => s.id);
const SHA = "a".repeat(40);
const DIGEST = "b".repeat(64);

const step = (id: string, status: StepResult["status"], exitCode?: number | null): StepResult => ({
  id,
  title: id,
  status,
  exitCode: exitCode !== undefined ? exitCode : status === "passed" ? 0 : status === "failed" ? 1 : null,
  durationMs: 1000,
  command: id,
  log: null,
});

const run = (steps: StepResult[]): GateRun => ({
  schema: GATE_SCHEMA,
  identity: { runId: "r1", commit: SHA, inputDigest: DIGEST },
  startedAt: "2026-12-01T00:00:00Z",
  finishedAt: "2026-12-01T00:01:00Z",
  environment: { node: "v22", platform: "linux-x64", ci: false },
  steps,
});

describe("verdict", () => {
  it("is PASS only when every required step passed with exit code 0", () => {
    expect(verdict([step("lint", "passed"), step("unit", "passed")], ["lint", "unit"])).toBe("PASS");
  });
  it("is FAIL when any step failed", () => {
    expect(verdict([step("lint", "passed"), step("unit", "failed")], ["lint", "unit"])).toBe("FAIL");
  });
  it("treats 'passed' with a non-zero or missing exit code as a failure, never a pass", () => {
    expect(verdict([step("lint", "passed", 1)], ["lint"])).toBe("FAIL");
    expect(verdict([step("lint", "passed", null)], ["lint"])).toBe("FAIL");
  });
  it("is INCOMPLETE when a required step was skipped or never ran", () => {
    expect(verdict([step("lint", "passed"), step("unit", "skipped")], ["lint", "unit"])).toBe("INCOMPLETE");
    expect(verdict([step("lint", "passed")], ["lint", "unit"])).toBe("INCOMPLETE");
  });
  it("is INCOMPLETE for an empty requirement list", () => {
    expect(verdict([], [])).toBe("INCOMPLETE");
  });
});

describe("exit code contract", () => {
  it("maps each verdict to exactly one exit code; only PASS is 0", () => {
    expect(exitCodeFor("PASS")).toBe(0);
    expect(exitCodeFor("FAIL")).toBe(1);
    expect(exitCodeFor("INCOMPLETE")).toBe(2);
    expect(exitCodeFor("INVALID")).toBe(3);
    expect(EXIT.USAGE).toBe(64);
  });
});

describe("validateStep", () => {
  it("accepts consistent results", () => {
    expect(validateStep(step("lint", "passed"), KNOWN, "s")).toEqual([]);
    expect(validateStep(step("lint", "failed", null), KNOWN, "s")).toEqual([]);
    expect(validateStep(step("lint", "skipped"), KNOWN, "s")).toEqual([]);
  });
  it("rejects inconsistent status/exit code pairs and unknown ids", () => {
    expect(validateStep(step("lint", "passed", 1), KNOWN, "s")[0]).toMatch(/requires exitCode 0/);
    expect(validateStep(step("lint", "failed", 0), KNOWN, "s")[0]).toMatch(/"failed" with exitCode 0/);
    expect(validateStep(step("lint", "skipped", 0), KNOWN, "s")[0]).toMatch(/"skipped" with exitCode 0/);
    expect(validateStep(step("nope", "passed"), KNOWN, "s")[0]).toMatch(/unknown step id/);
    expect(validateStep({ ...step("lint", "passed"), status: "ok" }, KNOWN, "s")).toContain(
      's (lint): invalid status "ok"',
    );
    const { exitCode: _omit, ...noCode } = step("lint", "passed");
    expect(validateStep(noCode, KNOWN, "s")).toContain("s (lint): exitCode is missing");
    expect(validateStep({ ...step("lint", "failed"), exitCode: 1.5 }, KNOWN, "s")).toContain(
      "s (lint): exitCode is not an integer",
    );
    expect(validateStep({ ...step("lint", "passed"), durationMs: -1 }, KNOWN, "s")).toContain(
      "s (lint): invalid durationMs",
    );
    expect(validateStep("x", KNOWN, "s")).toEqual(["s: not an object"]);
  });
});

describe("validateRun", () => {
  it("accepts a well-formed report for the expected identity", () => {
    const r = validateRun(run([step("lint", "passed")]), KNOWN, { commit: SHA, inputDigest: DIGEST, runId: "r1" });
    expect(r.errors).toEqual([]);
    expect(r.run).not.toBeNull();
  });
  it("rejects stale commit, inputs and run id", () => {
    const { errors } = validateRun(run([]), KNOWN, {
      commit: "c".repeat(40),
      inputDigest: "d".repeat(64),
      runId: "r2",
    });
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatch(/^stale: report is for commit/);
    expect(errors[1]).toMatch(/^stale: report was produced from different inputs/);
    expect(errors[2]).toMatch(/expected run r2/);
  });
  it("rejects wrong schema, missing identity, duplicates, invalid runs and non-objects", () => {
    expect(validateRun({ ...run([]), schema: "beast.gate-results/v1" }, KNOWN).errors[0]).toMatch(/schema/);
    expect(validateRun({ ...run([]), identity: undefined }, KNOWN).errors).toContain("identity is missing");
    expect(validateRun({ ...run([]), identity: { runId: "", commit: "x", inputDigest: "y" } }, KNOWN).errors).toEqual([
      "identity.runId is missing",
      "identity.commit is not a commit SHA",
      "identity.inputDigest is missing",
    ]);
    expect(validateRun(run([step("lint", "passed"), step("lint", "passed")]), KNOWN).errors).toContain(
      'steps[1]: duplicate step id "lint"',
    );
    expect(validateRun({ ...run([]), invalidReason: "inputs changed" }, KNOWN).errors).toContain(
      "run is invalid: inputs changed",
    );
    expect(validateRun({ ...run([]), steps: "x" }, KNOWN).errors).toContain("steps is not an array");
    expect(validateRun([], KNOWN).errors).toEqual(["report is not a JSON object"]);
  });
});

describe("rendering", () => {
  it("shows verdict, identity and steps that were not run", () => {
    const md = renderSummary(run([step("lint", "passed")]), ["lint", "unit"]);
    expect(md).toContain("BEAST quality gate: INCOMPLETE");
    expect(md).toContain(`Commit \`${SHA}\``);
    expect(md).toContain("run `r1`");
    expect(md).toContain("Not run: unit");
    expect(md).toContain("| lint | PASS | 0 | 1.0s |");
  });
  it("marks CI runs and renders invalid evidence", () => {
    const r = run([step("lint", "failed")]);
    r.environment.ci = true;
    expect(renderSummary(r, ["lint"])).toContain("· CI");
    expect(renderInvalid(["stale"])).toContain("INVALID EVIDENCE\n\n- stale");
  });
});

describe("selectSteps", () => {
  it("runs all steps by default in a stable order", () => {
    expect(selectSteps(GATE_STEPS, [], []).map((s) => s.id)).toEqual(KNOWN);
  });
  it("supports --only and --skip", () => {
    expect(selectSteps(GATE_STEPS, ["lint", "unit"], []).map((s) => s.id)).toEqual(["lint", "unit"]);
    expect(selectSteps(GATE_STEPS, [], ["lighthouse"]).some((s) => s.id === "lighthouse")).toBe(false);
  });
  it("rejects unknown step ids instead of silently ignoring them", () => {
    expect(() => selectSteps(GATE_STEPS, ["lnit"], [])).toThrow(/Unknown gate step "lnit"/);
  });
  it("defines every required tool once", () => {
    expect(new Set(KNOWN).size).toBe(KNOWN.length);
    for (const id of ["lint", "typecheck", "unit", "secrets", "e2e", "lighthouse"]) expect(KNOWN).toContain(id);
  });
});
