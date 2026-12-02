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

## L-5 · 2026-12-02 · A green gate was not proof of what it claimed (PR #1 review)
Symptoms: merged reports took over another commit's identity; `--only` exited 0;
readers trusted `JSON.parse` casts; the secret scan skipped the Git index; the design
step scanned any process on its port; the engine launcher trusted PATH. Root cause:
evidence was checked by shape and exit code of the last command, not bound to the inputs
it describes. Detect earlier: for every check, write a black-box test that tries to make
it report success without the property holding (`tests/regression/`).

## L-6 · 2026-12-02 · Node fetch vs. the cloud proxy
`fetch("https://api.github.com/…")` gets HTTP 403 from this environment's proxy while the
`gh` CLI works; doctor uses `gh api` first. The npm registry is reachable with fetch.

## L-7 · 2026-12-02 · Evidence needs `reports/` to be git-ignored
The input digest includes untracked files; if `reports/` were tracked or not ignored,
every published snapshot would make itself stale.

## L-8 · 2026-12-02 · The self-test caught two defects in the P1 fix itself
(1) A fault definition (`sed` on a line that had been rewritten) silently injected
nothing, so the typecheck "fault" passed; the self-test reported BROKEN GATE. Fault
injections are now required to change the file, or the self-test aborts.
(2) `.gitignore` patterns with a trailing slash (`node_modules/`, `tools/bin/`) match
directories but not symlinks, so in linked copies they appeared as untracked inputs.
Patterns now have no trailing slash; `tools/impeccable-home` is ignored too.

## L-9 · 2026-12-02 · A tamper test wrote through a symlink into the real tool
In the self-test copy `tools/bin` is a symlink; the regression helper copied it as a link,
so the fake-gitleaks test overwrote the real `tools/bin/gitleaks`. The next gate run
caught it immediately (sha256 mismatch → `secrets` FAIL). A first fix with
`cpSync({ dereference: true })` did not help: Node only dereferences the top-level source,
not nested links, and an "unchanged afterwards" assertion was masked because the
fault run fails on purpose. The helper now copies file by file following links, and the
test asserts *before* tampering that the copy's tools are real files inside the copy.
Recovery: `node scripts/tool.ts install gitleaks`.

## L-10 · 2026-12-02 · `git checkout-index` is not the index
It applies smudge/eol/ident conversion; a checkout filter could hide a secret from a scan
of the exported files. The raw staged content is `git cat-file blob <sha>` per
`git ls-files --stage` entry.

## L-11 · 2026-12-02 · `process.exit` skips `finally` and orphans child processes
The design step called `process.exit` inside its try block, so a browser failure left
the fixture server running. Errors are now thrown, servers are stopped in `finally`, and
the fixture helper also kills the child on `exit`, SIGINT and SIGTERM.

## L-12 · 2026-12-02 · The cloud environment chooses a browser for you
`PUPPETEER_EXECUTABLE_PATH` and `CHROME_PATH` point at `/usr/bin/google-chrome`, a wrapper
that adds `--no-sandbox` for root around `/opt/pw-browsers/chromium`. Tools that honour
those variables silently use it; gate steps now name their browser explicitly.

## L-13 · 2026-12-02 · Mutating a tracked file after a run makes its evidence stale
While writing the F1 test, editing the scorecard after the green run changed the input
digest, so the old code rejected the report for the wrong reason and the test passed on
the defective code. Inputs (including assessments) must be in place before the run.

## L-14 · 2026-12-02 · Register `exit` listeners at spawn time
A two-process test hung because a fast child exited before its `exit` listener was
attached. Create the exit promise when spawning.

## L-15 · 2026-12-02 · A retry loop with `continue` can skip its own deadline
The first F2 fix looped without pause or deadline when a dead owner's lock sat behind a
stuck break mutex. Unit-tested now: the wait stays bounded.

## L-16 · 2026-12-02 · `gh api --include` without headers
A response of only a status line and a blank line was parsed as "no body", hiding an
unreadable body. Found by a unit test before first use; the parser now handles it.

## L-17 · 2026-12-02 · Judge a check by its exit code, not by its last output line
Before the first PR-STATUS commit, `biome ci … | tail -1` printed an empty line, which was
read as "clean"; the gate then failed on `lint` (void return, fixture formatting) and the
self-test reported the lint case as BROKEN because the repository was not lint-clean.
Always read `$?` (or run the gate step) before committing.
