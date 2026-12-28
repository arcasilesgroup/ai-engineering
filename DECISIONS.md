# DECISIONS.md

One standing decision per block. Read the one that covers an area before changing it. To reverse a decision, add a new block that supersedes it. Do not edit the old block.

## D-001: ai-engineering governs this repo

Status: Accepted · Date: 2026-09-15

### Context

A repo with no contract leaves every agent to invent its own rules. The same decision, made the same way every time, belongs in code.

### Decision

{ai} Engineering 2.2.0 is installed here: global skill canon, local receipts, git floor on.

### Consequences

- Init, doctor, and the chain are the contract.
- A machine without the canon is not governed.

### Alternatives considered

- **Per-repo copies of the skills:** they drift. Rejected.

## D-002: Governance improves by observability, not by more stoppers

Status: Accepted · Date: 2026-09-20

### Context

The policy guard finished the command-scope half of least agency. Least agency without a record of what was denied is blind. Evidence is in research/001.

### Decision

The next milestone takes research/001 R1 (richer gc aggregate: per guard, tool, and surface, plus a daily series and a baseline-deviation warning) and R2 (a cross-session deny ledger that is signal only, never a verdict). R3, an OTLP alias, stays off unless there is real demand.

### Consequences

- Receipts keep the signal the 30-day sweep used to throw away.
- A repeated deny is reported. It does not become an automatic block.

### Alternatives considered

- **More stoppers:** they hide the pattern. Rejected.

## D-003: Observability ships as signal inside the gc

Status: Accepted · Date: 2026-09-21

### Context

Receipts already carried the story. The 30-day sweep deleted it.

### Decision

R1 and R2 are built: a richer summary.json, a denies.json ledger, and a deviation warning at 3x. R3 (OTLP) and the injection fold-miss stay out until real demand. If after 90 days the ledger recorded zero repeats and doctor flagged zero deviations on this repo, the layer is removed.

### Consequences

- Doctor can say what is being denied, and how often.
- A layer that never fires does not stay as ceremony.

### Alternatives considered

- **Ship OTLP now:** no consumer asked. Rejected.

## D-004: The prompt is the one leak surface gitleaks cannot see

Status: Accepted · Date: 2026-09-22

### Context

Gitleaks sees shaped keys in commits. The floor already blocks those. A secret a person types enters the transcript before any commit exists. After the turn ends, reverting does not take the bytes out of the history.

### Decision

The spoken-secret guard blocks a prompt that carries a low-entropy credential, with advice, and never echoes the value. It runs on UserPromptSubmit where the host exposes that event (Claude Code, Codex). It stays off, with the cause named, where the host ignores the output or has no prompt event (Copilot, Cursor, Oh My Pi, OpenCode, Pi).

### Consequences

- The only window that works is the turn the secret is typed.
- Hosts without a prompt hook are named, not pretended.
- Corrected 2026-11-23: `agy` joined the hosts with no prompt event, measured on 1.5.14. `docs/surface-capability-matrix.md` owns the current list, host by host, with its measurement dates.
- Corrected 2026-12-17: the guard now refuses only high-confidence shapes — a provider token with a known format, a URL/DSN with an inline non-placeholder password, or a standalone unquoted `.env` assignment whose uppercase key ends in an exact secret name (public-by-design keys stay allowed). Those three shapes are refused in any context; spoken phrases, ordinary prose, quoted or embedded assignment examples with benign values, fixtures, partial keys and short or placeholder values stay allowed by design: guessing at ambiguous shapes caused false refusals as costly as the misses it tried to close.
- Corrected 2026-12-19: the guard also reads a tool result on PostToolUse, annotating it and redacting it where the host's hook may replace the tool output. `README.md` owns the behaviour and `docs/surface-capability-matrix.md` owns the hosts.
- Corrected 2026-12-19: the guard gained a pre-tool arm. Before a shell command or file read it refuses only a command, an environment dump or a credential-only file whose single purpose is to show a secret, with a message that names what would be shown and the safe form; a quoted mention and a value passed on without being shown stay allowed. That arm runs on every host whose `PreToolUse` can deny, so only the prompt arm depends on a prompt-submit hook: `docs/surface-capability-matrix.md` owns which host carries which, and `docs/what-this-misses.md` (rows M-22 and M-23) owns what the arm deliberately does not cover.
- Corrected 2026-12-22: the pre-tool arm also refuses a write of an AWS access key into a file, through an edit tool or the shell. AWS's documentation keys and a key the edit only keeps are allowed, and so is searching for a key, which is how a leak is tracked down.
- Corrected 2026-12-22: the pre-tool arm also refuses private files: anything in `~/.ssh` or `~/.gnupg` other than named configuration and public files, a gpg secret-key export, and a `.env` file that holds values, through symbolic links and through pipes that only show or filter. The key folders are closed by default because a private key can have any name; an example `.env` file is refused only when it holds a secret, so defaults such as a port stay readable. The scope policy is unchanged and still allows system reads.
- Corrected 2026-12-23: the arm also judges what is printed without a reader naming the file: the host's `Grep` tool, `find -exec`, `tar` to the screen, the `git` commands that show content, and an interpreter's one-line program. It reads written names only and does not walk a tree: knowing which `.env` files a search would skip means running git on every search, and refusing every search in a folder that holds one would stop ordinary work. A `Grep` call that names no output mode is treated as printing lines, because some hosts print them by default.

### Alternatives considered

- **Scan the transcript later:** the bytes are already stored. Rejected.

## D-005: Bound checkpoint workers to a small deliverable

Status: Accepted · Date: 2026-10-27

### Context

Found during floating-core CP4 on 2026-10-27: the tests-first worker ran for over 7,000 seconds and remained active after 23 tool calls, but had not produced a test file or reported a blocker. The worktree showed only the orchestrator's checkpoint-status edit. The current feature commit was `de296ccc` (CP3 review gate passed). This describes `.ai-engineering/workflow/checkpoints/floating-core.json` CP4, `.ai-engineering/workflow/test-plans/floating-core.json` CP4 cases, and the tests-first steps in `skills/ai-orchestrator/SKILL.md`. It is still true when a checkpoint's test task combines many independent contracts and the worker has no early, checkable deliverable.

Evidence: the worker status reported 7,064 seconds elapsed, 23 tool calls, and no completed turn; `git status --short` showed no CP4 test files.

### Decision

Split broad checkpoint test-writing into bounded deliverables with a clear first artifact and an explicit blocker report. Keep every acceptance case, security check, and required gate; reduce scope by slicing the work, never by dropping coverage or bypassing governance.

### Consequences

- A stalled investigation becomes visible before it consumes a long session.
- More handoffs may be needed, but each has a verifiable result.
- Required coverage and gates remain intact.

### Alternatives considered

- **One comprehensive test-writing assignment:** it obscures stalled scope and delays the first useful result. Rejected.

## D-006: Bound focused checks and verify stalls in a fresh task

