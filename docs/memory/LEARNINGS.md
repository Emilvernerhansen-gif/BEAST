# Learnings

## L-1 · 2026-12-01 · npm 10.9 cannot add vitest 5
`npm install vitest@5.1.0` fails with `Cannot read properties of null (reading 'edgesOut')`
in npm 10.9.9 (arborist, optional peer `@vitest/browser-*`). npm 11 resolves it, and the
resulting lockfile installs fine with `npm ci` on npm 10. Detect: the error message above.
Fix: `npx -y npm@11.6.2 install …` when adding/upgrading packages.

## L-2 · 2026-12-01 · `npx biome` without the package installed fetches an unrelated package
`npx biome` resolves the unscoped npm package `biome`, not `@biomejs/biome`. All scripts
use `npx --no-install` so a missing dependency fails instead of downloading something else.

## L-3 · 2026-12-01 · Impeccable engine telemetry
The engine sends anonymous pings unless `IMPECCABLE_NO_TELEMETRY=1`, `DO_NOT_TRACK=1` or
`CI` is set. BEAST sets the first in Claude settings and in the gate runner.

## L-4 · 2026-12-01 · Cloud environment specifics
Chromium for Playwright 1.63.0 is preinstalled at `/opt/pw-browsers`; Lighthouse CI uses
the same binary through `CHROME_PATH`, which the gate runner sets automatically.
The GitHub MCP server could not connect through the environment proxy; `gh api` and git
over HTTPS work.
