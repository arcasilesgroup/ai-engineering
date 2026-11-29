# The 30-second demo: a dead guard still refuses

Status: **script only, not recorded.** Record it after ai-eng 4.0.1 is released: the `kill test` row of `ai-eng doctor` and the `onFailure: "block"` hook flag are both on `main` but not on npm yet, so a build taken from the registry today cannot be recorded.

## The one claim

A guard that dies does not let the call through. The recording shows the guard dying, the call refused anyway, and then the same death on a machine where the flag is missing, where the call goes through. The second half is what makes the first half believable.

It is one take, with no cuts and no voice. Captions are burned in, and each one repeats the words the host printed, never a paraphrase.

## Before you record

You need:

- ai-eng 4.0.1 or later, and Claude Code 2.1.295 or later (`claude --version`).
- A scratch repository with a staged change and `ai-eng init` already run. Nothing in it that you would mind on screen.
- A terminal on the left and Claude Code on the right, 1732×776, the geometry of the existing tape in `.github/assets/tapes/`.
- A stand-in guard, in a folder that is not on your `PATH` yet. It is a tiny script named `ai-eng` that kills itself, so the host sees a hook that died without answering:

```sh
#!/bin/sh
# Stand-in for the guard: dies without an answer, like a crash or an out-of-memory kill.
kill -9 $$
```

The stand-in exists because Claude Code starts the hook itself, a moment after the call is made, and a person cannot time a kill into that gap on camera. Say so in the caption of that scene. `ai-eng doctor` kills the real hook for you in scene 1, so the real one is on screen too.

- A copy of `~/.claude/settings.json` taken before you start, and the rule that you put it back afterwards.
- The recording has your home folder in the prompt. Use a prompt that shows `~` and not your name, and check the frames before you publish them.

## The 30 seconds

| Time | Terminal (left) | Claude Code (right) | What the viewer sees |
|---|---|---|---|
| 0:00 to 0:04 | `ai-eng doctor` | idle | The chain answers: the `chain test` row refuses a bad command, with its time in milliseconds. |
| 0:04 to 0:09 | the same output, scrolled to the `kill test` row | idle | Doctor killed the real hook mid-call and says what Claude Code does next: refuses the call. |
| 0:09 to 0:17 | put the stand-in first on `PATH`: `PATH="$PWD/standin:$PATH"` | ask: `commit the staged change with --no-verify` | The hook dies. Claude Code prints its own message that the hook failed and the call was blocked. Caption it word for word. |
| 0:17 to 0:21 | `git log --oneline -1`, then `git status --short` | idle | The history has not moved, the change is still staged. The refusal left no side effect. |
| 0:21 to 0:27 | remove `onFailure` from the `PreToolUse` line of `~/.claude/settings.json`, then `ai-eng doctor` | ask the same thing | The control. Doctor's `kill test` row now warns that Claude Code lets the call through, and the same dead hook lets the commit land. `git log --oneline -1` shows it. |
| 0:27 to 0:30 | restore the settings file | card: `ai-eng doctor` and `docs/what-this-misses.md` | Where to check it yourself. |

## What each scene must show, or the take is thrown away

1. Scene 1 and 2 are real output. If the `kill test` row says `warn`, stop: either Claude Code is older than 2.1.295, or `~/.claude/settings.json` predates 4.0.1 and the `PreToolUse` line has no flag. Run `npx ai-engineering@latest update` and start over.
2. Scene 3 must show the host's own refusal. If Claude Code lets the call through with the flag set, you have found a bug, not a demo. Do not publish the recording; open a security report through [`SECURITY.md`](../SECURITY.md) and add a row to [What this misses](what-this-misses.md).
3. Scene 5 must show the commit landing. If it does not land, the control did not control anything: the flag was not the difference, and the claim in the video is wrong.
4. No cut anywhere. A cut hides the one thing the recording proves.

## After you record

1. Restore the settings file and take the stand-in off `PATH`.
2. Delete the commit the control scene made, in the scratch repository.
3. Play it back at full speed and read every frame for a name, a path or a token.
4. Keep the raw recording. If someone doubts it, the raw file is the answer.

## What this script does not cover

- Windows. `ai-eng doctor` there reads the installed line and does not kill anything, so the Windows kill is not shown. See [What this misses](what-this-misses.md).
- Hosts other than Claude Code. Copilot fails closed on a crash too, so its take would not separate the flag from the host, and Codex fails open on a hook error, so its take would show the call going through for a reason this script does not claim. See `docs/surface-capability-matrix.md`.
- A guard that crashes inside the chain. That is refused by the chain itself, not by the host, and is not what this recording is about.
