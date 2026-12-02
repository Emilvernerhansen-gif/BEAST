// BEAST PR-STATUS: decides whether one pull request in this repository is ready for the
// product owner's merge decision. Pure decision rules over read-only GitHub evidence; see
// docs/pr-status.md for the rules (K1–K6) and docs/acceptance/pr-status-v1.md.
import { type Client, GithubError, OWNER, REPO, REPO_PATH } from "./github.ts";

export type Verdict = "KLAR" | "BLOKERET" | "KAN IKKE AFGØRES";

export type BlockerCode =
  | "merged"
  | "closed"
  | "wrong-base"
  | "draft"
  | "conflict"
  | "behind"
  | "check-failed"
  | "changes-requested"
  | "rules-missing"
  | "github-blocked";

export type UnknownCode =
  | "revision-changed"
  | "timeout"
  | "rate-limit"
  | "access"
  | "not-found"
  | "unavailable"
  | "rules-unverifiable"
  | "mergeability-unknown"
  | "unstable"
  | "mergeability-other"
  | "check-missing"
  | "check-pending"
  | "check-ambiguous"
  | "check-unverified"
  | "check-inconclusive"
  | "too-many";

export type OkCode = "K1" | "K2" | "K3" | "K4" | "K5" | "K6";

export type Finding =
  | { kind: "blocker"; code: BlockerCode; text: string }
  | { kind: "unknown"; code: UnknownCode; text: string }
  | { kind: "ok"; code: OkCode; text: string };

export interface PrStatusResult {
  verdict: Verdict;
  pr: number;
  head: string | null;
  base: string | null;
  findings: Finding[];
  nextStep: string;
}

/** The single next step, per finding (and for KLAR). Fixed texts. */
export const NEXT_STEP: Readonly<Record<BlockerCode | UnknownCode | "KLAR", string>> = {
  KLAR: "Åbn PR'en og tag mergebeslutningen.",
  merged: "Ingen handling: PR'en er allerede merget.",
  closed: "Genåbn PR'en, eller opret en ny, hvis ændringen stadig skal ind.",
  "wrong-base": "Skift PR'ens base til main, eller brug den PR, der går mod main.",
  draft: "Bed udvikleren markere PR'en som klar til review, når arbejdet er færdigt.",
  conflict: "Bed udvikleren løse mergekonflikten med main.",
  behind: "Opdatér branchen med main (Update branch), og kør BEAST igen, når tjekkene er færdige.",
  "check-failed": "Bed udvikleren rette årsagen til det fejlede tjek og køre det igen.",
  "changes-requested": "Afvent, at de efterspurgte ændringer bliver lavet og godkendt af revieweren.",
  "rules-missing": "Aktivér de krævede tjek Gate og Self-test for main (docs/github-settings.md).",
  "github-blocked":
    "Åbn PR'en og se, hvilket mergekrav GitHub angiver som ikke opfyldt (fx godkendelse eller uløste tråde).",
  "revision-changed": "PR'en blev ændret, mens BEAST læste den. Kør BEAST igen.",
  timeout: "Kør BEAST igen; GitHub svarede ikke inden for 10 sekunder.",
  "rate-limit": "Vent til GitHubs grænse for antal forespørgsler nulstilles, og kør BEAST igen.",
  access: "Log ind med gh (gh auth login) med læseadgang til repoet, og kør BEAST igen.",
  "not-found": "Kontrollér PR-linket og din læseadgang, og kør BEAST igen.",
  unavailable: "Kør BEAST igen om lidt; GitHub svarede med en fejl.",
  "rules-unverifiable": "Bekræft i GitHub-indstillingerne, at main kræver tjekkene Gate og Self-test.",
  "mergeability-unknown": "Vent et øjeblik, mens GitHub vurderer PR'en, og kør BEAST igen.",
  unstable: "Åbn PR'en og se, hvilket tjek GitHub melder som ustabilt, og kør BEAST igen bagefter.",
  "mergeability-other": "Åbn PR'en og se GitHubs mergestatus, og kør BEAST igen.",
  "check-missing":
    "Sørg for, at Gate og Self-test kører på PR'en (pull_request) for den nuværende revision, og kør BEAST igen.",
  "check-pending": "Vent, til Gate og Self-test er færdige for den nuværende revision, og kør BEAST igen.",
  "check-ambiguous": "Åbn PR'ens tjek og afklar de dobbelte kørsler, før mergebeslutningen.",
  "check-unverified": "Åbn PR'ens tjek og bekræft, at Gate og Self-test kommer fra GitHub Actions på PR'ens revision.",
  "check-inconclusive": "Kør Gate og Self-test igen, så de ender med et klart resultat.",
  "too-many": "Åbn PR'en og vurder den direkte; den har flere tjek eller reviews, end BEAST v1 kan vurdere.",
};

