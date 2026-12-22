---
"ai-engineering": patch
---

A Stop check whose tool ignores the termination signal no longer holds the end of a turn past the 20 s budget: the tool is killed at the budget and reported as not run, so a failure another check already found still blocks the turn instead of being lost when the host cuts the hook off at 30 s.
