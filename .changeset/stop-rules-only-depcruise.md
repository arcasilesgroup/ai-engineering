---
"ai-engineering": patch
---

The Stop stage now runs dependency-cruiser over the whole project when the turn changed its rules file, with or without changed scripts, so a new rule that existing code breaks is refused at the end of the turn instead of waiting for CI.
