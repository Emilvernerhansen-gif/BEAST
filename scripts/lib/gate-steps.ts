/** A deterministic quality-gate step: one command, judged only by its exit code. */
export interface GateStep {
  id: string;
  title: string;
  /** Executable and arguments; run without a shell. */
  command: readonly string[];
  /** What a failure of this step means, for the report. */
  protects: string;
}

export const GATE_STEPS: readonly GateStep[] = [
  {
    id: "skills",
    title: "Skill and agent-standard structure",
    command: ["node", "scripts/check-skills.ts"],
    protects: "Skills load in Claude Code and Codex; AGENTS.md/CLAUDE.md contract intact",
  },
  {
    id: "third-party",
    title: "Vendored third-party integrity",
    command: ["node", "scripts/third-party-manifest.ts"],
    protects: "Vendored Impeccable files match the pinned, reviewed commit",
  },
  {
    id: "lint",
    title: "Biome lint + format",
    command: ["npx", "--no-install", "biome", "ci", "--colors=off", "--error-on-warnings", "."],
    protects: "Code style and lint rules",
  },
  {
    id: "typecheck",
    title: "TypeScript strict typecheck",
    command: ["npx", "--no-install", "tsc", "--noEmit", "-p", "tsconfig.json"],
    protects: "Type safety of scripts, tests and fixture",
  },
  {
    id: "unit",
    title: "Vitest unit tests with coverage thresholds",
    command: ["npx", "--no-install", "vitest", "run", "--coverage"],
    protects: "Behaviour of gate, doctor, scorecard and integrity logic",
  },
  {
    id: "secrets",
    title: "Gitleaks secret scan (history + working tree)",
    command: ["bash", "scripts/run-gitleaks.sh"],
    protects: "No committed or staged credentials (ASVS 13.3.1)",
  },
  {
    id: "audit",
    title: "npm audit (high and critical)",
    command: ["npm", "audit", "--audit-level=high"],
    protects: "No known high/critical vulnerable dependencies (ASVS 15.2.1)",
  },
  {
    id: "design",
    title: "Impeccable anti-pattern detector",
    command: ["bash", "scripts/run-design-check.sh"],
    protects: "Deterministic design anti-pattern rules on source and rendered page (desktop + mobile)",
  },
  {
    id: "e2e",
    title: "Playwright end-to-end + axe-core accessibility + security headers",
    command: ["npx", "--no-install", "playwright", "test"],
    protects: "User-visible behaviour, WCAG 2.2 AA axe rules, ASVS V3.4 headers",
  },
  {
    id: "lighthouse",
    title: "Lighthouse CI budgets",
    command: ["npx", "--no-install", "lhci", "autorun", "--config=lighthouserc.json"],
    protects: "Performance, accessibility, best-practice and SEO score floors",
  },
];

export function selectSteps(all: readonly GateStep[], only: readonly string[], skip: readonly string[]): GateStep[] {
  const known = new Set(all.map((s) => s.id));
  for (const id of [...only, ...skip]) {
    if (!known.has(id)) throw new Error(`Unknown gate step "${id}". Known: ${[...known].join(", ")}`);
  }
  return all.filter((s) => (only.length === 0 || only.includes(s.id)) && !skip.includes(s.id));
}
