// Helpers for black-box regression tests: an isolated git copy of this repository
// in which the real CLIs run. The working tree of the real repository is never touched.
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { repoRoot } from "../../scripts/lib/paths.ts";

export interface Copy {
  dir: string;
  git: (...args: string[]) => string;
  commit: (message: string) => string;
  cleanup: () => void;
}

const GIT_ID = ["-c", "user.name=regression", "-c", "user.email=regression@localhost", "-c", "commit.gpgsign=false"];

/** tools: "link" shares the real tools/ cache; "copy" gives the copy its own files (for tamper tests). */
export function makeCopy(tools: "link" | "copy" = "link"): Copy {
  const root = repoRoot();
  const dir = mkdtempSync(join(tmpdir(), "beast-regression-"));
  const files = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .stdout.split("\0")
    .filter(Boolean);
  for (const f of files) {
    // Shared, git-ignored trees are linked below, never copied.
    if (/^(node_modules|tools)(\/|$)/.test(f)) continue;
    const src = join(root, f);
    if (!existsSync(src) && !isLink(src)) continue;
    const dest = join(dir, f);
    mkdirSync(dirname(dest), { recursive: true });
    if (isLink(src)) symlinkSync(readlinkSync(src), dest);
    else {
      copyFileSync(src, dest);
      chmodSync(dest, statSync(src).mode & 0o777);
    }
  }
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
  if (existsSync(join(root, "tools"))) {
    if (tools === "link") symlinkSync(join(root, "tools"), join(dir, "tools"));
    // Real copies of every file: a tamper test must never write through a link into the
    // real tools (cpSync's `dereference` does not follow nested links).
    else copyFollowingLinks(join(root, "tools"), join(dir, "tools"));
  }
  const git = (...args: string[]): string => {
    const r = spawnSync("git", [...GIT_ID, ...args], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q");
  const commit = (message: string): string => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  commit("baseline");
  return { dir, git, commit, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function copyFollowingLinks(src: string, dest: string): void {
  const st = statSync(src);
  if (st.isDirectory()) {
    mkdirSync(dest, { recursive: true });
    for (const name of readdirSync(src)) copyFollowingLinks(join(src, name), join(dest, name));
  } else if (st.isFile()) {
    copyFileSync(src, dest);
    chmodSync(dest, st.mode & 0o777);
  }
}

function isLink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

export interface RunResult {
  code: number | null;
  out: string;
}

/** Runs a command in the copy and captures combined output. Never throws on non-zero exit. */
export function run(dir: string, cmd: string, args: string[], env: Record<string, string> = {}, timeoutMs = 120_000) {
  return new Promise<RunResult>((resolve) => {
    const child = spawn(cmd, args, {
      cwd: dir,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (c: Buffer) => {
      out += c.toString();
    });
    child.stderr.on("data", (c: Buffer) => {
      out += c.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out: out.replace(ANSI, "") });
    });
  });
}

export const GATE_IDS = [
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
] as const;

/**
 * A report that claims every step passed. It carries both the original (v1) fields and
 * identity fields, so a reader is judged on what it checks, not on a format accident.
 */
export function greenReport(commit: string, overrides: Record<string, unknown> = {}) {
  return {
    schema: "beast.gate-results/v2",
    identity: { runId: "synthetic-run", commit, inputDigest: "0".repeat(64) },
    startedAt: "2026-12-01T00:00:00.000Z",
    finishedAt: "2026-12-01T00:01:00.000Z",
    commit,
    environment: { node: process.version, platform: `${process.platform}-${process.arch}`, ci: false },
    steps: GATE_IDS.map((id) => ({
      id,
      title: id,
      status: "passed",
      exitCode: 0,
      durationMs: 1,
      command: id,
      log: null,
    })),
    ...overrides,
  };
}

/** A complete, valid qualitative assessment set, so only the evidence under test can block release. */
export function assessedScorecard(overrides: Record<string, unknown> = {}) {
  return {
    schema: "beast.scorecard/v1",
    product: "regression product",
    requiredSteps: [...GATE_IDS],
    qualitativeFloor: 3,
    qualitative: [
      {
        id: "Q-1",
        dimension: "engineering",
        criterion: "Synthetic criterion",
        score: 5,
        assessor: "regression test",
        evidence: "tests/regression",
        date: "2026-12-01",
      },
    ],
    ...overrides,
  };
}

export function generatedToken(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(36);
  crypto.getRandomValues(bytes);
  return `ghp_${Array.from(bytes, (b) => alphabet[b % 62]).join("")}`;
}
