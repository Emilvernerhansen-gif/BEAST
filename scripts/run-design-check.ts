// Design gate: Impeccable's deterministic anti-pattern detector (no LLM), run through the
// pinned, checksum-verified engine only (scripts/lib/pinned-tools.ts), against:
//   1) the source of web/public (parses HTML, pattern rules on CSS/JS)
//   2) the page rendered by OUR OWN fixture server process at desktop and mobile widths,
//      in the pinned Playwright Chromium (IMPECCABLE_BROWSER, the engine's highest-priority
//      setting; PUPPETEER_EXECUTABLE_PATH and CHROME_PATH from the environment are ignored).
// DESIGN_PORT selects a port (default 0 = a free port). Any failure is blocking, and the
// fixture server is stopped on every path out of this script (success, failure, signal).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { repoRoot } from "./lib/paths.ts";
import { sanitizedEnv, verifyTool } from "./lib/pinned-tools.ts";
import { type FixtureServer, startFixtureServer } from "./lib/serve-fixture.ts";

const root = repoRoot();

class DesignFailure extends Error {}

async function pinnedBrowser(): Promise<string> {
  const { chromium } = await import("@playwright/test");
  const path = chromium.executablePath();
  if (!existsSync(path)) throw new DesignFailure(`pinned Playwright Chromium not installed at ${path}`);
  return path;
}

async function main(): Promise<void> {
  const engine = verifyTool(root, "impeccable");
  if (!engine.ok) throw new DesignFailure(`engine not verified: ${engine.errors.join("; ")}`);
  const env: NodeJS.ProcessEnv = { ...sanitizedEnv(root, "impeccable"), IMPECCABLE_BROWSER: await pinnedBrowser() };
  delete env.PUPPETEER_EXECUTABLE_PATH;
  delete env.CHROME_PATH;
  // Chromium refuses to run as root with its sandbox (cloud containers run as root).
  // Same as Playwright's default (chromiumSandbox: false) and lighthouserc's --no-sandbox.
  if (process.getuid?.() === 0) env.PUPPETEER_DANGEROUS_NO_SANDBOX = "true";
  const detect = (args: string[]): void => {
    const r = spawnSync(engine.path, ["detect", ...args], { cwd: root, stdio: "inherit", env });
    if (r.status !== 0) throw new DesignFailure(`detector exited ${r.status} for ${args.join(" ")}`);
  };

  console.log(`design: engine ${engine.version} verified; browser ${env.IMPECCABLE_BROWSER}`);
  console.log("design: source scan of web/public");
  detect(["web/public"]);

  let server: FixtureServer | undefined;
  try {
    server = await startFixtureServer(root, Number(process.env.DESIGN_PORT ?? 0));
    for (const viewport of ["1280x800", "390x844"]) {
      console.log(`design: rendered scan at ${viewport} of ${server.url} (instance ${server.instance})`);
      detect(["--viewport", viewport, server.url]);
      server.assertAlive();
    }
  } finally {
    await server?.stop();
  }
  console.log("design: no anti-patterns found");
}

main().then(
  () => process.exit(0),
  (e: Error) => {
    console.error(`design: ${e.message}`);
    process.exit(1);
  },
);
