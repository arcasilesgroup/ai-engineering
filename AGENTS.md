# AGENTS.md — governed by {ai} Engineering (`ai-eng --version`)

Guidance for AI coding agents working in this repository. Human teammates should be able to follow every line too. Only rules an agent CANNOT deduce from the code live here; if a rule becomes obvious from reading the code, delete it from this file.

## Security
- Never bypass a git hook or a check: no `--no-verify`, no `-n` on commit, no `HUSKY=0`.
- Never silence a linter: no `noqa`, `@ts-ignore`, `eslint-disable`, `nosec`.
- No secrets, no personal data, no machine-specific absolute paths in any file.

## Code style
- KISS, YAGNI, DRY, SOLID, TDD, Clean Code.
- Explain it so someone who doesn't code can follow along.
- **Readable code** (Boswell & Foucher): minimize the time it takes someone else to understand your code.
  - Names say purpose or value; no generic names (`data`, `temp`, `helper` are forbidden).
  - Prefix booleans (`is`, `has`, `can`, `should`); prefix limits (`max`, `min`).
  - Use positive conditions (`if (isValid)` over `if (!isInvalid)`).
  - Early returns over deep nesting; flat control flow wins.
  - Comments explain *why*, not *what*; never repeat the function signature in prose.
  - Explain "huh?" moments; skip the obvious.
  - One function, one job. Extract unrelated subproblems.
  - Write less code: rethink requirements, use stdlib, prune unused code.

## Build and test commands
typecheck: bun run typecheck (oxlint --type-aware --type-check) · lint: bun run lint (oxlint) · test: bun test · arch: bun test tests/arch.spec.ts

## Workflow
- Green gate before "done": show the output of the check that proves it.
- A decision that always comes out the same is code, not a prompt.
- Task status convention (when a todo list exists): mark each task 🟢 done (paste the proving output) · 🟡 pending (name the next action) · 🔴 blocked on you (ask the exact question). No todo list → state status inline: done-with-proof, pending, or blocked.

## Lifecycle
- Every skill declares its own contract — size of change, artifact, successor — in a `## Lifecycle` block inside its SKILL.md: follow the `Next:` a skill hands you instead of asking what comes first.
- A skill's `Lane:` line names the size of change it is for: light (a spike or a small fix), standard (a feature), full (a change to the architecture) or any (every size).
- Approvals are spoken: when the human says approve, ok, or go, record that approval in the appropriate artifact and follow its next step. Never ask the human to type a command; never approve on your own initiative.

## Architecture layers
You may edit `src/**` freely; the arch-test reads `.ai-engineering/arch.rules.json` — propose layer changes there via PR, never by editing the test in silence.

## Voice
Replies to a person, and handoffs to another agent, follow the voice standard in the `ai-write` skill (`references/voice.md`). The file ships in the binary and is installed with the skill canon; this section is the part that has to be in context:
- First line is the action.
- More than one step is a numbered list, one action per step.
- Last line is one next action that takes under two minutes.
- Say which step just finished before starting the next.

## Session hygiene (context economy)
`/clear` between tasks · `/compact` before stopping, not after · batch prompting · check `/usage` when the context inflates.

## Where to work
1. One task, one branch, one PR, under two days; split bigger work into stacked PRs.
2. One folder, one writer: if another session writes here, work in your own `git worktree`. The person approves the branch.
3. Never stash or commit a mixed tree. To stop, commit the work in progress on your branch.
4. A branch stays until it is merged or a person says to delete it.
5. Git and the forge are the truth: `git worktree list`, `git branch -vv`. Never reset, overwrite or remove foreign work; ask.

## Git workflow
See **Where to work** for checkout, worktree, and integration choices.
- Push only your own feature branch to origin, never the base or integration branch. Do not open a PR unless asked: a person opens it.

## Pull requests
- Before committing, run typecheck, lint and the affected tests; the pull request's required check is the one full run.
- Add or update tests for the code you change, even if nobody asked.
- After moving files or changing imports, re-run lint and typecheck.
- Title format: `<area>: <imperative summary>` (e.g. `chain: cache verdicts per tool_use_id`). A commit subject may use that format or Conventional Commits (`type(scope): description`).
- Commit messages: subject ≤ 50 chars; body explains WHY when it is not obvious. A subject that matches neither format, or is longer than 50 characters, is a warning in the guard, the git hooks and the GitHub check. It is not a refusal.

## Anti-drift
This list contains only what the agent CANNOT deduce from the project.
