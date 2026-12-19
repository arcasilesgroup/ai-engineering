---
"ai-engineering": patch
---

An agent that weakens a protected warning setting is refused: an Edit or Write to a protected settings file is judged before it runs, and at the end of the turn the Stop hook compares every uncommitted protected settings file with HEAD, so a patch, shell write, symlink, move or deletion that weakens one stops the turn while a file that only became stricter passes. A planted warning in the turn's uncommitted files keeps the Stop hook from ending the turn too. A person's no-verify exception in .ai-engineering/overrides.toml still allows the edit, a checkpoint exception allows the Stop refusal, and a commit by a person settles the change.

Accepted limits: a weakening committed inside the same turn, and an agent on a host with no Stop hook, stay out of reach.
