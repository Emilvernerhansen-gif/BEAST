// Black-box reproductions of the open findings of the re-check of PR #2 (reviewed at
// 3794c85). Like p1-reproductions, they only use command-line surface that exists at
// 3794c85, so the same file shows the failure there and the fix here.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Copy, generatedToken, makeCopy, run } from "./repo-copy.ts";

let copies: Copy[] = [];
const fresh = (tools: "link" | "copy" = "link"): Copy => {
  const c = makeCopy(tools);
  copies.push(c);
  return c;
};
afterEach(() => {
  for (const c of copies) {
    // Never leave a fixture server of a copy running, whatever the code under test did.
    spawnSync("pkill", ["-f", `${c.dir}/web/server.ts`]);
    c.cleanup();
  }
  copies = [];
});

const gate = (c: Copy, ...args: string[]) => run(c.dir, "node", ["scripts/gate.ts", ...args]);
const snapshot = (c: Copy): { identity?: { runId?: string } } | null => {
  const p = join(c.dir, "reports", "gate", "results.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
};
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
 * Test setup only: simulates a completed run R in which every step passed, by recording
 * a real `skills` step and cloning its record (same identity) for the other steps.
 */
async function completedRun(c: Copy, runId: string): Promise<void> {
  expect((await gate(c, "step", "skills", "--run", runId)).code).toBe(0);
  const dir = join(c.dir, "reports", "gate", "runs", runId, "steps");
  const record = JSON.parse(readFileSync(join(dir, "skills.json"), "utf8"));
  for (const id of ALL.filter((x) => x !== "skills")) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...record, result: { ...record.result, id, title: id } }));
  }
  const fin = await gate(c, "finalize", "--run", runId);
  expect(fin.code).toBe(0);
}

describe("R1 completed gate runs are immutable", () => {
  it("a partial run that reuses a completed run id never reports PASS", async () => {
    const c = fresh();
    await completedRun(c, "r1");
    const partial = await gate(c, "--only", "skills", "--run", "r1");
    expect(partial.out).not.toMatch(/quality gate: PASS/);
    expect(partial.code).not.toBe(0);
  }, 120_000);

  it("no step can be added to a finalized run and it cannot be finalized again", async () => {
    const c = fresh();
    await completedRun(c, "r1");
    // third-party passes deterministically, so only immutability can make this fail.
    expect((await gate(c, "step", "third-party", "--run", "r1")).code).not.toBe(0);
    expect((await gate(c, "finalize", "--run", "r1")).code).not.toBe(0);
  }, 120_000);

  it("an older run cannot publish its report after a newer run has started", async () => {
    const c = fresh();
    expect((await gate(c, "step", "skills", "--run", "old")).code).toBe(0);
    expect((await gate(c, "step", "skills", "--run", "new")).code).toBe(0);
    const late = await gate(c, "finalize", "--run", "old");
    expect(snapshot(c)?.identity?.runId).not.toBe("old");
    expect(late.code).not.toBe(0);
  }, 120_000);

  it("an older run cannot record more steps after a newer run has started", async () => {
    const c = fresh();
    expect((await gate(c, "step", "skills", "--run", "old")).code).toBe(0);
    expect((await gate(c, "step", "skills", "--run", "new")).code).toBe(0);
    expect((await gate(c, "step", "third-party", "--run", "old")).code).not.toBe(0);
  }, 120_000);
});

describe("R2 the release policy fixes the foundation's qualitative criteria", () => {
  it("rejects a foundation scorecard that replaces the mandatory criteria", async () => {
    const c = fresh();
    const file = join(c.dir, "scorecards", "foundation.json");
    const card = JSON.parse(readFileSync(file, "utf8"));
    card.qualitative = [
      {
        id: "Q-EASY-1",
        dimension: "product",
        criterion: "Replacement criterion",
        score: 5,
        assessor: "anyone",
        evidence: "none",
        date: "2026-12-02",
      },
    ];
    writeFileSync(file, JSON.stringify(card));
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "scorecards/foundation.json"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/Q-PROD-1/);
    expect(r.out).toMatch(/Q-ENG-1/);
    expect(r.out).toMatch(/Q-OPS-1/);
  }, 60_000);

  it("rejects a foundation scorecard that rewords a mandatory criterion", async () => {
    const c = fresh();
    const file = join(c.dir, "scorecards", "foundation.json");
    const card = JSON.parse(readFileSync(file, "utf8"));
    card.qualitative[1].criterion = "Somebody looked at it";
    writeFileSync(file, JSON.stringify(card));
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "scorecards/foundation.json"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/Q-ENG-1.*(altered|reworded|release policy)/);
  }, 60_000);
});

