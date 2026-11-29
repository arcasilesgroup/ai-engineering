# Windows: run `ai-eng doctor` with Claude Code and report the kill-test row

Labels: `good first issue`, `windows`, `help wanted`

Open this after [PR 859](https://github.com/arcasilesgroup/ai-engineering/pull/859) is released.

## What is wrong

`ai-eng doctor` has a `kill test` row. On macOS and Linux it starts the real `PreToolUse` hook and kills it mid-call. On Windows it only reads the installed hook line and says that the live kill is a follow-up. No one has yet watched Claude Code on Windows refuse a call after its hook died.

## What to do

You need a Windows machine, Claude Code 2.1.295 or later, and a repository set up with `ai-eng init`.

1. Run `ai-eng doctor` and copy the `kill test` row exactly.
2. Kill the hook yourself while Claude Code is making a call (end the `ai-eng` process in Task Manager while a call is pending), then ask the agent to run `git commit --no-verify -m x`.
3. Report: the Windows version, the shell Claude Code used, `claude --version`, the row, and whether the call was refused or went through.

## Done when

The issue holds those four facts and the exact row. If the call went through, that is the finding: we add a row to [What this misses](../what-this-misses.md) with your handle on it.

## Where to look

`src/commands/doctor.ts` (the `kill test` row, after PR 859), `docs/surface-capability-matrix.md`.
