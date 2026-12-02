// Run identity: which exact inputs a gate result is evidence for.
// A result is valid only for the same commit, the same uncommitted inputs (index,
// working tree, untracked files), the same runtime, and the same run.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";

export interface RunIdentity {
  runId: string;
  commit: string;
  /** SHA-256 over commit, runtime, staged and unstaged diffs and untracked file contents. */
  inputDigest: string;
}

export type Inputs = Omit<RunIdentity, "runId">;

function git(root: string, args: string[]): Buffer {
  const r = spawnSync("git", args, { cwd: root, maxBuffer: 1024 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr?.toString().trim()}`);
  return r.stdout;
}

export function currentInputs(root: string): Inputs {
  const commit = git(root, ["rev-parse", "HEAD"]).toString().trim();
  const h = createHash("sha256");
  const part = (label: string, data: Buffer | string): void => {
    h.update(`${label}\0`);
    h.update(createHash("sha256").update(data).digest("hex"));
    h.update("\n");
  };
  part("commit", commit);
  part("runtime", `${process.version} ${process.platform}-${process.arch}`);
  part("index", git(root, ["diff", "--cached", "--binary", "--no-color", "--no-ext-diff", "HEAD"]));
  part("worktree", git(root, ["diff", "--binary", "--no-color", "--no-ext-diff"]));
  const untracked = git(root, ["ls-files", "-z", "--others", "--exclude-standard"])
    .toString()
    .split("\0")
    .filter(Boolean)
    .sort();
  for (const f of untracked) {
    const abs = join(root, f);
    let content: Buffer | string;
    try {
      content = lstatSync(abs).isSymbolicLink() ? `symlink:${readlinkSync(abs)}` : readFileSync(abs);
    } catch {
      content = "unreadable";
    }
    part(`untracked:${f}`, content);
  }
  return { commit, inputDigest: h.digest("hex") };
}

export function newRunId(): string {
  return `local-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${randomUUID().slice(0, 8)}`;
}

const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export function isValidRunId(id: string): boolean {
  return RUN_ID_RE.test(id);
}

/** Describes every way `actual` differs from `expected`; empty when they match. */
export function identityMismatch(expected: Partial<RunIdentity>, actual: Partial<RunIdentity>): string[] {
  const out: string[] = [];
  for (const k of ["runId", "commit", "inputDigest"] as const) {
    if (expected[k] !== undefined && expected[k] !== actual[k]) {
      out.push(`${k} is ${JSON.stringify(actual[k] ?? null)}, expected ${JSON.stringify(expected[k])}`);
    }
  }
  return out;
}