/** Priority for choosing the single next step. Evidence failures that override come first among unknowns. */
const BLOCKER_PRIORITY: readonly BlockerCode[] = [
  "merged",
  "closed",
  "wrong-base",
  "draft",
  "conflict",
  "behind",
  "check-failed",
  "changes-requested",
  "rules-missing",
  "github-blocked",
];
const UNKNOWN_PRIORITY: readonly UnknownCode[] = [
  "revision-changed",
  "timeout",
  "rate-limit",
  "access",
  "not-found",
  "unavailable",
  "rules-unverifiable",
  "check-pending",
  "check-missing",
  "check-ambiguous",
  "check-unverified",
  "check-inconclusive",
  "too-many",
  "mergeability-unknown",
  "unstable",
  "mergeability-other",
];
/** These make the whole answer KAN IKKE AFGØRES for the current revision, whatever else was found. */
const OVERRIDES: ReadonlySet<UnknownCode> = new Set([
  "revision-changed",
  "timeout",
  "rate-limit",
  "access",
  "not-found",
  "unavailable",
]);

/** The checks BEAST requires and the workflow that must produce each. */
export const REQUIRED_CHECKS = [
  { name: "Gate", workflow: ".github/workflows/quality-gate.yml" },
  { name: "Self-test", workflow: ".github/workflows/gate-self-test.yml" },
] as const;
const GITHUB_ACTIONS_SLUG = "github-actions";
const FAILED = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"]);

const URL_RE = new RegExp(
  `^https://github\\.com/${OWNER}/${REPO}/pull/([1-9]\\d{0,9})(?:/[A-Za-z0-9_/-]*)?(?:[?#].*)?$`,
  "i",
);
/** The PR number of a link to a pull request in this repository, or null. */
export function parsePrUrl(url: string): number | null {
  const m = URL_RE.exec(url.trim());
  return m?.[1] ? Number(m[1]) : null;
}

// biome-ignore lint/suspicious/noExplicitAny: GitHub REST JSON, validated field by field below
type Json = any;

const short = (sha: unknown): string => (typeof sha === "string" ? sha.slice(0, 7) : "?");

class Findings {
  readonly list: Finding[] = [];
  blocker(code: BlockerCode, text: string): void {
    this.list.push({ kind: "blocker", code, text });
  }
  unknown(code: UnknownCode, text: string): void {
    this.list.push({ kind: "unknown", code, text });
  }
  ok(code: OkCode, text: string): void {
    this.list.push({ kind: "ok", code, text });
  }
}

const ERROR_TEXT: Record<GithubError["kind"], string> = {
  timeout: "Tidsgrænse: GitHub svarede ikke, før fristen på 10 sekunder udløb.",
  "rate-limit": "GitHubs grænse for antal forespørgsler er nået.",
  access: "Manglende adgang: BEAST kunne ikke læse fra GitHub.",
  "not-found": "PR'en eller en del af dens data findes ikke, eller der mangler læseadgang.",
  unavailable: "GitHub svarede med en fejl.",
};

/** Same revision and state at the first and the final read? */
function sameRevision(a: Json, b: Json): boolean {
  return (
    a?.head?.sha === b?.head?.sha &&
    a?.base?.sha === b?.base?.sha &&
    a?.base?.ref === b?.base?.ref &&
    a?.state === b?.state &&
    a?.merged === b?.merged &&
    a?.draft === b?.draft
  );
}

/** Is this workflow run bound to this PR? Via its pull_requests list, or — when GitHub leaves that empty — via head branch and repository. */
function boundToPr(run: Json, pr: Json): boolean {
  const prs: Json[] = Array.isArray(run?.pull_requests) ? run.pull_requests : [];
  if (prs.length > 0) return prs.some((p) => p?.number === pr.number);
  return (
    run?.head_branch === pr?.head?.ref &&
    typeof run?.head_repository?.full_name === "string" &&
    run.head_repository.full_name.toLowerCase() === `${OWNER}/${REPO}`.toLowerCase()
  );
}

type CheckOutcome = "ok" | "failed" | "unknown";

