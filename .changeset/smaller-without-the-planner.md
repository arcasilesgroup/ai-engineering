---
"ai-engineering": major
---

BREAKING CHANGE: ai-eng no longer plans your work. It keeps the guard, the checks and 21 skills, and the planner leaves: seven skills, three agents and two commands. Version 5.1.0 is the last one that has them.

What changes when you upgrade:

- These skills are gone: `ai-brainstorm`, `ai-orchestrator`, `ai-pr`, `ai-adversarial-loop`, `ai-visual-recap`, `ai-codegraph` and `ai-writing-behavior`. Plan with your coding agent, open pull requests with git and your forge, and ask `/ai-verify` for proof. [D-030](https://github.com/arcasilesgroup/ai-engineering/blob/main/DECISIONS.md) says what replaces each one.
- The agents `checkpoint-planner`, `fixer` and `adversarial-reviewer` are gone. `ui-behavior-reviewer` and `ui-visual-reviewer` stay, because `/ai-review-ui` uses them.
- `ai-eng work` and `ai-eng worktree` are gone. Use `git worktree` and `git branch`. ai-eng no longer deletes landed branches when a session opens or closes.
- `ai-eng doctor` no longer has a "spec slot" row, and the templates for the brainstorm, PRD, plan, spec, viewer and recap pages are gone.
- `ai-eng update` removes the seven skills from your computer, including one you edited. To keep your edits, copy that skill before you update to a folder with a name of its own, such as `~/.claude/skills/my-pr`. One thing stays: a real folder in a coding agent's skills folder, under one of the seven names, that differs from ai-eng's copy. The update names it, and it is yours to rename or delete. An installation older than 3.0.0 has no list of what ai-eng installed, so the update leaves those folders and you delete them.
- In a project, `ai-eng update` writes only ai-eng's own files, such as its lock, its hooks and its check workflow. If the project was set up before this release, edit two files by hand: in `AGENTS.md`, the lines that name `ai-eng work`, `ai-eng worktree` or a removed skill; in `.ai-engineering/config.toml`, `worktrees_dir` and the `[work]` table, which now do nothing.
