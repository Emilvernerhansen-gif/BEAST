// Storage for gate runs. Every run has its own directory; step results are recorded
// with the identity they were produced under; the published snapshot
// (reports/gate/results.json) is replaced atomically and removed when a new run starts,
// so an interrupted or new run never inherits an earlier green report.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Inputs, identityMismatch, type RunIdentity } from "./identity.ts";
import { GATE_SCHEMA, type GateRun, type StepResult, validateStep } from "./results.ts";

export const STEP_SCHEMA = "beast.gate-step/v2";

export interface RunMeta {
  identity: RunIdentity;
  startedAt: string;
  environment: GateRun["environment"];
}

export const gateDir = (root: string) => join(root, "reports", "gate");
export const runDir = (root: string, runId: string) => join(gateDir(root), "runs", runId);
export const snapshotPath = (root: string) => join(gateDir(root), "results.json");
export const summaryPath = (root: string) => join(gateDir(root), "summary.md");

/** Writes via a temporary file and rename, so readers never see a partial file. */
export function writeAtomic(path: string, content: string): void {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

export function invalidateSnapshot(root: string): void {
  rmSync(snapshotPath(root), { force: true });
  rmSync(summaryPath(root), { force: true });
}

/**
 * Starts a run, or joins an existing one. Joining is only allowed for the same commit
 * and the same inputs; otherwise the mismatches are returned and nothing is written.
 */
export function beginOrJoinRun(
  root: string,
  runId: string,
  inputs: Inputs,
  environment: GateRun["environment"],
): { meta: RunMeta; errors: string[] } {
  const dir = runDir(root, runId);
  const metaPath = join(dir, "run.json");
  const identity: RunIdentity = { runId, ...inputs };
  if (existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as RunMeta;
    const errors = identityMismatch(meta.identity, identity).map(
      (m) => `run ${runId} was started for other inputs: ${m}`,
    );
    return { meta, errors };
  }
  mkdirSync(join(dir, "steps"), { recursive: true });
  const meta: RunMeta = { identity, startedAt: new Date().toISOString(), environment };
  writeAtomic(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
  return { meta, errors: [] };
}

export function recordStep(root: string, identity: RunIdentity, result: StepResult): void {
  const dir = join(runDir(root, identity.runId), "steps");
  mkdirSync(dir, { recursive: true });
  writeAtomic(
    join(dir, `${result.id}.json`),
    `${JSON.stringify({ schema: STEP_SCHEMA, identity, result }, null, 2)}\n`,
  );
}

/**
 * Assembles a run from its recorded steps. Every record must carry the run's identity;
 * records from another commit, other inputs or another run are rejected, never merged.
 */
export function assembleRun(
  root: string,
  runId: string,
  order: readonly string[],
): { run: GateRun | null; errors: string[] } {
  const dir = runDir(root, runId);
  const metaPath = join(dir, "run.json");
  if (!existsSync(metaPath)) return { run: null, errors: [`run ${runId} does not exist`] };
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as RunMeta;
  const errors: string[] = [];
  const steps: StepResult[] = [];
  const stepsDir = join(dir, "steps");
  const files = existsSync(stepsDir) ? readdirSync(stepsDir).filter((f) => f.endsWith(".json")) : [];
  for (const f of files.sort()) {
    const rec = JSON.parse(readFileSync(join(stepsDir, f), "utf8")) as {
      schema?: string;
      identity?: RunIdentity;
      result?: StepResult;
    };
    if (rec.schema !== STEP_SCHEMA) errors.push(`${f}: schema ${JSON.stringify(rec.schema ?? null)}`);
    errors.push(...identityMismatch(meta.identity, rec.identity ?? {}).map((m) => `${f}: identity mismatch: ${m}`));
    errors.push(...validateStep(rec.result, order, f));
    if (rec.result) steps.push(rec.result);
  }
  steps.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const run: GateRun = {
    schema: GATE_SCHEMA,
    identity: meta.identity,
    startedAt: meta.startedAt,
    finishedAt: new Date().toISOString(),
    environment: meta.environment,
    steps,
  };
  return { run, errors };
}

export function publishSnapshot(root: string, run: GateRun, summary: string): void {
  mkdirSync(gateDir(root), { recursive: true });
  const json = `${JSON.stringify(run, null, 2)}\n`;
  writeAtomic(join(runDir(root, run.identity.runId), "results.json"), json);
  writeAtomic(summaryPath(root), summary);
  writeAtomic(snapshotPath(root), json);
}

export function readSnapshot(root: string): { value: unknown; errors: string[] } {
  const p = snapshotPath(root);
  if (!existsSync(p)) return { value: null, errors: ["no published gate report (reports/gate/results.json)"] };
  try {
    return { value: JSON.parse(readFileSync(p, "utf8")), errors: [] };
  } catch (e) {
    return { value: null, errors: [`report is not valid JSON: ${(e as Error).message}`] };
  }
}
