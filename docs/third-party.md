# Third-party agent tooling

Pins live in `third_party/lock.json`. Policy for every third-party addition:

1. **Need.** It must cover something BEAST does not already do. No overlapping frameworks.
2. **Licence.** MIT, Apache-2.0, BSD or ISC. Keep licence and notice files.
3. **Age.** The pinned release must have been public for at least 14 days.
4. **Pin.** Exact version *and* commit SHA or checksum. Never a branch or `latest`.
5. **Review.** Read what it executes, what it downloads, and what it sends over the
   network. Record findings below.
6. **Verify.** A deterministic check proves the installed copy matches the pin.

## Superpowers

| | |
| --- | --- |
| Upstream | https://github.com/obra/superpowers |
| Pin | `v7.0.2`, commit `22f0b463e7a5e579904dd6211a520321035526f7`, released 2026-11-03 |
| Licence | MIT (Copyright 2025 Jesse Vincent) |
| What it is | Process skills: brainstorming, writing-plans, test-driven-development, systematic-debugging, verification-before-completion, requesting/receiving-code-review, and more |
| Method | **Harness plugin, not vendored.** In Claude Code it is installed from the Anthropic plugin directory (this environment has v7.0.2 installed at user level); in Codex via its `.codex-plugin`. Vendoring it as well would load every skill twice, which the "no overlap" rule forbids. |
| Verification | `npm run doctor` locates every installed Superpowers plugin manifest and compares its version with the pin (WARN on mismatch or absence; it is a harness capability, not a repository file). |

Install where it is missing:

- Claude Code: `/plugin` → install **superpowers** from the plugin directory, or
  `/plugin marketplace add obra/superpowers` then install `superpowers@superpowers-dev`
  and check the version shown is 7.0.2.
- Codex: follow upstream `README.md` at the pinned tag (Codex plugin section).

Review notes (v7.0.2): skills are Markdown instructions; the Claude Code plugin adds a
SessionStart hook (`hooks/session-start`) that injects the `using-superpowers` skill text.
No network calls or telemetry in hooks or runtime code (checked by grep for
curl/wget/fetch/URLs; matches only in maintainer release scripts and install docs).
On 2026-12-01 the copy installed in this cloud environment was compared with
`diff -r` against the `v7.0.2` tag: `skills/` and `hooks/` are byte-identical. Its instruction "invoke skills before any response" is subordinate to
`AGENTS.md` (Superpowers itself states user instructions take precedence).

## Impeccable

| | |
| --- | --- |
| Upstream | https://github.com/pbakaus/impeccable |
| Pin | `skill-v4.9.1`, commit `acb4cfe14470b1fdf51e855431af618d936b7db8`, released 2026-11-14; engine 0.1.24 |
| Licence | Apache-2.0; `third_party/impeccable/LICENSE` and `NOTICE.md` kept (NOTICE credits MIT-licensed `ehmo/platform-design-skills`) |
| What it is | Design skill (`/impeccable` with shape, critique, audit, polish, harden, …) and a deterministic anti-pattern detector |
| Method | **Vendored copy** of the per-harness builds: `.claude/skills/impeccable` (Claude Code) and `.agents/skills/impeccable` (Codex). Hooks are *not* installed. Reproduce with `bash scripts/vendor-impeccable.sh`, which refuses if the tag no longer resolves to the pinned commit. |
| Verification | `third_party/impeccable.sha256` lists SHA-256 of all 125 vendored files; the `third-party` gate step and `npm run doctor` fail on any change. |

Why not newer: 4.10.0–4.13.0 were all released less than 14 days before 2026-12-01.

Review notes (skill-v4.9.1):

- **Engine binary.** The vendored launcher `scripts/impeccable` can pick an engine from
  `IMPECCABLE_BIN`, `~/.impeccable` or PATH after a text handshake only. BEAST therefore
  never uses the launcher in the gate or doctor: `node scripts/tool.ts install impeccable`
  downloads the platform binary of engine 0.1.24 into `tools/bin/impeccable`, verified
  against the SHA-256 in `third_party/lock.json` (which must agree with the vendored
  `engine-checksums.txt`), and `scripts/tool.ts run` re-verifies checksum and version
  before every execution, with overrides refused and an isolated `IMPECCABLE_HOME`.
- **Telemetry.** The engine sends anonymous pings (design-direction choices) and, when
  signed in to an Impeccable account, scan counts. Disabled for BEAST by
  `IMPECCABLE_NO_TELEMETRY=1` in `.claude/settings.json`, in the gate runner and in CI.
  CI also sets `CI=true`, which the engine treats as opt-out.
- **Live mode.** "Apply" can start `codex`/`claude` with approvals and sandbox bypassed.
  Neutralised with `IMPECCABLE_LIVE_COPY_AGENT=chat` in `.claude/settings.json`; live
  mode is for local checkouts only (`beast-design`).
- **Hooks** (PostToolUse/Stop design checks) are not installed: the same detector runs as
  the `design` gate step, which is deterministic and visible in CI.

## Gitleaks

| | |
| --- | --- |
| Pin | 8.30.1 (released 2026-03-12), SHA-256 per platform in `third_party/lock.json` |
| Licence | MIT |
| Method | `node scripts/tool.ts install gitleaks` downloads the release archive, verifies its SHA-256, extracts the binary, verifies the binary's own SHA-256 and installs it to `tools/bin/` (git-ignored). Every run re-verifies checksum and version. The GitHub Action is not used: it requires a licence key for organisation accounts. |

## Updating a pin

1. Pick a release ≥ 14 days old. Read its changelog and diff for new network calls,
   hooks, downloads or licence changes.
2. Update `third_party/lock.json` (tag, commit, date, engine version / checksums).
3. Impeccable: `bash scripts/vendor-impeccable.sh`, and update `impeccable.engine` in the
   lock from the new `engine-checksums.txt`. Gitleaks: update archive and binary
   checksums. Then `node scripts/tool.ts install <name>`.
4. `npm run gate` must PASS. Record the update in `docs/memory/DECISIONS.md`.
