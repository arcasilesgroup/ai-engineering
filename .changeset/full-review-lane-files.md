---
"ai-engineering": patch
---

A full review from an installed `ai-verify` now sends each review agent to its lane file, such as `lanes/code-audit.md`. It told each agent to invoke a skill called `code-audit`, `security-audit` and so on, and none of those is installed.
