import { describe, expect, it } from "vitest";
import { GATE_STEPS, selectSteps } from "../../scripts/lib/gate-steps.ts";
import { type GateRun, mergeRuns, renderSummary, type StepResult, verdict } from "../../scripts/lib/results.ts";

const step = (id: string, status: StepResult["status"]): StepResult => ({
  id,
  title: id,
  status,
  exitCode: status === "passed" ? 0 : status === "failed" ? 1 : null,
  durationMs: 1000,
  command: id,
  log: null,
});

const run = (steps: StepResult[]): GateRun => ({
  schema: "beast.gate-results/v1",
  startedAt: "2026-12-01T00:00:00Z",
  finishedAt: "2026-12-01T00:01:00Z",
  commit: "abc",
  environment: { node: "v22", platform: "linux-x64", ci: false },
  steps,
});

describe("verdict", () => {
  it("is PASS only when every required step passed", () => {
    expect(verdict([step("a", "passed"), step("b", "passed")], ["a", "b"])).toBe("PASS");
  });
  it("is FAIL when any step failed, even if others passed", () => {
    expect(verdict([step("a", "passed"), step("b", "failed")], ["a", "b"])).toBe("FAIL");
  });
  it("is INCOMPLETE, never PASS, when a required step was skipped", () => {
    expect(verdict([step("a", "passed"), step("b", "skipped")], ["a", "b"])).toBe("INCOMPLETE");
  });
  it("is INCOMPLETE when a required step never ran", () => {
    expect(verdict([step("a", "passed")], ["a", "b"])).toBe("INCOMPLETE");
  });
});

describe("mergeRuns", () => {
  it("returns the new run when there is no previous one", () => {
    const next = run([step("a", "passed")]);
    expect(mergeRuns(null, next)).toBe(next);
  });
  it("lets later results replace earlier ones for the same step and keeps the rest", () => {
    const merged = mergeRuns(run([step("a", "failed"), step("b", "passed")]), run([step("a", "passed")]));
    expect(merged.steps.map((s) => `${s.id}:${s.status}`)).toEqual(["a:passed", "b:passed"]);
    expect(merged.startedAt).toBe("2026-12-01T00:00:00Z");
  });
});

describe("renderSummary", () => {
  it("shows the verdict and names steps that were not run", () => {
    const md = renderSummary(run([step("a", "passed")]), ["a", "b"]);
    expect(md).toContain("BEAST quality gate: INCOMPLETE");
    expect(md).toContain("Not run: b");
    expect(md).toContain("| a | PASS | 0 | 1.0s |");
  });
  it("marks CI runs and failed steps", () => {
    const r = run([step("a", "failed")]);
    r.environment.ci = true;
    const md = renderSummary(r, ["a"]);
    expect(md).toContain("FAIL");
    expect(md).toContain("· CI");
  });
});

describe("selectSteps", () => {
  it("runs all steps by default in a stable order", () => {
    expect(selectSteps(GATE_STEPS, [], []).map((s) => s.id)).toEqual(GATE_STEPS.map((s) => s.id));
  });
  it("supports --only and --skip", () => {
    expect(selectSteps(GATE_STEPS, ["lint", "unit"], []).map((s) => s.id)).toEqual(["lint", "unit"]);
    expect(selectSteps(GATE_STEPS, [], ["lighthouse"]).some((s) => s.id === "lighthouse")).toBe(false);
  });
  it("rejects unknown step ids instead of silently ignoring them", () => {
    expect(() => selectSteps(GATE_STEPS, ["lnit"], [])).toThrow(/Unknown gate step "lnit"/);
  });
  it("defines every required tool once", () => {
    const ids = GATE_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["lint", "typecheck", "unit", "secrets", "e2e", "lighthouse"]) expect(ids).toContain(id);
  });
});
