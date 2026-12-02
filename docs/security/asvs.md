# Security instructions (OWASP ASVS v5.0.0)

Source: OWASP Application Security Verification Standard **v5.0.0**, tag `v5.0.0_release`
of https://github.com/OWASP/ASVS (requirement texts checked against that tag on 2026-12-01).
Target level: **L1 for everything, plus the L2 items listed below** that are cheap to
enforce now. Requirement IDs below are ASVS 5.0 IDs (`V<chapter>.<section>.<n>`).

Every applicable requirement is in exactly one of three states:

- **Enforced** — a test or tool in the quality gate fails when it is violated.
- **Rule** — an instruction for agents; checked during `beast-audit`, not automatically.
- **Not applicable yet** — no such functionality exists. When it is added, the
  requirement becomes a Rule or Enforced *in the same change*.

## Enforced now

| ASVS | Requirement (short) | Enforced by |
| --- | --- | --- |
| 3.2.2 | Display untrusted content as text (`textContent`), not HTML | `tests/e2e/fixture.spec.ts` (XSS payload rendered inert) |
| 3.4.1 | HSTS with max-age ≥ 1 year (L2: includeSubDomains) | `web/static-server.ts` + e2e header test |
| 3.4.3 | CSP with `object-src 'none'`, `base-uri 'none'`, allowlist; no `unsafe-inline`/`unsafe-eval` | e2e header test |
| 3.4.4 | `X-Content-Type-Options: nosniff` on all responses | e2e + unit tests |
| 3.4.5 | Referrer-Policy | e2e header test |
| 3.4.6 | CSP `frame-ancestors` | e2e header test |
| 3.4.8 | COOP `same-origin` on documents | e2e header test |
| 4.1.1 | Content-Type with charset matches content | e2e + unit tests |
| 13.3.1 | Secrets are not in source | Gitleaks on history, the raw staged blobs of the Git index and the working tree (`secrets` step); regression tests with a marker only in the index, including behind a checkout filter |
| 13.4.1 | No source-control metadata exposed | server refuses dotfiles; e2e test on `/.git/config` |
| 13.4.3 | No directory listings | unit test (`/dir` → 404) |
| 13.4.4 | No TRACE | e2e test (TRACE → 405) |
| 15.2.1 | No components past remediation time frames | `npm audit --audit-level=high` (`audit` step) + Dependabot |
| 16.5.1 | Generic error messages, no internals | server returns fixed `Not Found` / `Internal Server Error` bodies; unit test |

## Rules for agents (apply when writing code)

| ASVS | Rule |
| --- | --- |
| 1.2.1–1.2.3 | Encode output for its context (HTML, attribute, URL, JS/JSON). Never build HTML by string concatenation with untrusted data. |
| 1.2.4 | Database access only through parameterised queries or an ORM. |
| 1.2.5 | Never pass untrusted data to a shell. Use `spawn` with an argument array, never `exec` with a string. (The gate runner follows this.) |
| 1.3.2 | No `eval`, `new Function` or string `setTimeout`. CSP forbids `unsafe-eval`. |
| 2.2.1–2.2.2 | Validate input against allowlists/schemas at the trusted (server) layer; client validation is convenience only. |
| 3.5.3 | State-changing operations use POST/PUT/PATCH/DELETE, never GET. |
| 8.2.1–8.3.1 | Authorization is enforced server-side per function and per object; never trust client-side checks. |
| 13.3.1 | Secrets come from the platform secret store (GitHub Actions secrets, environment), never from files in the repo. `.env*` is git-ignored and unreadable to Claude Code (`.claude/settings.json`). |
| 14.2.1 | No secrets or tokens in URLs or query strings. |
| 14.2.3 | No third-party trackers or analytics on product pages without the product owner's decision. Impeccable telemetry is disabled (`IMPECCABLE_NO_TELEMETRY=1`). |
| 15.1.1 | Remediation time frames: critical 7 days, high 30 days, others at the next planned update (see `beast-operations`). |
| 15.1.2 | Inventory: `package-lock.json` for npm and `third_party/lock.json` for agent tooling; components only from the npm registry and pinned GitHub releases. |
| 15.2.3 | Production builds contain no test code, fixtures or development tooling. (The gate fixture in `web/` is never deployed.) |
| 16.2.5 | Never log credentials, tokens or personal data. |

## Not applicable yet (become Rules/Enforced when the feature appears)

| Chapter | Trigger |
| --- | --- |
| V5 File handling (5.2.1, 5.2.2) | First file upload |
| V6 Authentication (6.2.1–6.2.8, 6.3.1–6.3.2) | First login; prefer a managed identity provider over own passwords |
| V7 Session management (7.2.1–7.2.4) | First session |
| V9/V10 Tokens, OAuth/OIDC | First token or OAuth integration |
| V11 Cryptography (11.4.2 password hashing) | First stored secret or password |
| V12 Secure communication (12.1.1 TLS 1.2+) | First deployment; the hosting platform must terminate TLS 1.2/1.3 only |
| V17 WebRTC | Not planned |

## CI and supply chain (applies now)

- Workflows run with `permissions: contents: read`, no secrets, timeouts and
  concurrency limits; actions pinned to commit SHAs (`.github/workflows/`).
- Third-party agent tooling is pinned by commit and checksummed (`third_party/lock.json`,
  `third_party/impeccable.sha256`, gitleaks SHA-256).
- Minimum dependency release age: 14 days.

## Reporting a vulnerability

See `SECURITY.md`.