function evaluateCheck(
  client: Client,
  pr: Json,
  runs: Json[],
  check: (typeof REQUIRED_CHECKS)[number],
  integrationId: number | undefined,
  f: Findings,
): CheckOutcome {
  const head = pr.head.sha;
  const candidates = runs.filter(
    (r) => r?.path === check.workflow && r?.event === "pull_request" && r?.head_sha === head && boundToPr(r, pr),
  );
  if (candidates.length === 0) {
    f.unknown(
      "check-missing",
      `${check.name}: ingen pull_request-kørsel af ${check.workflow} for denne PR på revision ${short(head)}.`,
    );
    return "unknown";
  }
  const top = Math.max(...candidates.map((r) => Number(r.run_number)));
  const latest = candidates.filter((r) => Number(r.run_number) === top);
  if (latest.length !== 1) {
    f.unknown(
      "check-ambiguous",
      `${check.name}: flere kørsler med samme nummer (${top}); den gældende kan ikke afgøres.`,
    );
    return "unknown";
  }
  const run = latest[0];
  if (run.status !== "completed") {
    f.unknown(
      "check-pending",
      `${check.name}: kørsel ${run.run_number} (forsøg ${run.run_attempt}) er ikke færdig (${run.status}).`,
    );
    return "unknown";
  }
  const jobs: Json = client.get(`${REPO_PATH}/actions/runs/${run.id}/jobs`);
  const named: Json[] = (Array.isArray(jobs?.jobs) ? jobs.jobs : []).filter((j: Json) => j?.name === check.name);
  if (named.length !== 1) {
    f.unknown(
      named.length === 0 ? "check-missing" : "check-ambiguous",
      named.length === 0
        ? `${check.name}: kørsel ${run.run_number} har intet job med navnet ${check.name}.`
        : `${check.name}: kørsel ${run.run_number} har ${named.length} jobs med samme navn.`,
    );
    return "unknown";
  }
  const job = named[0];
  if (job.status !== "completed") {
    f.unknown("check-pending", `${check.name}: jobbet er ikke færdigt (${job.status}).`);
    return "unknown";
  }
  const crId = new RegExp(`^https://api\\.github\\.com/${REPO_PATH}/check-runs/(\\d+)$`, "i").exec(
    String(job.check_run_url ?? ""),
  )?.[1];
  if (!crId) {
    f.unknown("check-unverified", `${check.name}: jobbets tjek peger ikke på et tjek i dette repo.`);
    return "unknown";
  }
  const cr: Json = client.get(`${REPO_PATH}/check-runs/${crId}`);
  const shaOk =
    cr?.head_sha === head || (typeof pr.merge_commit_sha === "string" && cr?.head_sha === pr.merge_commit_sha);
  const sourceOk =
    cr?.app?.slug === GITHUB_ACTIONS_SLUG && (integrationId === undefined || cr?.app?.id === integrationId);
  if (cr?.name !== check.name || !sourceOk || !shaOk) {
    const why =
      cr?.name !== check.name
        ? `navnet er ${JSON.stringify(cr?.name)}`
        : !sourceOk
          ? "kilden er ikke den krævede (GitHub Actions)"
          : `SHA ${short(cr?.head_sha)} er hverken PR'ens head eller test-merge-commit`;
    f.unknown("check-unverified", `${check.name}: tjekket kan ikke bekræftes, fordi ${why}.`);
    return "unknown";
  }
  if (cr.status !== "completed") {
    f.unknown("check-pending", `${check.name}: tjekket er ikke færdigt (${cr.status}).`);
    return "unknown";
  }
  if (FAILED.has(cr.conclusion)) {
    f.blocker(
      "check-failed",
      `${check.name}: fejlet (${cr.conclusion}) i kørsel ${run.run_number}, forsøg ${run.run_attempt}, på ${short(cr.head_sha)}.`,
    );
    return "failed";
  }
  if (cr.conclusion !== "success") {
    f.unknown("check-inconclusive", `${check.name}: resultatet er ${JSON.stringify(cr.conclusion)}, ikke success.`);
    return "unknown";
  }
  if (run.conclusion !== "success") {
    f.unknown(
      "check-unverified",
      `${check.name}: tjekket er grønt, men kørslen endte med ${JSON.stringify(run.conclusion)}.`,
    );
    return "unknown";
  }
  return "ok";
}

