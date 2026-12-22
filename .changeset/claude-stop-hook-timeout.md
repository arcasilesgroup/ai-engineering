---
"ai-engineering": patch
---

Claude Code no longer ends a turn while a slow Stop check is still running: its Stop hook now allows 30 s instead of 5 s, more than the 20 s the Stop checks share, so a type check, a build or an architecture test that fails after 5 s blocks the turn; run `ai-eng update` to refresh an existing install.
