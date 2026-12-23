---
"ai-engineering": minor
---

ai-eng now guards Grok Build, the program that can answer to `cursor-agent` instead of Cursor's own CLI. Shell commands, edits, deletions and reads that a guard denies are blocked there, and a failing Stop check sends its message. Run `ai-eng update` to write its hook file, `~/.grok/hooks/ai-eng.json`; an interactive session runs it once you trust the folder. A machine with only the Claude Code surface is covered too. `ai-eng doctor` names the program behind `cursor-agent` and warns when its hook file is missing.
