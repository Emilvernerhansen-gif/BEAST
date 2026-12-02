import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../scripts/lib/paths.ts";
import { parsePrUrl } from "../../scripts/lib/pr-status/evaluate.ts";
import {
  createClient,
  type ExecResult,
  GithubError,
  ghExec,
  isAllowedPath,
  parseIncluded,
} from "../../scripts/lib/pr-status/github.ts";
import { fakeExec, HEAD, NUMBER, P, ready } from "./pr-status-scenario.ts";

const reply = (status: number, headers: Record<string, string> = {}, body: unknown = {}): ExecResult => ({
  status: status < 400 ? 0 : 1,
  stdout: `HTTP/1.1 ${status} X\r\n${Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n")}\r\n\r\n${JSON.stringify(body)}`,
  stderr: "",
  timedOut: false,
});

const errorKind = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return e instanceof GithubError ? e.kind : `not a GithubError: ${(e as Error).message}`;
  }
  return undefined;
};

describe("allowlist", () => {
  it("allows exactly the seven read endpoints for this repository", () => {
    for (const p of [
      `${P}/pulls/1`,
      `${P}/pulls/1/reviews?per_page=100`,
      `${P}/rules/branches/main`,
      `${P}/branches/main`,
      `${P}/actions/runs?event=pull_request&head_sha=${HEAD}&per_page=100`,
      `${P}/actions/runs/123/jobs`,
      `${P}/check-runs/456`,
    ]) {
      expect(isAllowedPath(p), p).toBe(true);
    }
    for (const p of [
      `${P}/pulls/1/merge`,
      `${P}/pulls/1?x=1`,
      "repos/other/repo/pulls/1",
      `${P}/actions/runs?event=push&head_sha=${HEAD}&per_page=100`,
      `${P}/issues/1/comments`,
      `/${P}/pulls/1`,
      "graphql",
    ]) {
      expect(isAllowedPath(p), p).toBe(false);
    }
  });

  it("refuses a non-allowlisted path before anything is sent", () => {
    const calls: string[][] = [];
    const client = createClient({ exec: fakeExec(ready(), calls), deadline: Date.now() + 10_000 });
    expect(() => client.get(`${P}/pulls/1/merge`)).toThrow(/not an allowlisted read endpoint/);
    expect(calls).toEqual([]);
  });

  it("sends only GET with --include and the path, nothing else", () => {
    const calls: string[][] = [];
    createClient({ exec: fakeExec(ready(), calls), deadline: Date.now() + 10_000 }).get(`${P}/pulls/${NUMBER}`);
    expect(calls).toEqual([["api", "--method", "GET", "--include", `${P}/pulls/${NUMBER}`]]);
  });
});

describe("responses and failures", () => {
  const client = (r: ExecResult) => createClient({ exec: () => r, deadline: Date.now() + 10_000 });
  const path = `${P}/pulls/1`;

  it("parses status, lower-cased headers and the JSON body", () => {
    expect(parseIncluded('HTTP/2.0 200 OK\r\nX-A: 1\r\n\r\n{"a":1}')).toEqual({
      status: 200,
      headers: { "x-a": "1" },
      body: { a: 1 },
    });
    expect(parseIncluded("HTTP/1.1 204 No Content\n\n").body).toBeNull();
    expect(() => parseIncluded("gh: To get started with GitHub CLI, please run:  gh auth login")).toThrow();
    expect(client(reply(200, {}, { ok: true })).get(path)).toEqual({ ok: true });
  });

  it("maps failures to a specific reason", () => {
    expect(errorKind(() => client(reply(401)).get(path))).toBe("access");
    expect(errorKind(() => client(reply(403)).get(path))).toBe("access");
    expect(errorKind(() => client(reply(404)).get(path))).toBe("not-found");
    expect(errorKind(() => client(reply(403, { "X-RateLimit-Remaining": "0" })).get(path))).toBe("rate-limit");
    expect(errorKind(() => client(reply(429)).get(path))).toBe("rate-limit");
    expect(errorKind(() => client(reply(403, { "Retry-After": "60" })).get(path))).toBe("rate-limit");
    expect(errorKind(() => client(reply(502)).get(path))).toBe("unavailable");
    expect(errorKind(() => client({ status: 1, stdout: "", stderr: "gh auth login", timedOut: false }).get(path))).toBe(
      "access",
    );
    expect(
      errorKind(() => client({ status: null, stdout: "", stderr: "", timedOut: false, missing: true }).get(path)),
    ).toBe("access");
    expect(errorKind(() => client({ status: null, stdout: "", stderr: "", timedOut: true }).get(path))).toBe("timeout");
    expect(
      errorKind(() =>
        client({ status: 0, stdout: "HTTP/1.1 200 OK\n\n{not json", stderr: "", timedOut: false }).get(path),
      ),
    ).toBe("unavailable");
  });

  it("enforces one total deadline across all requests", () => {
    let now = 1_000;
    const budgets: number[] = [];
    const c = createClient({
      exec: (_args, timeoutMs) => {
        budgets.push(timeoutMs);
        now += 6_000;
        return reply(200, {}, {});
      },
      deadline: 11_000,
      now: () => now,
    });
    c.get(path); // starts with 10 000 ms left
    c.get(path); // starts with 4 000 ms left
    expect(budgets).toEqual([10_000, 4_000]);
    expect(errorKind(() => c.get(path))).toBe("timeout"); // nothing left: not even sent
    expect(budgets).toHaveLength(2);
  });
});

