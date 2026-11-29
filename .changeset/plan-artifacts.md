---
"ai-engineering": minor
---

A plan can no longer reach `ready-to-merge` on the model's word. The checkpoint JSON now carries `schema: 2` and a `plan` that declares, per phase, the files it `generates` and `requires`, and the checkpoint guard refuses a `ready-to-merge` write while any declared file is missing from the working tree, naming each missing file. A blocked checkpoint resuming to `ready-to-merge` is held to the same check, and a new plan must declare `schema: 2` and its `plan`; one already declared cannot be removed or have its `schema` dropped to get around it. A checkpoint written before this release has neither field and finishes under the old rules. The check is existence only: the plan does not measure line counts or exports.
