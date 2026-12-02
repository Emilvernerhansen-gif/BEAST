// Black-box reproductions of the four findings of Codex' re-check of PR #3 (reviewed at
// c7826b8). They only use command-line surface and exports that exist at c7826b8, so the
// same file shows each failure there and the fix here.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Copy, generatedToken, makeCopy, run } from "./repo-copy.ts";

let copies: Copy[] = [];
const fresh = (): Copy => {
  const c = makeCopy();
  copies.push(c);
  return c;
};
afterEach(() => {
  for (const c of copies) c.cleanup();
  copies = [];
});

const gate = (c: Copy, ...args: string[]) => run(c.dir, "node", ["scripts/gate.ts", ...args]);
const ALL = [
  "skills",
  "third-party",
  "lint",
  "typecheck",
  "unit",
  "regression",
  "secrets",
  "audit",
  "design",
  "e2e",
  "lighthouse",
];

/**
 * Test setup only: a completed, published run in which every step passed (a real `skills`
 * step whose record is cloned, with the same identity, for the other steps).
 */
async function greenRun(c: Copy, runId: string): Promise<void> {
  expect((await gate(c, "step", "skills", "--run", runId)).code).toBe(0);
  const dir = join(c.dir, "reports", "gate", "runs", runId, "steps");
  const record = JSON.parse(readFileSync(join(dir, "skills.json"), "utf8"));
  for (const id of ALL.filter((x) => x !== "skills")) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...record, result: { ...record.result, id, title: id } }));
  }
  expect((await gate(c, "finalize", "--run", runId)).code).toBe(0);
  expect((await gate(c, "--summarize")).code).toBe(0);
}

/** The foundation scorecard with its three mandatory criteria assessed at `score`. */
function assessFoundation(c: Copy, score: number, floor?: number): void {
  const file = join(c.dir, "scorecards", "foundation.json");
  const card = JSON.parse(readFileSync(file, "utf8"));
  for (const q of card.qualitative)
    Object.assign(q, { score, assessor: "regression test", evidence: "tests/regression", date: "2026-12-02" });
  if (floor !== undefined) card.qualitativeFloor = floor;
  writeFileSync(file, JSON.stringify(card));
}

describe("F1 only the current, completed run is evidence", () => {
  it("summary and scorecard reject an older green report after a new run was registered", async () => {
    const c = fresh();
    // Assessments are inputs: write them before the green run so its report is current.
    assessFoundation(c, 5);
    await greenRun(c, "old-green");
    // Crash state: startup registered the new run (run.json + current-run) and was
    // interrupted before anything else; the old green report is still on disk.
    const gateDir = join(c.dir, "reports", "gate");
    const meta = JSON.parse(readFileSync(join(gateDir, "runs", "old-green", "run.json"), "utf8"));
    mkdirSync(join(gateDir, "runs", "interrupted", "steps"), { recursive: true });
    writeFileSync(
      join(gateDir, "runs", "interrupted", "run.json"),
      JSON.stringify({ ...meta, identity: { ...meta.identity, runId: "interrupted" } }),
    );
    writeFileSync(join(gateDir, "current-run"), "interrupted\n");
    expect(existsSync(join(gateDir, "results.json"))).toBe(true);

    const summary = await gate(c, "--summarize");
    expect(summary.out).not.toMatch(/quality gate: PASS/);
    expect(summary.code).not.toBe(0);
    const card = await run(c.dir, "node", ["scripts/scorecard.ts", "scorecards/foundation.json"]);
    expect(card.out).not.toMatch(/Release eligible: \*\*YES\*\*/);
    expect(card.code).not.toBe(0);
  }, 120_000);
});