Status: Accepted · Date: 2026-10-29

### Context

During floating-core CP17 documentation verification, `cp17-docs-test-check` was still running after 20,496 seconds and 19 tool calls for one focused Bun test. A STOP message was delivered; after another 180 seconds it remained running. No force-cancel was available. This records the observed state and does not infer a runner root cause or claim that the old task stopped. The worktree had only the intended `FILEMAP.md` and `tests/docs-lint.spec.ts` edits.

found: A fresh task ran `bun test ./tests/docs-lint.spec.ts` in 196 ms: 2 passed, 1 failed on stale command references.

commit: `4b9cb17d` (`test(floating-core): CP17 documentation contracts`).

files: `tests/docs-lint.spec.ts`, `FILEMAP.md`, and the CP17 verify entry in `.ai-engineering/workflow/checkpoints/floating-core.json`.

still_true_when: a focused-check task remains active after STOP and no force-cancel is available; a fresh task can run the exact command and provide independent evidence.

### Decision

Give focused-check tasks an explicit time bound and checkable stop condition. If a task remains active after STOP and cannot be force-cancelled, run the exact command in a fresh bounded task; keep the original marked running unless a tool confirms it stopped.

### Consequences

- A focused check can produce independent evidence without waiting indefinitely on an unresponsive task.
- The original task's execution state remains unknown until the runner confirms termination.

### Alternatives considered

- **Treat STOP as proof of termination:** the task still reported running afterward. Rejected.
- **Wait indefinitely for the original task:** no new check result or confirmed stop was available. Rejected.

## D-007: ai-eng merges its hooks into a settings file the person already has

Status: Accepted · Date: 2026-11-07 · Supersedes the 3.0.0 refusal (R38, "when the API cannot make that binding, refuse with a warning")

### Context

3.0.0 refused to write into any existing machine settings file (`~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.copilot/hooks/ai-eng.json`), because the portable filesystem API cannot bind the last identity check and the rename into one operation. Almost everyone who already uses a host has that file, so at a workshop every first install on every OS ended with no hooks while `init` said governance was installed, and `uninstall` could not take the entries back out. The `first-install` CI job reproduces it against the published 3.0.0 on Windows, Linux and macOS.

### Decision

Merge our entries by marker and replace the file with `replaceMachineSettings`: stage a copy beside it (O_EXCL, never through a link, same permission bits), re-check that the file is still byte- and stat-identical to the one read, then rename over it. Still refused: a hard link with a second name, an alias of `machine.json`, a file that changed while staged, a layout the merge would have to reformat. A symlink to a dotfiles repo stays a link and its target is replaced.

### Consequences

- Existing users get hooks on the first run, and uninstall removes them.
- A write that lands between the last check and the rename is lost: in practice the host itself rewriting its settings at that instant. Whoever else can swap that file already owns the person's editor settings.

### Alternatives considered

- **Keep refusing:** no hooks for any existing user is the outcome the product exists to prevent. Rejected.
- **Write in place (2.6.0):** a crash mid-write leaves half a settings file. Rejected.

## D-008: On Windows, init removes npm's ai-eng.ps1

Status: Accepted · Date: 2026-11-07

### Context

`npm install -g` on Windows writes three shims for `ai-eng`: an extensionless one for Git Bash, `ai-eng.cmd` and `ai-eng.ps1`. PowerShell resolves a bare `ai-eng` to the `.ps1` first. The Restricted execution policy that a fresh Windows laptop ships with refuses to load it, and under `powershell -Command` it starts the program with no stdin, so a hook receives an empty payload. Cursor runs hooks in PowerShell, and its hook file lives in the repo, shared by every OS, with no per-OS key; a person typing `ai-eng init` in a PowerShell window hits the same refusal. The `first-install` CI job measured both on windows-latest.

### Decision

`installCanon` (init and update) removes `ai-eng.ps1` from the first PATH directory that holds one, but only when its text launches this package (`ai-engineering/bin/ai-eng.js`) and an `ai-eng.cmd` sits beside it. PowerShell then runs the `.cmd`, which works under any policy and passes stdin through.

### Consequences

- A bare `ai-eng` works in every Windows shell, for hooks and for people.
- npm writes the `.ps1` again on the next install or upgrade; the next init or update removes it again, and the README names the one command that does it.

### Alternatives considered

- **Tell Windows users to install with bun:** true but it does not fix the people who already ran the README's npm line. Rejected as the only answer.
- **Write `ai-eng.cmd` into the repo hook file:** breaks every macOS and Linux teammate. Rejected.

## D-009: `ai-eng update` installs a newer ai-eng, then syncs

Status: Accepted · Date: 2026-11-19

### Context

3.0 removed the `upgrade` verb because it split one job into two commands, and `update` became "sync from the installed binary, zero network". A person who types `ai-eng update` still expects to end on the newest ai-eng, and the old binary can only sync the files it carries. The version notice only showed at the end of `init` and `doctor`, and the agent never heard about a new release at all.

### Decision

One verb. `ai-eng update` reads the registry once (3 s, remembered for 24 h whether it answered or not). When a newer version exists it asks, installs it with the package manager that installed ai-eng (`bun add -g` or `npm install -g`), checks that the `ai-eng` on PATH is the new one, and runs it to do the sync. The sync itself is still offline. With no terminal and no `--yes` it installs nothing and prints the command. Every human verb ends with the version lines, and a `SessionStart` hook (Claude Code, Codex) hands the same lines to the agent from the cache, with no network.

### Consequences

- `update` makes one registry request per run, and the notices one a day at most; offline, both behave exactly as before.
- Trust in the downloaded package stays with bun or npm: ai-eng never downloads or verifies a binary itself.
- An agent is told to ask the person before installing, because it changes ai-eng for every repo on the machine.

### Alternatives considered

- **Bring the `upgrade` verb back:** the two-step split 3.0 removed. Rejected.
- **Download the release binary ourselves:** a second trust path to maintain. Rejected.

## D-010: One task is one lane, and every lane leaves by one of three doors

Status: Accepted · Date: 2026-11-19

### Context

No successful path cleaned up after itself: merged PRs left local branches (`git branch --merged` misses squash and rebase merges), a 54-day stash outlived its branch, and a dead worktree from another host was never pruned. Two sessions sharing a folder depended on an agent noticing the other one, which it cannot.

### Decision

A lane is a branch, its folder and its PR, and its state is computed from git and the forge each time, never stored. `ai-eng work` shows the board; `tidy` removes only a provably landed lane (the forge merged that exact tip, or the base holds it and its remote branch is gone), `park` records a reason and a date in git config, `drop` keeps the tip in `refs/archive/`. The owner's four calls were taken at the proposed defaults: a second session is detected rather than forcing every agent into a worktree, at most 3 active lanes (`[work] max_active`), an orphan after 3 days (`[work] orphan_days`), and cleanup only when provable. A `no-stash` guard denies creating a stash; a session start shows one line about the lanes that need a decision. `ai-git-cleanup` is removed: `tidy` does its job with the right merge test.

