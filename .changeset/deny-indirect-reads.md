---
"ai-engineering": patch
---

The `spoken-secret` guard now refuses printing a private key or `.env` values through the host's `Grep` tool, `find -exec`, `tar`, `git show`, `git diff` and the other `git` commands that show content, and one-line interpreter programs. Run `ai-eng init` again so an existing Claude Code setup sends `Grep` to the guard.