/** Collects evidence for PR `n` (read-only) and decides. Never throws for GitHub failures. */
export function evaluatePr(client: Client, n: number): PrStatusResult {
  const f = new Findings();
  let first: Json = null;
  try {
    first = client.get(`${REPO_PATH}/pulls/${n}`);
    collect(client, first, f);
    const last: Json = client.get(`${REPO_PATH}/pulls/${n}`);
    if (sameRevision(first, last))
      f.ok(
        "K2",
        `Revisionen var uændret under læsningen (head ${short(first.head.sha)}, base ${short(first.base.sha)}).`,
      );
    else f.unknown("revision-changed", "PR'ens head, base eller status ændrede sig, mens BEAST læste den.");
  } catch (e) {
    if (!(e instanceof GithubError)) throw e;
    f.unknown(e.kind, `${ERROR_TEXT[e.kind]} (${e.message})`);
  }
  return decide(n, first, f.list);
}

function collect(client: Client, pr: Json, f: Findings): void {
  // K1 — open, not draft, base main. Merged/closed/other base end the evaluation.
  if (pr?.merged === true) {
    f.blocker("merged", "PR'en er allerede merget.");
    return;
  }
  if (pr?.state !== "open") {
    f.blocker("closed", "PR'en er lukket uden merge.");
    return;
  }
  if (pr?.base?.ref !== "main") {
    f.blocker("wrong-base", `PR'ens base er ${JSON.stringify(pr?.base?.ref)}, ikke main.`);
    return;
  }
  if (pr.draft === true) f.blocker("draft", "PR'en er en draft.");
  else f.ok("K1", "PR'en er åben, ikke draft, og går mod main.");

  // K5 — latest decisive review per reviewer.
  const reviews: Json = client.get(`${REPO_PATH}/pulls/${pr.number}/reviews?per_page=100`);
  const list: Json[] = Array.isArray(reviews) ? reviews : [];
  if (list.length >= 100)
    f.unknown("too-many", "PR'en har 100 eller flere reviews; BEAST v1 kan ikke vurdere dem alle.");
  else {
    const decisive = new Map<unknown, string>();
    for (const r of list) {
      if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r?.state)) decisive.set(r?.user?.id, r.state);
    }
    const requesting = [...decisive.entries()].filter(([, s]) => s === "CHANGES_REQUESTED").length;
    if (requesting > 0) f.blocker("changes-requested", `${requesting} reviewer(e) har aktivt efterspurgt ændringer.`);
    else f.ok("K5", "Ingen aktive krav om ændringer i reviews.");
  }

  // K3 — the effective rules for main require Gate and Self-test.
  const rules: Json = client.get(`${REPO_PATH}/rules/branches/main`);
  const required = new Map<string, number | undefined>();
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (rule?.type !== "required_status_checks") continue;
    for (const c of rule?.parameters?.required_status_checks ?? []) {
      if (typeof c?.context === "string")
        required.set(c.context, typeof c.integration_id === "number" ? c.integration_id : undefined);
    }
  }
  const missing = REQUIRED_CHECKS.filter((c) => !required.has(c.name)).map((c) => c.name);
  if (missing.length === 0) f.ok("K3", "Reglerne for main kræver Gate og Self-test.");
  else {
    const branch: Json = client.get(`${REPO_PATH}/branches/main`);
    if (branch?.protected === true) {
      f.unknown(
        "rules-unverifiable",
        `Reglerne for main kræver ikke ${missing.join(" og ")}, og main har beskyttelse, som BEAST ikke kan læse.`,
      );
    } else {
      f.blocker("rules-missing", `main kræver ikke ${missing.join(" og ")}, før en PR kan merges.`);
    }
  }

  // K4 — the authoritative run, job and check run for each required check.
  const head = pr?.head?.sha;
  if (typeof head !== "string" || !/^[0-9a-f]{40}$/.test(head))
    throw new GithubError("unavailable", "PR'en har ingen gyldig head-SHA");
  const runsJson: Json = client.get(`${REPO_PATH}/actions/runs?event=pull_request&head_sha=${head}&per_page=100`);
  const runs: Json[] = Array.isArray(runsJson?.workflow_runs) ? runsJson.workflow_runs : [];
  const outcomes: CheckOutcome[] = [];
  if (Number(runsJson?.total_count) > runs.length || runs.length >= 100) {
    f.unknown("too-many", "Der er flere workflow-kørsler for revisionen, end BEAST v1 kan vurdere.");
    outcomes.push("unknown");
  } else {
    for (const check of REQUIRED_CHECKS)
      outcomes.push(evaluateCheck(client, pr, runs, check, required.get(check.name), f));
  }
  if (outcomes.every((o) => o === "ok"))
    f.ok("K4", `Gate og Self-test er grønne fra PR-kørsler på revision ${short(head)}.`);

  // K6 — GitHub's own assessment.
  const state = pr.mergeable_state;
  const checksResolved = outcomes.every((o) => o !== "unknown");
  if (pr.mergeable === true && state === "clean") f.ok("K6", "GitHub vurderer PR'en som klar til merge (clean).");
  else if (state === "dirty") f.blocker("conflict", "GitHub melder en mergekonflikt med main.");
  else if (state === "behind") f.blocker("behind", "Branchen er bagud for main, og main kræver en opdateret branch.");
  else if (state === "draft") {
    // Already reported as draft (K1).
  } else if (state === "blocked") {
    // Only a confirmed blocker once the required checks are resolved; otherwise it may just be waiting.
    if (checksResolved)
      f.blocker(
        "github-blocked",
        "GitHub blokerer merge: et mergekrav er ikke opfyldt (fx godkendelse eller uløste tråde).",
      );
  } else if (state === "unstable")
    f.unknown("unstable", "GitHub melder 'unstable': et tjek er ikke grønt, men det dokumenterer ikke et fejlet krav.");
  else if (pr.mergeable === null || pr.mergeable === undefined || state === "unknown" || state === undefined) {
    f.unknown("mergeability-unknown", "GitHub har endnu ikke beregnet, om PR'en kan merges.");
  } else
    f.unknown(
      "mergeability-other",
      `GitHubs mergestatus er ${JSON.stringify(state)} (mergeable: ${JSON.stringify(pr.mergeable)}).`,
    );
}

