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
  invalidateSnapshot,
  publishSnapshot,
  readSnapshot,
  recordStep,
  runDir,
  snapshotPath,
  summaryPath,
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
    publishSnapshot(dir, run, "# summary\n");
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
    publishSnapshot(dir, run, "s");
    expect(loadCurrentEvidence(dir).errors).toEqual([]);
    writeFileSync(join(dir, "a.txt"), "changed\n");
    expect(loadCurrentEvidence(dir).errors[0]).toMatch(/^stale: report was produced from different inputs/);
  });
});