### Consequences

- A merged branch disappears in the step that confirms the merge (`/ai-pr`), not weeks later.
- `ai-eng worktree merge` still keeps the folder after a local merge: its retry and race protection need the checkout, so `ai-eng worktree rm` closes that lane.
- The per-folder lease that would make a second session's first write move to a worktree is not built yet; rule 2 is still the agent's to follow.

### Alternatives considered

- **Every agent always in a worktree:** simpler to explain, heavier for the one-session case. Rejected for now.
- **A lanes file:** a second source of truth that drifts from git. Rejected.

## D-011: A folder is held by the session writing in it, for 15 minutes

Status: Accepted · Date: 2026-11-19

### Context

D-010 left lane rule 2 (one folder, one writer) to the agent, which cannot see another session. Two sessions in one checkout is how one session's `git add -A` took another's 34 files.

### Decision

A `lease` guard holds a folder for the session that writes in it: a file edit, or a git command that writes the index, a ref or the tree. Another session's write there is denied and sent to a worktree. The hold lives in the folder's own git directory, lapses after 15 minutes without a write (`[work] lease_minutes`), ends with the holder's `SessionEnd` where the host sends one (Claude Code), and `ai-eng work release` frees it by hand. A host that sends no session id is never judged.

### Consequences

- Reading, testing and building stay free for every session: only writes are held.
- After closing a session on a host with no SessionEnd, the next session waits up to 15 minutes or runs `ai-eng work release`.

### Alternatives considered

- **Every agent always in a worktree:** no hold to wait on, more friction for one session. Rejected by the owner.
- **A shorter or longer window:** 5 minutes lets a pause lose the folder; 60 blocks for nothing. The owner chose 15.

## D-012: init installs the machine side without asking

Status: Accepted · Date: 2026-11-20

### Context

`ai-eng init` asked twice before writing outside the repo: once to install the global canon on a machine without it, and once to add the guard hook to the home-scoped carriers (Claude Code, Pi, Codex, Copilot, OpenCode). A "no" to either left a repo that called itself governed with no guards running in those tools. `update` and `config --add` already wrote the same files without a question, and the carrier merge keeps every setting of the person's own.

### Decision

`init` installs or repairs the canon and writes the home carriers of the picked surfaces every time, with no question. It still asks before creating a git repository in a bare folder and before overwriting an AGENTS.md that is already there: those touch the person's own files.

### Consequences

- A governed repo always has its guards running in the tools it declares.
- A second `init` writes nothing twice: the carrier merge is by marker, and an up-to-date carrier is reported unchanged.

### Alternatives considered

- **Keep the questions with Yes as the default:** one Enter each, and a "no" still produced a repo governed by nothing. Rejected.

## D-013: The binary carries its payload folders as they are

Status: Accepted · Date: 2026-11-20

### Context

Three generated files were committed so the payload could ride inside the binary: `src/assets.ts` (one import per skill and template file), `scripts/.embed/` (`.txt` copies of skill scripts tsc would otherwise resolve) and `skills/.chain-bundle/` (the compiled chain, parked under `skills/` so the walk picked it up). Each change to a skill or to the chain meant regenerating and committing them, a test existed only to catch them stale, and the code skipped dot entries under `skills/` in five places to step around the bundle.

### Decision

`bun build --compile --asset <folder>` embeds `skills/`, `agents/`, `templates/` and `generated/` at their own relative paths, and `src/embed.ts` reads them by path: beside the binary's entry inside Bun's embedded filesystem when compiled, one level above `src/` from source. The tracked files are the one source of truth. The chain bundle is built into the ignored `generated/` folder by every compile, every `bun test` and every `npm pack`, and is never committed. Approved by the owner on 2026-11-20.

### Consequences

- Editing a skill or template needs no regeneration step; nothing generated is in git.
- The payload root cannot come from `import.meta.dir`: `--bytecode` freezes it to the build machine's path. It comes from `Bun.main` when the binary carries embedded files.
- The prepack script must stay silent on stdout, because the release job parses `npm pack --json`.

### Alternatives considered

- **Keep the generated registry, move the bundle out of `skills/`:** fixes the misplaced folder and keeps two committed generated files. Rejected.

## D-014: Layer rules are proposed by a skill, for the language's own tool

Status: Accepted · Date: 2026-11-20 · Amended by D-023

### Context

`init` wrote the same empty `.ai-engineering/arch.rules.json` into every repo, and nothing outside this repository ever read it: the only reader was ai-engineering's own `tests/arch.spec.ts`. `doctor` reported "active" once a `src/` folder existed, with no rule in the file, and "bootstrap mode" for ever in a repo whose code is not under `src/`. The AGENTS.md template promised an arch test the project did not have.

### Decision

`init` no longer writes `arch.rules.json`. Layer rules belong to the standard tool of the language (dependency-cruiser, import-linter, depguard in golangci-lint), and `/ai-config-to-project` proposes them from the real dependency graph, the stack's guidelines and the project's own documents; the person applies them. `doctor` recognises those tools, says nothing is wrong in a repo with no code yet, and points a repo with code and no rules at the skill. `update` retires the seeded file while it is untouched and keeps one a person edited. Approved by the owner on 2026-11-20.

### Consequences

- No deterministic layer engine to maintain inside ai-eng; each language keeps its own.
- A JavaScript project's `arch` script runs in the ai-eng check workflow; other languages run their tool in a CI step of their own.
- This repository keeps `tests/arch.spec.ts` and its non-empty `arch.rules.json`, which `doctor` still counts as rules.

### Alternatives considered

- **A new arch verb in the CLI, with scanners per language and a `--suggest` mode:** deterministic, and a second implementation of what each language's tool already does, with the judgement of choosing layers still missing. Rejected by the owner.

## D-015: One refresh skill, verify lanes inside ai-verify, lanes that close themselves

Status: Accepted · Date: 2026-11-20

### Context

Two skills kept one repository's guidance in line with its tree: `ai-agents-md` for the instruction files and `ai-config-to-project` for the governance files, and the second ended in an `adapt apply` verb that always refused because a hash an agent writes cannot prove a person approved anything. Twelve verification skills without the `ai-` prefix are the tiers `ai-verify` routes to, installed as top-level skills. And a landed branch stays on the board until someone runs `ai-eng work tidy`: a squash merge without `gh`, or a merge done in the forge's web page, is never seen as landed.

### Decision

The owner approved the plan on 2026-11-20:

1. `ai-agents-md` and `ai-config-to-project` become one manual skill, `ai-refresh-project`, and the `adapt` verb is deleted with its hash ritual.
2. The twelve unprefixed verification skills move inside `ai-verify` as its lanes, unmerged and unpruned; a later verify study decides what survives.
3. Claude Code reads AGENTS.md when there is no CLAUDE.md, so no `@AGENTS.md` bridge is added.
4. When a session opens, a branch whose landing is proven is deleted without asking: its tip is kept in `refs/archive/` first, a worktree with uncommitted changes is never touched, and the session is told in one line.