function decide(n: number, pr: Json, findings: Finding[]): PrStatusResult {
  const blockers = findings.filter((x): x is Extract<Finding, { kind: "blocker" }> => x.kind === "blocker");
  const unknowns = findings.filter((x): x is Extract<Finding, { kind: "unknown" }> => x.kind === "unknown");
  const oks = new Set(findings.filter((x) => x.kind === "ok").map((x) => x.code));
  const override = unknowns.some((u) => OVERRIDES.has(u.code));
  const allOk = (["K1", "K2", "K3", "K4", "K5", "K6"] as const).every((k) => oks.has(k));
  let verdict: Verdict;
  let nextStep: string;
  if (override || (blockers.length === 0 && unknowns.length > 0) || (blockers.length === 0 && !allOk)) {
    verdict = "KAN IKKE AFGØRES";
    const code = UNKNOWN_PRIORITY.find((c) => unknowns.some((u) => u.code === c));
    nextStep = code ? NEXT_STEP[code] : NEXT_STEP["mergeability-other"];
  } else if (blockers.length > 0) {
    verdict = "BLOKERET";
    const code = BLOCKER_PRIORITY.find((c) => blockers.some((b) => b.code === c)) as BlockerCode;
    nextStep = NEXT_STEP[code];
  } else {
    verdict = "KLAR";
    nextStep = NEXT_STEP.KLAR;
  }
  const rank = { blocker: 0, unknown: 1, ok: 2 } as const;
  const ordered = [...findings].sort(
    (x, y) => rank[x.kind] - rank[y.kind] || (x.kind === "ok" && y.kind === "ok" ? x.code.localeCompare(y.code) : 0),
  );
  return {
    verdict,
    pr: n,
    head: typeof pr?.head?.sha === "string" ? pr.head.sha : null,
    base: typeof pr?.base?.sha === "string" ? pr.base.sha : null,
    findings: ordered,
    nextStep,
  };
}

const MARK: Record<Finding["kind"], string> = { blocker: "✖", unknown: "?", ok: "✔" };

/** The Danish answer. */
export function render(r: PrStatusResult): string {
  return [
    `BEAST PR-STATUS · ${OWNER}/${REPO} #${r.pr}`,
    `Dom: ${r.verdict}`,
    `Revision: head ${r.head ?? "ukendt"} · base ${r.base ?? "ukendt"}`,
    "Fund:",
    ...r.findings.map((x) => `  ${MARK[x.kind]} ${x.text}`),
    `Næste skridt: ${r.nextStep}`,
    "",
  ].join("\n");
}

export const EXIT_CODE: Readonly<Record<Verdict, number>> = { KLAR: 0, BLOKERET: 1, "KAN IKKE AFGØRES": 2 };
