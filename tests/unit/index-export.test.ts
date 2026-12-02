import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportIndex, parseIndex } from "../../scripts/lib/index-export.ts";

const git = (dir: string, ...a: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...a], { cwd: dir, encoding: "utf8" });

describe("parseIndex", () => {
  it("parses staged entries and rejects garbage", () => {
    const sha = "a".repeat(40);
    expect(parseIndex(`100644 ${sha} 0\tdir/a b.txt\u0000120000 ${sha} 2\tlink\0`)).toEqual([
      { mode: "100644", sha, stage: 0, path: "dir/a b.txt" },
      { mode: "120000", sha, stage: 2, path: "link" },
    ]);
    expect(() => parseIndex("nonsense\0")).toThrow(/unexpected index entry/);
  });
});

describe("exportIndex", () => {
  it("exports the raw staged blobs, not the filtered or working-tree content", () => {
    const repo = mkdtempSync(join(tmpdir(), "beast-index-"));
    git(repo, "init", "-q");
    git(repo, "config", "filter.hide.clean", "cat");
    git(repo, "config", "filter.hide.smudge", "sed s/MARKER/HIDDEN/");
    writeFileSync(join(repo, ".gitattributes"), "*.cfg filter=hide\n");
    writeFileSync(join(repo, "a.cfg"), "value MARKER\n");
    symlinkSync("a.cfg", join(repo, "link"));
    git(repo, "add", "-A");
    writeFileSync(join(repo, "a.cfg"), "value from-env\n");
    const out = mkdtempSync(join(tmpdir(), "beast-index-out-"));
    expect(exportIndex(repo, out)).toBe(3);
    expect(readFileSync(join(out, "a.cfg"), "utf8")).toBe("value MARKER\n");
    expect(readFileSync(join(out, "link"), "utf8")).toBe("a.cfg");
    // The filter really would have hidden the marker on checkout:
    const co = mkdtempSync(join(tmpdir(), "beast-index-co-"));
    git(repo, "checkout-index", "--all", `--prefix=${co}/`);
    expect(readFileSync(join(co, "a.cfg"), "utf8")).toBe("value HIDDEN\n");
  });

  it("fails outside a git repository", () => {
    expect(() => exportIndex(mkdtempSync(join(tmpdir(), "beast-nogit-")), tmpdir())).toThrow(/git ls-files failed/);
  });
});
