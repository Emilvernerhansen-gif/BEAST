// Lighthouse CI against the page served by OUR OWN fixture server process (free port,
// instance-verified; see scripts/lib/serve-fixture.ts). Budgets live in lighthouserc.json.
import { spawnSync } from "node:child_process";
import { repoRoot } from "./lib/paths.ts";
import { startFixtureServer } from "./lib/serve-fixture.ts";

const root = repoRoot();
// Audit in the pinned Playwright Chromium, not whatever CHROME_PATH the environment sets.
const { chromium } = await import("@playwright/test");
process.env.CHROME_PATH = chromium.executablePath();
let server: Awaited<ReturnType<typeof startFixtureServer>>;
try {
  server = await startFixtureServer(root, Number(process.env.LIGHTHOUSE_PORT ?? 0));
} catch (e) {
  console.error(`lighthouse: ${(e as Error).message}`);
  process.exit(1);
}
console.log(`lighthouse: auditing ${server.url} (instance ${server.instance})`);
const r = spawnSync(
  "npx",
  ["--no-install", "lhci", "autorun", "--config=lighthouserc.json", `--collect.url=${server.url}`],
  { cwd: root, stdio: "inherit" },
);
let code = r.status ?? 1;
try {
  server.assertAlive();
} catch (e) {
  console.error(`lighthouse: ${(e as Error).message}`);
  code = 1;
}
await server.stop();
process.exit(code);
