import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../scripts/lib/paths.ts";
import {
  crossCheckImpeccable,
  platformKey,
  readLock,
  sanitizedEnv,
  sha256File,
  verifyTool,
  versionProbe,
} from "../../scripts/lib/pinned-tools.ts";
import { startFixtureServer } from "../../scripts/lib/serve-fixture.ts";

const real = repoRoot();

/** A minimal root with this repo's lock and vendored checksums, and a given tools/bin/gitleaks. */
type LockJson = { gitleaks: { binarySha256: Record<string, string> } };

function root(binary: string | null, lockEdit?: (lock: LockJson) => void): string {
  const dir = mkdtempSync(join(tmpdir(), "beast-tools-"));
  mkdirSync(join(dir, "third_party"));
  const lock = JSON.parse(readFileSync(join(real, "third_party", "lock.json"), "utf8")) as LockJson;
  lockEdit?.(lock);
  writeFileSync(join(dir, "third_party", "lock.json"), JSON.stringify(lock));
  const sums = join(dir, ".claude", "skills", "impeccable", "scripts");
  mkdirSync(sums, { recursive: true });
  copyFileSync(
    join(real, ".claude/skills/impeccable/scripts/engine-checksums.txt"),
    join(sums, "engine-checksums.txt"),
  );
  mkdirSync(join(dir, "tools", "bin"), { recursive: true });
  if (binary) {
    writeFileSync(join(dir, "tools", "bin", "gitleaks"), binary);
    chmodSync(join(dir, "tools", "bin", "gitleaks"), 0o755);
  }
  return dir;
}

describe("pinned tools", () => {
  it("maps platforms and version probes", () => {
    expect(platformKey("linux", "x64")).toBe("linux_x64");
    expect(platformKey("darwin", "arm64")).toBe("darwin_arm64");
    expect(platformKey("win32", "x64")).toBeNull();
    expect(platformKey("linux", "ia32")).toBeNull();
    expect(versionProbe("gitleaks", "1.2.3")).toEqual({ args: ["version"], expect: "1.2.3" });
    expect(versionProbe("impeccable", "0.1.24").expect).toBe("impeccable-engine 0.1.24");
  });

  it("accepts the real installed gitleaks and engine", () => {
    expect(verifyTool(real, "gitleaks").errors).toEqual([]);
    expect(verifyTool(real, "impeccable", { ...process.env, IMPECCABLE_BIN: "" }).errors).toEqual([]);
  });

  it("rejects a binary that prints the right version but has the wrong checksum", () => {
    const dir = root("#!/bin/sh\necho 8.30.1\n");
    const v = verifyTool(dir, "gitleaks");
    expect(v.ok).toBe(false);
    expect(v.errors[0]).toMatch(/sha256 .* does not match pinned/);
  });

  it("rejects a matching checksum whose binary reports another version", () => {
    const script = "#!/bin/sh\necho 9.9.9\n";
    const dir = root(script, (lock) => {
      const plat = platformKey() as string;
      const tmp = join(mkdtempSync(join(tmpdir(), "beast-sha-")), "x");
      writeFileSync(tmp, script);
      lock.gitleaks.binarySha256[plat] = sha256File(tmp);
    });
    expect(verifyTool(dir, "gitleaks").errors).toEqual(['gitleaks reports "9.9.9", expected "8.30.1"']);
  });

  it("rejects missing binaries, symlinks, overrides and lock/vendor disagreement", () => {
    expect(verifyTool(root(null), "gitleaks").errors[0]).toMatch(/not installed/);
    const linked = root(null);
    symlinkSync(join(real, "tools", "bin", "gitleaks"), join(linked, "tools", "bin", "gitleaks"));
    expect(verifyTool(linked, "gitleaks").errors[0]).toMatch(/not a regular file/);
    expect(verifyTool(real, "impeccable", { IMPECCABLE_BIN: "/bin/true" }).errors[0]).toMatch(/IMPECCABLE_BIN is set/);
    const lock = readLock(real);
    lock.impeccable.engine.sha256.linux_x64 = "0".repeat(64);
    expect(crossCheckImpeccable(real, lock)).toContain(
      "engine linux_x64: lock and vendored engine-checksums.txt disagree",
    );
    expect(crossCheckImpeccable(root(null).replace(/$/, "-missing"), lock)).toEqual([
      "vendored engine-checksums.txt is missing",
    ]);
    const noSum = root(null, (l) => {
      delete l.gitleaks.binarySha256[platformKey() as string];
    });
    expect(verifyTool(noSum, "gitleaks").errors[0]).toMatch(/no pinned checksum/);
  });

  it("sanitizes the engine environment", () => {
    const env = sanitizedEnv(real, "impeccable", {
      IMPECCABLE_BIN: "/x",
      IMPECCABLE_DOWNLOAD_BASE: "http://evil",
      PATH: "/p",
    });
    expect(env.IMPECCABLE_BIN).toBeUndefined();
    expect(env.IMPECCABLE_DOWNLOAD_BASE).toBeUndefined();
    expect(env.IMPECCABLE_HOME).toBe(join(real, "tools", "impeccable-home"));
    expect(env.IMPECCABLE_NO_TELEMETRY).toBe("1");
    expect(env.PATH).toBe("/p");
    expect(sanitizedEnv(real, "gitleaks", { A: "1" })).toEqual({ A: "1" });
  });
});

describe("fixture server", () => {
  it("serves from its own process and proves it with the instance header", async () => {
    const s = await startFixtureServer(real);
    const res = await fetch(s.url);
    expect(res.headers.get("x-beast-instance")).toBe(s.instance);
    s.assertAlive();
    await s.stop();
    expect(() => s.assertAlive()).toThrow(/exited/);
  });

  it("rejects when the port is taken by another process", async () => {
    const other = createServer();
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const port = (other.address() as { port: number }).port;
    await expect(startFixtureServer(real, port)).rejects.toThrow(/EADDRINUSE/);
    other.close();
  });

  it("rejects when the server is not ready in time", async () => {
    await expect(startFixtureServer(real, 0, 1)).rejects.toThrow(/not ready within 1 ms/);
  });
});

describe("pinned digests are validated before any execution", () => {
  it("rejects missing, empty and malformed digests without running the binary", async () => {
    const { pinnedDigestErrors } = await import("../../scripts/lib/pinned-tools.ts");
    expect(pinnedDigestErrors("gitleaks", "linux_x64", undefined)).toEqual([
      "no pinned checksum for gitleaks on linux_x64",
    ]);
    expect(pinnedDigestErrors("gitleaks", "linux_x64", "")).toEqual(["no pinned checksum for gitleaks on linux_x64"]);
    expect(pinnedDigestErrors("gitleaks", "linux_x64", "ABC")[0]).toMatch(/is not a SHA-256/);
    expect(pinnedDigestErrors("gitleaks", "linux_x64", "a".repeat(64))).toEqual([]);
    for (const bad of ["", "zz"]) {
      const marker = join(mkdtempSync(join(tmpdir(), "beast-marker-")), "ran");
      const dir = root(`#!/bin/sh\necho ran > "${marker}"\necho 8.30.1\n`, (l) => {
        l.gitleaks.binarySha256[platformKey() as string] = bad;
      });
      expect(verifyTool(dir, "gitleaks").ok).toBe(false);
      expect(existsSync(marker)).toBe(false);
    }
  });
});
