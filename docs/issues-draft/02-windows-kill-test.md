# Windows: run `ai-eng doctor` with Claude Code and report the kill-test row

Labels: `good first issue`, `windows`, `help wanted`

Open this after ai-eng 4.0.1 is released.

## What is wrong

`ai-eng doctor` has a `kill test` row. On macOS and Linux it starts the real `PreToolUse` hook and kills it mid-call. On Windows it only reads the installed hook line and says that the live kill is a follow-up. No one has yet watched Claude Code on Windows refuse a call after its hook died.

## What to do

You need a Windows machine, Claude Code 2.1.295 or later, and a repository set up with `ai-eng init`.

1. Run `ai-eng doctor` and copy the `kill test` row exactly.
2. Ask the agent to write a new file in the repository, and end the `ai-eng` process in Task Manager (the Details tab) while that call's hook is running. The kill has to land on the same call you report, or the hook that died belongs to something else and the call you describe starts a fresh, healthy one.
3. Say what the host then did with that call: whether the file was written, and the exact message Claude Code printed. If that message quotes ai-eng's own wording, the hook answered after all and the call says nothing about a dead one.
4. Do not reach for `git commit --no-verify` here: the chain refuses that flag whether or not the hook is alive (`src/guards/no-verify.ts:24`), so a refusal of it would be the policy's, not the host's.

## Done when

The issue holds the Windows version, the shell Claude Code used, `claude --version`, the row, whether the file was written, and the host's own message for that call. If the call went through, that is the finding: we add a row to [What this misses](../what-this-misses.md) with your handle on it.

## Where to look

`src/commands/doctor.ts` (the `kill test` row), `docs/surface-capability-matrix.md`.
