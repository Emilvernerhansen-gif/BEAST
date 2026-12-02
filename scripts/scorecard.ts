// Renders a product scorecard from the validated gate snapshot + a qualitative assessment file.
//   node scripts/scorecard.ts [scorecards/<profile>.json]
// The release policy (required steps and mandatory qualitative criteria) comes from the
// approved profile named by the file (scripts/lib/release-policy.ts), never from the file.
// Exit 0 = release eligible; 1 = not eligible.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { GATE_IDS, loadCurrentEvidence } from "./lib/evidence.ts";
import { repoRoot } from "./lib/paths.ts";
import { policyFor } from "./lib/release-policy.ts";
import { buildScorecard } from "./lib/scorecard.ts";

const root = repoRoot();
const inputPath = process.argv[2] ?? join(root, "scorecards", "foundation.json");
const profile = basename(inputPath, ".json");
let raw: unknown;
try {
  raw = JSON.parse(readFileSync(inputPath, "utf8"));
} catch (e) {
  console.error(`scorecard: cannot read ${inputPath}: ${(e as Error).message}`);
  process.exit(1);
}
const { policy, errors: policyErrors } = policyFor(profile);
const report = buildScorecard(raw, loadCurrentEvidence(root), GATE_IDS, policy, policyErrors);
mkdirSync(join(root, "reports"), { recursive: true });
const out = join(root, "reports", `scorecard-${profile}.md`);
writeFileSync(out, report.markdown);
console.log(report.markdown);
console.log(`scorecard: written to ${out}`);
process.exit(report.releaseEligible ? 0 : 1);