### Consequences

- Refreshing a project is one door, run by name, with every governance change on a page the person applies.
- The skills list shrinks by thirteen entries without losing a lane's content.
- The board shows only work that is still open.

### Alternatives considered

- **Warn at session start and leave deleting to `ai-eng work tidy`:** nothing goes without a command, and landed branches pile up until someone remembers. Rejected by the owner.

## D-016: One resumed builder, one review

Status: Accepted · Date: 2026-11-22 · Supersedes the handoff-multiplication consequence of D-005

### Context

Across 15 orchestrator sessions the archive shows 469 checkpoint launches. 42% repeat a stage already launched. OMP's child workers spent 28.6 active hours; 10.5 of those hours are the repeat. Review averaged 19 minutes of reading. The behavior gate averaged 3.7 minutes and almost never edited. A fresh agent re-reads the repo, including the 1,934-line learnings log, before it writes. D-005 still holds that a checkpoint must produce a checkable artifact and must not drop acceptance cases. The separate test, behavior, and debate agents were the handoffs, not the coverage.

### Decision

One builder is resumed for tests, implementation, verify, and the single fix. Its verify receipt is the behavior gate. One new reviewer judges the diff for one round; a blocker or major gets one fix and one re-check, then the run stops. The parent ends the turn when the checkpoint passes. Rules are pasted into the prompt. Security runs only when the diff touches auth, SQL, migrations, or workflows.

### Consequences

- A checkpoint costs one builder context plus one short review, and resume does not re-read the tree.
- A failed fix stops for a person instead of relaunching the stage.
- Acceptance cases, the checkpoint file, the commit, and the human app review stay.

### Alternatives considered

- **Keep a fresh agent per gate and a four-round debate:** measured at about 3.3 times the launches of one builder plus one review. Rejected.
- **Drop the reviewer:** the builder would mark its own homework. Rejected.

## D-017: One shell reader, and every guard is a predicate over its model

Status: Accepted · Date: 2026-11-27

### Context

Three guards read the shell their own way. `shell.ts` owned the grammar, and `policy.ts`, `self-protect.ts` and `checkpoint.ts` each carried a copy: a redirection regular expression per module, a second command-separator splitter, a reader table and a command-prefix list that had already drifted (`checkpoint.ts` knew five prefixes fewer). Every critical hole an outside audit reproduced was that divergence doing its work: `bash -c "rm -rf /etc/nginx"` was denied by one guard and allowed by the classifier, and a `NAME=literal` expansion reached `/etc/hosts` the same way. The cost of the duplication is not the duplicated lines, it is that a guard's blindness is invisible to the guard next to it.

### Decision

`src/guards/shell.ts` owns the shell: one parse produces one typed command model (`readCommands`, plus `commandOf`/`withWords` for a caller that has already resolved variables), where each command carries its words as written and as the program receives them, its redirections, its verb past the wrappers, and the files it reads and writes. The guards ask predicates over that model and own no grammar of their own. The reader and prefix tables live there too, one table per question a guard asks (what prints a file, what only reads its operands). `tests/one-shell-reader.spec.ts` fails if a second redirection grammar, separator grammar, reader table or prefix table appears outside `shell.ts`.

### Consequences

- A construct one guard reads is a construct every guard reads; `-c` programs, heredoc bodies and `NAME=value` expansions reach the classifier and self-protect through the same words.
- An allow-path can no longer be opened by editing one guard's copy of the grammar.
- The classifier's cost stays where it was (10-40 ms per guarded call; no network, no subprocess).
- A new command vocabulary is added once, in `shell.ts`, not in four modules.

### Alternatives considered

- **Fix the two allow-paths in the classifier and leave the copies:** that is what had already been done twice before the audit, and each fix moved the divergence rather than removing it. Rejected.
- **A shared lint rule instead of a test:** an unused import is invisible to lint when the copy is still used inside its module. Only a test that reads the tree and fails on the declaration catches it. Rejected.

## D-018: FILEMAP's source tree is generated from the tree

Status: Accepted · Date: 2026-11-28

### Context

FILEMAP.md asked to be updated whenever files are added, moved or removed, and the list it promised fell 47 files behind `src/` and `scripts/`. A list copied by hand is a cache of the tree (LEARNINGS R7), and the quality review of 2026-11-27 named the drift. Two entries also survived that no longer existed.

### Decision

`scripts/filemap.ts` generates the tree between FILEMAP.md's two markers from the files on disk under those folders, with one hand-written description per file. Installs, build output, dot files and dot directories, and the local files a toolchain drops are skipped, which is what stands in for git's ignore rules. `bun run filemap` rewrites it, refusing to write while a file is undescribed or a description names something removed; `tests/filemap.spec.ts` compares the block it renders byte for byte with the committed file. Everything outside the markers stays hand-written.

### Consequences

- A source file added without a description fails the suite instead of silently missing from the map.
- The source half of FILEMAP.md can no longer drift from the tree, and the description table is the one place to read what a module is for.
- The hand-written half (docs, tests, skills, templates) still needs a person, and the suite does not check it.

### Alternatives considered

- **Complete the list by hand:** it drifts again on the next file, which is the failure this decision answers. Rejected.
- **Keep only folders:** loses the per-file detail that made the map worth reading. Rejected.

## D-019: A rule switches on by a fact read from the tree, not by a file to write

Status: Accepted · Date: 2026-12-14

### Context

The `a11y` job needed a `web-floor.config.*` before `ai-eng init` would write it, and no repository ever wrote one, so no repository was measured. A switch nobody flips is not an opt-in; it is an absence nobody reports.

### Decision

`hasWebUi`, decided by `webFloorStanding`, writes the job only where that job can open a page: an `index.html` at the root, a built page git tracks in an output folder, the project's own `a11y`/`web:floor`/`web-floor` script, a server framework in the manifest together with the `start` script the job serves it through, a site generator with a `build` script the job runs into a folder it searches, a base URL in `web-floor.config.json` the runner can reach, or a floor config module (`.js`, `.mjs`, `.ts`) the job loads. The built page is read through `git ls-files`, so output a local build left behind and git ignores decides nothing; every other fact is a file in the working tree. `public` is an output folder only for a site with no `package.json`, because an app keeps its static assets there. A floor config stays as an optional override of what the run measures: a base the job can open, or a config module, makes it the switch. The job measures one source, in one order: the base a `web-floor.config.json` declares, else the app the `start` script serves, else — only with no `start` script — the pages the build left where the job looks, else the root `index.html` of a tree no framework or bundler owns. A start script runs once, and one that does not answer fails the job with the fix to make rather than falling back to a static page, so a green run always measured the app doctor named. A framework name alone selects nothing: a server framework without `start`, a generator without `build` and a start script with nothing to serve all render no page the job could measure. Two kinds of tree are not detected at all, because a red job on every push teaches a project to ignore the gate: a stack whose presets leave no page the job can open, and a site only its generator's own config names (`hugo.toml`, `_config.yml`, a `config.toml` beside `content/`), where the job can run no generator and a script it asks for would remove the very detection. A detected project no path reaches fails the job with the gap named, and doctor warns about what it cannot confirm before CI does.

