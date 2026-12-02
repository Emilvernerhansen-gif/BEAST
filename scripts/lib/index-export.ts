// Exports the RAW staged content of the Git index: the exact blobs the next commit will
// contain, read with `git cat-file` (no checkout/smudge filters, no eol or ident
// conversion, no textconv). `git checkout-index` would apply filters and could hide content.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

export interface IndexEntry {
  mode: string;
  sha: string;
  stage: number;
  path: string;
}

/** Parses `git ls-files --stage -z` output. */
export function parseIndex(out: string): IndexEntry[] {
  return out
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const m = /^(\d{6}) ([0-9a-f]{40,64}) (\d)\t(.+)$/s.exec(line);
      if (!m) throw new Error(`unexpected index entry: ${JSON.stringify(line)}`);
      return { mode: m[1] as string, sha: m[2] as string, stage: Number(m[3]), path: m[4] as string };
    });
}

/**
 * Maps an index entry to its export path. Each stage has its own root (stage0/ … stage3/),
 * and inside it the Git path is kept verbatim, so two different (path, stage) entries can
 * never map to the same file.
 */
export function exportName(e: IndexEntry): string {
  return `stage${e.stage}/${e.path}`;
}

/** Writes every staged blob under `dest`; returns how many files were written. Any collision aborts. */
export function exportIndex(repo: string, dest: string): number {
  const ls = spawnSync("git", ["ls-files", "--stage", "-z"], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 30 });
  if (ls.status !== 0) throw new Error(`git ls-files failed: ${ls.stderr}`);
  const root = resolve(dest);
  const seen = new Map<string, string>();
  let written = 0;
  for (const e of parseIndex(ls.stdout)) {
    if (e.mode === "160000") continue; // submodule commit, no content here
    const target = resolve(root, exportName(e));
    if (!target.startsWith(root + sep)) throw new Error(`index path escapes export root: ${e.path}`);
    const previous = seen.get(target);
    if (previous) throw new Error(`index export collision: ${e.path} (stage ${e.stage}) and ${previous}`);
    seen.set(target, `${e.path} (stage ${e.stage})`);
    // Raw object content; a symlink's blob (its target text) is written as a regular file.
    const blob = spawnSync("git", ["cat-file", "blob", e.sha], { cwd: repo, maxBuffer: 1 << 30 });
    if (blob.status !== 0) throw new Error(`git cat-file blob ${e.sha} failed: ${blob.stderr.toString()}`);
    mkdirSync(dirname(target), { recursive: true });
    // "wx": never overwrite — an unexpected existing file is a collision, not a merge.
    writeFileSync(target, blob.stdout, { flag: "wx" });
    written++;
  }
  return written;
}
