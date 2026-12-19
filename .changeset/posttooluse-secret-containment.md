---
"ai-engineering": patch
---

A tool result that carries a private key, a provider token, a URL password or a three-part JWT now gets one spoken-secret line telling the agent not to repeat, write or send it. On a host whose PostToolUse hook can replace the tool output, the value is replaced before the agent reads it.
