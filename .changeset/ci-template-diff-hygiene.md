---
"ai-engineering": patch
---

The CI gate `ai-eng init` writes now runs `hygiene.diff` on pull requests too, on GitHub and on Azure, so an added suppression marker or a machine-specific home path fails the generated pipeline as it does the commit hook.
