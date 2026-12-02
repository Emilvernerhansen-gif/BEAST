# BEAST

Produktionsfundament for BEAST: en fælles arbejdsstandard for kodeagenter, genanvendelige
kompetencer og arbejdsgange (skills) og deterministiske kvalitetsporte, der kører gratis i
GitHub Actions.

**Status:** Fase 1 (fundament). Der er endnu intet produkt. Se `docs/memory/STATE.md` for
præcis status, og `docs/acceptance/phase-1.md` for acceptkriterier med dokumentation.

## For produktejeren

- Agenten arbejder efter `AGENTS.md` (Codex og andre) og `CLAUDE.md` (Claude Code).
- En ændring er først færdig, når kvalitetsporten siger **PASS**. Resultatet står i
  pull requestens "Quality gate"-tjek og i jobopsummeringen på GitHub.
- Scorecardet adskiller **målte resultater** (tests) fra **vurderinger** (meninger med
  navngiven bedømmer og dokumentation). Vurderinger kan aldrig opveje en fejlet test.

## Kommandoer

```bash
npm ci                   # installer fastlåste afhængigheder
npm run doctor           # BEAST DOCTOR: diagnosticér miljøet
npm run gate             # hele kvalitetsporten
npm run gate:self-test   # bevis at portene fejler på indførte fejl og består efter rettelse
npm run scorecard        # produkt-scorecard
```

Kræver Node 22 LTS og git. Resten installeres af:

```bash
npm ci
npx --no-install playwright install --with-deps chromium   # browser (forudinstalleret i Claude Code cloud)
node scripts/tool.ts install gitleaks
node scripts/tool.ts install impeccable
npm run doctor                                             # viser præcis hvad der mangler
```

Kvalitetsporten er først et merge-krav, når GitHub-indstillingerne i
`docs/github-settings.md` er aktiveret.

## Indhold

| Sti | Indhold |
| --- | --- |
| `AGENTS.md`, `CLAUDE.md` | Arbejdsstandard |
| `.agents/skills/` | 5 kompetencer (PRODUCT, DESIGN, ENGINEERING, QUALITY, OPERATIONS) og 7 arbejdsgange (BUILD, EVOLVE, REPAIR, POLISH, AUDIT, RELEASE, DOCTOR) |
| `docs/quality-gates.md` | Kvalitetsportene og hvad de fanger |
| `docs/security/asvs.md` | Sikkerhedsinstruktioner efter OWASP ASVS 5.0.0 |
| `docs/third-party.md` | Superpowers, Impeccable og Gitleaks: version, licens, gennemgang |
| `docs/memory/` | Projekthukommelse |
