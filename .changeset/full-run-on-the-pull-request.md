---
"ai-engineering": patch
---

The `AGENTS.md` that `ai-eng init` writes now asks for typecheck, lint and the affected tests before a commit, and leaves the one full run to the pull request's required check. A project with no required check still runs the full suite.
