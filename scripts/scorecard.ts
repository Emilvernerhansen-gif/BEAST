// Renders a product scorecard from the validated gate snapshot + a qualitative assessment file.
//   node scripts/scorecard.ts [scorecards/<product>.json]
// Exit 0 = release eligible; 1 = not eligible (invalid scorecard, stale/invalid/missing gate
// evidence, objective failure, or missing/invalid/below-floor assessments).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { GATE_IDS, loadCurrentEvidence } from "./lib/evidence.ts";
import { repoRoot } from "./lib/paths.ts";
import { buildScorecard, type ReleasePolicy } from "./lib/scorecard.ts";

/** Release policy: the full gate, independent of what a scorecard file lists. */
const RELEASE_POLICY: ReleasePolicy = { requiredSteps: GATE_IDS };

const root = repoRoot();
const inputPath = process.argv[2] ?? join(root, "scorecards", "foundation.json");
let raw: unknown;
try {
  raw = JSON.parse(readFileSync(inputPath, "utf8"));
} catch (e) {
  console.error(`scorecard: cannot read ${inputPath}: ${(e as Error).message}`);
  process.exit(1);
}
const report = buildScorecard(raw, loadCurrentEvidence(root), GATE_IDS, RELEASE_POLICY);
mkdirSync(join(root, "reports"), { recursive: true });
const out = join(root, "reports", `scorecard-${basename(inputPath, ".json")}.md`);
writeFileSync(out, report.markdown);
console.log(report.markdown);
console.log(`scorecard: written to ${out}`);
process.exit(report.releaseEligible ? 0 : 1);
