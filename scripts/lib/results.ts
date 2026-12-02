import type { RunIdentity } from "./identity.ts";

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

export const GATE_SCHEMA = "beast.gate-results/v2";

export interface GateRun {
  schema: typeof GATE_SCHEMA;
  identity: RunIdentity;
  startedAt: string;
  finishedAt: string;
  environment: { node: string; platform: string; ci: boolean };
  steps: StepResult[];
  /** Set when the run itself is not valid evidence (e.g. inputs changed while it ran). */
  invalidReason?: string;
}

export type Verdict = "PASS" | "FAIL" | "INCOMPLETE";

/** The single translation from evidence state to process exit status. */
export const EXIT = { PASS: 0, FAIL: 1, INCOMPLETE: 2, INVALID: 3, USAGE: 64 } as const;
export function exitCodeFor(v: Verdict | "INVALID"): number {
  return EXIT[v];
}

const isPassed = (s: StepResult): boolean => s.status === "passed" && s.exitCode === 0;

/**
 * PASS only when every required step ran and passed with exit code 0. Anything not run
 * or skipped is INCOMPLETE, never PASS; an inconsistent "passed" counts as a failure.
 */
export function verdict(steps: readonly StepResult[], required: readonly string[]): Verdict {
  if (required.length === 0) return "INCOMPLETE";
  if (steps.some((s) => s.status === "failed" || (s.status === "passed" && s.exitCode !== 0))) return "FAIL";
  for (const id of required) {
    const s = steps.find((x) => x.id === id);
    if (!s || !isPassed(s)) return "INCOMPLETE";
  }
  return "PASS";
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Checks one step result for shape and status/exit-code consistency. */
export function validateStep(s: unknown, known: readonly string[], where: string): string[] {
  if (!isObject(s)) return [`${where}: not an object`];
  const errors: string[] = [];
  const id = typeof s.id === "string" ? s.id : "";
  if (!known.includes(id)) errors.push(`${where}: unknown step id ${JSON.stringify(s.id)}`);
  const label = `${where} (${id || "?"})`;
  if (!("exitCode" in s)) errors.push(`${label}: exitCode is missing`);
  const code = s.exitCode;
  if (code !== null && code !== undefined && !Number.isInteger(code))
    errors.push(`${label}: exitCode is not an integer`);
  switch (s.status) {
    case "passed":
      if (code !== 0) errors.push(`${label}: status "passed" requires exitCode 0, got ${JSON.stringify(code ?? null)}`);
      break;
    case "failed":
      if (code === 0) errors.push(`${label}: status "failed" with exitCode 0`);
      break;
    case "skipped":
      if (code !== null && code !== undefined) errors.push(`${label}: status "skipped" with exitCode ${code}`);
      break;
    default:
      errors.push(`${label}: invalid status ${JSON.stringify(s.status)}`);
  }
  if (typeof s.durationMs !== "number" || s.durationMs < 0) errors.push(`${label}: invalid durationMs`);
  return errors;
}

/**
 * Runtime validation of a gate report read from disk. With `expected`, the report must
 * be evidence for exactly those inputs (current commit and input digest; and run id
 * when given). Never trust a type cast of JSON.parse.
 */
export function validateRun(
  value: unknown,
  known: readonly string[],
  expected?: Partial<RunIdentity>,
): { run: GateRun | null; errors: string[] } {
  if (!isObject(value)) return { run: null, errors: ["report is not a JSON object"] };
  const errors: string[] = [];
  if (value.schema !== GATE_SCHEMA) {
    errors.push(`schema is ${JSON.stringify(value.schema ?? null)}, expected "${GATE_SCHEMA}"`);
  }
  const id = value.identity;
  if (!isObject(id)) errors.push("identity is missing");
  else {
    if (typeof id.runId !== "string" || id.runId.length === 0) errors.push("identity.runId is missing");
    if (typeof id.commit !== "string" || !/^[0-9a-f]{40}$/.test(id.commit))
      errors.push("identity.commit is not a commit SHA");
    if (typeof id.inputDigest !== "string" || !/^[0-9a-f]{64}$/.test(id.inputDigest))
      errors.push("identity.inputDigest is missing");
  }
  if (typeof value.invalidReason === "string") errors.push(`run is invalid: ${value.invalidReason}`);
  if (!Array.isArray(value.steps)) errors.push("steps is not an array");
  else {
    const seen = new Set<string>();
    value.steps.forEach((s, i) => {
      errors.push(...validateStep(s, known, `steps[${i}]`));
      const sid = isObject(s) ? String(s.id) : "";
      if (seen.has(sid)) errors.push(`steps[${i}]: duplicate step id "${sid}"`);
      seen.add(sid);
    });
  }
  if (expected && isObject(id)) {
    if (expected.commit !== undefined && id.commit !== expected.commit)
      errors.push(`stale: report is for commit ${String(id.commit)}, current commit is ${expected.commit}`);
    if (expected.inputDigest !== undefined && id.inputDigest !== expected.inputDigest)
      errors.push(
        "stale: report was produced from different inputs (uncommitted changes, untracked files or runtime differ)",
      );
    if (expected.runId !== undefined && id.runId !== expected.runId)
      errors.push(`report is for run ${String(id.runId)}, expected run ${expected.runId}`);
  }
  return { run: errors.length === 0 ? (value as unknown as GateRun) : null, errors };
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
    `Commit \`${run.identity.commit}\` · inputs \`${run.identity.inputDigest.slice(0, 12)}\` · run \`${run.identity.runId}\` · Node ${run.environment.node} · ${run.environment.platform}${run.environment.ci ? " · CI" : ""}`,
    "",
    "| Step | Result | Exit | Time | Note |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    ...(notRun.length ? ["", `Not run: ${notRun.join(", ")} (verdict cannot be PASS).`] : []),
    "",
  ].join("\n");
}

export function renderInvalid(errors: readonly string[]): string {
  return ["## BEAST quality gate: INVALID EVIDENCE", "", ...errors.map((e) => `- ${e}`), ""].join("\n");
}
