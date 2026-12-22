---
"ai-engineering": patch
---

A tool call spends less time in the guards: they now share one reading of each command instead of each parsing it again, which cut what the chain adds over a bare start by about 30% on GitHub's Linux runners.
