import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildManifest, diffManifest, isClean, parseManifest } from "./integrity.ts";
import { verifyTool } from "./pinned-tools.ts";
import { checkAgentDocs, checkSkills } from "./skills.ts";

export type Level = "ok" | "warn" | "fail";
export interface CheckResult {
  id: string;
  level: Level;
  message: string;
  fix?: string;
}

export function parseVersion(v: string): [number, number, number] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new Error(`Cannot compare "${a}" and "${b}"`);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] as number) - (pb[i] as number);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/** Supports the range forms used in package.json engines here: ">=x.y.z <N" and ">=x.y.z". */
export function satisfiesRange(version: string, range: string): boolean {
  for (const part of range.trim().split(/\s+/)) {
    const m = /^(>=|<=|>|<|=)?(\d+(?:\.\d+){0,2})$/.exec(part);
    if (!m) throw new Error(`Unsupported range part "${part}"`);
    const want = (m[2] ?? "").split(".").concat(["0", "0"]).slice(0, 3).join(".");
    const c = compareVersions(version, want);
    const op = m[1] ?? "=";
    const ok = { ">=": c >= 0, "<=": c <= 0, ">": c > 0, "<": c < 0, "=": c === 0 }[op];
    if (!ok) return false;
  }
  return true;
}

export interface PluginHit {
  path: string;
  version: string;
}

/** Finds installed plugin manifests (.claude-plugin/plugin.json or .codex-plugin/plugin.json) with a given name. */
export function findPlugins(roots: readonly string[], name: string, maxDepth = 6): PluginHit[] {
  const hits: PluginHit[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const marker of [".claude-plugin", ".codex-plugin"]) {
      const manifest = join(dir, marker, "plugin.json");
      if (entries.includes(marker) && existsSync(manifest)) {
        try {
          const json = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string; version?: string };
          if (json.name === name) hits.push({ path: dir, version: json.version ?? "unknown" });
        } catch {
          /* unreadable manifest: not a hit */
        }
      }
    }
    for (const e of entries) {
      if (e === "node_modules" || e === ".git") continue;
      const child = join(dir, e);
      try {
        if (statSync(child).isDirectory()) walk(child, depth + 1);
      } catch {
        /* skip */
      }
    }
  };
  for (const r of roots) walk(r, 0);
  // The same plugin can be reachable under several markers; report each directory once.
  return hits.filter((h, i) => hits.findIndex((x) => x.path === h.path) === i);
}

