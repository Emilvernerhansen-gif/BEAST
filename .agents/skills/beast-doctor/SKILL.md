---
name: beast-doctor
description: BEAST DOCTOR. Use at the start of work in a new environment, and whenever tools, tests or CI behave unexpectedly, to diagnose the environment with real checks.
---

# BEAST DOCTOR

Run:

```bash
npm run doctor            # human-readable
node scripts/doctor.ts --json      # machine-readable
node scripts/doctor.ts --offline   # skip network checks
```

It checks for real, not by assumption: Node and npm versions against `package.json`
engines, git branch (warns on `main`), every pinned dev dependency installed at the locked
version, that Chromium actually launches, gitleaks version against the pin, vendored
Impeccable integrity against `third_party/impeccable.sha256`, that the Impeccable engine
answers, which Superpowers version the harness provides, skill and AGENTS.md structure,
free disk and npm registry reachability.

Exit code 1 means at least one FAIL. Each failing line prints its fix. Fix FAIL lines
before any other work; WARN lines are reported to the product owner if they affect the
task. Source: `scripts/lib/doctor.ts`.
