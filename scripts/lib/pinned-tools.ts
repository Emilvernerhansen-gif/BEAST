// Pinned external binaries (gitleaks, the Impeccable engine). The gate and doctor only
// ever run the copy in tools/bin, and only after verifying it is a regular file whose
// SHA-256 matches third_party/lock.json and which reports the pinned version. PATH,
// user caches and override variables are never used.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type ToolName = "gitleaks" | "impeccable";
export const TOOLS: readonly ToolName[] = ["gitleaks", "impeccable"];
export type Platform = "linux_x64" | "linux_arm64" | "darwin_x64" | "darwin_arm64";

/** Environment variables that would make the vendored launcher or engine pick another binary or cache. */
export const OVERRIDE_VARS: Readonly<Record<ToolName, readonly string[]>> = {
  gitleaks: [],
  impeccable: ["IMPECCABLE_BIN", "IMPECCABLE_DOWNLOAD_BASE"],
};

interface Lock {
  gitleaks: { version: string; sha256: Record<Platform, string>; binarySha256: Record<Platform, string> };
  impeccable: {
    engine: { version: string; releaseUrl: string; asset: Record<Platform, string>; sha256: Record<Platform, string> };
  };
}

export function readLock(root: string): Lock {
  return JSON.parse(readFileSync(join(root, "third_party", "lock.json"), "utf8")) as Lock;
}

export function platformKey(platform = process.platform, arch = process.arch): Platform | null {
  const os = platform === "linux" ? "linux" : platform === "darwin" ? "darwin" : null;
  const cpu = arch === "x64" ? "x64" : arch === "arm64" ? "arm64" : null;
  return os && cpu ? (`${os}_${cpu}` as Platform) : null;
}

export const toolPath = (root: string, name: ToolName) => join(root, "tools", "bin", name);

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function pinnedVersion(lock: Lock, name: ToolName): string {
  return name === "gitleaks" ? lock.gitleaks.version : lock.impeccable.engine.version;
}

export function expectedBinarySha(lock: Lock, name: ToolName, plat: Platform): string | undefined {
  return name === "gitleaks" ? lock.gitleaks.binarySha256[plat] : lock.impeccable.engine.sha256[plat];
}

/** What a binary must print for its version probe. */
export function versionProbe(name: ToolName, version: string): { args: string[]; expect: string } {
  return name === "gitleaks"
    ? { args: ["version"], expect: version }
    : { args: ["engine-probe"], expect: `impeccable-engine ${version}` };
}

/** The pinned engine digest must agree with the vendored engine-checksums.txt the skill itself trusts. */
export function crossCheckImpeccable(root: string, lock: Lock): string[] {
  const file = join(root, ".claude", "skills", "impeccable", "scripts", "engine-checksums.txt");
  if (!existsSync(file)) return ["vendored engine-checksums.txt is missing"];
  const { version, asset, sha256 } = lock.impeccable.engine;
  const errors: string[] = [];
  const lines = readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim().split(/\s+/));
  for (const plat of Object.keys(asset) as Platform[]) {
    const hit = lines.find((l) => l[0] === version && l[1] === asset[plat]);
    if (!hit || hit[2] !== sha256[plat]) errors.push(`engine ${plat}: lock and vendored engine-checksums.txt disagree`);
  }
  return errors;
}

export function sanitizedEnv(root: string, name: ToolName, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const v of OVERRIDE_VARS[name]) delete env[v];
  if (name === "impeccable") {
    env.IMPECCABLE_SKILL_DIR = join(root, ".claude", "skills", "impeccable");
    env.IMPECCABLE_SELF = join(root, ".claude", "skills", "impeccable", "scripts", "impeccable");
    // An isolated home: the engine never reads or writes the user's ~/.impeccable.
    env.IMPECCABLE_HOME = join(root, "tools", "impeccable-home");
    env.IMPECCABLE_NO_TELEMETRY = "1";
    env.DO_NOT_TRACK = "1";
  }
  return env;
}

export interface Verification {
  ok: boolean;
  path: string;
  errors: string[];
  version?: string;
}

const SHA256_RE = /^[0-9a-f]{64}$/;

/** A pinned digest must exist and be a well-formed SHA-256; anything else is refused. */
export function pinnedDigestErrors(name: ToolName, plat: Platform, expected: string | undefined): string[] {
  if (expected === undefined || expected === "") return [`no pinned checksum for ${name} on ${plat}`];
  if (!SHA256_RE.test(expected))
    return [`pinned checksum for ${name} on ${plat} is not a SHA-256: ${JSON.stringify(expected)}`];
  return [];
}

