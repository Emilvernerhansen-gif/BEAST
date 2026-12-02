// Renders a product scorecard from gate results + a qualitative assessment file.
//   node scripts/scorecard.ts [scorecards/<product>.json]
// Exit 0 = release eligible, 1 = not eligible (objective failure or missing/invalid assessments).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { repoRoot } from "./lib/paths.ts";
import type { GateRun } from "./lib/results.ts";
import { buildScorecard, type ScorecardInput } from "./lib/scorecard.ts";

const root = repoRoot();
const inputPath = process.argv[2] ?? join(root, "scorecards", "foundation.json");
const input = JSON.parse(readFileSync(inputPath, "utf8")) as ScorecardInput;
const gatePath = join(root, "reports", "gate", "results.json");
const gate = existsSync(gatePath) ? (JSON.parse(readFileSync(gatePath, "utf8")) as GateRun) : null;
const report = buildScorecard(input, gate);
mkdirSync(join(root, "reports"), { recursive: true });
const out = join(root, "reports", `scorecard-${basename(inputPath, ".json")}.md`);
writeFileSync(out, report.markdown);
console.log(report.markdown);
console.log(`scorecard: written to ${out}`);
process.exit(report.releaseEligible ? 0 : 1);
