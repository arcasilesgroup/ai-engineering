# The guard inside Infinitary

Infinitary starts its agents without your Claude Code settings, so ai-engineering's guard does
not reach them on its own. It does run the hooks you turn on, on every model it serves. One
command puts the guard there, another takes it out.

```bash
ai-eng infinitary add      # check the guard, then write the two hooks
ai-eng infinitary remove   # take out ai-eng's Infinitary hooks, nothing else
```

## What it writes

Both commands edit `~/.claude/settings.json` and keep everything else in it. A file with
comments or an unusual layout is left alone, and the command says so.

| Hook | When Infinitary runs it | What it does |
|---|---|---|
| `ai-eng chain PreToolUse --surface infinitary` | before every action | denies what is forbidden, with the reason |
| `ai-eng chain PostToolUse --surface infinitary` | after commands, edits, reads and fetches | reads results for injected instructions and leaked secrets, and tells the loop guard what changed |

Then, in Infinitary: **Settings, General, Hooks**. Turn Hooks on and press **Turn on** on both
ai-eng hooks. Nothing is guarded until you do. After `remove`, turn both off there too:
Infinitary keeps running the copy you approved until you do.

Your own Claude Code sessions read the same file, so they run these hooks as well. The result
does not change; each action starts one more process beside the one you already have.

## If the guard is missing or breaks

The hook before an action answers "stop" whenever `ai-eng` cannot decide. If it is not installed,
not on the path, or ends without an answer, every agent action is refused, in every project, with
these words:

> ai-engineering could not check this action, so it did not run. Fix: install the guard with
> `npm i -g ai-engineering`, or turn this hook off in Infinitary under Settings, General, Hooks.

A guard that fails inside `ai-eng` refuses the call too, and names the guard that could not
decide. Infinitary also refuses a call whose hook runs past its 10 second limit.

## Time per action

Before writing anything, `ai-eng infinitary add` runs the hook line in a throwaway folder and
prints the time of the first action and the median of the next nine. Infinitary adds its own time to start the hook.

## What it does not cover

- **Infinitary's first mate.** Hooks run on crew actions only.
- **What the app does itself**, such as merges, secret runs and its own git.
- **Ungoverned folders.** The guard judges a project only when it has
  `.ai-engineering/config.toml` (`ai-eng init`). Elsewhere it allows every call.
- **What an allowed program does** once it has started.
- **Windows.** Hooks run there with `cmd.exe`; `add` refuses, and a Windows computer that runs
  crew work for you is not guarded.
- **Redaction.** Infinitary cannot replace a result, so a leaked secret is reported, not removed.
- **Prompts, the end of a turn and session start.** Infinitary does not run those hooks, so the
  checkpoint and prompt-secret checks are absent there, and a folder lease is freed by its 15
  minute timeout, not by a session ending.

Git hooks and CI still check what reaches a commit, whoever made it.
