import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentInputs, identityMismatch, isValidRunId, newRunId } from "../../scripts/lib/identity.ts";
import type { StepResult } from "../../scripts/lib/results.ts";
import {
  assembleRun,
  beginOrJoinRun,
  currentRun,
  invalidateSnapshot,
  isSealed,
  readSnapshot,
  recordStep,
  runDir,
  sealAndPublish,
  snapshotPath,
  stepBlockers,
  summaryPath,
  withLock,
} from "../../scripts/lib/run-store.ts";

const ENV = { node: "v22", platform: "linux-x64", ci: false };
const ORDER = ["skills", "lint"];
const ok = (id: string): StepResult => ({
  id,
  title: id,
  status: "passed",
  exitCode: 0,
  durationMs: 1,
  command: id,
  log: null,
});

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "beast-id-"));
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...a], { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(dir, "a.txt"), "a\n");
  writeFileSync(join(dir, ".gitignore"), "ignored/\nreports/\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return dir;
}

describe("identity", () => {
  it("changes with staged, unstaged and untracked inputs but not ignored files", () => {
    const dir = repo();
    const base = currentInputs(dir);
    expect(base.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(currentInputs(dir)).toEqual(base);
    mkdirSync(join(dir, "ignored"));
    writeFileSync(join(dir, "ignored", "x"), "y");
    expect(currentInputs(dir)).toEqual(base);
    writeFileSync(join(dir, "a.txt"), "changed\n");
    const unstaged = currentInputs(dir);
    expect(unstaged.inputDigest).not.toBe(base.inputDigest);
    spawnSync("git", ["add", "a.txt"], { cwd: dir });
    const staged = currentInputs(dir);
    expect(staged.inputDigest).not.toBe(unstaged.inputDigest);
    writeFileSync(join(dir, "new.txt"), "n");
    const untracked = currentInputs(dir);
    expect(untracked.inputDigest).not.toBe(staged.inputDigest);
    symlinkSync("a.txt", join(dir, "link"));
    expect(currentInputs(dir).inputDigest).not.toBe(untracked.inputDigest);
  });
  it("throws outside a git repository", () => {
    expect(() => currentInputs(mkdtempSync(join(tmpdir(), "beast-nogit-")))).toThrow(/git rev-parse HEAD failed/);
  });
  it("generates and validates run ids and describes mismatches", () => {
    expect(isValidRunId(newRunId())).toBe(true);
    expect(isValidRunId("123-1")).toBe(true);
    expect(isValidRunId("../x")).toBe(false);
    expect(isValidRunId("")).toBe(false);
    expect(identityMismatch({ commit: "a" }, { commit: "b", runId: "r" })).toEqual(['commit is "b", expected "a"']);
    expect(identityMismatch({ runId: "r" }, {})).toEqual(['runId is null, expected "r"']);
  });
});

describe("run store", () => {
  it("records steps under the run identity and assembles them in gate order", () => {
    const dir = repo();
    const inputs = currentInputs(dir);
    const { meta, errors } = beginOrJoinRun(dir, "r1", inputs, ENV);
    expect(errors).toEqual([]);
    recordStep(dir, meta.identity, ok("lint"));
    recordStep(dir, meta.identity, ok("skills"));
    const { run, errors: e2 } = assembleRun(dir, "r1", ORDER);
    expect(e2).toEqual([]);
    expect(run?.steps.map((s) => s.id)).toEqual(["skills", "lint"]);
    expect(run?.identity).toEqual({ runId: "r1", ...inputs });
  });
  it("refuses to join a run with other inputs and rejects foreign step records", () => {
    const dir = repo();
    const inputs = currentInputs(dir);
    beginOrJoinRun(dir, "r1", inputs, ENV);
    expect(beginOrJoinRun(dir, "r1", { ...inputs, commit: "f".repeat(40) }, ENV).errors[0]).toMatch(
      /run r1 was started for other inputs: commit/,
    );
    recordStep(dir, { runId: "r1", commit: "f".repeat(40), inputDigest: inputs.inputDigest }, ok("skills"));
    writeFileSync(join(runDir(dir, "r1"), "steps", "lint.json"), JSON.stringify({ schema: "old", result: ok("lint") }));
    const { errors } = assembleRun(dir, "r1", ORDER);
    expect(errors.some((e) => /skills\.json: identity mismatch: commit/.test(e))).toBe(true);
    expect(errors).toContain('lint.json: schema "old"');
    expect(assembleRun(dir, "missing", ORDER).errors).toEqual(["run missing does not exist"]);
  });
  it("publishes atomically and invalidation removes the published snapshot", () => {
    const dir = repo();
    const inputs = currentInputs(dir);
    beginOrJoinRun(dir, "r1", inputs, ENV);
    const { run } = assembleRun(dir, "r1", ORDER);
    if (!run) throw new Error("no run");
    expect(sealAndPublish(dir, run, "# summary\n")).toEqual([]);
    expect(JSON.parse(readFileSync(snapshotPath(dir), "utf8")).identity.runId).toBe("r1");
    expect(existsSync(join(runDir(dir, "r1"), "results.json"))).toBe(true);
    expect(readSnapshot(dir).errors).toEqual([]);
    invalidateSnapshot(dir);
    expect(existsSync(snapshotPath(dir))).toBe(false);
    expect(existsSync(summaryPath(dir))).toBe(false);
    expect(readSnapshot(dir).errors[0]).toMatch(/no published gate report/);
    writeFileSync(snapshotPath(dir), "{not json");
    expect(readSnapshot(dir).errors[0]).toMatch(/not valid JSON/);
  });
});

describe("loadCurrentEvidence", () => {
  it("accepts a snapshot for the current inputs and rejects it once they change", async () => {
    const { loadCurrentEvidence } = await import("../../scripts/lib/evidence.ts");
    const dir = repo();
    expect(loadCurrentEvidence(dir).errors[0]).toMatch(/no published gate report/);
    beginOrJoinRun(dir, "r1", currentInputs(dir), ENV);
    const { run } = assembleRun(dir, "r1", ORDER);
    if (!run) throw new Error("no run");
    expect(sealAndPublish(dir, run, "s")).toEqual([]);
    expect(loadCurrentEvidence(dir).errors).toEqual([]);
    writeFileSync(join(dir, "a.txt"), "changed\n");
    expect(loadCurrentEvidence(dir).errors[0]).toMatch(/^stale: report was produced from different inputs/);
  });
});

describe("immutability", () => {
  const begin = (dir: string, id: string, join = true) => beginOrJoinRun(dir, id, currentInputs(dir), ENV, join);

  it("a new run becomes current; a gate run never reuses an id", () => {
    const dir = repo();
    expect(begin(dir, "a").errors).toEqual([]);
    expect(currentRun(dir)).toBe("a");
    expect(begin(dir, "a", false).errors).toEqual(["run id a is already used; a gate run always starts a new run"]);
  });

  it("records each step once and seals the run on publish", () => {
    const dir = repo();
    const { meta } = begin(dir, "a");
    expect(recordStep(dir, meta.identity, ok("skills"))).toEqual([]);
    expect(recordStep(dir, meta.identity, ok("skills"))).toEqual([
      "step skills is already recorded in run a; start a new run",
    ]);
    expect(stepBlockers(dir, "a", "skills")).toEqual(["step skills is already recorded in run a; start a new run"]);
    const { run } = assembleRun(dir, "a", ORDER);
    if (!run) throw new Error("no run");
    expect(sealAndPublish(dir, run, "s")).toEqual([]);
    expect(isSealed(dir, "a")).toBe(true);
    expect(recordStep(dir, meta.identity, ok("lint"))).toEqual(["run a is finalized and immutable"]);
    expect(sealAndPublish(dir, run, "s")).toEqual(["run a is finalized and immutable"]);
    expect(begin(dir, "a").errors).toContain("run a is finalized and immutable");
  });

  it("a superseded run can neither record nor publish, and the newer snapshot survives", () => {
    const dir = repo();
    const old = begin(dir, "old").meta;
    const { run: oldRun } = assembleRun(dir, "old", ORDER);
    const fresh = begin(dir, "new").meta;
    expect(recordStep(dir, old.identity, ok("skills"))).toEqual(["run old was superseded by run new"]);
    expect(stepBlockers(dir, "old", "lint")).toEqual(["run old was superseded by run new"]);
    const { run: newRun } = assembleRun(dir, "new", ORDER);
    if (!oldRun || !newRun) throw new Error("no run");
    expect(sealAndPublish(dir, newRun, "new")).toEqual([]);
    expect(sealAndPublish(dir, oldRun, "old")).toEqual(["run old was superseded by run new"]);
    expect(JSON.parse(readFileSync(snapshotPath(dir), "utf8")).identity.runId).toBe("new");
    expect(begin(dir, "old").errors).toContain("run old was superseded by run new");
    expect(fresh.identity.runId).toBe("new");
  });

  it("never breaks a lock by age, but clears a provably dead owner's lock", async () => {
    const { ownerIsDead } = await import("../../scripts/lib/run-store.ts");
    const { hostname } = await import("node:os");
    const dir = repo();
    const lock = join(dir, "reports", "gate", ".lock");
    mkdirSync(join(dir, "reports", "gate"), { recursive: true });
    const order: string[] = [];
    withLock(dir, () => {
      order.push("outer");
      // Our own live lock: a nested attempt waits and times out, it never breaks it.
      expect(() => withLock(dir, () => order.push("inner"), 0, 50)).toThrow(
        /never broken while its owner may be alive/,
      );
    });
    expect(order).toEqual(["outer"]);
    expect(withLock(dir, () => 42)).toBe(42);
    // A dead owner's lock (pid that cannot exist) is cleared.
    const dead = { pid: 2 ** 22 + 12345, host: hostname(), token: "t", acquiredAt: "x" };
    expect(ownerIsDead(dead)).toBe(true);
    writeFileSync(lock, JSON.stringify(dead));
    expect(withLock(dir, () => "cleared")).toBe("cleared");
    // Unverifiable owners are treated as alive: another host, or unreadable content.
    expect(ownerIsDead({ ...dead, host: "elsewhere" })).toBe(false);
    expect(ownerIsDead({ ...dead, pid: process.pid })).toBe(false);
    expect(ownerIsDead(null)).toBe(false);
    writeFileSync(lock, "garbage");
    expect(() => withLock(dir, () => 0, 0, 50)).toThrow(/unreadable owner/);
    writeFileSync(join(dir, "reports", "gate", ".lock.break"), "{}");
    expect(() => withLock(dir, () => 0, 0, 50)).toThrow(/remove .*\.lock\.break/);
    // A dead owner's lock behind a stuck break mutex: bounded wait with the explicit message.
    writeFileSync(lock, JSON.stringify(dead));
    const t0 = Date.now();
    expect(() => withLock(dir, () => 0, 0, 100)).toThrow(/remove .*\.lock\.break/);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(currentRun(repo())).toBeNull();
  });
});
