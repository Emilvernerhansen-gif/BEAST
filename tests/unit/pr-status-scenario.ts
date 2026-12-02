// Test scenarios for BEAST PR-STATUS, derived from REAL GitHub responses recorded for
// PR #3 (tests/fixtures/pr-status/recorded-pr3.json). The baseline turns that merged PR
// into an open, ready one (#12); each situation changes only what it is about.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../scripts/lib/paths.ts";
import type { Exec, ExecResult } from "../../scripts/lib/pr-status/github.ts";

export const NUMBER = 12;
export const P = "repos/Emilvernerhansen-gif/BEAST";

// biome-ignore lint/suspicious/noExplicitAny: test fixtures mirror untyped GitHub JSON
type Json = any;
export type Response = { status: number; headers?: Record<string, string>; body?: unknown } | "timeout";

export interface Scenario {
  /** First and final read of the pull request (the final read defaults to the first). */
  pulls: Json[];
  reviews: Json[];
  rules: Json[];
  branch: Json;
  runs: Json;
  jobs: Record<string, Json>;
  checkRuns: Record<string, Json>;
  /** Raw responses that replace the routed body for a given path (errors, timeouts). */
  overrides: Record<string, Response | Response[]>;
}

const recorded: Json = JSON.parse(
  readFileSync(join(repoRoot(), "tests", "fixtures", "pr-status", "recorded-pr3.json"), "utf8"),
);

export const HEAD: string = recorded.pull.head.sha;
export const BASE: string = recorded.pull.base.sha;
export const MERGE: string = recorded.pull.merge_commit_sha;
export const GATE_RUN: string = recorded.runs.workflow_runs
  .find((r: Json) => r.path.endsWith("quality-gate.yml"))
  .id.toString();
export const SELF_RUN: string = recorded.runs.workflow_runs
  .find((r: Json) => r.path.endsWith("gate-self-test.yml"))
  .id.toString();
export const GATE_CR: string = recorded.jobs[GATE_RUN].jobs[0].check_run_url.split("/").pop();
export const SELF_CR: string = recorded.jobs[SELF_RUN].jobs[0].check_run_url.split("/").pop();

/** Situation 1: an open PR to main for which K1–K6 hold. */
export function ready(): Scenario {
  const r: Json = structuredClone(recorded);
  const pull = {
    ...r.pull,
    number: NUMBER,
    state: "open",
    merged: false,
    draft: false,
    mergeable: true,
    mergeable_state: "clean",
  };
  return {
    pulls: [pull],
    reviews: [],
    rules: r.rules,
    branch: r.branch,
    runs: r.runs,
    jobs: r.jobs,
    checkRuns: r.checkRuns,
    overrides: {},
  };
}

export const pull = (s: Scenario): Json => s.pulls[0];
export const run = (s: Scenario, id: string): Json => s.runs.workflow_runs.find((x: Json) => String(x.id) === id);

function format(res: Exclude<Response, "timeout">): ExecResult {
  const headers = { "Content-Type": "application/json; charset=utf-8", ...(res.headers ?? {}) };
  const head = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n");
  const stdout = `HTTP/2.0 ${res.status} X\r\n${head}\r\n\r\n${JSON.stringify(res.body ?? {})}`;
  return { status: res.status < 400 ? 0 : 1, stdout, stderr: "", timedOut: false };
}

/** A transport that answers like `gh api --include` from the scenario, and logs every call. */
export function fakeExec(s: Scenario, calls: string[][] = []): Exec {
  let pullReads = 0;
  const served = new Map<string, number>();
  return (args: string[]): ExecResult => {
    calls.push(args);
    const path = args[args.length - 1] as string;
    const o = s.overrides[path];
    if (o !== undefined) {
      const i = served.get(path) ?? 0;
      served.set(path, i + 1);
      const res = Array.isArray(o) ? (o[Math.min(i, o.length - 1)] as Response) : o;
      if (res === "timeout") return { status: null, stdout: "", stderr: "", timedOut: true };
      if (path === `${P}/pulls/${NUMBER}`) pullReads++;
      return format(res);
    }
    if (path === `${P}/pulls/${NUMBER}`) {
      const body = s.pulls[Math.min(pullReads, s.pulls.length - 1)];
      pullReads++;
      return format({ status: 200, body });
    }
    if (path === `${P}/pulls/${NUMBER}/reviews?per_page=100`) return format({ status: 200, body: s.reviews });
    if (path === `${P}/rules/branches/main`) return format({ status: 200, body: s.rules });
    if (path === `${P}/branches/main`) return format({ status: 200, body: s.branch });
    if (path.startsWith(`${P}/actions/runs?`)) return format({ status: 200, body: s.runs });
    const jobs = /actions\/runs\/(\d+)\/jobs$/.exec(path);
    if (jobs?.[1]) return format(s.jobs[jobs[1]] ? { status: 200, body: s.jobs[jobs[1]] } : { status: 404 });
    const cr = /check-runs\/(\d+)$/.exec(path);
    if (cr?.[1]) return format(s.checkRuns[cr[1]] ? { status: 200, body: s.checkRuns[cr[1]] } : { status: 404 });
    return format({ status: 404, body: { message: "Not Found" } });
  };
}
