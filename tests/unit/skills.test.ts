import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../scripts/lib/paths.ts";
import {
  checkAgentDocs,
  checkSkills,
  parseFrontmatter,
  REQUIRED_SKILLS,
  referencedRepoPaths,
  validateSkillText,
} from "../../scripts/lib/skills.ts";

const skill = (name: string, description = "Use when testing.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nBody.\n`;

describe("parseFrontmatter", () => {
  it("parses key/value pairs and strips quotes", () => {
    const fm = parseFrontmatter(`---\nname: x\ndescription: "Use it: now"\n---\nbody`);
    expect(fm?.data).toEqual({ name: "x", description: "Use it: now" });
    expect(fm?.body).toBe("body");
  });
  it("returns null without a frontmatter block", () => {
    expect(parseFrontmatter("# no frontmatter")).toBeNull();
  });
});

describe("validateSkillText", () => {
  it("accepts a valid skill", () => {
    expect(validateSkillText("beast-x", skill("beast-x"))).toEqual([]);
  });
  it("reports name mismatch, bad names, missing fields and empty bodies", () => {
    expect(validateSkillText("a", skill("b"))).toContain('a: name "b" does not match directory');
    expect(validateSkillText("Bad_Name", skill("Bad_Name"))[0]).toMatch(/invalid name/);
    expect(validateSkillText("a", "---\nname: a\n---\nbody")).toContain('a: frontmatter is missing "description"');
    expect(validateSkillText("a", "---\ndescription: d\n---\nbody")).toContain('a: frontmatter is missing "name"');
    expect(validateSkillText("a", "---\nname: a\ndescription: d\n---\n   ")).toContain("a: SKILL.md has no body");
    expect(validateSkillText("a", skill("a", "x".repeat(1025)))).toContain("a: description exceeds 1024 characters");
    expect(validateSkillText("a", "plain")).toEqual(["a: SKILL.md has no frontmatter block"]);
  });
});

describe("referencedRepoPaths", () => {
  it("extracts backticked repository paths and drops trailing dots", () => {
    expect(referencedRepoPaths("See `docs/a.md`. and `scripts/x.ts` but not `npm run gate`")).toEqual([
      "docs/a.md",
      "scripts/x.ts",
    ]);
  });
});

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "beast-skills-"));
  mkdirSync(join(root, ".claude", "skills"), { recursive: true });
  for (const name of REQUIRED_SKILLS) {
    mkdirSync(join(root, ".agents", "skills", name), { recursive: true });
    writeFileSync(join(root, ".agents", "skills", name, "SKILL.md"), skill(name));
    symlinkSync(join("..", "..", ".agents", "skills", name), join(root, ".claude", "skills", name));
  }
  writeFileSync(join(root, "AGENTS.md"), "# Standard\n");
  writeFileSync(join(root, "CLAUDE.md"), "@AGENTS.md\n");
  return root;
}

describe("checkSkills", () => {
  it("passes a well-formed repository", () => {
    const root = repo();
    expect(checkSkills(root)).toEqual([]);
    expect(checkAgentDocs(root)).toEqual([]);
  });
  it("fails on a missing required skill and a missing Claude link", () => {
    const root = repo();
    mkdirSync(join(root, ".agents", "skills", "beast-extra"));
    writeFileSync(join(root, ".agents", "skills", "beast-extra", "SKILL.md"), skill("beast-extra"));
    const errors = checkSkills(root);
    expect(errors).toContain(".claude/skills/beast-extra: missing (must link to .agents/skills/beast-extra)");
  });
  it("fails on a broken reference, a copied (non-link) skill and a dangling link", () => {
    const root = repo();
    writeFileSync(
      join(root, ".agents", "skills", "beast-build", "SKILL.md"),
      `${skill("beast-build")}\nSee \`docs/nope.md\`.\n`,
    );
    mkdirSync(join(root, ".agents", "skills", "beast-copy"));
    writeFileSync(join(root, ".agents", "skills", "beast-copy", "SKILL.md"), skill("beast-copy"));
    mkdirSync(join(root, ".claude", "skills", "beast-copy"));
    writeFileSync(join(root, ".claude", "skills", "beast-copy", "SKILL.md"), skill("beast-copy"));
    symlinkSync(join("..", "..", "nowhere"), join(root, ".claude", "skills", "ghost"));
    const errors = checkSkills(root);
    expect(errors).toContain(".agents/skills/beast-build/SKILL.md: references missing path docs/nope.md");
    expect(errors).toContain(".claude/skills/beast-copy: must be a symlink");
    expect(errors).toContain(".claude/skills/ghost: SKILL.md missing or link dangling");
  });
  it("fails when the skills directory or a SKILL.md is missing", () => {
    expect(checkSkills(mkdtempSync(join(tmpdir(), "beast-empty-")))).toEqual([".agents/skills does not exist"]);
    const root = repo();
    mkdirSync(join(root, ".agents", "skills", "beast-empty"));
    expect(checkSkills(root)).toContain(".agents/skills/beast-empty: SKILL.md missing");
  });
  it("fails when a link points to a different skill", () => {
    const root = repo();
    rmSync(join(root, ".claude", "skills", "beast-audit"));
    symlinkSync(join("..", "..", ".agents", "skills", "beast-build"), join(root, ".claude", "skills", "beast-audit"));
    expect(checkSkills(root)).toContain(
      ".claude/skills/beast-audit: symlink does not point to .agents/skills/beast-audit",
    );
  });
});

describe("checkAgentDocs", () => {
  it("requires CLAUDE.md to import AGENTS.md and both files to exist", () => {
    const root = repo();
    writeFileSync(join(root, "CLAUDE.md"), "Read AGENTS.md\n");
    expect(checkAgentDocs(root)).toEqual(["CLAUDE.md must import AGENTS.md with a line '@AGENTS.md'"]);
    expect(checkAgentDocs(mkdtempSync(join(tmpdir(), "beast-nodocs-")))).toEqual([
      "AGENTS.md is missing",
      "CLAUDE.md is missing",
    ]);
  });
  it("passes on this repository", () => {
    expect(checkAgentDocs(repoRoot())).toEqual([]);
  });
});
