# CLAUDE.md — Claude Code entry point

@AGENTS.md

The import above is the authoritative standard. This file only adds Claude Code details.

## Claude Code specifics

- **Skills.** BEAST skills live in `.agents/skills/` and are exposed to Claude Code through
  symlinks in `.claude/skills/`. Edit the canonical file in `.agents/skills/`, never the
  link. `npm run skills:check` fails if a link is missing or dangling.
- **Superpowers** is provided as a Claude Code plugin by the harness (pinned version in
  `third_party/lock.json`); it is deliberately not vendored, so its skills are never
  loaded twice. `npm run doctor` reports the installed version.
- **Impeccable** is vendored at `.claude/skills/impeccable` without hooks. Do not edit
  vendored files; re-vendor with `bash scripts/vendor-impeccable.sh`.
- **Settings.** `.claude/settings.json` disables Impeccable telemetry and keeps Impeccable
  live-mode edits inside the chat session (it would otherwise start an agent with
  permission checks bypassed). Do not loosen these.
- **No extra MCP servers.** Everything in this repository runs through CLI tools. Do not
  add MCP servers to project settings.
- **Cloud sessions.** Chromium is preinstalled for Playwright 1.63.0, which is the pinned
  version. Run `npm run doctor` first in a fresh container.
