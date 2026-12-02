import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compareVersions, findPlugins, parseVersion, runDoctor, satisfiesRange } from "../../scripts/lib/doctor.ts";
import { repoRoot } from "../../scripts/lib/paths.ts";

describe("version helpers", () => {
  it("parses and compares semantic versions", () => {
    expect(parseVersion("v22.18.0")).toEqual([22, 18, 0]);
    expect(parseVersion("nope")).toBeNull();
    expect(compareVersions("22.18.0", "22.9.9")).toBe(1);
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
    expect(compareVersions("1.2.3", "1.10.0")).toBe(-1);
    expect(() => compareVersions("x", "1.0.0")).toThrow();
  });
  it("evaluates engine ranges", () => {
    expect(satisfiesRange("22.23.5", ">=22.18.0 <23")).toBe(true);
    expect(satisfiesRange("22.17.0", ">=22.18.0 <23")).toBe(false);
    expect(satisfiesRange("23.0.0", ">=22.18.0 <23")).toBe(false);
    expect(satisfiesRange("11.0.0", ">=10")).toBe(true);
    expect(satisfiesRange("1.0.0", "1.0.0")).toBe(true);
    expect(satisfiesRange("1.0.1", "<=1.0.0")).toBe(false);
    expect(satisfiesRange("1.0.1", ">1.0.0")).toBe(true);
    expect(() => satisfiesRange("1.0.0", "^1.0.0")).toThrow(/Unsupported/);
  });
});

describe("findPlugins", () => {
  it("finds Claude and Codex plugin manifests by name, once per directory", () => {
    const root = mkdtempSync(join(tmpdir(), "beast-plugins-"));
    const sp = join(root, "cache", "superpowers");
    for (const marker of [".claude-plugin", ".codex-plugin"]) {
      mkdirSync(join(sp, marker), { recursive: true });
      writeFileSync(join(sp, marker, "plugin.json"), JSON.stringify({ name: "superpowers", version: "7.0.2" }));
    }
    const other = join(root, "other", ".claude-plugin");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "plugin.json"), JSON.stringify({ name: "other" }));
    const broken = join(root, "broken", ".claude-plugin");
    mkdirSync(broken, { recursive: true });
    writeFileSync(join(broken, "plugin.json"), "{not json");
    expect(findPlugins([root, join(root, "missing")], "superpowers")).toEqual([{ path: sp, version: "7.0.2" }]);
  });
});

describe("runDoctor", () => {
  it("diagnoses this repository with real checks and reports each with a level", async () => {
    const results = await runDoctor({ root: repoRoot(), offline: true, pluginRoots: [] });
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    for (const id of [
      "node",
      "npm",
      "git",
      "deps",
      "gitleaks",
      "impeccable",
      "superpowers",
      "skills",
      "disk",
      "network",
    ]) {
      expect(byId[id], id).toBeDefined();
    }
    expect(byId.node?.level).toBe("ok");
    expect(byId.deps?.level).toBe("ok");
    expect(byId.skills?.level).toBe("ok");
    expect(byId.impeccable?.level).toBe("ok");
    // No plugin roots given: Superpowers must be reported as missing, not assumed.
    expect(byId.superpowers?.level).toBe("warn");
    expect(byId.network?.level).toBe("warn");
  }, 60_000);
});

describe("missingRequiredChecks", () => {
  it("lists required checks that the branch rules do not enforce", async () => {
    const { missingRequiredChecks } = await import("../../scripts/lib/doctor.ts");
    expect(missingRequiredChecks([], ["Gate", "Self-test"])).toEqual(["Gate", "Self-test"]);
    expect(missingRequiredChecks(null, ["Gate"])).toEqual(["Gate"]);
    const rules = [
      { type: "deletion" },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "Gate" }] } },
    ];
    expect(missingRequiredChecks(rules, ["Gate", "Self-test"])).toEqual(["Self-test"]);
  });
});
