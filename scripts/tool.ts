// Pinned tool entry point. The only way the gate runs gitleaks and the Impeccable engine.
//   node scripts/tool.ts verify <gitleaks|impeccable>      exit 0 = installed copy matches the pin
//   node scripts/tool.ts install <gitleaks|impeccable>     install (or replace) the pinned copy, then verify
//   node scripts/tool.ts run <gitleaks|impeccable> -- ...  verify, then run exactly that binary
import { spawnSync } from "node:child_process";
import { repoRoot } from "./lib/paths.ts";
import { installTool, sanitizedEnv, TOOLS, type ToolName, verifyTool } from "./lib/pinned-tools.ts";

const root = repoRoot();
const [cmd, name, ...rest] = process.argv.slice(2);

function usage(): never {
  console.error("usage: tool.ts verify|install <gitleaks|impeccable> | tool.ts run <gitleaks|impeccable> -- <args>");
  process.exit(64);
}
if (!name || !TOOLS.includes(name as ToolName)) usage();
const tool = name as ToolName;

function report(v: ReturnType<typeof verifyTool>): void {
  if (v.ok) console.error(`tool: ${tool} verified (${v.version}, sha256 pinned) at tools/bin/${tool}`);
  else for (const e of v.errors) console.error(`tool: ${tool}: ${e}`);
}

switch (cmd) {
  case "verify": {
    const v = verifyTool(root, tool);
    report(v);
    process.exit(v.ok ? 0 : 1);
    break;
  }
  case "install": {
    const before = verifyTool(root, tool, sanitizedEnv(root, tool));
    if (!before.ok) {
      try {
        installTool(root, tool);
      } catch (e) {
        console.error(`tool: ${tool}: install failed: ${(e as Error).message}`);
        process.exit(1);
      }
    }
    const after = verifyTool(root, tool, sanitizedEnv(root, tool));
    report(after);
    process.exit(after.ok ? 0 : 1);
    break;
  }
  case "run": {
    const args = rest[0] === "--" ? rest.slice(1) : rest;
    const v = verifyTool(root, tool);
    if (!v.ok) {
      report(v);
      console.error(
        `tool: refusing to run ${tool}; install the pinned copy with: node scripts/tool.ts install ${tool}`,
      );
      process.exit(1);
    }
    const r = spawnSync(v.path, args, { stdio: "inherit", env: sanitizedEnv(root, tool) });
    process.exit(r.status ?? 1);
    break;
  }
  default:
    usage();
}
