// BEAST quality gate. Runs deterministic checks, judges each by exit code only,
// and writes machine-readable results plus a Markdown summary.
//
//   node scripts/gate.ts                 run every step
//   node scripts/gate.ts --only lint,unit
//   node scripts/gate.ts --skip lighthouse   (recorded as SKIP; verdict becomes INCOMPLETE)
//   node scripts/gate.ts --merge         merge into existing reports/gate/results.json (CI uses this per step)
//   node scripts/gate.ts --summarize     only render the summary of existing results and exit with the verdict
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GATE_STEPS, type GateStep, selectSteps } from "./lib/gate-steps.ts";
import { repoRoot } from "./lib/paths.ts";
import { type GateRun, mergeRuns, renderSummary, type StepResult, verdict } from "./lib/results.ts";

const root = repoRoot();
const outDir = join(root, "reports", "gate");
const resultsFile = join(outDir, "results.json");
const REQUIRED = GATE_STEPS.map((s) => s.id);

function listArg(name: string): string[] {
  const i = process.argv.indexOf(name);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  return v
    ? v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
}

function gitCommit(): string | null {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function runStep(step: GateStep): Promise<StepResult> {
  const logPath = join(outDir, `${step.id}.log`);
  const log = createWriteStream(logPath);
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
    const finish = (code: number | null, note?: string): void => {
      if (note) log.write(`\n${note}\n`);
      log.end();
      const status = code === 0 ? "passed" : "failed";
      console.log(`${status === "passed" ? "✔" : "✖"} ${step.id} (${status}, exit ${code ?? "none"})`);
      resolve({
        id: step.id,
        title: step.title,
        status,
        exitCode: code,
        durationMs: Date.now() - started,
        command: step.command.join(" "),
        log: `reports/gate/${step.id}.log`,
      });
    };
    child.on("error", (err) => finish(null, `spawn error: ${err.message}`));
    child.on("close", (code) => finish(code));
  });
}

function readPrevious(): GateRun | null {
  if (!existsSync(resultsFile)) return null;
  return JSON.parse(readFileSync(resultsFile, "utf8")) as GateRun;
}

function publish(run: GateRun): void {
  const summary = renderSummary(run, REQUIRED);
  writeFileSync(resultsFile, `${JSON.stringify(run, null, 2)}\n`);
  writeFileSync(join(outDir, "summary.md"), summary);
  console.log(`\n${summary}`);
  if (process.env.GITHUB_STEP_SUMMARY && process.argv.includes("--summarize")) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
}

/** Lighthouse needs a Chrome binary; reuse Playwright's pinned Chromium unless CHROME_PATH is set. */
async function ensureChromePath(): Promise<void> {
  if (process.env.CHROME_PATH) return;
  try {
    const { chromium } = await import("@playwright/test");
    process.env.CHROME_PATH = chromium.executablePath();
  } catch {
    /* lighthouse step will fail and say why */
  }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  await ensureChromePath();
  if (process.argv.includes("--summarize")) {
    const prev = readPrevious();
    if (!prev) {
      console.error("gate: no results to summarize");
      process.exit(1);
    }
    publish(prev);
    process.exit(verdict(prev.steps, REQUIRED) === "PASS" ? 0 : 1);
  }
  const skip = listArg("--skip");
  const only = listArg("--only");
  const steps = selectSteps(GATE_STEPS, only, skip);
  const startedAt = new Date().toISOString();
  const results: StepResult[] = [];
  for (const step of steps) results.push(await runStep(step));
  for (const id of skip) {
    const s = GATE_STEPS.find((x) => x.id === id);
    results.push({
      id,
      title: s?.title ?? id,
      status: "skipped",
      exitCode: null,
      durationMs: 0,
      command: s?.command.join(" ") ?? "",
      log: null,
      reason: "skipped by --skip",
    });
  }
  const run: GateRun = {
    schema: "beast.gate-results/v1",
    startedAt,
    finishedAt: new Date().toISOString(),
    commit: gitCommit(),
    environment: { node: process.version, platform: `${process.platform}-${process.arch}`, ci: !!process.env.CI },
    steps: results,
  };
  const merged = process.argv.includes("--merge") ? mergeRuns(readPrevious(), run) : run;
  publish(merged);
  // 1 = a step failed; 2 = steps were skipped (INCOMPLETE, never reported as a pass).
  process.exit(results.some((r) => r.status === "failed") ? 1 : skip.length > 0 ? 2 : 0);
}

await main();
