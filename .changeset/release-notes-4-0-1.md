---
"ai-engineering": patch
---

A killed guard now refuses the call on Claude Code too, and `ai-eng doctor` kills one in front of you. Until now, on Claude Code a guard that crashed, could not start or timed out let the call through, so "crash means refuse" held inside the chain and not across the host boundary. Fixed: the `onFailure` flag on Claude Code, a kill test in `ai-eng doctor`, and the README claim, which now says who decides on each host. Copilot and Codex still fail open, and the capability matrix says where. The known ways past ai-eng, each with its test or repro, are on one page: https://github.com/arcasilesgroup/ai-engineering/blob/main/docs/what-this-misses.md
