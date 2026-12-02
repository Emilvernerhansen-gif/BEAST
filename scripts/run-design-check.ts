// Design gate: Impeccable's deterministic anti-pattern detector (no LLM), run through the
// pinned, checksum-verified engine only (scripts/tool.ts), against:
//   1) the source of web/public (parses HTML, pattern rules on CSS/JS)
//   2) the page rendered by OUR OWN fixture server process at desktop and mobile widths.
// DESIGN_PORT selects a port (default 0 = a free port). Any failure is blocking.
import { spawnSync } from "node:child_process";
import { repoRoot } from "./lib/paths.ts";
import { sanitizedEnv, verifyTool } from "./lib/pinned-tools.ts";
import { startFixtureServer } from "./lib/serve-fixture.ts";

const root = repoRoot();

function fail(message: string): never {
  console.error(`design: ${message}`);
  process.exit(1);
}

async function chromePath(): Promise<string> {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const { chromium } = await import("@playwright/test");
  return chromium.executablePath();
}

const engine = verifyTool(root, "impeccable");
if (!engine.ok) fail(`engine not verified: ${engine.errors.join("; ")}`);
const env = { ...sanitizedEnv(root, "impeccable"), CHROME_PATH: await chromePath() };

function detect(args: string[]): void {
  const r = spawnSync(engine.path, ["detect", ...args], { cwd: root, stdio: "inherit", env });
  if (r.status !== 0) fail(`detector exited ${r.status} for ${args.join(" ")}`);
}

console.log(`design: engine ${engine.version} verified`);
console.log("design: source scan of web/public");
detect(["web/public"]);

let server: Awaited<ReturnType<typeof startFixtureServer>>;
try {
  server = await startFixtureServer(root, Number(process.env.DESIGN_PORT ?? 0));
} catch (e) {
  fail((e as Error).message);
}
try {
  for (const viewport of ["1280x800", "390x844"]) {
    console.log(`design: rendered scan at ${viewport} of ${server.url} (instance ${server.instance})`);
    detect(["--viewport", viewport, server.url]);
    server.assertAlive();
  }
} catch (e) {
  await server.stop();
  fail((e as Error).message);
}
await server.stop();
console.log("design: no anti-patterns found");
