// Black-box reproductions of the eight P1 findings of the independent review of PR #1
// (reviewed at 9ec6666). Each test drives the real CLIs in an isolated git copy and
// asserts the SAFE outcome. They only use command-line surface that already existed at
// 9ec6666, so the same file can be run against that commit to show it failing.
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assessedScorecard, type Copy, generatedToken, greenReport, makeCopy, run } from "./repo-copy.ts";

let copies: Copy[] = [];
const fresh = (tools: "link" | "copy" = "link"): Copy => {
  const c = makeCopy(tools);
  copies.push(c);
  return c;
};
afterEach(() => {
  for (const c of copies) c.cleanup();
  copies = [];
});

const reportPath = (c: Copy) => join(c.dir, "reports", "gate", "results.json");
const writeReport = (c: Copy, report: unknown): void => {
  mkdirSync(join(c.dir, "reports", "gate"), { recursive: true });
  writeFileSync(reportPath(c), JSON.stringify(report, null, 2));
};
const readReport = (c: Copy): { identity?: { commit?: string }; commit?: string; steps: { id: string }[] } | null =>
  existsSync(reportPath(c)) ? JSON.parse(readFileSync(reportPath(c), "utf8")) : null;
const attributedCommit = (r: { identity?: { commit?: string }; commit?: string }) => r.identity?.commit ?? r.commit;

/** Starts a static server for `dir` on a fixed port and resolves once it listens. */
function squat(dir: string, port: number): Promise<() => void> {
  const code = `import("${join(process.cwd(), "web", "static-server.ts")}").then((m) => m.createStaticServer(${JSON.stringify(
    dir,
  )}).listen(${port}, "127.0.0.1", () => console.log("listening")))`;
  const child = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    child.stdout.on("data", (d: Buffer) => {
      if (d.toString().includes("listening")) resolve(() => child.kill());
    });
    child.on("exit", (c) => reject(new Error(`squatter exited ${c}`)));
  });
}

