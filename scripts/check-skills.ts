// Deterministic structure check for AGENTS.md, CLAUDE.md and all skills.

import { repoRoot } from "./lib/paths.ts";
import { checkAgentDocs, checkSkills } from "./lib/skills.ts";

const root = repoRoot();
const errors = [...checkAgentDocs(root), ...checkSkills(root)];
if (errors.length > 0) {
  console.error(`skills: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("skills: AGENTS.md, CLAUDE.md and all skills are structurally valid");