describe("the real gh transport", () => {
  const fakeGh = (script: string): string => {
    const dir = mkdtempSync(join(tmpdir(), "beast-gh-"));
    writeFileSync(join(dir, "gh"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(dir, "gh"), 0o755);
    return dir;
  };

  it("kills gh when the remaining time runs out", () => {
    const dir = fakeGh("sleep 5");
    const t0 = Date.now();
    const r = ghExec(["api"], 300, { ...process.env, PATH: `${dir}:${process.env.PATH}` });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3_000);
  });

  it("reports a missing gh CLI", () => {
    const r = ghExec(["api"], 1_000, { ...process.env, PATH: mkdtempSync(join(tmpdir(), "beast-empty-")) });
    expect(r.missing).toBe(true);
  });
});

describe("PR links", () => {
  it("accepts only pull request links in this repository", () => {
    expect(parsePrUrl("https://github.com/Emilvernerhansen-gif/BEAST/pull/12")).toBe(12);
    expect(parsePrUrl("https://github.com/emilvernerhansen-gif/beast/pull/12/files")).toBe(12);
    expect(parsePrUrl("https://github.com/Emilvernerhansen-gif/BEAST/pull/12#issuecomment-1")).toBe(12);
    expect(parsePrUrl("https://github.com/someone/BEAST/pull/12")).toBeNull();
    expect(parsePrUrl("https://github.com/Emilvernerhansen-gif/BEAST/issues/12")).toBeNull();
    expect(parsePrUrl("http://evil.example/Emilvernerhansen-gif/BEAST/pull/12")).toBeNull();
    expect(parsePrUrl("https://github.com/Emilvernerhansen-gif/BEAST/pull/0")).toBeNull();
    expect(parsePrUrl("12")).toBeNull();
  });
});

describe("CLI", () => {
  const root = repoRoot();
  /** A fake gh that serves the ready scenario from a JSON route table and logs its argv. */
  function fakeGhServing(routes: Record<string, unknown>): { dir: string; log: string } {
    const dir = mkdtempSync(join(tmpdir(), "beast-gh-cli-"));
    const log = join(dir, "calls.log");
    writeFileSync(join(dir, "routes.json"), JSON.stringify(routes));
    writeFileSync(
      join(dir, "gh"),
      `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");
const routes = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, "routes.json"))}, "utf8"));
const path = process.argv[process.argv.length - 1];
const body = routes[path];
if (body === undefined) { process.stdout.write("HTTP/1.1 404 Not Found\\r\\n\\r\\n{}"); process.exit(1); }
process.stdout.write("HTTP/1.1 200 OK\\r\\nContent-Type: application/json\\r\\n\\r\\n" + JSON.stringify(body));
`,
    );
    chmodSync(join(dir, "gh"), 0o755);
    return { dir, log };
  }

  const cli = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [join(root, "scripts", "pr-status.ts"), ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout: 30_000,
    });

  it("prints a Danish KLAR answer, exits 0 and only ever calls gh api with GET", async () => {
    const { evaluatePr } = await import("../../scripts/lib/pr-status/evaluate.ts");
    const routes: Record<string, unknown> = {};
    const s = ready();
    const exec = fakeExec(s);
    evaluatePr(
      createClient({
        exec: (args, t) => {
          const r = exec(args, t);
          routes[args[args.length - 1] as string] = parseIncluded(r.stdout).body;
          return r;
        },
        deadline: Date.now() + 10_000,
      }),
      NUMBER,
    );
    const { dir, log } = fakeGhServing(routes);
    const r = cli([`https://github.com/Emilvernerhansen-gif/BEAST/pull/${NUMBER}`], {
      PATH: `${dir}:${process.env.PATH}`,
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Dom: KLAR");
    expect(r.stdout).toContain(`head ${HEAD}`);
    expect(r.stdout).toContain("Næste skridt: Åbn PR'en og tag mergebeslutningen.");
    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.slice(0, 3)).toEqual(["api", "--method", "GET"]);
  });

  it("exits 2 with a reason when gh cannot read GitHub", () => {
    const dir = mkdtempSync(join(tmpdir(), "beast-gh-none-"));
    writeFileSync(join(dir, "gh"), "#!/bin/sh\necho 'gh auth login' >&2\nexit 4\n");
    chmodSync(join(dir, "gh"), 0o755);
    const r = cli([`https://github.com/Emilvernerhansen-gif/BEAST/pull/${NUMBER}`], {
      PATH: `${dir}:${process.env.PATH}`,
    });
    expect(r.status).toBe(2);
    expect(r.stdout).toContain("Dom: KAN IKKE AFGØRES");
    expect(r.stdout).toMatch(/adgang/i);
  });

  it("exits 64 for a missing or foreign link, without calling GitHub", () => {
    const { dir, log } = fakeGhServing({});
    const env = { PATH: `${dir}:${process.env.PATH}` };
    expect(cli([], env).status).toBe(64);
    expect(cli(["https://github.com/someone/else/pull/1"], env).status).toBe(64);
    expect(cli(["https://github.com/Emilvernerhansen-gif/BEAST/pull/1", "extra"], env).status).toBe(64);
    expect(() => readFileSync(log, "utf8")).toThrow();
  });
});
