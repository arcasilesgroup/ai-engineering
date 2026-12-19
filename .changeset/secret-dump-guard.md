---
"ai-engineering": patch
---

The `spoken-secret` guard now refuses, before a shell command or a file read, the short table of commands and credential-only files whose single purpose is to print a secret, with a two-line refusal that names what would be shown and the safe form; quoted mentions and values passed on without being shown stay allowed.
