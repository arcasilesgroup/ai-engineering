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
| `ai-eng chain PreToolUse --surface infinitary` | before commands, edits, reads and searches | refuses the three things the guard stops, with what to do instead |
| `ai-eng chain PostToolUse --surface infinitary` | after commands, edits, reads and fetches | reads results for injected instructions and leaked secrets, and notes what it finds |

Then, in Infinitary: **Settings, General, Hooks**. Turn Hooks on and press **Turn on** on both
ai-eng hooks. Nothing is guarded until you do. After `remove`, turn both off there too:
Infinitary keeps running the copy you approved until you do.

Your own Claude Code sessions read the same file, so they run these hooks as well. The result
does not change; each action starts one more process beside the one you already have.

## If the guard is missing or breaks

The hook refuses an action only when the guard recognises something it must stop. If `ai-eng` is
not installed, not on the path, or ends without an answer, the action runs, and the hook prints:

> ai-engineering could not check this action, so it ran unchecked. Fix: install the guard with
> `npm i -g ai-engineering`, or turn this hook off in Infinitary under Settings, General, Hooks.

A guard that fails inside `ai-eng` lets the call run too, with a note that names the guard.

One case is not ours to change: Infinitary itself refuses a call whose hook runs past its
10 second limit. The hook is asked only about the tools a guard judges, so no other call waits
for it.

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
  end-of-turn and prompt-secret checks are absent there, and the record of who works in a folder
  lapses after 15 minutes, not when a session ends.

Git hooks and CI still check what reaches a commit, whoever made it.
