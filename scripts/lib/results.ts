export type StepStatus = "passed" | "failed" | "skipped";

export interface StepResult {
  id: string;
  title: string;
  status: StepStatus;
  exitCode: number | null;
  durationMs: number;
  command: string;
  log: string | null;
  /** Why a step was skipped; skipped steps never count as passed. */
  reason?: string;
}

export interface GateRun {
  schema: "beast.gate-results/v1";
  startedAt: string;
  finishedAt: string;
  commit: string | null;
  environment: { node: string; platform: string; ci: boolean };
  steps: StepResult[];
}

export type Verdict = "PASS" | "FAIL" | "INCOMPLETE";

/**
 * PASS only when every required step ran and passed. A skipped required step
 * yields INCOMPLETE, never PASS: absence of evidence is not evidence.
 */
export function verdict(steps: readonly StepResult[], required: readonly string[]): Verdict {
  if (steps.some((s) => s.status === "failed")) return "FAIL";
  for (const id of required) {
    const s = steps.find((x) => x.id === id);
    if (s?.status !== "passed") return "INCOMPLETE";
  }
  return "PASS";
}

/** Merges a new run's steps into an earlier run: later results for the same step win. */
export function mergeRuns(previous: GateRun | null, next: GateRun): GateRun {
  if (!previous) return next;
  const byId = new Map(previous.steps.map((s) => [s.id, s]));
  for (const s of next.steps) byId.set(s.id, s);
  return { ...next, startedAt: previous.startedAt, steps: [...byId.values()] };
}

export function renderSummary(run: GateRun, required: readonly string[]): string {
  const v = verdict(run.steps, required);
  const icon: Record<StepStatus, string> = { passed: "PASS", failed: "FAIL", skipped: "SKIP" };
  const rows = run.steps.map(
    (s) =>
      `| ${s.id} | ${icon[s.status]} | ${s.exitCode ?? "-"} | ${(s.durationMs / 1000).toFixed(1)}s | ${s.reason ?? s.title} |`,
  );
  const notRun = required.filter((id) => !run.steps.some((s) => s.id === id));
  return [
    `## BEAST quality gate: ${v}`,
    "",
    `Commit: \`${run.commit ?? "unknown"}\` · Node ${run.environment.node} · ${run.environment.platform}${run.environment.ci ? " · CI" : ""}`,
    "",
    "| Step | Result | Exit | Time | Note |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    ...(notRun.length ? ["", `Not run: ${notRun.join(", ")} (verdict cannot be PASS).`] : []),
    "",
  ].join("\n");
}
