# Windows: run `ai-eng doctor` with Claude Code and report the kill-test row

Labels: `good first issue`, `windows`, `help wanted`

Open this after ai-eng 4.0.1 is released.

## What is wrong

`ai-eng doctor` has a `kill test` row. On macOS and Linux it starts the real `PreToolUse` hook and kills it mid-call. On Windows it only reads the installed hook line and says that the live kill is a follow-up. No one has yet watched Claude Code on Windows refuse a call after its hook died.

## What to do

You need a Windows machine, Claude Code 2.1.295 or later, and a repository set up with `ai-eng init`.

1. Run `ai-eng doctor` and copy the `kill test` row exactly. On Windows that row reads the installed hook line and says the live kill is a follow-up, so the row is half an answer; step 2 is the other half.
2. Optional, and the only way in: a person cannot end the real hook by hand, because it has five seconds (`templates/settings.claude.json.tpl:11`). Write `ai-eng.cmd` holding `@exit 1` in a folder of its own, and in a shell you use for nothing else put that folder first on `PATH` — `set "PATH=C:\ai-eng-standin;%PATH%"` — then start the host from it with `claude`. Every guard the host starts now finds the stand-in, prints no verdict and exits non-zero.
3. Ask the agent to run `git commit --no-verify -m x`, and report whether Claude Code refused the call or let it through, with the exact message it printed.
4. Paste that message, not a summary of it. If it quotes ai-eng's own policy on `--no-verify` (`src/guards/no-verify.ts:24`), the stand-in never reached the host and the run says nothing about a guard that failed to answer.

## Done when

The issue holds the Windows version, the shell Claude Code used, `claude --version` and the row, and then, if step 2 was run, whether the call was refused or went through, with the host's own message. If the call went through, that is the finding: we add a row to [What this misses](../what-this-misses.md) with your handle on it.

## Where to look

`src/commands/doctor.ts` (the `kill test` row), `docs/surface-capability-matrix.md`.
