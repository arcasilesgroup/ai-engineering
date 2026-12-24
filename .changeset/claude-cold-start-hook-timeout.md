---
"ai-engineering": patch
---

Claude Code's hooks now allow 30 s instead of 5 s (`SessionEnd` keeps 5 s), so the first call on a Windows PC that runs them in Windows PowerShell is judged instead of timing out; run `ai-eng update` to refresh an existing install.
