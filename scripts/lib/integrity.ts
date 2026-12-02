import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface ManifestEntry {
  path: string;
  sha256: string;
}

export function sha256File(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Lists files under `dir` (recursively), sorted, as POSIX paths relative to `root`. */
export function listFiles(root: string, dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const child = join(abs, name);
      const st = statSync(child);
      if (st.isDirectory()) walk(child);
      else if (st.isFile()) out.push(relative(root, child).split(sep).join("/"));
    }
  };
  walk(join(root, dir));
  return out.sort();
}

export function buildManifest(root: string, dirs: readonly string[]): ManifestEntry[] {
  return dirs
    .flatMap((d) => listFiles(root, d))
    .sort()
    .map((path) => ({ path, sha256: sha256File(join(root, path)) }));
}

export function formatManifest(entries: readonly ManifestEntry[]): string {
  return `${entries.map((e) => `${e.sha256}  ${e.path}`).join("\n")}\n`;
}

export function parseManifest(text: string): ManifestEntry[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"))
    .map((l) => {
      const m = /^([0-9a-f]{64})\s{2}(.+)$/.exec(l);
      if (!m?.[1] || !m[2]) throw new Error(`Malformed manifest line: ${l}`);
      return { sha256: m[1], path: m[2] };
    });
}

export interface ManifestDiff {
  missing: string[];
  changed: string[];
  unexpected: string[];
}

export function diffManifest(expected: readonly ManifestEntry[], actual: readonly ManifestEntry[]): ManifestDiff {
  const exp = new Map(expected.map((e) => [e.path, e.sha256]));
  const act = new Map(actual.map((e) => [e.path, e.sha256]));
  const missing = [...exp.keys()].filter((p) => !act.has(p));
  const unexpected = [...act.keys()].filter((p) => !exp.has(p));
  const changed = [...exp.entries()].filter(([p, h]) => act.has(p) && act.get(p) !== h).map(([p]) => p);
  return { missing, changed, unexpected };
}

export function isClean(diff: ManifestDiff): boolean {
  return diff.missing.length === 0 && diff.changed.length === 0 && diff.unexpected.length === 0;
}
