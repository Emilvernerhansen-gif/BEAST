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
    protects: "Structure of skills, AGENTS.md and CLAUDE.md (structure validation only; harness loading is not tested)",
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
    id: "regression",
    title: "Black-box regression tests of the gate, evidence and tooling (real CLIs)",
    command: ["npx", "--no-install", "vitest", "run", "--config", "tests/regression/vitest.config.ts"],
    protects: "Reproduced review findings stay fixed: evidence identity, exit contract, scans, pinned binaries",
  },
  {
    id: "secrets",
    title: "Gitleaks secret scan (history + index + working tree)",
    command: ["bash", "scripts/run-gitleaks.sh"],
    protects: "No credentials in history, the Git index or the working tree (ASVS 13.3.1)",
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
    command: ["node", "scripts/run-lighthouse.ts"],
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
