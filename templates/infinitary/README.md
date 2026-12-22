# Infinitary integration — Arcasiles Engineering Rules and themes

Generated from `@arcasiles/engineering-rules` 1.0.0 (79 rules) and `arca-design-system` primitives.
Regenerate with `ai-eng rules infinitary --out templates/infinitary`.

Installing the runbook or themes into a person's Infinitary writes outside this repository and requires their permission on a card.

## Brief token budget

Copying all 79 rules into a brief would add ~3791 tokens (15161 bytes).
The generated runbook uses Infinitary's `when` selectors and an on-demand skill so each brief carries only the rules that apply to it:

| Brief profile | Matched sections | Rules cited | UTF-8 bytes | Est. tokens |
|---|---|---:|---:|---:|
| `project-change-pr` | `crew/project.md`, `crew/delivery.md`, `crew/voice.md` | 43 | 2203 | 551 |
| `project-change-local` | `crew/project.md`, `crew/voice.md` | 32 | 1688 | 422 |
| `project-review` | `crew/review.md`, `crew/delivery.md`, `crew/voice.md` | 36 | 1902 | 476 |
| `project-research` | `crew/voice.md` | 5 | 229 | 58 |
| `personal-workspace` | `crew/voice.md` | 5 | 229 | 58 |

Token estimate uses UTF-8 bytes / 4 (rounded up), matching `scripts/tokens.ts`.

## Arcasiles themes (Light and Dark)

Each theme is defined in `themes.json` using Infinitary's six-color own-theme format and verified against Infinitary's WCAG contrast floors (text ≥ 7:1, state ≥ 3:1, on-accent ≥ 4.5:1) and OKLab separation thresholds.

| Theme | Base | Text contrast | Accent on card | Hot on card | Danger on card | On-accent | Status |
|---|---|---:|---:|---:|---:|---:|---|
| Arcasiles Light | light | 14.2:1 | 8.52:1 | 5.63:1 | 6.04:1 | 8.52:1 | pass |
| Arcasiles Dark | dark | 9.36:1 | 6.83:1 | 7.08:1 | 5.24:1 | 8.57:1 | pass |
