# BEAST PR-STATUS (v1)

Svarer på ét spørgsmål for én pull request i `Emilvernerhansen-gif/BEAST`: **er den klar
til produktejerens mergebeslutning?** BEAST læser kun fra GitHub og ændrer intet.

```bash
npm run pr-status -- https://github.com/Emilvernerhansen-gif/BEAST/pull/<nummer>
```

Kræver `gh` logget ind med læseadgang til repoet. Svaret har:

- **Dom:** `KLAR`, `BLOKERET` eller `KAN IKKE AFGØRES`.
- **Revision:** den head- og base-SHA, dommen gælder for.
- **Fund:** ét fund pr. linje (✖ blokering, ? uafklaret, ✔ bekræftet).
- **Næste skridt:** én handling.

Exitkoder: 0 KLAR · 1 BLOKERET · 2 KAN IKKE AFGØRES · 64 brugsfejl.

## Hvornår er svaret hvad

**KLAR** kræver, at alle seks betingelser er bekræftet:

| | Betingelse |
| --- | --- |
| K1 | PR'en er åben, ikke draft, og basen er `main` |
| K2 | Head-SHA, base-SHA og status er de samme ved første og sidste læsning |
| K3 | De effektive regler for `main` kræver tjekkene `Gate` og `Self-test` |
| K4 | For hvert af de to tjek findes præcis én gældende kørsel. Den skal komme fra det forventede workflow (`quality-gate.yml` / `gate-self-test.yml`), være udløst af `pull_request` for netop denne PR og head-SHA, og være seneste kørsel og forsøg. Kørslen skal have præcis ét job med tjekkets navn. Jobbets check-run bekræftes via `check-runs/{id}`: samme navn, kilde GitHub Actions (og den integration, reglen kræver), SHA lig PR'ens head **eller GitHubs test-merge-commit**, og afsluttet med `success` |
| K5 | Ingen reviewer har et aktivt "ændringer efterspurgt". Kun hver reviewers seneste *afgørende* review tæller (godkendt, ændringer efterspurgt, afvist). En kommentar ophæver ikke et krav om ændringer |
| K6 | GitHubs egen vurdering: `mergeable: true` og `mergeable_state: clean` |

**BLOKERET** gives ved et bekræftet brud:
- PR'en er merget, lukket, draft eller har en anden base end `main`.
- GitHub melder konflikt, at branchen er bagud, eller at merge er blokeret (`blocked`). `blocked` tæller kun, når de krævede tjek er afgjort.
- Et gældende tjek er fejlet.
- En reviewer har aktivt efterspurgt ændringer.
- Reglerne for `main` mangler et af tjekkene, og `main` har ingen anden beskyttelse.

**KAN IKKE AFGØRES** gives, når der ikke er et bekræftet brud, men evidensen ikke rækker:
- Et tjek mangler, kører, kommer kun fra en manuel kørsel, har dubletter eller kan ikke bekræftes.
- GitHub har ikke beregnet mergeability.
- GitHub melder `unstable`; det alene dokumenterer ikke et fejlet krav.
- `main` er beskyttet på en måde, BEAST ikke kan læse.

Et bekræftet brud vinder over uafklarede fund. Følgende giver **altid** KAN IKKE AFGØRES for den aktuelle revision, også hvis et brud allerede er fundet:
- Head, base eller status ændrer sig under læsningen.
- Fristen på 10 sekunder udløber før den afsluttende læsning.
- Manglende adgang, rate limit eller GitHub-fejl.

**Næste skridt:** for KLAR altid "Åbn PR'en og tag mergebeslutningen." Ellers vælges det
første fund i denne rækkefølge:
- merget, lukket, forkert base, draft, konflikt, bagud, fejlet tjek, ændringer efterspurgt, krav mangler, GitHub blokerer
- derefter revision ændret, tidsgrænse, rate limit, adgang, øvrige uafklarede

## Hvad BEAST læser

Kun disse GET-endpoints i dette repo; alle andre afvises, før de sendes:

1. `pulls/{n}` (første og sidste læsning)
2. `pulls/{n}/reviews?per_page=100`
3. `rules/branches/main`
4. `branches/main` (kun når reglerne mangler et tjek)
5. `actions/runs?event=pull_request&head_sha={sha}&per_page=100`
6. `actions/runs/{id}/jobs`
7. `check-runs/{id}`

Kilde: `scripts/lib/pr-status/`. Acceptkriterier: `docs/acceptance/pr-status-v1.md`.

## Begrænsninger i v1

- Kun ét repo og én PR ad gangen.
- Kun kommandolinjen.
- Højst 100 reviews og 100 workflow-kørsler pr. revision; flere giver KAN IKKE AFGØRES.
- BEAST rådgiver kun: ingen merge, godkendelse eller genkørsel.
