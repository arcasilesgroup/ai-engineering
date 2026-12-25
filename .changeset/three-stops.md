---
"ai-engineering": major
---

The guard now stops an agent for three things only: showing a secret, skipping the project's checks on a commit or a push, and a force push that overwrites `main` or `master`. Everything else runs, and each refusal says in one line what to do instead.

What changes when you upgrade:

- Writes to ai-eng's own files, writes to system folders, repeated calls, `git stash`, a second session in one folder and a plan write without an approved plan are no longer refused. Protect system folders and settings with the operating system, a container or a sandbox.
- Text that reads like instructions gets a label, and the read goes ahead.
- A silenced linter, a weakened warning setting and an AWS access key in an edit get a note. The commit check still refuses the silenced linter and the key, and the end of the turn sends the weakened setting back.
- A guard that is missing or broken, a call ai-eng cannot read and a command it cannot follow all run, with a note. The hook lines no longer say `onFailure: "block"` or `failClosed: true`; run `ai-eng update` to replace the old ones.
- Commands that search and leave `.env` out, such as `grep --exclude=.env`, are no longer refused as if they read it.
- `policy_mode`, `loop_window`, `loop_repeats` and `loop_failures` in `config.toml` do nothing. In `overrides.toml` the keys are `no-verify`, `main-branch`, `spoken-secret`, `injection` and `stop-checks`; `ai-eng doctor` names an entry for a guard that is gone.
