// Storage for gate runs. Every run has its own directory; step results are recorded
// with the identity they were produced under.
//
// Immutability rules:
//  - A run id is used once. A full/partial gate run (`gate.ts [--only]`) always starts a
//    NEW run; reusing an existing id is refused.
//  - A run is sealed when it is finalized (runs/<id>/results.json exists). A sealed run
//    accepts no further steps and cannot be finalized again.
//  - Each step is recorded at most once per run.
//  - reports/gate/current-run names the most recently started run. Only that run may
//    record steps or publish; an older run is superseded the moment a newer one starts.
//  - Starting a run, recording a step and publishing happen under an exclusive lock, so
//    the "am I current?" check and the write cannot interleave with another run.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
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
export const currentRunPath = (root: string) => join(gateDir(root), "current-run");
const lockPath = (root: string) => join(gateDir(root), ".lock");
const sealPath = (root: string, runId: string) => join(runDir(root, runId), "results.json");

/** Writes via a temporary file and rename, so readers never see a partial file. */
export function writeAtomic(path: string, content: string): void {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** Runs `fn` while holding an exclusive lock file (O_EXCL). A lock older than `staleMs` is broken. */
export function withLock<T>(root: string, fn: () => T, staleMs = 30_000, timeoutMs = 20_000): T {
  mkdirSync(gateDir(root), { recursive: true });
  const path = lockPath(root);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      closeSync(openSync(path, "wx"));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(path).mtimeMs > staleMs) rmSync(path, { force: true });
      } catch {
        /* lock vanished in between: retry */
      }
      if (Date.now() > deadline) throw new Error("timed out waiting for the gate report lock");
      sleep(20);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(path, { force: true });
  }
}

export function currentRun(root: string): string | null {
  try {
    return readFileSync(currentRunPath(root), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export const isSealed = (root: string, runId: string): boolean => existsSync(sealPath(root, runId));

function invalidateSnapshotUnlocked(root: string): void {
  rmSync(snapshotPath(root), { force: true });
  rmSync(summaryPath(root), { force: true });
}

/** Removes the published snapshot (under the lock). */
export function invalidateSnapshot(root: string): void {
  withLock(root, () => invalidateSnapshotUnlocked(root));
}

/** Why `runId` may not record or publish now; empty when it may. Call under the lock. */
function writeBlockers(root: string, runId: string): string[] {
  if (isSealed(root, runId)) return [`run ${runId} is finalized and immutable`];
  const cur = currentRun(root);
  if (cur !== runId) return [`run ${runId} was superseded by run ${cur ?? "(none)"}`];
  return [];
}

/**
 * Starts a run, or (only with join=true, for the per-step CI contract) joins the current,
 * unsealed run with identical inputs. Starting makes the run current and removes the
 * published snapshot; an older run can no longer record or publish.
 */
export function beginOrJoinRun(
  root: string,
  runId: string,
  inputs: Inputs,
  environment: GateRun["environment"],
  join_ = true,
): { meta: RunMeta; errors: string[] } {
  return withLock(root, () => {
    const dir = runDir(root, runId);
    const metaPath = join(dir, "run.json");
    const identity: RunIdentity = { runId, ...inputs };
    if (existsSync(metaPath)) {
      const meta = JSON.parse(readFileSync(metaPath, "utf8")) as RunMeta;
      if (!join_) return { meta, errors: [`run id ${runId} is already used; a gate run always starts a new run`] };
      const errors = [
        ...writeBlockers(root, runId),
        ...identityMismatch(meta.identity, identity).map((m) => `run ${runId} was started for other inputs: ${m}`),
      ];
      return { meta, errors };
    }
    mkdirSync(join(dir, "steps"), { recursive: true });
    const meta: RunMeta = { identity, startedAt: new Date().toISOString(), environment };
    writeAtomic(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
    writeAtomic(currentRunPath(root), `${runId}\n`);
    invalidateSnapshotUnlocked(root);
    return { meta, errors: [] };
  });
}

/** Records one step result once, only while the run is current and unsealed. */
export function recordStep(root: string, identity: RunIdentity, result: StepResult): string[] {
  return withLock(root, () => {
    const blockers = writeBlockers(root, identity.runId);
    if (blockers.length) return blockers;
    const dir = join(runDir(root, identity.runId), "steps");
    const file = join(dir, `${result.id}.json`);
    if (existsSync(file)) return [`step ${result.id} is already recorded in run ${identity.runId}; start a new run`];
    mkdirSync(dir, { recursive: true });
    writeAtomic(file, `${JSON.stringify({ schema: STEP_SCHEMA, identity, result }, null, 2)}\n`);
    return [];
  });
}

/** Errors that prevent `runId` from recording a step at all (checked before running it). */
export function stepBlockers(root: string, runId: string, stepId: string): string[] {
  return withLock(root, () => {
    const errors = writeBlockers(root, runId);
    if (existsSync(join(runDir(root, runId), "steps", `${stepId}.json`)))
      errors.push(`step ${stepId} is already recorded in run ${runId}; start a new run`);
    return errors;
  });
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

/**
 * Seals the run and, if it is still the current run, publishes it as the snapshot —
 * all under the lock. A superseded or already sealed run publishes nothing.
 */
export function sealAndPublish(root: string, run: GateRun, summary: string): string[] {
  return withLock(root, () => {
    const blockers = writeBlockers(root, run.identity.runId);
    if (blockers.length) return blockers;
    const json = `${JSON.stringify(run, null, 2)}\n`;
    writeAtomic(sealPath(root, run.identity.runId), json);
    writeAtomic(summaryPath(root), summary);
    writeAtomic(snapshotPath(root), json);
    return [];
  });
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
