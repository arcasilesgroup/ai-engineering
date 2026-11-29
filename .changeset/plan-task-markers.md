---
"ai-engineering": minor
---

Plan tasks may now open with `[P]` (it runs in parallel: different files, no dependency) or `[depends-on: 2,3]` (it waits for those checkpoints), and the checkpoint guard checks each tag against the plan's own `files` and checkpoint order instead of believing it, refusing any tag the plan cannot honour. The tags stay optional, so a plan whose tasks carry no tag-like text and only repo-relative `files` is read and judged as before, and `plan.html` and the `checkpoint-planner` agent document the markup.
