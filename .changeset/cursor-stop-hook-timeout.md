---
"ai-engineering": patch
---

Cursor no longer ends a turn while a slow Stop check is still running: its `stop` hook now allows 30 s instead of 10 s, more than the 20 s the Stop checks share, so a type check, a build or an architecture test that fails after 10 s still sends its follow-up message; run `ai-eng update` to refresh an existing install.
