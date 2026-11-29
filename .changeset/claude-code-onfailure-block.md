---
"ai-engineering": patch
---

Security fix: on Claude Code a guard that crashed, could not start or timed out let the call through, because Claude Code only blocks on those failures when the hook sets `onFailure: "block"` (Claude Code 2.1.295 and later) and ai-eng did not set it. `ai-eng init` and `ai-eng update` now write it on every ai-eng hook, replacing the older entries in place and leaving your own hooks alone. `ai-eng doctor` has a new kill test: it kills the real hook mid-call and says whether Claude Code then refuses the call, with a warning that names `ai-eng update` when an older settings file lacks the flag. The README's "Crash means refuse" now says who decides on each host.