/**
 * Verifies tools/bin/<name>. All static checks (overrides, lock consistency, a valid pinned
 * checksum, a regular file whose SHA-256 matches) must pass BEFORE the binary is executed
 * at all; only then is the version probe run.
 */
export function verifyTool(root: string, name: ToolName, env: NodeJS.ProcessEnv = process.env): Verification {
  const path = toolPath(root, name);
  const errors: string[] = [];
  const lock = readLock(root);
  const plat = platformKey();
  for (const v of OVERRIDE_VARS[name]) {
    if (env[v]) errors.push(`${v} is set (developer override): not allowed for gate evidence; unset it`);
  }
  if (name === "impeccable") errors.push(...crossCheckImpeccable(root, lock));
  if (!plat)
    return { ok: false, path, errors: [...errors, `unsupported platform ${process.platform}-${process.arch}`] };
  const expected = expectedBinarySha(lock, name, plat);
  errors.push(...pinnedDigestErrors(name, plat, expected));
  if (!existsSync(path)) errors.push(`${name} is not installed at tools/bin/${name}`);
  else if (!lstatSync(path).isFile()) errors.push(`tools/bin/${name} is not a regular file`);
  else if (expected && SHA256_RE.test(expected)) {
    const actual = sha256File(path);
    if (actual !== expected) errors.push(`tools/bin/${name} sha256 ${actual} does not match pinned ${expected}`);
  }
  // Never execute anything that has not passed every check above.
  if (errors.length) return { ok: false, path, errors };
  const probe = versionProbe(name, pinnedVersion(lock, name));
  const r = spawnSync(path, probe.args, { encoding: "utf8", env: sanitizedEnv(root, name, env), timeout: 30_000 });
  const out = `${r.stdout ?? ""}`.trim();
  if (r.status !== 0 || out !== probe.expect)
    errors.push(`${name} reports ${JSON.stringify(out)}, expected ${JSON.stringify(probe.expect)}`);
  return { ok: errors.length === 0, path, errors, version: out };
}

function download(url: string, dest: string): void {
  const r = spawnSync("curl", ["-fsSL", "--retry", "3", "-o", dest, url], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`download failed: ${url}: ${r.stderr.trim()}`);
}

/** Downloads, verifies and atomically installs the pinned binary. Never runs it before verification. */
export function installTool(root: string, name: ToolName): void {
  const lock = readLock(root);
  const plat = platformKey();
  if (!plat) throw new Error(`unsupported platform ${process.platform}-${process.arch}`);
  const expected = expectedBinarySha(lock, name, plat);
  const digestErrors = [
    ...pinnedDigestErrors(name, plat, expected),
    ...(name === "gitleaks" ? pinnedDigestErrors(name, plat, lock.gitleaks.sha256[plat]) : []),
  ];
  if (digestErrors.length) throw new Error(digestErrors.join("; "));
  const work = mkdtempSync(join(tmpdir(), `beast-${name}-`));
  try {
    const bin = join(work, name);
    if (name === "gitleaks") {
      const v = lock.gitleaks.version;
      const archive = join(work, "gitleaks.tar.gz");
      download(`https://github.com/gitleaks/gitleaks/releases/download/v${v}/gitleaks_${v}_${plat}.tar.gz`, archive);
      const a = sha256File(archive);
      if (a !== lock.gitleaks.sha256[plat])
        throw new Error(`gitleaks archive sha256 ${a} does not match pinned ${lock.gitleaks.sha256[plat]}`);
      const t = spawnSync("tar", ["-xzf", archive, "-C", work, "gitleaks"], { encoding: "utf8" });
      if (t.status !== 0) throw new Error(`cannot extract gitleaks: ${t.stderr}`);
    } else {
      const errors = crossCheckImpeccable(root, lock);
      if (errors.length) throw new Error(errors.join("; "));
      download(`${lock.impeccable.engine.releaseUrl}${lock.impeccable.engine.asset[plat]}`, bin);
    }
    const actual = sha256File(bin);
    if (actual !== expected) throw new Error(`${name} binary sha256 ${actual} does not match pinned ${expected}`);
    chmodSync(bin, 0o755);
    mkdirSync(join(root, "tools", "bin"), { recursive: true });
    renameSync(bin, toolPath(root, name));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
