// BEAST PR-STATUS v1: is one pull request in this repository ready for the product
// owner's merge decision? Read-only (GET via gh api), 10-second total deadline.
//
//   npm run pr-status -- https://github.com/Emilvernerhansen-gif/BEAST/pull/<number>
//
// Exit: 0 KLAR · 1 BLOKERET · 2 KAN IKKE AFGØRES · 64 usage error. Rules: docs/pr-status.md
import { EXIT_CODE, evaluatePr, parsePrUrl, render } from "./lib/pr-status/evaluate.ts";
import { createClient, ghExec } from "./lib/pr-status/github.ts";

const DEADLINE_MS = 10_000;
const started = Date.now();
const args = process.argv.slice(2);
const n = args.length === 1 ? parsePrUrl(args[0] as string) : null;
if (n === null) {
  console.error("Brug: npm run pr-status -- https://github.com/Emilvernerhansen-gif/BEAST/pull/<nummer>");
  console.error("BEAST PR-STATUS v1 vurderer én PR i Emilvernerhansen-gif/BEAST.");
  process.exit(64);
}
const client = createClient({ exec: (a, t) => ghExec(a, t), deadline: started + DEADLINE_MS });
const result = evaluatePr(client, n);
process.stdout.write(render(result));
process.stdout.write(`(Svartid: ${((Date.now() - started) / 1000).toFixed(1)} s)\n`);
process.exit(EXIT_CODE[result.verdict]);
