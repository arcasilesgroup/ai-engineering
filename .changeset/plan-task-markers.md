---
"ai-engineering": minor
---

Plan tasks may now say how they relate to the other checkpoints, and the checkpoint guard checks the claim instead of believing it. A task opens with `[P]` when it can run in parallel (different files, no dependency) or `[depends-on: 2,3]` when it waits for those checkpoints. The guard refuses a plan whose tags cannot be true: two `[P]` checkpoints naming the same file, a `[P]` checkpoint that also waits on something, a `depends-on` naming an id the plan does not have, and a dependency cycle (a task waiting on its own checkpoint included). The tags are optional, so a plan without them behaves exactly as before; `plan.html` and the `checkpoint-planner` agent document the markup.
