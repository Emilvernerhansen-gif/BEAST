// Black-box tests of the gate's run contract introduced for the PR #1 P1 fixes:
// identity-bound step recording, finalize, exit codes and snapshot invalidation.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Copy, makeCopy, run } from "./repo-copy.ts";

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

describe("step and finalize", () => {
  it("records a step, and finalize publishes an identity-bound INCOMPLETE snapshot", async () => {
    const c = fresh();
    const step = await gate(c, "step", "skills", "--run", "r1");
    expect(step.code).toBe(0);
    expect(step.out).toMatch(/STEP skills: PASSED .*not a gate verdict/);
    const fin = await gate(c, "finalize", "--run", "r1");
    expect(fin.code).toBe(2);
    expect(fin.out).toMatch(/quality gate: INCOMPLETE/);
    expect(fin.out).toContain(c.git("rev-parse", "HEAD"));
    const sum = await gate(c, "--summarize");
    expect(sum.code).toBe(2);
  }, 60_000);

  it("a failing step exits 1 under the step contract", async () => {
    const c = fresh();
    const f = join(c.dir, ".agents", "skills", "beast-repair", "SKILL.md");
    const { readFileSync } = await import("node:fs");
    writeFileSync(f, readFileSync(f, "utf8").replace("name: beast-repair", "name: beast-fix"));
    const step = await gate(c, "step", "skills", "--run", "r1");
    expect(step.code).toBe(1);
    expect(step.out).toMatch(/STEP skills: FAILED/);
  }, 60_000);

  it("refuses to add a step from another commit to a run", async () => {
    const c = fresh();
    expect((await gate(c, "step", "skills", "--run", "r1")).code).toBe(0);
    writeFileSync(join(c.dir, "CHANGED.txt"), "x\n");
    c.commit("B");
    const second = await gate(c, "step", "third-party", "--run", "r1");
    expect(second.code).toBe(3);
    expect(second.out).toMatch(/started for other inputs: commit/);
    const fin = await gate(c, "finalize", "--run", "r1");
    expect(fin.code).toBe(3);
  }, 60_000);

  it("finalize rejects a run whose inputs changed afterwards (uncommitted change)", async () => {
    const c = fresh();
    expect((await gate(c, "step", "skills", "--run", "r1")).code).toBe(0);
    writeFileSync(join(c.dir, "UNTRACKED.txt"), "new input\n");
    const fin = await gate(c, "finalize", "--run", "r1");
    expect(fin.code).toBe(3);
    expect(fin.out).toMatch(/stale: report was produced from different inputs/);
  }, 60_000);

  it("--summarize rejects a snapshot once the inputs change", async () => {
    const c = fresh();
    expect((await gate(c, "--only", "skills")).code).toBe(2);
    expect((await gate(c, "--summarize")).code).toBe(2);
    writeFileSync(join(c.dir, "README.md"), "changed\n");
    const sum = await gate(c, "--summarize");
    expect(sum.code).toBe(3);
    expect(sum.out).toMatch(/stale: report was produced from different inputs/);
  }, 60_000);
});

describe("snapshot invalidation", () => {
  it("an interrupted run leaves no snapshot to inherit", async () => {
    const c = fresh();
    expect((await gate(c, "--only", "skills")).code).toBe(2);
    expect((await gate(c, "--summarize")).code).toBe(2);
    await new Promise<void>((resolve) => {
      const child = spawn("node", ["scripts/gate.ts", "--only", "skills,lint,typecheck"], {
        cwd: c.dir,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (d: Buffer) => {
        if (d.toString().includes("▶ lint")) child.kill("SIGKILL");
      });
      child.on("close", () => resolve());
    });
    const sum = await gate(c, "--summarize");
    expect(sum.code).toBe(3);
    expect(sum.out).toMatch(/no published gate report/);
  }, 60_000);
});

describe("usage", () => {
  it("rejects removed and malformed invocations with exit 64", async () => {
    const c = fresh();
    expect((await gate(c, "--merge", "--only", "skills")).code).toBe(64);
    expect((await gate(c, "step", "skills")).code).toBe(64);
    expect((await gate(c, "step", "nope", "--run", "r1")).code).toBe(64);
    expect((await gate(c, "finalize")).code).toBe(64);
    expect((await gate(c, "--only", "lnit")).code).toBe(64);
    expect((await gate(c, "--bogus")).code).toBe(64);
    expect((await gate(c, "step", "skills", "--run", "../escape")).code).toBe(64);
  }, 60_000);
});