function run(cmd: string, args: string[], cwd: string): { ok: boolean; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: 60_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

interface Lock {
  impeccable: { tag: string; paths: string[]; manifest: string };
  superpowers: { tag: string };
}

/** Required status checks that the default branch must enforce (see .github/rulesets/main.json). */
export function missingRequiredChecks(rules: unknown, required: readonly string[]): string[] {
  if (!Array.isArray(rules)) return [...required];
  const have = new Set<string>();
  for (const r of rules as { type?: string; parameters?: { required_status_checks?: { context?: string }[] } }[]) {
    if (r.type === "required_status_checks")
      for (const c of r.parameters?.required_status_checks ?? []) have.add(String(c.context));
  }
  return required.filter((c) => !have.has(c));
}

async function branchProtection(root: string): Promise<[string, Level, string, string?]> {
  const remote = spawnSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" }).stdout.trim();
  const slug = /github\.com[:/]([^/]+\/[^/.]+)/.exec(remote)?.[1];
  if (!slug) return ["branch-protection", "warn", "No GitHub origin remote; merge controls not checked"];
  const fix = "See docs/github-settings.md";
  const judge = (rules: unknown): [string, Level, string, string?] => {
    const missing = missingRequiredChecks(rules, ["Gate", "Self-test"]);
    return missing.length
      ? ["branch-protection", "warn", `main does not require status checks: ${missing.join(", ")}`, fix]
      : ["branch-protection", "ok", "main requires the Gate and Self-test checks"];
  };
  // Prefer the gh CLI (it uses the environment's proxy and credentials), then plain HTTPS.
  const gh = spawnSync("gh", ["api", `repos/${slug}/rules/branches/main`], { encoding: "utf8", timeout: 20_000 });
  if (gh.status === 0) {
    try {
      return judge(JSON.parse(gh.stdout));
    } catch {
      /* fall through */
    }
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}/rules/branches/main`, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return ["branch-protection", "warn", `Cannot read rules for main (HTTP ${res.status})`, fix];
    return judge(await res.json());
  } catch (e) {
    return ["branch-protection", "warn", `Cannot reach the GitHub API: ${(e as Error).message}`, fix];
  }
}

export interface DoctorOptions {
  root: string;
  offline: boolean;
  pluginRoots?: string[];
}

export async function runDoctor(opts: DoctorOptions): Promise<CheckResult[]> {
  const { root } = opts;
  const results: CheckResult[] = [];
  const add = (id: string, level: Level, message: string, fix?: string): void => {
    results.push(fix ? { id, level, message, fix } : { id, level, message });
  };
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    engines: { node: string };
    devDependencies: Record<string, string>;
  };
  const lock = JSON.parse(readFileSync(join(root, "third_party", "lock.json"), "utf8")) as Lock;

  // Runtime
  const nodeOk = satisfiesRange(process.versions.node, pkg.engines.node);
  add(
    "node",
    nodeOk ? "ok" : "fail",
    `Node ${process.versions.node} (requires ${pkg.engines.node})`,
    nodeOk ? undefined : "Install Node 22 LTS (see .nvmrc)",
  );
  const npm = run("npm", ["--version"], root);
  add("npm", npm.ok ? "ok" : "fail", npm.ok ? `npm ${npm.out}` : "npm not found");

  // Git
  const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], root);
  if (!branch.ok) add("git", "fail", "Not a git repository or git missing");
  else if (["main", "master"].includes(branch.out))
    add("git", "warn", `On ${branch.out}: work must happen on a feature branch`, "git switch -c <branch>");
  else add("git", "ok", `On branch ${branch.out}`);

  // Dependencies match the lockfile
  const missing: string[] = [];
  const drift: string[] = [];
  for (const [name, want] of Object.entries(pkg.devDependencies)) {
    const p = join(root, "node_modules", name, "package.json");
    if (!existsSync(p)) {
      missing.push(name);
      continue;
    }
    const have = (JSON.parse(readFileSync(p, "utf8")) as { version: string }).version;
    if (have !== want) drift.push(`${name} ${have}≠${want}`);
  }
  if (missing.length) add("deps", "fail", `Not installed: ${missing.join(", ")}`, "npm ci");
  else if (drift.length) add("deps", "fail", `Version drift: ${drift.join(", ")}`, "npm ci");
  else add("deps", "ok", `${Object.keys(pkg.devDependencies).length} pinned dev dependencies installed`);

  // Browser for Playwright and Lighthouse: launch it for real.
  if (!missing.includes("@playwright/test")) {
    try {
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      const version = browser.version();
      await browser.close();
      add("browser", "ok", `Chromium ${version} launches (${chromium.executablePath()})`);
    } catch (e) {
      add(
        "browser",
        "fail",
        `Chromium cannot launch: ${(e as Error).message.split("\n")[0]}`,
        "npx playwright install --with-deps chromium",
      );
    }
  }

  // Pinned binaries: inspected only, never downloaded here (so --offline is truly offline).
  for (const [id, name] of [
    ["gitleaks", "gitleaks"],
    ["impeccable-engine", "impeccable"],
  ] as const) {
    const v = verifyTool(root, name);
    add(
      id,
      v.ok ? "ok" : "fail",
      v.ok ? `${v.version} at tools/bin/${name} (sha256 and version match the pin)` : v.errors.join("; "),
      v.ok ? undefined : `node scripts/tool.ts install ${name}`,
    );
  }

  // Vendored Impeccable integrity + engine
  const manifestPath = join(root, lock.impeccable.manifest);
  if (!existsSync(manifestPath))
    add("impeccable", "fail", "Integrity manifest missing", "bash scripts/vendor-impeccable.sh");
  else {
    const diff = diffManifest(
      parseManifest(readFileSync(manifestPath, "utf8")),
      buildManifest(root, lock.impeccable.paths),
    );
    if (!isClean(diff))
      add(
        "impeccable",
        "fail",
        `Vendored files modified (${diff.changed.length} changed, ${diff.missing.length} missing, ${diff.unexpected.length} unexpected)`,
        "bash scripts/vendor-impeccable.sh",
      );
    else add("impeccable", "ok", `Impeccable ${lock.impeccable.tag} vendored, integrity verified`);
  }

  // Superpowers is a harness plugin, not vendored: report what the harness provides.
  const roots = opts.pluginRoots ?? [join(homedir(), ".claude", "plugins"), join(homedir(), ".codex")];
  const sp = findPlugins(roots, "superpowers");
  const want = lock.superpowers.tag.replace(/^v/, "");
  if (sp.length === 0)
    add("superpowers", "warn", "Superpowers plugin not found in this harness", "See docs/third-party.md#superpowers");
  else {
    const versions = [...new Set(sp.map((h) => h.version))];
    const exact = versions.length === 1 && versions[0] === want;
    add(
      "superpowers",
      exact ? "ok" : "warn",
      `Superpowers ${versions.join(", ")} installed (pinned ${want})${sp.length > 1 ? `, ${sp.length} copies` : ""}`,
    );
  }

  // Standards and skills
  const skillErrors = [...checkAgentDocs(root), ...checkSkills(root)];
  add(
    "skills",
    skillErrors.length ? "fail" : "ok",
    skillErrors.length
      ? `${skillErrors.length} problem(s): ${skillErrors.slice(0, 3).join("; ")}`
      : "AGENTS.md, CLAUDE.md and skills valid",
    skillErrors.length ? "npm run skills:check" : undefined,
  );

  // Disk
  try {
    const fs = statfsSync(root);
    const freeGb = (fs.bavail * fs.bsize) / 1e9;
    add("disk", freeGb < 1 ? "warn" : "ok", `${freeGb.toFixed(1)} GB free`);
  } catch {
    add("disk", "warn", "Cannot read free disk space");
  }

  // Merge controls live in GitHub settings, not in the repository (docs/github-settings.md).
  if (opts.offline) add("branch-protection", "warn", "Skipped (--offline)");
  else add(...(await branchProtection(root)));

  // Network (registry needed for npm ci/audit)
  if (opts.offline) add("network", "warn", "Skipped (--offline); npm audit and installs need the registry");
  else {
    try {
      const r = await fetch("https://registry.npmjs.org/-/ping", { signal: AbortSignal.timeout(10_000) });
      add("network", r.ok ? "ok" : "warn", `npm registry reachable (HTTP ${r.status})`);
    } catch (e) {
      add("network", "warn", `npm registry unreachable: ${(e as Error).message}`);
    }
  }
  return results;
}
