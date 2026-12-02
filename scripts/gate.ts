// BEAST quality gate. Runs deterministic checks, judges each by exit code only, binds
// every result to the run identity (commit + inputs + run id) and publishes a validated
// snapshot. Exit status contract (one translation, scripts/lib/results.ts EXIT):
//   0 PASS (full gate, every step passed)   1 FAIL   2 INCOMPLETE   3 INVALID evidence   64 usage
//
//   node scripts/gate.ts                       full gate (new run)
//   node scripts/gate.ts --only lint,unit      subset: at best INCOMPLETE (exit 2), never PASS
//   node scripts/gate.ts --skip lighthouse     recorded as SKIP: INCOMPLETE
//   node scripts/gate.ts step <id> --run <id>  run ONE step into run <id>. Step contract:
//                                              0 step passed, 1 step failed, 3 identity mismatch
//   node scripts/gate.ts finalize --run <id>   assemble run <id>, validate, publish, exit by verdict
//   node scripts/gate.ts --summarize           validate + render the published snapshot, exit by verdict
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadCurrentEvidence } from "./lib/evidence.ts";
import { GATE_STEPS, type GateStep, selectSteps } from "./lib/gate-steps.ts";
import { currentInputs, identityMismatch, isValidRunId, newRunId, type RunIdentity } from "./lib/identity.ts";
import { repoRoot } from "./lib/paths.ts";
import {
  EXIT,
  exitCodeFor,
  type GateRun,
  renderInvalid,
  renderSummary,
  type StepResult,
  validateRun,
  verdict,
} from "./lib/results.ts";
import {
  assembleRun,
  beginOrJoinRun,
  isSealed,
  recordStep,
  runDir,
  sealAndPublish,
  stepBlockers,
} from "./lib/run-store.ts";

const root = repoRoot();
const ORDER = GATE_STEPS.map((s) => s.id);
const environment: GateRun["environment"] = {
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  ci: !!process.env.CI,
};

function usage(message: string): never {
  console.error(`gate: ${message}`);
  console.error(
    "usage: gate.ts [--only a,b] [--skip c] | gate.ts step <id> --run <run-id> | gate.ts finalize --run <run-id> | gate.ts --summarize",
  );
  process.exit(EXIT.USAGE);
}

function invalid(errors: readonly string[]): never {
  console.error(renderInvalid(errors));
  process.exit(EXIT.INVALID);
}

const list = (v: string | undefined): string[] =>
  v
    ? v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

/** Lighthouse needs a Chrome binary; reuse Playwright's pinned Chromium unless CHROME_PATH is set. */
async function ensureChromePath(): Promise<void> {
  if (process.env.CHROME_PATH) return;
  try {
    const { chromium } = await import("@playwright/test");
    process.env.CHROME_PATH = chromium.executablePath();
  } catch {
    /* the browser steps will fail and say why */
  }
}

