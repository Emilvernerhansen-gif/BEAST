import { describe, expect, it } from "vitest";
import { evaluatePr, NEXT_STEP, type PrStatusResult } from "../../scripts/lib/pr-status/evaluate.ts";
import { createClient } from "../../scripts/lib/pr-status/github.ts";
import {
  BASE,
  fakeExec,
  GATE_CR,
  GATE_RUN,
  HEAD,
  MERGE,
  NUMBER,
  P,
  pull,
  ready,
  run,
  type Scenario,
  SELF_CR,
} from "./pr-status-scenario.ts";

function evaluate(s: Scenario, calls: string[][] = []): PrStatusResult {
  const client = createClient({ exec: fakeExec(s, calls), deadline: Date.now() + 10_000 });
  return evaluatePr(client, NUMBER);
}

/** Codes of the findings that are not confirmations. */
const issues = (r: PrStatusResult) => r.findings.filter((f) => f.kind !== "ok").map((f) => f.code);

const with_ = (edit: (s: Scenario) => void): Scenario => {
  const s = ready();
  edit(s);
  return s;
};

const rate = { status: 403, headers: { "X-RateLimit-Remaining": "0" }, body: { message: "API rate limit exceeded" } };

describe("situation 1: ready", () => {
  it("is KLAR with the fixed next step and the SHA it applies to", () => {
    const r = evaluate(ready());
    expect(r.verdict).toBe("KLAR");
    expect(issues(r)).toEqual([]);
    expect(r.findings.map((f) => f.code)).toEqual(["K1", "K2", "K3", "K4", "K5", "K6"]);
    expect(r.nextStep).toBe("Åbn PR'en og tag mergebeslutningen.");
    expect(r.head).toBe(HEAD);
    expect(r.base).toBe(BASE);
  });

  it("is KLAR when the check runs are reported on GitHub's test-merge commit", () => {
    const s = with_((s) => {
      for (const cr of Object.values(s.checkRuns)) cr.head_sha = MERGE;
    });
    expect(evaluate(s).verdict).toBe("KLAR");
  });
});

interface Case {
  name: string;
  edit: (s: Scenario) => void;
  verdict: PrStatusResult["verdict"];
  codes: string[];
  next: string;
}