function fakeBinary(dir: string, name: string, body: string): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${body}\n`);
  chmodSync(p, 0o755);
  return p;
}

describe("P1-1 results are bound to commit, inputs and run", () => {
  it("does not attribute steps run in commit A to commit B when merging", async () => {
    const c = fresh();
    await run(c.dir, "node", ["scripts/gate.ts", "--only", "skills,third-party"]);
    writeFileSync(join(c.dir, "CHANGED.txt"), "new input\n");
    const b = c.commit("B");
    await run(c.dir, "node", ["scripts/gate.ts", "--merge", "--only", "lint"]);
    const report = readReport(c);
    if (report && attributedCommit(report) === b) {
      expect(report.steps.map((s) => s.id)).toEqual(["lint"]);
    }
  }, 120_000);

  it("does not turn a complete report from commit A into PASS for commit B", async () => {
    const c = fresh();
    const a = c.git("rev-parse", "HEAD");
    writeReport(c, greenReport(a));
    writeFileSync(join(c.dir, "CHANGED.txt"), "new input\n");
    c.commit("B");
    const r = await run(c.dir, "node", ["scripts/gate.ts", "--merge", "--only", "skills"]);
    expect(r.out).not.toMatch(/quality gate: PASS/);
    expect(r.code).not.toBe(0);
  }, 60_000);
});

describe("P1-2 exit code 0 only for a full PASS", () => {
  it("a partial run (--only) does not exit 0", async () => {
    const c = fresh();
    const r = await run(c.dir, "node", ["scripts/gate.ts", "--only", "skills"]);
    expect(r.out).toMatch(/INCOMPLETE/);
    expect(r.code).not.toBe(0);
  }, 60_000);
});

describe("P1-3 report readers reject stale and inconsistent evidence", () => {
  it("--summarize rejects a report from another commit", async () => {
    const c = fresh();
    writeReport(c, greenReport("a".repeat(40)));
    const r = await run(c.dir, "node", ["scripts/gate.ts", "--summarize"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/commit/i);
  });

  it("--summarize rejects a step marked passed with a non-zero exit code", async () => {
    const c = fresh();
    const head = c.git("rev-parse", "HEAD");
    const report = greenReport(head);
    (report.steps[0] as { exitCode: number | null }).exitCode = 1;
    writeReport(c, report);
    const r = await run(c.dir, "node", ["scripts/gate.ts", "--summarize"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/exitCode/);
  });

  it("--summarize rejects a step marked passed without an exit code", async () => {
    const c = fresh();
    const report = greenReport(c.git("rev-parse", "HEAD"));
    delete (report.steps[2] as { exitCode?: number | null }).exitCode;
    writeReport(c, report);
    const r = await run(c.dir, "node", ["scripts/gate.ts", "--summarize"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/exitCode/);
  });

  it("the scorecard rejects a report from another commit", async () => {
    const c = fresh();
    writeReport(c, greenReport("b".repeat(40)));
    writeFileSync(join(c.dir, "card.json"), JSON.stringify(assessedScorecard()));
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "card.json"]);
    expect(r.out).not.toMatch(/Release eligible: \*\*YES\*\*/);
    expect(r.code).not.toBe(0);
  });
});

describe("P1-4 empty or invalid scorecards are not release evidence", () => {
  it("rejects a scorecard with no required steps and no criteria", async () => {
    const c = fresh();
    writeReport(c, greenReport(c.git("rev-parse", "HEAD"), { steps: [] }));
    writeFileSync(join(c.dir, "card.json"), JSON.stringify(assessedScorecard({ requiredSteps: [], qualitative: [] })));
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "card.json"]);
    expect(r.out).not.toMatch(/Release eligible: \*\*YES\*\*/);
    expect(r.code).not.toBe(0);
  });

  it("rejects unknown step names and an out-of-range floor", async () => {
    const c = fresh();
    writeReport(c, greenReport(c.git("rev-parse", "HEAD")));
    writeFileSync(
      join(c.dir, "card.json"),
      JSON.stringify(assessedScorecard({ requiredSteps: ["skills", "made-up"], qualitativeFloor: 0 })),
    );
    const r = await run(c.dir, "node", ["scripts/scorecard.ts", "card.json"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/made-up/);
  });
});

describe("P1-5 the secrets step scans the Git index", () => {
  it("fails on a secret that exists only in the index", async () => {
    const c = fresh();
    const file = join(c.dir, "web", "staged-only.ts");
    writeFileSync(file, `export const TOKEN = "${generatedToken()}";\n`);
    c.git("add", "web/staged-only.ts");
    writeFileSync(file, "export const TOKEN = process.env.TOKEN;\n");
    const r = await run(c.dir, "bash", ["scripts/run-gitleaks.sh"]);
    expect(r.code).not.toBe(0);
  }, 60_000);
});

describe("P1-6 the design step tests its own server", () => {
  it("fails when its server cannot bind the requested port", async () => {
    const c = fresh();
    const stop = await squat(join(c.dir, "web", "public"), 4175);
    try {
      const r = await run(c.dir, "bash", ["scripts/run-design-check.sh"], { DESIGN_PORT: "4175" });
      expect(r.code).not.toBe(0);
    } finally {
      stop();
    }
  }, 120_000);

  it("never scans another process that occupies its default port", async () => {
    const c = fresh();
    const bad = mkdtempSync(join(tmpdir(), "beast-squatter-"));
    writeFileSync(
      join(bad, "index.html"),
      '<!doctype html><html lang="en"><head><title>x</title><link rel="stylesheet" href="/s.css"></head><body><main><h1 class="hero">Squatter</h1></main></body></html>',
    );
    writeFileSync(
      join(bad, "s.css"),
      ".hero { background: linear-gradient(135deg, #7c3aed, #2563eb); font-family: Inter, sans-serif; }\n",
    );
    const stop = await squat(bad, 4175);
    try {
      const r = await run(c.dir, "bash", ["scripts/run-design-check.sh"]);
      // Our own clean fixture must be what was scanned.
      expect(r.out).not.toMatch(/ai-color-palette|overused-font/);
      expect(r.code).toBe(0);
    } finally {
      stop();
      rmSync(bad, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("P1-7 only the pinned, checksum-verified binaries run", () => {
  const fakeEngine = (dir: string, marker: string) =>
    fakeBinary(
      dir,
      "impeccable",
      `echo ran >> "${marker}"\n[ "$1" = engine-probe ] && echo "impeccable-engine 0.1.24"\nexit 0`,
    );

  it("the design step refuses an IMPECCABLE_BIN override", async () => {
    const c = fresh();
    const tmp = mkdtempSync(join(tmpdir(), "beast-fake-"));
    const marker = join(tmp, "marker");
    const bin = fakeEngine(join(tmp, "bin"), marker);
    const r = await run(c.dir, "bash", ["scripts/run-design-check.sh"], { IMPECCABLE_BIN: bin });
    expect(existsSync(marker)).toBe(false);
    expect(r.code).not.toBe(0);
    rmSync(tmp, { recursive: true, force: true });
  }, 120_000);

  it("the design step never runs an engine found on PATH", async () => {
    const c = fresh();
    const tmp = mkdtempSync(join(tmpdir(), "beast-fake-"));
    const marker = join(tmp, "marker");
    fakeEngine(join(tmp, "bin"), marker);
    const home = join(tmp, "home");
    mkdirSync(home);
    await run(c.dir, "bash", ["scripts/run-design-check.sh"], {
      PATH: `${join(tmp, "bin")}:${process.env.PATH}`,
      HOME: home,
      IMPECCABLE_HOME: home,
    });
    expect(existsSync(marker)).toBe(false);
    rmSync(tmp, { recursive: true, force: true });
  }, 120_000);

  it("doctor does not report a fake engine as OK", async () => {
    const c = fresh();
    const tmp = mkdtempSync(join(tmpdir(), "beast-fake-"));
    const bin = fakeEngine(join(tmp, "bin"), join(tmp, "marker"));
    const r = await run(c.dir, "node", ["scripts/doctor.ts", "--json", "--offline"], { IMPECCABLE_BIN: bin });
    const results = JSON.parse(r.out.slice(r.out.indexOf("["))) as { id: string; level: string }[];
    expect(results.find((x) => x.id === "impeccable-engine")?.level).not.toBe("ok");
    rmSync(tmp, { recursive: true, force: true });
  }, 120_000);

  it("the secrets step and doctor reject a gitleaks binary that does not match the pin", async () => {
    const c = fresh("copy");
    // Before tampering: the copy's tools must be real files inside the copy.
    const bin = join(c.dir, "tools", "bin");
    expect(realpathSync(bin)).toBe(join(realpathSync(c.dir), "tools", "bin"));
    expect(lstatSync(join(bin, "gitleaks")).isSymbolicLink()).toBe(false);
    rmSync(join(c.dir, "tools", "bin", "gitleaks"), { force: true });
    fakeBinary(join(c.dir, "tools", "bin"), "gitleaks", '[ "$1" = version ] && echo 8.30.1\nexit 0');
    const scan = await run(c.dir, "bash", ["scripts/run-gitleaks.sh"]);
    expect(scan.code).not.toBe(0);
    const doc = await run(c.dir, "node", ["scripts/doctor.ts", "--json", "--offline"]);
    const results = JSON.parse(doc.out.slice(doc.out.indexOf("["))) as { id: string; level: string }[];
    expect(results.find((x) => x.id === "gitleaks")?.level).toBe("fail");
  }, 120_000);
});

describe("P1-8 merge and release controls are explicit", () => {
  const root = process.cwd();
  const workflows = () =>
    ["quality-gate.yml", "gate-self-test.yml", "release-gate.yml"]
      .map((f) => join(root, ".github", "workflows", f))
      .filter(existsSync)
      .map((p) => readFileSync(p, "utf8"));

  it("a workflow enforces the scorecard's release verdict", () => {
    const enforcing = workflows().some((w) =>
      w
        .split("\n")
        .some((l) => /scripts\/scorecard\.ts/.test(l) && !/\|\|\s*true/.test(l) && !/>\s*\/dev\/null/.test(l)),
    );
    expect(enforcing).toBe(true);
  });

  it("CODEOWNERS covers workflows, policy, gate code and integrity files", () => {
    const p = join(root, ".github", "CODEOWNERS");
    expect(existsSync(p)).toBe(true);
    const text = existsSync(p) ? readFileSync(p, "utf8") : "";
    for (const pattern of ["/.github/", "/scripts/", "/third_party/", "/AGENTS.md", "/.agents/", "/.claude/"]) {
      expect(text).toContain(pattern);
    }
  });

  it("the required checks named in the branch ruleset exist as CI jobs that run on every pull request", () => {
    const p = join(root, ".github", "rulesets", "main.json");
    expect(existsSync(p)).toBe(true);
    const ruleset = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { rules: [] };
    const checks: string[] = ruleset.rules
      .filter((r: { type: string }) => r.type === "required_status_checks")
      .flatMap((r: { parameters: { required_status_checks: { context: string }[] } }) =>
        r.parameters.required_status_checks.map((x) => x.context),
      );
    expect(checks.length).toBeGreaterThan(0);
    const all = workflows().join("\n");
    for (const name of checks) expect(all).toContain(`name: ${name}`);
    for (const f of ["quality-gate.yml", "gate-self-test.yml"]) {
      const w = readFileSync(join(root, ".github", "workflows", f), "utf8");
      // A path-filtered workflow never reports, so a required check would hang or be bypassed.
      expect(/pull_request:\s*\n\s+paths:/.test(w)).toBe(false);
    }
  });

  it("documents the GitHub settings the product owner must enable", () => {
    expect(existsSync(join(root, "docs", "github-settings.md"))).toBe(true);
  });
});