function execStep(step: GateStep, runId: string): Promise<StepResult> {
  const dir = runDir(root, runId);
  mkdirSync(dir, { recursive: true });
  const log = createWriteStream(join(dir, `${step.id}.log`));
  const started = Date.now();
  const [cmd, ...args] = step.command;
  console.log(`\n▶ ${step.id}: ${step.command.join(" ")}`);
  return new Promise((resolve) => {
    const child = spawn(cmd as string, args, {
      cwd: root,
      env: { ...process.env, IMPECCABLE_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const tee = (chunk: Buffer, to: NodeJS.WriteStream): void => {
      to.write(chunk);
      log.write(chunk);
    };
    child.stdout.on("data", (c: Buffer) => tee(c, process.stdout));
    child.stderr.on("data", (c: Buffer) => tee(c, process.stderr));
    let done = false;
    const finish = (code: number | null, note?: string): void => {
      if (done) return;
      done = true;
      if (note) log.write(`\n${note}\n`);
      log.end();
      const status = code === 0 ? "passed" : "failed";
      console.log(`${status === "passed" ? "✔" : "✖"} ${step.id} (${status}, exit ${code ?? "none"})`);
      resolve({
        id: step.id,
        title: step.title,
        status,
        exitCode: code === 0 ? 0 : (code ?? null),
        durationMs: Date.now() - started,
        command: step.command.join(" "),
        log: `reports/gate/runs/${runId}/${step.id}.log`,
      });
    };
    child.on("error", (err) => finish(null, `spawn error: ${err.message}`));
    child.on("close", (code) => finish(code));
  });
}

function gitAvailable(): boolean {
  return spawnSync("git", ["rev-parse", "HEAD"], { cwd: root }).status === 0;
}

/** Assembles, validates against the current inputs, publishes and exits by verdict. */
function finalizeAndExit(runId: string, invalidReason?: string): never {
  if (isSealed(root, runId)) invalid([`run ${runId} is finalized and immutable; start a new run`]);
  const { run, errors } = assembleRun(root, runId, ORDER);
  if (!run || errors.length) invalid(errors);
  if (invalidReason) run.invalidReason = invalidReason;
  const inputs = currentInputs(root);
  const checked = validateRun(run, ORDER, { ...inputs, runId });
  const summary = checked.errors.length ? renderInvalid(checked.errors) : renderSummary(run, ORDER);
  const blocked = sealAndPublish(root, run, summary);
  if (blocked.length) invalid([...blocked, "nothing was published"]);
  console.log(`\n${summary}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (checked.errors.length) process.exit(EXIT.INVALID);
  process.exit(exitCodeFor(verdict(run.steps, ORDER)));
}

async function main(): Promise<void> {
  if (process.argv.includes("--merge")) {
    usage(
      "--merge was removed: results from different runs are never merged. Use `gate.ts step <id> --run <run-id>` then `gate.ts finalize --run <run-id>`.",
    );
  }
  let parsed: ReturnType<
    typeof parseArgs<{ options: Record<string, { type: "string" | "boolean" }>; allowPositionals: true }>
  >;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        only: { type: "string" },
        skip: { type: "string" },
        run: { type: "string" },
        summarize: { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    usage((e as Error).message);
  }
  const { values, positionals } = parsed;
  const [mode = "run", stepId] = positionals;
  const runOpt = values.run as string | undefined;
  if (runOpt !== undefined && !isValidRunId(runOpt)) usage(`invalid run id ${JSON.stringify(runOpt)}`);
  if (!gitAvailable()) invalid(["not a git repository: gate evidence must be bound to a commit"]);

  if (values.summarize) {
    if (positionals.length) usage("--summarize takes no other arguments");
    const { run, errors } = loadCurrentEvidence(root);
    if (!run) invalid(errors);
    console.log(renderSummary(run, ORDER));
    process.exit(exitCodeFor(verdict(run.steps, ORDER)));
  }

  if (mode === "finalize") {
    if (!runOpt) usage("finalize requires --run <run-id>");
    finalizeAndExit(runOpt);
  }

  await ensureChromePath();

  if (mode === "step") {
    if (!runOpt) usage("step requires --run <run-id>");
    const step = GATE_STEPS.find((s) => s.id === stepId);
    if (!step) usage(`unknown step ${JSON.stringify(stepId)}; known: ${ORDER.join(", ")}`);
    const before = currentInputs(root);
    const { meta, errors } = beginOrJoinRun(root, runOpt, before, environment, true);
    if (errors.length) invalid(errors);
    const blockers = stepBlockers(root, runOpt, step.id);
    if (blockers.length) invalid(blockers);
    const result = await execStep(step, runOpt);
    const after = currentInputs(root);
    const changed = identityMismatch(before, after);
    if (changed.length) invalid([`inputs changed while ${step.id} ran; result not recorded: ${changed.join("; ")}`]);
    const refused = recordStep(root, meta.identity, result);
    if (refused.length) invalid([...refused, `result of ${step.id} not recorded`]);
    console.log(
      `STEP ${step.id}: ${result.status.toUpperCase()} (step result for run ${runOpt}; not a gate verdict — use finalize)`,
    );
    process.exit(result.status === "passed" ? 0 : 1);
  }

  if (mode !== "run") usage(`unknown command ${JSON.stringify(mode)}`);
  let steps: GateStep[];
  const skip = list(values.skip as string | undefined);
  try {
    steps = selectSteps(GATE_STEPS, list(values.only as string | undefined), skip);
  } catch (e) {
    usage((e as Error).message);
  }
  const runId = runOpt ?? newRunId();
  const before = currentInputs(root);
  // A gate run always starts a NEW run: reusing an id (e.g. of a completed run) is refused.
  const { meta, errors } = beginOrJoinRun(root, runId, before, environment, false);
  if (errors.length) invalid(errors);
  const identity: RunIdentity = meta.identity;
  const record = (result: StepResult): void => {
    const refused = recordStep(root, identity, result);
    if (refused.length) invalid([...refused, "run stopped"]);
  };
  for (const step of steps) record(await execStep(step, runId));
  for (const id of skip) {
    const s = GATE_STEPS.find((x) => x.id === id) as GateStep;
    record({
      id,
      title: s.title,
      status: "skipped",
      exitCode: null,
      durationMs: 0,
      command: s.command.join(" "),
      log: null,
      reason: "skipped by --skip",
    });
  }
  const changed = identityMismatch(before, currentInputs(root));
  finalizeAndExit(runId, changed.length ? `inputs changed during the run: ${changed.join("; ")}` : undefined);
}

await main();