describe("F2 the run lock is exclusive between real processes", () => {
  const worker = (root: string) => {
    const file = join(root, "lock-worker.mjs");
    writeFileSync(
      file,
      `const [, , dir, name, hold, stale, timeout, mode] = process.argv;
const { withLock } = await import(${JSON.stringify(join(process.cwd(), "scripts", "lib", "run-store.ts"))});
const { appendFileSync } = await import("node:fs");
const log = (m) => appendFileSync(dir + "/log.txt", m + "\\n");
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
try {
  withLock(dir, () => {
    log(name + "-start");
    if (mode === "die") process.exit(0); // dies holding the lock
    sleep(Number(hold));
    log(name + "-end");
  }, Number(stale), Number(timeout));
} catch (e) {
  log(name + "-error " + e.message);
  process.exit(1);
}
`,
    );
    // The exit promise is created at spawn time, so a fast process cannot exit unobserved.
    return (name: string, hold: number, stale: number, timeout: number, mode = "hold") => {
      const p = spawn(process.execPath, [file, root, name, String(hold), String(stale), String(timeout), mode], {
        stdio: "ignore",
      });
      return new Promise<number | null>((r) => p.on("exit", (code) => r(code)));
    };
  };
  const done = (p: Promise<number | null>) => p;
  const log = (root: string) =>
    existsSync(join(root, "log.txt")) ? readFileSync(join(root, "log.txt"), "utf8").trim().split("\n") : [];
  const waitFor = async (root: string, line: string) => {
    for (let i = 0; i < 200 && !log(root).includes(line); i++) await new Promise((r) => setTimeout(r, 25));
  };

  it("a second process writes only after a slow owner (beyond the stale limit) released the lock", async () => {
    const root = mkdtempSync(join(tmpdir(), "beast-lock-"));
    const w = worker(root);
    const a = w("A", 1500, 30_000, 10_000);
    await waitFor(root, "A-start");
    // B's stale limit (200 ms) is far below A's hold time (1500 ms).
    const b = w("B", 0, 200, 10_000);
    expect(await done(a)).toBe(0);
    expect(await done(b)).toBe(0);
    expect(log(root)).toEqual(["A-start", "A-end", "B-start", "B-end"]);
    rmSync(root, { recursive: true, force: true });
  }, 30_000);

  it("a lock left by a process that died is cleared, and only one waiter enters at a time", async () => {
    const root = mkdtempSync(join(tmpdir(), "beast-lock-"));
    const w = worker(root);
    expect(await done(w("D", 0, 30_000, 10_000, "die"))).toBe(0);
    expect(existsSync(join(root, "reports", "gate", ".lock"))).toBe(true);
    // Default-like stale limit but short wait budget: the dead owner's lock must be
    // cleared without waiting for it to age. Two waiters race for it.
    const e1 = w("E1", 400, 0, 5_000);
    const e2 = w("E2", 400, 0, 5_000);
    expect(await done(e1)).toBe(0);
    expect(await done(e2)).toBe(0);
    const lines = log(root).slice(1);
    expect(lines).toHaveLength(4);
    // No interleaving: each start is immediately followed by its own end.
    expect(lines[0]?.replace("-start", "")).toBe(lines[1]?.replace("-end", ""));
    expect(lines[2]?.replace("-start", "")).toBe(lines[3]?.replace("-end", ""));
    rmSync(root, { recursive: true, force: true });
  }, 30_000);

  it("a dead owner's lock is cleared even with the default stale limit", async () => {
    const root = mkdtempSync(join(tmpdir(), "beast-lock-"));
    const w = worker(root);
    expect(await done(w("D", 0, 30_000, 10_000, "die"))).toBe(0);
    const started = Date.now();
    expect(await done(w("F", 0, 30_000, 5_000))).toBe(0);
    expect(log(root)).toContain("F-end");
    expect(Date.now() - started).toBeLessThan(5_000);
    rmSync(root, { recursive: true, force: true });
  }, 30_000);
});

describe("F3 staged paths never overwrite each other during the index export", () => {
  it("finds a marker in a conflict stage although a real path collides with its export name", async () => {
    const c = fresh();
    const blob = (content: string) => {
      const r = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: c.dir, input: content, encoding: "utf8" });
      return r.stdout.trim();
    };
    // Unmerged entries for web/x.cfg (stage 1 base, stage 3 theirs) created directly in
    // the index, so the marker exists in no commit and in no working-tree file.
    const base = blob("token = from-environment\n");
    const theirs = blob(`token = ${generatedToken()}\n`);
    spawnSync("git", ["update-index", "--index-info"], {
      cwd: c.dir,
      input: `100644 ${base} 1\tweb/x.cfg\n100644 ${theirs} 3\tweb/x.cfg\n`,
    });
    // A different, real staged path that the stage-suffix scheme maps to the same name.
    writeFileSync(join(c.dir, "web", "x.cfg~stage3"), "token = from-environment\n");
    c.git("add", "web/x.cfg~stage3");
    const staged = c.git("ls-files", "--stage");
    expect(staged).toMatch(/ 3\tweb\/x\.cfg\n/);
    expect(staged).toMatch(/ 0\tweb\/x\.cfg~stage3/);
    const r = await run(c.dir, "bash", ["scripts/run-gitleaks.sh"]);
    expect(r.code).not.toBe(0);
  }, 60_000);
});

describe("F4 the release policy fixes the foundation's minimum score", () => {
  it("score 1 on all mandatory criteria is not release eligible, even with qualitativeFloor 1", async () => {
    const c = fresh();
    assessFoundation(c, 1, 1);
    await greenRun(c, "green");
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "scorecards/foundation.json"]);
    expect(r.out).toMatch(/Release eligible: \*\*NO\*\*/);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/Below floor: Q-PROD-1, Q-ENG-1, Q-OPS-1/);
  }, 120_000);
});
