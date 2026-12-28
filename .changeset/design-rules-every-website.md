---
"ai-engineering": minor
---

`ai-audit-design` now looks for the project's design guide first and lets it win everywhere except accessibility and true facts, asks 25 judgement rules, always runs `@arcasiles/web-quality@1.3.0`'s design pass as warnings, grades each screen and shows before and after. `ai-design-md-planner` stops asking for capitals labels, monospace numbers and a 60 to 75 character measure, records a guide's exceptions in a table, and pins its linter to `@google/design.md@0.4.0`. The generated accessibility job runs `@arcasiles/web-quality@1.3.0` with the design pass on as warnings. Moving that job from 1.0.2 to 1.3.0 also changes checks that fail a run: 1.1.0 serves `--dir` over HTTP, and 1.1.1 measures contrast inside a page-level scroller for the first time, so a project that regenerates its gate may turn red.
