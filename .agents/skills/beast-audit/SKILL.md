---
name: beast-audit
description: BEAST AUDIT workflow. Use to independently assess the current state of the repository or a product - quality, security, design, operations - and report findings without fixing them.
---

# BEAST AUDIT

An audit reports; it does not change code. Findings go to the product owner ranked.

1. **Objective evidence.** Run `npm run doctor` and `npm run gate`. Copy the verdicts.
2. **Security.** Walk `docs/security/asvs.md`: for each applicable requirement confirm the
   enforcing test or tool exists and ran; list manual-review items that are not evidenced.
3. **Design.** Impeccable `/impeccable audit <target>` and `/impeccable critique <target>`.
4. **Acceptance.** For each criterion in `docs/acceptance/`, check the evidence still
   matches the current commit.
5. **Third parties.** `node scripts/third-party-manifest.ts`; compare pins in
   `third_party/lock.json` with upstream releases and known advisories.
6. **Report** ranked P0 (blocks release) to P3 (polish), each with evidence and a
   suggested owner. Measured findings and judgements are listed separately.
