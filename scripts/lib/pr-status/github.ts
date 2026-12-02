// Read-only GitHub REST transport for BEAST PR-STATUS.
// Every request goes through `gh api --method GET --include <path>` (the gh CLI uses the
// user's own credentials and the environment's proxy). Only allowlisted read endpoints of
// this repository can be requested; anything else is refused before it is sent. One total
// deadline covers all requests; each request gets only the time that is left.
import { spawnSync } from "node:child_process";

export const OWNER = "Emilvernerhansen-gif";
export const REPO = "BEAST";
export const REPO_PATH = `repos/${OWNER}/${REPO}`;

const R = REPO_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SHA = "[0-9a-f]{40}";
/** The only endpoints BEAST PR-STATUS may read. */
export const ALLOWED_PATHS: readonly RegExp[] = [
  new RegExp(`^${R}/pulls/\\d+$`),
  new RegExp(`^${R}/pulls/\\d+/reviews\\?per_page=100$`),
  new RegExp(`^${R}/rules/branches/main$`),
  new RegExp(`^${R}/branches/main$`),
  new RegExp(`^${R}/actions/runs\\?event=pull_request&head_sha=${SHA}&per_page=100$`),
  new RegExp(`^${R}/actions/runs/\\d+/jobs$`),
  new RegExp(`^${R}/check-runs/\\d+$`),
];

export function isAllowedPath(path: string): boolean {
  return ALLOWED_PATHS.some((re) => re.test(path));
}

export interface ExecResult {
  status: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** The gh executable was not found. */
  missing?: boolean;
}

/** Runs gh with a hard timeout. */
export type Exec = (args: string[], timeoutMs: number) => ExecResult;

export function ghExec(args: string[], timeoutMs: number, env: NodeJS.ProcessEnv = process.env): ExecResult {
  const r = spawnSync("gh", args, {
    encoding: "utf8",
    timeout: Math.max(1, Math.floor(timeoutMs)),
    killSignal: "SIGKILL",
    maxBuffer: 64 * 1024 * 1024,
    env,
  });
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  return {
    status: r.status,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    timedOut: code === "ETIMEDOUT",
    missing: code === "ENOENT",
  };
}

export type ErrorKind = "timeout" | "access" | "rate-limit" | "not-found" | "unavailable";

export class GithubError extends Error {
  readonly kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** Parses `gh api --include` output: status line, headers, blank line, JSON body. */
export function parseIncluded(out: string): HttpResponse {
  const m = /^HTTP\/[\d.]+ (\d{3})[^\n]*\n/.exec(out);
  if (!m?.[1]) throw new Error("no HTTP status line in gh output");
  const rest = out.slice(m[0].length);
  // No headers: the blank line follows the status line directly.
  const bare = /^\r?\n/.exec(rest);
  const split = bare ? { index: 0, 0: bare[0] } : /\r?\n\r?\n/.exec(rest);
  const head = split ? rest.slice(0, split.index) : rest;
  const raw = split ? rest.slice(split.index + split[0].length) : "";
  const headers: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { status: Number(m[1]), headers, body: raw.trim() ? JSON.parse(raw) : null };
}

export interface ClientOptions {
  exec: Exec;
  /** Absolute time (ms since epoch) after which no request is sent. */
  deadline: number;
  now?: () => number;
}

export interface Client {
  get(path: string): unknown;
}

export function createClient({ exec, deadline, now = Date.now }: ClientOptions): Client {
  return {
    get(path: string): unknown {
      if (!isAllowedPath(path)) throw new Error(`refused: ${path} is not an allowlisted read endpoint`);
      const left = deadline - now();
      if (left <= 0) throw new GithubError("timeout", "the 10-second deadline passed before all reads were done");
      const r = exec(["api", "--method", "GET", "--include", path], left);
      if (r.timedOut) throw new GithubError("timeout", "GitHub did not answer within the 10-second deadline");
      if (r.missing) throw new GithubError("access", "the gh CLI is not installed");
      let res: HttpResponse;
      try {
        res = parseIncluded(r.stdout);
      } catch {
        if (/auth login|authenticat|token/i.test(r.stderr) || r.status !== 0) {
          throw new GithubError(
            "access",
            `gh could not read GitHub: ${r.stderr.trim().split("\n")[0] || "no response"}`,
          );
        }
        throw new GithubError("unavailable", "unreadable response from gh");
      }
      if (res.status >= 200 && res.status < 300) return res.body;
      const limited =
        res.status === 429 ||
        (res.status === 403 && (res.headers["x-ratelimit-remaining"] === "0" || "retry-after" in res.headers));
      if (limited) throw new GithubError("rate-limit", `GitHub rate limit reached (HTTP ${res.status})`);
      if (res.status === 401 || res.status === 403)
        throw new GithubError("access", `no read access (HTTP ${res.status})`);
      if (res.status === 404) throw new GithubError("not-found", "not found, or no read access (HTTP 404)");
      throw new GithubError("unavailable", `GitHub answered HTTP ${res.status}`);
    },
  };
}
