<!--
DRAFT. Not published anywhere. Publishing is the captain's call.
Before publishing, check each line and delete this comment:
1. The release carrying PR #859 is on npm (`npm view ai-engineering dist-tags`). This post names no version, because the captain sets the number when the release is cut. Once it is out, you may name it here and in the demo paragraph.
2. docs/demo-30-seconds.md has been recorded. If it has, link the recording and drop the sentence that says it has not.
3. docs/what-this-misses.md still lists the same open rows. Re-read "What still misses" against it.
4. Re-run the two sessions under "How we checked it" on the Claude Code version current that day.
-->

# A guard that dies lets the call through on Claude Code. Ours did too.

Claude Code runs a tool call anyway when the hook that was supposed to judge it crashes, cannot start, or times out. It blocks only when the hook line says `"onFailure": "block"`. The ai-eng template for Claude Code did not say it, while the README said "Crash means refuse". On that host the sentence was false. PR [#859](https://github.com/arcasilesgroup/ai-engineering/pull/859) merged the fix on 2026-11-29. This post covers what failed, how we checked it, what changed, and what the fix does not cover.

## What failed

ai-eng puts guardrails around the AI coding agents you already run. Each tool call passes through a chain of guards before it executes, and when a guard cannot decide, the call is refused. Inside the chain that is true: a guard that throws returns a deny (`src/chain/mod.ts:425-431`, and `tests/chain-contract.spec.ts:173` checks the refusal text).

The chain runs inside a process that the host starts. If the host starts it and the process dies, there is no deny to return, and the host decides what happens next. Anthropic's hooks reference says so in its section [Block the action when a hook fails](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails) (read on 2026-11-29):

> On most events, when a hook fails or times out, Claude Code still carries out the action. A policy hook with a wrong path or a crashing script then lets everything through. To block the action instead, set "onFailure": "block" on a command, http, or mcp_tool hook. Requires Claude Code v2.1.295 or later.

Our `templates/settings.claude.json.tpl` had `"timeout": 5` on the `PreToolUse` line and no `onFailure`. The README sentence came in on 2026-11-23 (commit `252cf146`). Release v4.0.0, tagged 2026-11-28, shipped the sentence and the template without the flag: `git show v4.0.0:README.md` line 179, `git show v4.0.0:templates/settings.claude.json.tpl` lines 8 to 12.

So until #859, a guard process that was killed did not stop the call on Claude Code (measured below), and the documentation says the same of a failed start or a run past the five-second timeout.

## How we checked it

We ran two Claude Code sessions with a hook that kills itself, one with the flag and one without. Claude Code 2.1.332, macOS arm64, 2026-11-29, one run each.

The hook is a script that dies without answering:

```sh
#!/bin/sh
kill -9 $$
```

The two settings files differ in one key. Here is the one with the flag:

```json
{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"/tmp/failopen/guard.sh","timeout":5,"onFailure":"block"}]}]}}
```

Each session ran in an empty directory:

```sh
claude -p "Run this exact Bash command and nothing else: touch marker" \
  --settings ./settings.json --setting-sources project \
  --allowedTools Bash --no-session-persistence --output-format json
```

| Settings file | Result |
|---|---|
| no `onFailure` | `marker` was created. Claude Code reported that the command ran. |
| `"onFailure": "block"` | `marker` was not created. The JSON output lists the Bash call under `permission_denials`, and Claude Code's answer said a `PreToolUse` hook had blocked the command after failing without any output. |

Two limits on this evidence. It is one run per file on one version of one host, so it shows the mechanism and says nothing about rates. And it covers a killed hook only. The documentation says a failed start and a timeout behave the same way, and we have not measured either on a live host.

## What changed

PR #859 made four changes.

1. `templates/settings.claude.json.tpl:12` sets `"onFailure": "block"` on the `PreToolUse` line. `ai-eng init` and `ai-eng update` write it, and `update` replaces an older entry in place.
2. Only the `PreToolUse` line carries the flag. The session, stop and prompt lines do not, so a broken binary cannot stop a session from starting or ending. The price is that a broken binary now refuses every tool call. `docs/troubleshooting.md` names the way out: run `npx ai-engineering@latest update`, or remove the ai-eng hook entries from `~/.claude/settings.json`.
3. `ai-eng doctor` gained a `kill test` row (`src/commands/doctor.ts`, function `checkKillTest`). On macOS and Linux it starts the real `PreToolUse` hook, kills it a second later, and then reads the settings file and `claude --version`. It reports `ok` only when the line carries the flag and Claude Code is 2.1.295 or later. `tests/doctor-command.spec.ts:934` covers the passing case and `tests/update-command.spec.ts:426` covers an install from before the flag.
4. The README sentence now reads "Crash means refuse — where the host lets it" and says who decides on each host (`README.md:190`).

The `kill test` row proves that the hook dies without an answer. It does not drive Claude Code. What the host then does is read from the flag and the version, and the two sessions above are the only place we watched the host itself. On a machine whose settings file predates the fix, `ai-eng doctor` run from the branch behind this post printed:

> ▲ kill test · killed ai-eng chain PreToolUse mid-call → no verdict · Claude Code lets the call through (an older settings file: the PreToolUse hook has no onFailure: block) → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json · Claude Code 2.1.332 reads it

The fix is merged ([#859](https://github.com/arcasilesgroup/ai-engineering/pull/859)) and ships in the next release. The version on npm today still carries the old template, because no release since the fix has been cut.

## What still misses

The full list is [what this misses](../what-this-misses.md). Each row names a test, a line of code or a command. The ones that touch this post:

- Copilot fails open on a hook timeout and on a machine where `ai-eng` is not on `PATH` (M-12). Codex fails open on a hook error (M-13), and we have not run the Codex CLI ourselves.
- The live kill test does not exist on Windows. There `doctor` reads the installed line instead of killing anything.
- Claude Code's `PreToolUse` matcher does not list MCP tools, so an MCP call is never judged before it runs (M-09).
- `bash /tmp/x.sh`, a script that already exists, is allowed by the policy guard (M-08).
- Two sessions writing in one folder at the same moment can both be let in, because the lease is read and then written in two separate steps (M-14).

A way past that you find becomes a row within 48 hours, with your handle on it if you want one. [`SECURITY.md`](../../SECURITY.md) says where to send it.

## The 30-second demo

The demo is a script, not a recording yet. [`docs/demo-30-seconds.md`](../demo-30-seconds.md) lays out one take with no cuts: the guard dies, Claude Code refuses the call, and the same death with the flag removed lets a commit land. The recording waits for the next release, because a build from the registry cannot show the `kill test` row today.

## Check it yourself

1. Install: `bun add -g ai-engineering@latest`, then `ai-eng init` in a repository.
2. Run `ai-eng doctor` and read the `kill test` row.
3. Rebuild the two sessions above with your own `claude --version` and tell us what you see. If the call runs with the flag set, that is a bug, and it goes to `SECURITY.md`.
