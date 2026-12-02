import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildManifest,
  diffManifest,
  formatManifest,
  isClean,
  listFiles,
  parseManifest,
} from "../../scripts/lib/integrity.ts";

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "beast-integrity-"));
  mkdirSync(join(root, "v", "sub"), { recursive: true });
  writeFileSync(join(root, "v", "a.txt"), "alpha");
  writeFileSync(join(root, "v", "sub", "b.txt"), "beta");
  return root;
}

describe("integrity manifest", () => {
  it("lists files recursively as sorted POSIX paths", () => {
    expect(listFiles(fixture(), "v")).toEqual(["v/a.txt", "v/sub/b.txt"]);
  });
  it("round-trips through format and parse", () => {
    const m = buildManifest(fixture(), ["v"]);
    expect(parseManifest(formatManifest(m))).toEqual(m);
    expect(m[0]?.sha256).toBe("8ed3f6ad685b959ead7022518e1af76cd816f8e8ec7ccdda1ed4018e8f2223f8");
  });
  it("detects changed, missing and unexpected files", () => {
    const root = fixture();
    const before = buildManifest(root, ["v"]);
    writeFileSync(join(root, "v", "a.txt"), "tampered");
    writeFileSync(join(root, "v", "new.txt"), "x");
    const after = buildManifest(root, ["v"]).filter((e) => e.path !== "v/sub/b.txt");
    const diff = diffManifest(before, after);
    expect(diff).toEqual({ changed: ["v/a.txt"], missing: ["v/sub/b.txt"], unexpected: ["v/new.txt"] });
    expect(isClean(diff)).toBe(false);
    expect(isClean(diffManifest(before, before))).toBe(true);
  });
  it("rejects malformed manifest lines and ignores comments", () => {
    expect(parseManifest("# comment\n\n")).toEqual([]);
    expect(() => parseManifest("nothex  file")).toThrow(/Malformed/);
  });
});