const CASES: Case[] = [
  // 2
  {
    name: "2 draft",
    edit: (s) => Object.assign(pull(s), { draft: true, mergeable_state: "draft" }),
    verdict: "BLOKERET",
    codes: ["draft"],
    next: NEXT_STEP.draft,
  },
  // 3
  {
    name: "3 conflict",
    edit: (s) => Object.assign(pull(s), { mergeable: false, mergeable_state: "dirty" }),
    verdict: "BLOKERET",
    codes: ["conflict"],
    next: NEXT_STEP.conflict,
  },
  {
    name: "3 behind main",
    edit: (s) => Object.assign(pull(s), { mergeable_state: "behind" }),
    verdict: "BLOKERET",
    codes: ["behind"],
    next: NEXT_STEP.behind,
  },
  {
    name: "3 variant: mergeability not computed",
    edit: (s) => Object.assign(pull(s), { mergeable: null, mergeable_state: "unknown" }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["mergeability-unknown"],
    next: NEXT_STEP["mergeability-unknown"],
  },
  // 4
  {
    name: "4 green checks only on an older SHA",
    edit: (s) => {
      for (const r of s.runs.workflow_runs) r.head_sha = "0".repeat(40);
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-missing", "check-missing"],
    next: NEXT_STEP["check-missing"],
  },
  {
    name: "4 variant: head changes during reading",
    edit: (s) => s.pulls.push({ ...pull(s), head: { ...pull(s).head, sha: "1".repeat(40) } }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["revision-changed"],
    next: NEXT_STEP["revision-changed"],
  },
  {
    name: "4 variant: base changes during reading",
    edit: (s) => s.pulls.push({ ...pull(s), base: { ...pull(s).base, sha: "2".repeat(40) } }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["revision-changed"],
    next: NEXT_STEP["revision-changed"],
  },
  // 5
  {
    name: "5 older run green, newest run failed",
    edit: (s) => {
      const old = { ...run(s, GATE_RUN), id: 1, run_number: 7 };
      Object.assign(run(s, GATE_RUN), { run_number: 9 });
      s.runs.workflow_runs.push(old);
      s.checkRuns[GATE_CR].conclusion = "failure";
    },
    verdict: "BLOKERET",
    codes: ["check-failed"],
    next: NEXT_STEP["check-failed"],
  },
  {
    name: "5 variant: newest attempt still running",
    edit: (s) => Object.assign(run(s, GATE_RUN), { run_attempt: 2, status: "in_progress", conclusion: null }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-pending"],
    next: NEXT_STEP["check-pending"],
  },
  {
    name: "5 variant: ambiguous duplicate jobs",
    edit: (s) => s.jobs[GATE_RUN].jobs.push({ ...s.jobs[GATE_RUN].jobs[0], id: 5 }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-ambiguous"],
    next: NEXT_STEP["check-ambiguous"],
  },
  {
    name: "5 variant: two runs with the same run number",
    edit: (s) => s.runs.workflow_runs.push({ ...run(s, GATE_RUN), id: 2 }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-ambiguous"],
    next: NEXT_STEP["check-ambiguous"],
  },
  // 6
  {
    name: "6 only a manual run",
    edit: (s) => {
      for (const r of s.runs.workflow_runs) r.event = "workflow_dispatch";
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-missing", "check-missing"],
    next: NEXT_STEP["check-missing"],
  },
  {
    name: "6 wrong workflow",
    edit: (s) => Object.assign(run(s, GATE_RUN), { path: ".github/workflows/other.yml" }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-missing"],
    next: NEXT_STEP["check-missing"],
  },
  {
    name: "6 run belongs to another PR",
    edit: (s) => {
      for (const r of s.runs.workflow_runs) r.pull_requests = [{ number: 99 }];
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-missing", "check-missing"],
    next: NEXT_STEP["check-missing"],
  },
  {
    name: "6 check run from another source",
    edit: (s) => Object.assign(s.checkRuns[GATE_CR], { app: { id: 1, slug: "someone-else" } }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-unverified"],
    next: NEXT_STEP["check-unverified"],
  },
  {
    name: "6 check run on an unrelated SHA",
    edit: (s) => Object.assign(s.checkRuns[SELF_CR], { head_sha: "3".repeat(40) }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-unverified"],
    next: NEXT_STEP["check-unverified"],
  },
  {
    name: "6 no PR check at all",
    edit: (s) => {
      s.runs.workflow_runs = [];
      s.runs.total_count = 0;
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-missing", "check-missing"],
    next: NEXT_STEP["check-missing"],
  },
  // 7
  {
    name: "7 rules lack Self-test, main has no classic protection",
    edit: (s) => {
      const rule = s.rules.find((r: { type: string }) => r.type === "required_status_checks");
      rule.parameters.required_status_checks = rule.parameters.required_status_checks.filter(
        (c: { context: string }) => c.context !== "Self-test",
      );
      s.branch.protected = false;
    },
    verdict: "BLOKERET",
    codes: ["rules-missing"],
    next: NEXT_STEP["rules-missing"],
  },
  {
    name: "7 variant: requirement only possibly in classic protection",
    edit: (s) => {
      s.rules = s.rules.filter((r: { type: string }) => r.type !== "required_status_checks");
      s.branch.protected = true;
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["rules-unverifiable"],
    next: NEXT_STEP["rules-unverifiable"],
  },
  // 8
  {
    name: "8 active request for changes",
    edit: (s) => {
      s.reviews = [
        { id: 1, user: { id: 7, login: "r" }, state: "CHANGES_REQUESTED", submitted_at: "2026-12-02T10:00:00Z" },
      ];
      Object.assign(pull(s), { mergeable_state: "blocked" });
    },
    verdict: "BLOKERET",
    codes: ["changes-requested", "github-blocked"],
    next: NEXT_STEP["changes-requested"],
  },
  {
    name: "8 changes requested, then a plain comment",
    edit: (s) => {
      s.reviews = [
        { id: 1, user: { id: 7, login: "r" }, state: "CHANGES_REQUESTED", submitted_at: "2026-12-02T10:00:00Z" },
        { id: 2, user: { id: 7, login: "r" }, state: "COMMENTED", submitted_at: "2026-12-02T11:00:00Z" },
      ];
    },
    verdict: "BLOKERET",
    codes: ["changes-requested"],
    next: NEXT_STEP["changes-requested"],
  },
  {
    name: "8 variant: request dismissed",
    edit: (s) => {
      s.reviews = [{ id: 1, user: { id: 7, login: "r" }, state: "DISMISSED", submitted_at: "2026-12-02T10:00:00Z" }];
    },
    verdict: "KLAR",
    codes: [],
    next: NEXT_STEP.KLAR,
  },
  {
    name: "8 variant: request superseded by an approval",
    edit: (s) => {
      s.reviews = [
        { id: 1, user: { id: 7, login: "r" }, state: "CHANGES_REQUESTED", submitted_at: "2026-12-02T10:00:00Z" },
        { id: 2, user: { id: 7, login: "r" }, state: "APPROVED", submitted_at: "2026-12-02T11:00:00Z" },
      ];
    },
    verdict: "KLAR",
    codes: [],
    next: NEXT_STEP.KLAR,
  },
  // 9
  {
    name: "9 missing access",
    edit: (s) => {
      s.overrides[`${P}/rules/branches/main`] = { status: 403, body: { message: "Resource not accessible" } };
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["access"],
    next: NEXT_STEP.access,
  },
  {
    name: "9 rate limit",
    edit: (s) => {
      s.overrides[`${P}/pulls/${NUMBER}/reviews?per_page=100`] = rate;
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["rate-limit"],
    next: NEXT_STEP["rate-limit"],
  },
  {
    name: "9 timeout",
    edit: (s) => {
      s.overrides[`${P}/actions/runs/${GATE_RUN}/jobs`] = "timeout";
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["timeout"],
    next: NEXT_STEP.timeout,
  },
  {
    name: "9 deadline passes before the final read, although a blocker is already known",
    edit: (s) => {
      Object.assign(pull(s), { draft: true, mergeable_state: "draft" });
      s.overrides[`${P}/pulls/${NUMBER}`] = [{ status: 200, body: pull(s) }, "timeout"];
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["draft", "timeout"],
    next: NEXT_STEP.timeout,
  },
  // 10
  {
    name: "10 already merged",
    edit: (s) => Object.assign(pull(s), { state: "closed", merged: true }),
    verdict: "BLOKERET",
    codes: ["merged"],
    next: NEXT_STEP.merged,
  },
  {
    name: "10 closed without merge",
    edit: (s) => Object.assign(pull(s), { state: "closed", merged: false }),
    verdict: "BLOKERET",
    codes: ["closed"],
    next: NEXT_STEP.closed,
  },
  {
    name: "10 base other than main",
    edit: (s) => Object.assign(pull(s), { base: { ...pull(s).base, ref: "develop" } }),
    verdict: "BLOKERET",
    codes: ["wrong-base"],
    next: NEXT_STEP["wrong-base"],
  },
  // GitHub's mergeable_state
  {
    name: "unstable alone does not document a failed requirement",
    edit: (s) => Object.assign(pull(s), { mergeable_state: "unstable" }),
    verdict: "KAN IKKE AFGØRES",
    codes: ["unstable"],
    next: NEXT_STEP.unstable,
  },
  {
    name: "blocked with green required checks (e.g. missing approval)",
    edit: (s) => Object.assign(pull(s), { mergeable_state: "blocked" }),
    verdict: "BLOKERET",
    codes: ["github-blocked"],
    next: NEXT_STEP["github-blocked"],
  },
  {
    name: "blocked while a required check is still running",
    edit: (s) => {
      Object.assign(pull(s), { mergeable_state: "blocked" });
      Object.assign(run(s, GATE_RUN), { status: "queued", conclusion: null });
    },
    verdict: "KAN IKKE AFGØRES",
    codes: ["check-pending"],
    next: NEXT_STEP["check-pending"],
  },
];

describe("the ten situations (AC-PRS-1)", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const r = evaluate(with_(c.edit));
      expect(r.verdict).toBe(c.verdict);
      expect(issues(r).sort()).toEqual([...c.codes].sort());
      expect(r.nextStep).toBe(c.next);
      expect(r.head).toBe(HEAD);
    });
  }
});

describe("no false KLAR (AC-PRS-2)", () => {
  const breaches: Record<string, (s: Scenario) => void> = {
    "K1 draft": (s) => Object.assign(pull(s), { draft: true }),
    "K1 closed": (s) => Object.assign(pull(s), { state: "closed" }),
    "K1 merged": (s) => Object.assign(pull(s), { state: "closed", merged: true }),
    "K1 base": (s) => Object.assign(pull(s), { base: { ...pull(s).base, ref: "release" } }),
    "K2 head moved": (s) => s.pulls.push({ ...pull(s), head: { ...pull(s).head, sha: "4".repeat(40) } }),
    "K2 state changed": (s) => s.pulls.push({ ...pull(s), state: "closed" }),
    "K3 rules empty": (s) => {
      s.rules = [];
    },
    "K3 rule requires another integration": (s) => {
      const rule = s.rules.find((r: { type: string }) => r.type === "required_status_checks");
      for (const c of rule.parameters.required_status_checks) c.integration_id = 999;
    },
    "K4 failed": (s) => Object.assign(s.checkRuns[GATE_CR], { conclusion: "failure" }),
    "K4 skipped": (s) => Object.assign(s.checkRuns[GATE_CR], { conclusion: "skipped" }),
    "K4 cancelled run": (s) => Object.assign(run(s, GATE_RUN), { conclusion: "cancelled" }),
    "K4 check run still in progress": (s) =>
      Object.assign(s.checkRuns[SELF_CR], { status: "in_progress", conclusion: null }),
    "K4 job name differs": (s) => Object.assign(s.jobs[GATE_RUN].jobs[0], { name: "gate" }),
    "K4 check-run name differs": (s) => Object.assign(s.checkRuns[GATE_CR], { name: "Gate (old)" }),
    "K4 job check-run URL outside the repo": (s) =>
      Object.assign(s.jobs[GATE_RUN].jobs[0], { check_run_url: "https://api.github.com/repos/x/y/check-runs/1" }),
    "K4 run on a fork branch": (s) => {
      for (const r of s.runs.workflow_runs) r.head_repository = { full_name: "someone/BEAST" };
    },
    "K4 too many runs to judge": (s) => {
      s.runs.total_count = 150;
    },
    "K5 changes requested": (s) => {
      s.reviews = [{ id: 1, user: { id: 1 }, state: "CHANGES_REQUESTED" }];
    },
    "K6 mergeable false": (s) => Object.assign(pull(s), { mergeable: false }),
    "K6 null": (s) => Object.assign(pull(s), { mergeable: null }),
    "K6 has_hooks": (s) => Object.assign(pull(s), { mergeable_state: "has_hooks" }),
    "K6 missing": (s) => {
      delete pull(s).mergeable_state;
    },
  };
  for (const [name, edit] of Object.entries(breaches)) {
    it(name, () => {
      expect(evaluate(with_(edit)).verdict).not.toBe("KLAR");
    });
  }
  it("too many reviews to judge is not KLAR", () => {
    const s = with_((s) => {
      s.reviews = Array.from({ length: 100 }, (_, i) => ({ id: i, user: { id: i }, state: "APPROVED" }));
    });
    expect(issues(evaluate(s))).toContain("too-many");
  });
});

describe("read-only transport (AC-PRS-3)", () => {
  it("every request of a full evaluation is a GET to an allowlisted endpoint", async () => {
    const { isAllowedPath } = await import("../../scripts/lib/pr-status/github.ts");
    const calls: string[][] = [];
    evaluate(ready(), calls);
    expect(calls.length).toBe(9);
    for (const args of calls) {
      expect(args.slice(0, 4)).toEqual(["api", "--method", "GET", "--include"]);
      expect(isAllowedPath(args[4] as string)).toBe(true);
      expect(args).toHaveLength(5);
    }
    const endpoints = new Set(
      calls.map((a) =>
        (a[4] as string).replace(/[0-9a-f]{40}/g, "<sha>").replace(/(runs|check-runs)\/\d+/g, "$1/<id>"),
      ),
    );
    expect([...endpoints].sort()).toEqual(
      [
        `${P}/actions/runs/<id>/jobs`,
        `${P}/actions/runs?event=pull_request&head_sha=<sha>&per_page=100`,
        `${P}/check-runs/<id>`,
        `${P}/pulls/${NUMBER}`,
        `${P}/pulls/${NUMBER}/reviews?per_page=100`,
        `${P}/rules/branches/main`,
      ].sort(),
    );
  });
});