### Consequences

- A web project receives the job on its next `ai-eng update`, and a project that renders nothing keeps its gate byte for byte.
- `ai-eng doctor` and `ai-eng init` read one function that answers both questions — the evidence a tree gives, whether its job has a page to open, and which source it measures — so the two cannot disagree about a tree. A page is a floor script, a `start` script alongside a framework or a page, a `web-floor.config.json` base the runner can reach, a tracked built page, a site generator whose own `build` script writes into a folder the job searches, or the root `index.html` of a tree no framework or bundler owns. Doctor warns that it cannot confirm a page a module config might set, and names a server framework with no `start` script for the job to serve.
- A stack detection misses is measured by nobody; the fix belongs in the detector, not in a repository's config.

### Alternatives considered

- **Keep the config as the opt-in and write one from `ai-eng init`:** a generated file that only repeats what the tree already says, and one that can drift from it. Rejected.
- **Detect at CI time from the runner instead of in the template:** the gate would carry a rule that the binary cannot explain or doctor check. Rejected.

## D-020: A governed repository nested in another resolves its own root

Status: Accepted · Date: 2026-12-14

### Context

`repoRoot()` preferred the outermost governed ancestor, and `.github/workflows/platforms.yml` built its demo outside the checkout because of it. The rule was written so a nested `.git` could not escape its repository's policy, and it did that — at the price of the opposite error: a repository that declares itself, sitting inside another governed repository, was governed by its host's config.toml and its host's hooks, so its own declaration was never read.

### Decision

`repoRoot()` answers with the nearest ancestor that is a repository (a `.git`) and declares itself governed. A folder that declares nothing, or declares itself without being a repository, is still judged by the nearest governed repository above it. So a governed repository nested inside another resolves its own root, while an undeclared checkout, or a declared subfolder, inside a governed repository stays under that repository's policy. With no governed repository above it, the nearest declared folder answers for itself, and a tree with no declaration anywhere above it keeps its nearest repository boundary, as before. A nested governed root may tighten what an ancestor governed root enforces, never relax it: every call is judged under the chosen root and each governed ancestor above it, so the ancestor's guards, policy mode, `local_rules`, loop limits and overrides stay in force, and the nested root's own stricter rules apply on top. `tests/repo-root-precedence.spec.ts` pins these cases plus the platforms demo.

### Consequences

- `ai-eng doctor` in a nested governed repository names and judges that repository; its receipts and its git floor live there.
- A vendored checkout with its own `.git` and no config.toml is still governed by the repository that contains it: the hole the old rule closed stays closed.
- A declared subfolder with no `.git` owns no git toplevel: the host's floor judges its commits, so the chain reads the host's overrides, receipts and protected files from it too, and `init --surface` there is refused rather than rewriting the host.
- `init --surface` in a nested governed repository now changes that repository's declaration instead of refusing, and the host repository keeps its bytes.
- `AI_ENG_HOME` is refused anywhere inside the outermost repository or declaration around the call, not only inside the governing root: a nested repository's `.env` cannot point the machine home into its host's checkout (LOGIC-003).
- A nested governed repository still cannot write the guard state an ancestor governed checkout keeps: the ancestor's `.ai-engineering/receipts`, its one-writer lease file, its `.ai-engineering/cache/checkpoint-stop`, its approved contract once its lock pins it (`.ai-engineering/spec.html`) and the surface settings files that arm its hooks (such as `.claude/settings.json`).
- A nested governed root may tighten what an ancestor governed root enforces, never relax it: the chain judges every call under the chosen root and each governed ancestor above it, so the ancestor's guards, its policy mode, its `local_rules`, its loop limits and its overrides stay in force, and the nested root's `overrides.toml`, a looser `guards.policy_mode` or a thinner `local_rules` cannot switch off or weaken anything the ancestor enforces. A governed repository cloned into an undeclared folder, added as a submodule or extracted from an archive becomes such a nested root and answers to both.
- A nested `.git` created in a folder below a governed root, directly or indirectly, is allowed: `self-protect` does not interpret shell verbs to refuse it, and creating one moves only the session's own root. The folder becomes a nested root bounded by the rule above: every governed ancestor still enforces its guards, policy mode, `local_rules`, loop limits and overrides, and the nested root can only tighten them. `ai-eng init` in a subfolder creates a repository only where the folder declares nothing; where the folder already declares itself, `initMain` hands off to `update` without running `git init`, so that folder gains no `.git`.
- The platforms demo still runs outside the checkout, now because §18 H2 is `init` on a folder nothing governs: inside the checkout the folder already inherits its policy before `init`, and `init`, which runs `git init` first, would make it a repository nested inside the CI checkout.

### Alternatives considered

- **Keep outermost and special-case doctor:** the precedence would then be two rules in two places, and the hook path would still judge the host. Rejected.
- **Nearest `.git`, full stop:** it makes the vendored checkout an ungoverned island, which is a governance hole rather than a convenience. Rejected.

## D-021: The npm package carries the release binary for the host that packs it

Status: Accepted · Date: 2026-12-14 · Amended by D-024, D-025

### Context

Every governed tool call pays the npm entry, and the npm entry was source-only: `bin/ai-eng.js` started Bun to load the TypeScript module graph, 37-39 ms p50 and 40-42 ms p95 for `ai-eng chain PreToolUse`, of which about 35 ms was starting the program and 2.6 ms was the guards themselves. The compiled release binary already exists and is already built for eight targets, and calling it directly costs about 12 ms against the same work. Eight `ai-engineering-<target>` platform packages were tried and removed in 2.5.0: OIDC trusted publishing cannot create a package, so every publish died with ENEEDAUTH and every install warned 404.

### Decision

`prepack` runs `scripts/pack-binary.ts`, which compiles the packing host's release binary with `scripts/build.ts --target bun-<target>` and stages it in `prebuilt/` beside the stamp that names the version in `package.json`; `files` ships that folder. `bin/ai-eng.js` runs `prebuilt/ai-eng-<target>` when its stamp matches the manifest, and falls back to the source under Bun otherwise — including when the host cannot spawn or execute the binary (`run.error` or `SIGILL`) — so a machine whose target or CPU cannot run the packed binary runs slower, never wrong. `dist/` is still refused in an installed package: the tarball ships no `dist/`, so bytes there are from another build.

On a machine where the package carries its binary and `ai-eng` on `PATH` resolves to that installed package's `bin/ai-eng.js` (never a transient `npx`/`bunx` or project-local `node_modules/.bin` copy), the hook lines `ai-eng init` writes call `prebuilt/ai-eng-<target>` by its quoted path, so a governed tool call starts no Bun at all; everywhere else they call `ai-eng`, and the launcher decides.

