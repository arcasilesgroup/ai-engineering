# Infinitary integration — Arcasiles Engineering Rules and themes

Generated from `@arcasiles/engineering-rules` 1.5.0 (120 rules) and `arca-design-system` primitives.
Regenerate from a checkout with `bun src/cli.ts rules infinitary --out templates/infinitary`.

`scripts/runbooks.ts` publishes `runbook/` as the branch `runbook/arcasiles-engineering-rules` (docs/skills.md, "As Infinitary runbooks").
It serves 115 of the rules; the app already holds the others.
Installing the runbook or themes into a person's Infinitary writes outside this repository and requires their permission on a card.

## Brief token budget

Copying all 120 rules into a brief would add ~7143 tokens (28569 bytes).
The generated runbook puts no rule in a brief. A brief names an on-demand skill, whose topic files hold each rule's text, source and check, and the agent reads only the topics its task touches:

| Brief profile | Matched sections | Rules cited | UTF-8 bytes | Est. tokens |
|---|---|---:|---:|---:|
| `project-change-pr` | `crew.md` | 0 | 307 | 77 |
| `project-change-local` | `crew.md` | 0 | 307 | 77 |
| `project-review` | `crew.md` | 0 | 307 | 77 |
| `project-research` | none | 0 | 0 | 0 |
| `personal-workspace` | none | 0 | 0 | 0 |

Token estimate uses UTF-8 bytes / 4 (rounded up), matching `scripts/tokens.ts`.

## Arcasiles themes (Light and Dark)

Each theme is defined in `themes.json` using Infinitary's six-color own-theme format and verified against Infinitary's WCAG contrast floors (text ≥ 7:1, state ≥ 3:1, on-accent ≥ 4.5:1) and OKLab separation thresholds.

| Theme | Base | Text contrast | Accent on card | Hot on card | Danger on card | On-accent | Status |
|---|---|---:|---:|---:|---:|---:|---|
| Arcasiles Light | light | 14.2:1 | 8.52:1 | 5.63:1 | 6.04:1 | 8.52:1 | pass |
| Arcasiles Dark | dark | 9.36:1 | 6.83:1 | 7.08:1 | 5.24:1 | 8.57:1 | pass |
