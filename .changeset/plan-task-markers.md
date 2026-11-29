---
"ai-engineering": minor
---

Plan tasks may now say how they relate to the other checkpoints, and the checkpoint guard checks the claim instead of believing it. A task opens with `[P]` when it can run in parallel (different files, no dependency) or `[depends-on: 2,3]` when it waits for those checkpoints. The guard refuses a plan whose tags cannot be true: two `[P]` checkpoints naming the same file — compared as repository-relative paths, so `./src/x.ts` and `src/x.ts` are one file — or naming no file at all, a file that leaves the repository, a `[P]` checkpoint that also waits on something, a `depends-on` naming an id the plan does not have, a dependency cycle (a task waiting on its own checkpoint included), and a tag the plan cannot read, because both tags open the task and are read in either case. The tags are optional, so a plan without them behaves exactly as before; `plan.html` and the `checkpoint-planner` agent document the markup.