`bun run bench` becomes a gate on CPU time over 200 calls:
- Blocking in the required `check` job: 10 ms p95 for the chain in process (`bun run bench`) and 12 ms p95 for the chain over bare process start (`bun run bench --binary <path> --overhead-only`, comparing `chain PreToolUse` against `--version`), with a planted 20 ms delay failing the gate.
- In a separate non-required CI job (`installed-speed`): the installed hook path's total ceiling is amended to 35 ms CPU p95 (`bun run bench --binary <path>`, read from each child's rusage), so runner startup variance never blocks PRs or releases while still printing the total and breakdown.

The wall clock is printed and never asserted, because a wall-clock budget in the suite failed whenever the machine was busy. On Windows, whose process times tick every 15.6 ms, the gate reads the mean of the 200 calls instead of the p95.

### Consequences

- `ai-eng chain PreToolUse` through the installed hook line costs one compiled process instead of one Bun start plus the module graph.
- On a Mac (arm64), the installed hook path measured 26.8, 26.9 and 31.1 ms CPU p95 over 200 calls: bare process start (`--version`) alone costs 12.6 ms at the median and 15.9 ms at p95, plus about 7 ms of chain. That fits the amended 35 ms installed-path ceiling and the 12 ms chain-over-bare-start gate. The 15 ms per-tool-call budget in design section 7.3 stays the v6 target; reaching it requires reducing compiled-binary startup cost, which this decision does not change.
- The tarball grows from under 1 MB to about 42 MB packed, 94 MB unpacked, and `scripts/packed-binary.ts` holds those as budgets a reviewer can see being raised.
- The binary is the one directory a supply chain can swap for stale bytes, so the stamp is checked twice: by the launcher before it runs anything, and by the package gate before a release publishes.

### Alternatives considered

- **One npm package per target, as optionalDependencies:** the 2.5.0 failure above. Rejected.
- **All eight binaries in one tarball:** eight machines' worth of dead weight in every download. Rejected.
- **No binary, keep the source:** the hook stays at 37-42 ms per tool call. Rejected.

## D-022: The rules command reads the pinned catalogue

Status: Accepted · Date: 2026-12-19

### Context

V1-03 published `@arcasiles/engineering-rules` 1.0.0. Copying those rules into this repository would make two catalogues, and fetching them when the command runs would make `ai-eng rules` fail offline.

### Decision

`ai-eng rules` imports that package's JSON, pinned to 1.0.0, so the binary carries the catalogue. It lists each rule's id, level and source, and `rules explain <id>` prints one record. It does not add `rules suggest`, and it does not change a rule.

### Consequences

- The command works with no network, including from the compiled binary.
- A newer catalogue is a dependency bump, reviewed like any other dependency.

### Alternatives considered

- **Copy the JSON into src/:** the copy drifts from the package the moment either side edits. Rejected.
- **Fetch the catalogue when the command runs:** an offline checkout could not explain a rule. Rejected.

## D-023: Layer rules are found and run for Rust and .NET too

Status: Accepted · Date: 2026-12-19

### Context

D-014 named three tools (dependency-cruiser, import-linter, depguard) and left every other language to run its own tool in a CI step of its own. Rust projects declare their layers as cargo-deny `[bans]` `wrappers` in `deny.toml`, and .NET projects as an ArchUnitNET test project, and neither was found, protected, or run.

### Decision

`archRules` finds the layer rules of Rust (`[bans]` `wrappers` in `deny.toml`) and .NET (an ArchUnitNET test project) the same way it finds dependency-cruiser's config, and `doctor`, `init` and the Stop hook all ask that one function. The generated CI workflow runs the project's own tool for those stacks — the pinned cargo-deny binary for Rust, `dotnet test` on the discovered test project for .NET — and the Stop hook runs them inside its existing 20 s budget, `dotnet test` on the ArchUnitNET project after the stack build (amended by V2-03). ai-engineering still keeps no layer engine and generates no rules: the rules stay in the project's own tool configuration, proposed by `/ai-refresh-project`.

### Consequences

- The dependency-cruiser config, `deny.toml` `[bans]` rules and the ArchUnitNET test project's references and assertions are protected settings, judged against HEAD.
- A planted layer violation fails Stop for JavaScript, Rust and .NET and CI for Rust and .NET; the .NET architecture test runs at Stop after the build inside the same 20 s budget (amended by V2-03).
- A repository with rules for more than one stack sees only the first matching stack at Stop and in CI, a known limit recorded in `docs/what-this-misses.md`.

### Alternatives considered

- **A generated architecture test and a second rule declaration inside ai-eng:** repeats the layer engine D-014 rejected. Rejected.

## D-024: The npm package carries linux-x64 and darwin-arm64

Status: Accepted · Date: 2026-12-19 · Amends D-021

### Context

D-021 put one binary in the tarball: the one the packing host compiled. The release packs on Linux x64, so an Apple silicon Mac installed the source and started Bun on every hook, 37-42 ms against 12-13 ms for the compiled binary. A package per target still cannot be created by trusted publishing, which is why D-021 rejected it. All eight binaries in one tarball is still eight machines of dead weight.

### Decision

The one tarball carries two binaries, `linux-x64` and `darwin-arm64`, each with the stamp that names this package.json. `scripts/packed-binary.ts` is the one list of those targets. A developer `npm pack` still stages only the host's binary. The release job stages the darwin-arm64 binary the same run already built, signed and attested on macOS; it does not cross-compile a second one. Every other machine runs the source, as D-021 already says.

### Consequences

- `npm install -g ai-engineering` and `ai-eng init` on Apple silicon write hook lines that call `prebuilt/ai-eng-darwin-arm64`.
- The tarball measured on 2026-12-19 is 99,237,192 bytes packed and 215,821,143 bytes unpacked. The budgets in `scripts/packed-binary.ts` are 128 MB and 256 MB.

### Alternatives considered

- **Cross-compile darwin-arm64 on the Linux packer:** that binary would not be the signed, attested one the macOS build leg already produced. Rejected.
- **A package per target:** trusted publishing cannot create a package. Rejected, as in D-021.

## D-025: The chain's budget is judged at one reference speed

Status: Accepted · Date: 2026-12-22 · Amends D-021

### Context

D-021 gates what the chain adds over a bare process start at 12 ms CPU p95. That number followed the runner more than the change. In 486 readings from 300 past CI runs it went from 5.95 to 15.71 ms with a median of 9.12, 18 readings were at or over 12 ms, and one commit read 8.59 ms on one runner and 14.16 ms on another. The reading rose and fell with the bare process start beside it (correlation 0.93), so it was the runner's speed and not sampling noise: more samples would have repeated the same answer. The budget failed changes that touched only documents, and on a fast runner it would have passed a chain that really was slower.

