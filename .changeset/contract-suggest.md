---
"ai-engineering": minor
---

New verb `ai-eng contract suggest`. It reads this repo's receipts and prints at most five lines to add to `AGENTS.md`, each backed by the same guard refusing the same tool in at least two distinct sessions, with one receipt id per session. Receipts hold only the guard and the tool, so nothing else from them is printed, and the verb writes nothing: adding a line stays your edit.
