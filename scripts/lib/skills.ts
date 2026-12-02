import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, resolve } from "node:path";

export const REQUIRED_SKILLS = [
  "beast-product",
  "beast-design",
  "beast-engineering",
  "beast-quality",
  "beast-operations",
  "beast-build",
  "beast-evolve",
  "beast-repair",
  "beast-polish",
  "beast-audit",
  "beast-release",
  "beast-doctor",
] as const;

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Repository paths that docs may reference in backticks and that must exist. */
const REPO_PATH_RE = /`((?:docs|scripts|web|tests|third_party|\.github|\.agents|\.claude)\/[A-Za-z0-9_./-]+)`/g;

export interface Frontmatter {
  [key: string]: string;
}

/** Parses the simple `key: value` YAML frontmatter used by SKILL.md files. */
export function parseFrontmatter(text: string): { data: Frontmatter; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const data: Frontmatter = {};
  for (const line of (m[1] ?? "").split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv?.[1]) continue;
    data[kv[1]] = (kv[2] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { data, body: m[2] ?? "" };
}

export function validateSkillText(dirName: string, text: string): string[] {
  const errors: string[] = [];
  const fm = parseFrontmatter(text);
  if (!fm) return [`${dirName}: SKILL.md has no frontmatter block`];
  const { name, description } = fm.data;
  if (!name) errors.push(`${dirName}: frontmatter is missing "name"`);
  else {
    if (!NAME_RE.test(name) || name.length > 64) errors.push(`${dirName}: invalid name "${name}"`);
    if (name !== dirName) errors.push(`${dirName}: name "${name}" does not match directory`);
  }
  if (!description) errors.push(`${dirName}: frontmatter is missing "description"`);
  else if (description.length > 1024) errors.push(`${dirName}: description exceeds 1024 characters`);
  if (fm.body.trim().length === 0) errors.push(`${dirName}: SKILL.md has no body`);
  return errors;
}

export function referencedRepoPaths(text: string): string[] {
  return [...new Set([...text.matchAll(REPO_PATH_RE)].map((m) => (m[1] ?? "").replace(/[.]+$/, "")))];
}

export function checkRepoReferences(root: string, file: string, text: string): string[] {
  return referencedRepoPaths(text)
    .filter((p) => !existsSync(join(root, p)))
    .map((p) => `${file}: references missing path ${p}`);
}

export function checkSkills(root: string): string[] {
  const errors: string[] = [];
  const canonical = join(root, ".agents", "skills");
  const claude = join(root, ".claude", "skills");
  if (!existsSync(canonical)) return [".agents/skills does not exist"];
  const names = readdirSync(canonical).filter((n) => lstatSync(join(canonical, n)).isDirectory());

  for (const name of names) {
    const file = join(canonical, name, "SKILL.md");
    if (!existsSync(file)) {
      errors.push(`.agents/skills/${name}: SKILL.md missing`);
      continue;
    }
    const text = readFileSync(file, "utf8");
    errors.push(...validateSkillText(name, text));
    if (name.startsWith("beast-")) {
      errors.push(...checkRepoReferences(root, `.agents/skills/${name}/SKILL.md`, text));
      // Claude Code exposure: a symlink to the canonical skill, so there is one source of truth.
      const link = join(claude, name);
      if (!existsSync(link)) errors.push(`.claude/skills/${name}: missing (must link to .agents/skills/${name})`);
      else if (!lstatSync(link).isSymbolicLink()) errors.push(`.claude/skills/${name}: must be a symlink`);
      else if (resolve(claude, readlinkSync(link)) !== join(canonical, name))
        errors.push(`.claude/skills/${name}: symlink does not point to .agents/skills/${name}`);
    }
  }
  for (const req of REQUIRED_SKILLS) {
    if (!names.includes(req)) errors.push(`required skill ${req} is missing`);
  }
  // Every Claude skill must resolve and be valid too (catches dangling links).
  if (existsSync(claude)) {
    for (const name of readdirSync(claude)) {
      const file = join(claude, name, "SKILL.md");
      if (!existsSync(file)) errors.push(`.claude/skills/${name}: SKILL.md missing or link dangling`);
      else errors.push(...validateSkillText(name, readFileSync(file, "utf8")).map((e) => `.claude/skills/${e}`));
    }
  }
  return errors;
}

export function checkAgentDocs(root: string): string[] {
  const errors: string[] = [];
  const agents = join(root, "AGENTS.md");
  const claude = join(root, "CLAUDE.md");
  if (!existsSync(agents)) errors.push("AGENTS.md is missing");
  else errors.push(...checkRepoReferences(root, "AGENTS.md", readFileSync(agents, "utf8")));
  if (!existsSync(claude)) errors.push("CLAUDE.md is missing");
  else {
    const text = readFileSync(claude, "utf8");
    if (!/^@AGENTS\.md\s*$/m.test(text)) errors.push("CLAUDE.md must import AGENTS.md with a line '@AGENTS.md'");
    errors.push(...checkRepoReferences(root, "CLAUDE.md", text));
  }
  return errors;
}