The chain also had time to give back. The guards each parsed the same command again: one `echo` was read 38 times.

### Decision

The budget stays 12.0 ms and the checks that assert it stay the same. Two things change.

The shell reader in `src/guards/shell.ts` keeps up to 512 readings, so the guards that ask about one command share one parse instead of repeating it, and hands every guard the same frozen reading. Past 512 distinct texts it empties and reads again. The seven places in the guards that call the word splitter `shellWords` directly still split for themselves. A guard that tried to edit it throws, and a guard that throws denies.

On Linux, `bun run bench --binary` also times Bun starting on an empty script, between the other two samples, and multiplies what the chain added by the reference start (5.0 ms, the median runner) over the start it measured. Bun's own start runs none of this repository's code, so a change cannot move it. The line prints the verdict's number and the uncorrected one beside it.

### Consequences

- On 26 GitHub runners the shared reading took the median from 10.47 to 7.61 ms before any correction, and the slowest runner from 13.76 to 9.73 ms.
- At the reference speed this chain read between 5.8 and 8.8 ms on all 26. The same chain slowed down on purpose read between 12.2 and 17.8 ms on the 12 runners that tried it, over the budget on every one; on two of them it had read 10.21 and 10.96 ms uncorrected, which the old gate passed.
- Those runs used an earlier form of the sharing. The form that shipped cost 0.1 ms more at the median of 200 calls on a Mac: 20.30 ms against 20.20 ms, with 22.55 ms before either. On CI it read between 7.5 and 8.7 ms at the reference speed in four readings.
- The correction about halves the spread between runners and does not remove it: starting Bun follows a runner's speed closely, not exactly.
- The reference belongs to the Bun version CI pins. A new Bun version can start faster or slower, so its start is measured again then.
- A Mac starts Bun slower than the reference runner and still runs the chain faster, so its start does not say how fast the chain runs. Outside Linux the reading is judged as measured.
- The 35 ms ceiling on the whole installed hook stays uncorrected in its non-required job: it is a promise about what a person's machine pays.

### Alternatives considered

- **A higher budget, or a check that may fail:** it would hide the slowdowns the gate exists to catch. Rejected.
- **More samples:** they narrow the noise within one runner, and the spread is between runners. Rejected.
- **The binary's own bare start as the measure of speed:** it follows the runner more closely, and it is this repository's code: a change that slowed the start would loosen the chain's gate. Rejected.
- **Build the base commit too and compare the two:** each change could add a little and pass, and no single number would hold the total. Rejected.

## D-026: A write is judged by the file it lands on, and two things are never the agent's to do

Status: Accepted · Date: 2026-12-22

### Context

The guards judged a path by its spelling. A link with an ordinary name led a write into a git hook, the governance folder or a system file, also when the same command made the link first. The files where a person says how their agents must work were ordinary files, and nothing stopped a force push to the main branch.

### Decision

Before deciding, the guards resolve where a path really lands, following links that exist and links the command creates before it writes. The walk is our own: `realpath` fails on a link to a file that is not there yet and folds `link/..` before following the link. `self-protect` also refuses a write to the person's policy files (Infinitary's `knowledge` folder and `~/.arcasiles/**/memory/captain.md`) and a force push to `main` or `master`. Both checks sit in `self-protect` rather than in a new guard, so no exception in `overrides.toml` reaches them.

### Consequences

- An agent proposes a policy change and a person applies it.
- A force push to any other branch stays allowed: a rebase needs it.
- The guards read the command text, so the limits in `docs/what-this-misses.md` remain.

### Alternatives considered

- **`realpath` alone:** it cannot see a link to a missing file or a link the command has not created yet. Rejected.
- **A new guard for the force push:** it would be one more guard to register on every host for one refusal. Rejected.

## D-027: A Grok Build call is known by its payload, and a tool name nobody measured is judged by what it carries

Status: Accepted · Date: 2026-12-23

### Context

Grok Build installs itself as `cursor-agent` and does not run the hooks of `.cursor/hooks.json`. It does run the hooks of `~/.claude/settings.json`, and the calls we deny still went through: the chain read Grok's calls as Claude Code's, Grok names its shell `run_terminal_command`, and a name the chain does not know is allowed without a word.

Two questions followed. How does the chain know that Grok sent a call, when the hook line may be Claude Code's? And what happens to a tool name nobody measured, on a program that updates itself?

### Decision

Grok's own event names, such as `pre_tool_use` under `hookEventName`, tell the chain who sent the call, whichever hook file started it. The names measured on Grok Build 2.0.13 map to the names the guards read.

On Grok Build, a name outside that map is judged by what the call carries: a `command` as a shell command, a file path as a write. A call with neither is allowed by the guards that judge a command or a path; the loop guard still counts it, and the receipt keeps its name.

Grok Build is not a new surface. Its hook file, `~/.grok/hooks/ai-eng.json`, belongs to `cursor`, because a person who enables `cursor` may have either program behind `cursor-agent`.

### Consequences

- The guards judge Grok's calls with the `cursor` surface alone, with the `claude-code` surface alone, and with both. Grok runs a command that two files name once.
- A new Grok tool that only reads a file by path is judged as a write until it is mapped, so reading a governed file with it is refused. That is the safer mistake.
- The other hosts keep their answer for an unknown name: Copilot refuses it and the rest allow it. Their tool names were measured on hosts where people add tools of their own, and refusing one of those calls is a new blocking rule, which needs a major version.

### Alternatives considered

- **A hook file in the project's `.grok/hooks/`:** it adds one more file to every repository and runs only in a trusted folder, headless runs included. Rejected.
- **`--surface grok-build` in the hook line:** Grok would run that line and Claude Code's as two commands, and Claude Code's line would still not know who sent the call. Rejected.
- **Refuse every unknown name on Grok Build:** one renamed or added tool would stop the session until our next release. Rejected.
- **Allow every unknown name:** this is how the calls got through. Rejected.

## D-028: A pull request runs the suite once, and the rest runs each night and before a release

Accepted. Replaces where D-025's speed gates run; their budgets are unchanged.

### Context