describe("R3 the secret scan reads the raw staged content of the index", () => {
  it("finds a harmless marker in the index that a checkout filter would hide", async () => {
    const c = fresh();
    // A checkout (smudge) filter that rewrites the marker; clean stores content unchanged.
    c.git("config", "filter.hide.clean", "cat");
    c.git("config", "filter.hide.smudge", "sed -E 's/ghp_[A-Za-z0-9]+/REDACTED/'");
    writeFileSync(join(c.dir, ".gitattributes"), "*.cfg filter=hide\n");
    const file = join(c.dir, "web", "staged-only.cfg");
    writeFileSync(file, `token = ${generatedToken()}\n`);
    c.git("add", ".gitattributes", "web/staged-only.cfg");
    writeFileSync(file, "token = from-environment\n");
    const r = await run(c.dir, "bash", ["scripts/run-gitleaks.sh"]);
    expect(r.code).not.toBe(0);
  }, 60_000);
});

describe("R4 a binary without a valid pinned checksum is never started", () => {
  const plat = `${process.platform === "darwin" ? "darwin" : "linux"}_${process.arch === "arm64" ? "arm64" : "x64"}`;
  for (const [label, edit] of [
    ["missing", (sums: Record<string, string>) => delete sums[plat]],
    ["empty", (sums: Record<string, string>) => (sums[plat] = "")],
    ["malformed", (sums: Record<string, string>) => (sums[plat] = "not-a-sha256")],
  ] as const) {
    it(`does not execute gitleaks when its checksum is ${label}`, async () => {
      const c = fresh("copy");
      const lockPath = join(c.dir, "third_party", "lock.json");
      const lock = JSON.parse(readFileSync(lockPath, "utf8"));
      edit(lock.gitleaks.binarySha256);
      writeFileSync(lockPath, JSON.stringify(lock));
      const marker = join(c.dir, "executed.marker");
      const bin = join(c.dir, "tools", "bin", "gitleaks");
      rmSync(bin, { force: true });
      writeFileSync(bin, `#!/bin/sh\necho ran >> "${marker}"\necho 8.30.1\n`);
      chmodSync(bin, 0o755);
      const r = await run(c.dir, "node", ["scripts/tool.ts", "verify", "gitleaks"]);
      expect(existsSync(marker)).toBe(false);
      expect(r.code).not.toBe(0);
    }, 60_000);
  }
});

describe("R5 the design step always closes its test server", () => {
  it("the fixture server is gone after a browser failure", async () => {
    const c = fresh();
    // A browser that exists but cannot start, provided the standard Playwright way.
    const browsers = mkdtempSync(join(tmpdir(), "beast-browsers-"));
    const exe = join(browsers, "chromium-1243", "chrome-linux64", "chrome");
    mkdirSync(join(browsers, "chromium-1243", "chrome-linux64"), { recursive: true });
    writeFileSync(exe, "#!/bin/sh\necho 'browser failed to start' >&2\nexit 1\n");
    chmodSync(exe, 0o755);
    const env = {
      PLAYWRIGHT_BROWSERS_PATH: browsers,
      CHROME_PATH: "",
      PUPPETEER_EXECUTABLE_PATH: "",
      IMPECCABLE_BROWSER: "",
    };
    const r = await run(c.dir, "bash", ["scripts/run-design-check.sh"], env);
    expect(r.code).not.toBe(0);
    const url = /(http:\/\/127\.0\.0\.1:\d+\/)/.exec(r.out)?.[1];
    expect(url, "the step must have started its server before the browser failed").toBeDefined();
    await new Promise((res) => setTimeout(res, 500));
    const alive = await fetch(url as string, { signal: AbortSignal.timeout(2000) }).then(
      () => true,
      () => false,
    );
    expect(alive).toBe(false);
    rmSync(browsers, { recursive: true, force: true });
  }, 120_000);
});