A pull request ran the whole suite five times (the Linux check, this repository's own gate, and macOS, Windows and Linux again), and each branch push ran most of it a second time. It also waited for speed, browser, dependency and code scans that can fail with no code change.

### Decision

A pull request waits for typecheck, lint, the layer test, build, one full Linux run and the secret scan (`check.yml`). It also waits for Windows or macOS when a changed line or code path names that system; a change to the system workflows, their scripts or the pinned versions runs both (`scripts/system-scope.ts`, required check `systems`). Every system, the speed gates, the browser gate and the dependency and code scans run each night (`scheduled.yml`), mutation on its own nightly, and `release.yml` runs both on the revision it ships. A failed night opens one issue with its log. No test is removed.

### Consequences

- A change that breaks another system without naming it in a changed line is found that night, after merge, and at the latest by the release.
- A speed regression or a new advisory reaches main and is reported the next day.
- A release takes as long as the whole mutation campaign when little of it is cached.

### Alternatives considered

- **Run a system whenever a changed file mentions it anywhere:** 37 of the last 46 code changes would have run one. Rejected.
- **Keep the scans on pull requests as optional checks:** an optional check is still waited for. Rejected.

## D-029: The guard stops three things, and a guard that cannot decide stops nothing

Status: Accepted · Date: 2026-12-25 · Supersedes D-011 and D-026 · Amends D-004, D-017, D-020, D-025 and D-027

### Context

A replay of 33,450 tool calls from real work showed 4,720 refusals, about one call in seven. Nearly all of them were ordinary work: a read of the settings folder, a command the shell reader could not follow, a repeated check, a document that quotes an attack. An agent that is refused tries another spelling, so each false refusal cost several calls and stopped nothing.

### Decision

A call is refused only when a guard recognises one of three things:

1. `spoken-secret`: it shows a secret.
2. `no-verify`: it skips the project's checks on a commit or a push.
3. `main-branch`: a force push that overwrites the main branch.

Everything else runs. `self-protect`, `policy`, `loop`, `no-stash`, `lease` and `checkpoint` no longer refuse anything and their code is gone, except the lease's record of who worked where, which `ai-eng work` shows. `injection` puts a label on the text and never stops a read. A silenced linter, a weakened warning setting and an AWS key in an edit get a note before the edit; the commit check still refuses the silenced linter and the key, and the end of the turn sends the weakened setting back.

A guard that is missing, slow or broken, a call the chain cannot read and a command the guard cannot follow all run, with a note to the agent and a receipt. `[[guards.local_rules]]` with `action = "block"` is the way a person adds a stop of their own.

### Consequences

- The same replay refuses 4 calls of 33,450.
- ai-eng no longer protects its own settings, the git hooks on disk or the system folders from an agent. Whatever starts the agent has to do that: the operating system, a container or a sandbox. `docs/what-this-misses.md` (row M-08) says so.
- Each refusal is one line that says what to do instead. `ai-eng doctor` counts refusals per 1,000 calls from the receipts and warns above 50.
- D-017's single reader and D-020's nested roots stand; only the guards that asked have changed. D-025's sentence "a guard that throws denies" and D-027's "Copilot refuses an unknown name" no longer hold.
- An exception in `overrides.toml` for a guard that is gone excuses nothing, and `ai-eng doctor` asks for its removal.

### Alternatives considered

- **Keep the guards behind a switch:** every guard kept is code to maintain and a refusal to explain, and the default is what people run. Rejected.
- **Refuse what the guard cannot read:** most of those commands are ordinary shell, and the refusal taught agents to hide less readable ones. Rejected.
- **Ask a second model about unclear commands:** it adds seconds to a call, and its answer changes from one run to the next. Rejected.

## D-030: The planner leaves, and 21 skills stay

Status: Accepted · Date: 2026-12-28 · Supersedes D-005, D-010, D-016 and point 4 of D-015 · Amends D-029

### Context

ai-eng held two products in one: the checks of one repository, and a planner that wrote briefs, cut them into checkpoints, started agents and kept a board of branches. Coding agents now plan by themselves, and an orchestrating app plans across projects. Nothing in the checks needs the planner, and every change to the checks had to keep it working.

### Decision

ai-eng keeps the guard, the checks and the skills that work with any coding agent. Version 5.1.0 is the last one that holds what leaves.

| Removed skill | What does its job now | Last version |
|---|---|---|
| `ai-brainstorm` | your coding agent's own plan mode and questions | 5.1.0 |
| `ai-orchestrator` | your coding agent, or an app that runs several of them | 5.1.0 |
| `ai-pr` | git and your forge's own command or web page | 5.1.0 |
| `ai-adversarial-loop` | `/ai-verify`, or a review by an agent that did not write the change | 5.1.0 |
| `ai-visual-recap` | the pull request's description, with before and after pictures | 5.1.0 |
| `ai-codegraph` | the instructions CodeGraph's own server gives the agent | 5.1.0 |
| `ai-writing-behavior` | nothing: it taught how to write skills, and no other skill read it | 5.1.0 |

With them go:

- the agents `checkpoint-planner`, `fixer` and `adversarial-reviewer`;
- the commands `ai-eng work` and `ai-eng worktree`, replaced by `git worktree` and `git branch`, and the record of who works in a folder;
- the checkpoint files, the six page templates only these skills filled, and the "spec slot" row of `ai-eng doctor`.

21 skills stay, with the two read-only agents of `ai-review-ui`: `ui-behavior-reviewer` and `ui-visual-reviewer`.

An update removes the seven skills from the shared skills folder and from each coding agent's folder, edited or not: they are ai-eng's, and a skill of your own belongs in a folder with a name of its own. One thing stays: a real folder in a coding agent's skills folder, under one of the seven names, that differs from ai-eng's copy. The update names it, and it is yours to rename or delete. In a project, the update writes only ai-eng's own files, such as its lock, its hooks and its check workflow.

Section 7.8 of `docs/v6/design.md` asked for more. This is what happens to the rest:

| Item of section 7.8 | Verdict |
|---|---|
| Twelve skills | Dropped: 21 is the approved number |
| Merging `ai-read-docs`, `ai-audit-docs` and `ai-audit-code` into other skills | Dropped: each stays under its own name |
| The new `ai-review-lens`, and the `ai-verify` rewrite that depends on it | Dropped: `ai-verify` already does this job |
| Moving `ai-architect`, `ai-triage` and the web skills to other products | Dropped: they are useful without those products |
| No agents | Dropped: `ai-review-ui` needs its two reviewers |
| Command renames: `chain` to `hook`, `git` to `check run --stage`, `contract suggest` to `rules suggest` | Waits: every installed hook line names the old command |
| Deleting `ai-eng config` | Waits for the same release as the renames |
| 18 templates | Waits: 26 remain, and the rest leave with the files they write |
| Deleting the `Lane:` line of each skill | Waits |
| The home view, `pr prepare`, `evidence pack` and `docs/architecture.md` | Waits: new work, not a removal |

### Consequences

- Someone who used the planner stays on 5.1.0, or plans with their coding agent.
- Nothing deletes a landed branch when a session opens or closes. Branches are the person's to delete.
- An older settings file may still call `ai-eng chain SessionEnd`. The command exits quietly, and `ai-eng uninstall` still recognises the line.
- D-029's sentence about the lease's record no longer holds: the record is gone too.
- An older project keeps the lines of its `AGENTS.md` and `config.toml` that name removed commands until a person edits them. The release note lists them.

### Alternatives considered

- **Stop publishing ai-eng and move its checks into the app:** people without the app would lose the guard and the checks. Rejected by the owner.
- **Keep the planner in its own package:** two packages to release, and nobody asked for the second. Rejected.
- **Cut to twelve skills as designed:** nine skills that work alone would leave with no replacement for people without the other products. Rejected by the owner.
