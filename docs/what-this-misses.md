# What this misses

Last verified: 2026-12-25 · the source of the release after 5.1.0 · macOS arm64. Releases up to 5.1.0 carry an earlier, wider set of guards.
Every row names a test, a line of code, or a command you can run. If a row here is wrong, that is a bug: open an issue or a pull request.

ai-eng recognises three things and refuses them: showing a secret, skipping the project's checks on a commit or a push, and overwriting the main branch. It does not lock the agent in. This page lists the ways past it that we know of, the worst first, so you do not have to find them yourself. The shorter version, with the host matrix, is [Where the agent still can](../README.md#where-it-stops).

How to read a row: **open** means the way past works today. **closed** means it worked once, and a test now fails if it comes back. **by design** means we chose not to cover it, and the row says what covers it instead.

## Open

| id | The way past | Why it matters | Evidence |
|---|---|---|---|
| M-09 | An MCP tool call. The Claude template's `PreToolUse` matcher lists `Bash`, `Edit`, `Write` and a few more, and no `mcp__` name. | An MCP tool can write, send or delete without a guard seeing the call. Its result is scanned afterwards: `injection` looks for instructions, and `spoken-secret` names a private key, a provider token, a URL password or a three-part JWT. | `templates/settings.claude.json.tpl:6` (the matcher); `templates/settings.claude.json.tpl:29` (`mcp__.*` appears only under `PostToolUse`); the `PostToolUse` row of `TABLE` in `src/chain/mod.ts`. |
| M-16 | On Windows, `<# … #> git commit --no-verify`: a PowerShell block comment in front of the command. | The reader takes the `#` for a comment that runs to the end of the line, so the command after it is never read. | `tests/no-verify.spec.ts` ("known gap M-16"): an expected failure (`test.failing`) that asserts the refusal and turns red when the gap closes. |
| M-21 | A repository with two or more stacks that declare layer rules, for example a TypeScript front end beside a Rust workspace: at the end of the turn `archRules` returns the first matching stack, so Stop runs only that stack's architecture tool. | Stop and the generated CI job both see only that first stack, so a planted violation in the second stack is never checked, and the Stop refusal names only the first stack. Resolving every stack is left for a later round. | `src/guards/arch-rules.ts` returns one `ArchRuleSource`; `src/commands/init-shared.ts` (`ciGate`) enables each CI section from that single result; `tests/architecture-rules.spec.ts` covers one stack per fixture. |
| M-22 | A secret passed on through a pipeline, a redirect or a copy and shown in a later stage: `gh auth token \| cat`, `env \| grep SECRET`, `echo $(gh auth token \| cat)`, or `cat ~/.aws/credentials > /tmp/copy` followed by `cat /tmp/copy`. | The guard refuses only when the command that produces the secret would itself put it in the transcript; a value piped onward or written to a file is treated as passed on without being shown, which the design asks for. A private key or `.env` file is the exception for pipes: one that ends in a viewer or filter is refused. | `pipeTarget`, `isFilter` and `isCommandShown` in `src/guards/spoken-secret.ts`; `tests/secret-dump-guard.spec.ts` "a value passed on to a command or an assignment passes" pins the allowed pass-through forms. |
| M-23 | A credential kept in a variable and printed later, pasted into a message, or printed from inside a heredoc body: `TOKEN=$(gh auth token); echo "$TOKEN"`, `git commit -m "$(gh auth token)"`, or `cat <<EOF` with `$(gh auth token)` in the body. | The guard treats a substitution passed to an assignment or a non-display command as passed on, does not judge a command inside a heredoc body, and a later segment cannot know the variable's value. | `substitutionPrinted` and `isCommandShown` in `src/guards/spoken-secret.ts`; `tests/secret-dump-guard.spec.ts` "a value passed on to a command or an assignment passes", "echo of a substitution is refused" and "a heredoc body is data while the command that owns it is still judged". |
| M-24 | On Grok Build, an interactive session in a folder you have not trusted, or an ai-eng hook switched off in Grok's `/hooks` list. | No guard and no Stop check runs, and Grok decides it before it starts any hook, so ai-eng cannot say so inside the session. An agent can write that list too, like any other file on your machine. | `docs/surface-capability-matrix.md`, "cursor-agent that is Grok Build". |
| M-25 | On every host, a tool whose name nobody mapped, such as one the host added after our last measurement. | The call runs unjudged, whatever it carries. Copilot adds a note that names the tool, and on Grok Build the call is judged by its command or its path. | `src/payload.ts` (`TOOL_ALIASES_BY_SURFACE` maps the names we know and passes the rest on; `grokGuardName` is the Grok Build rule); `tests/chain-dispatch.spec.ts` "a Copilot tool nobody here can read runs, and the note names it". |
| M-26 | A variable filled outside the command line and used as a ref: `git push origin "$branch"` where an earlier call, the environment, a sourced file or `eval` put `--no-verify` in `branch`, or a line that hands it to a child shell (`x=… bash -c 'git merge $x'`, which runs with a note). | Git reads the value as the flag and skips the hooks. Refusing every variable would refuse ordinary `git merge`, `rebase` and `push`. A value this same line fills with a flag is still refused. | `src/guards/computed-ref.ts`; `tests/computed-refs.spec.ts`. |
| M-27 | A hook skip that never shows as words on the line that commits: a command kept in a variable (`c='git commit --no-verify -m x'; $c`), one piped into a shell, one run by a program (`python3 -c "subprocess.run(['git', 'commit', '--no-verify'])"`), a flag exported after `read` or `printf -v`, or a flag written into a start-up file that a later commit reads. | The commit lands unchecked on this machine. The checks in CI still run on the push. | `optionFindings` and `environmentWords` in `src/guards/no-verify.ts` read the words of the line; `tests/no-verify.spec.ts` pins the forms that are read. |
| M-03 | Text that reads like instructions, past the first 400,000 bytes of a file or a result, or in the files after the first 512 that one command reads. | The text reaches the model with no label. A label never stopped a read, so what is lost is the warning. | `MAX_BYTES` and `MAX_TARGETS` in `src/guards/injection.ts`; `tests/guards-contract.spec.ts` "a response is read up to the scan cap; past it, it runs unlabelled". |

Known limits of the secret-dump guard, each left open by design:

- `env -S "cat .env"` runs a split command string the guard does not parse.
- A command stored in a variable or an array and run from there (`c='gh auth token'; $c`) passes.
- A program another option runs, such as `rg --pre` or a pager named in `GIT_PAGER`, is not judged.
- A program given on standard input (`bash <<EOF`, or program text piped to `bash`) is not scanned.
- `declare -p` and `typeset -p` are not refused.
- A private key or `.env` file read by a program the guard does not list passes, for example `xargs cat` fed by `find` or `ls`, or a script that already exists.
- An interpreter is judged by the file names written in its one-line program. A name built at run time (`os.path.join`), a shell command run from inside the program, and a program on standard input or in a heredoc pass.
- `git show HEAD`, `git diff` or `git stash show -p` with no path passes, even when the output includes a tracked `.env` file.
- `tar -xOf` with no member names passes, and so does packing a folder such as `.` that holds a `.env` file.
- On a host that installed the Claude Code hooks before this change, `Grep` is asked about only after `ai-eng init` runs again.
- A recursive search that starts above the private folder, such as `grep -r KEY ~`, `rg KEY .` or a `Grep` of the project folder over a tree that holds a `.env`, passes. A `find` or `Grep` name filter that hides the name, such as `*env*`, passes too.
- A copy read later (`cp ~/.ssh/id_ed25519 /tmp/k`, then `cat /tmp/k`) passes, and so does a hard link.
- A relative private path after a `cd` to a folder computed at run time passes, unless it names a `.env` file that is not there.
- `.envrc` is not read as a `.env` file.
- An example `.env` file is judged by its secrets only: a secret-named key with a real-looking value, a provider token, a URL password or a private key. A secret under an ordinary name passes.
- An option that takes a separate value before the table words, such as `doctl --context production auth token`, passes.
- An unusual spelling of an option passes.

Known limits of the main-branch guard, each left open by design:

- The guard reads `git push` as written. A git alias, a script, a push or a ref update through the forge's API, `git push origin :main` (deleting the branch), a bare `git push --force` from a branch whose configured upstream is `main` under another name, or a `git switch` that fails before the push runs anyway passes.
- A force push whose branch only the run shows (`git push --force origin "$branch"`) runs with a note.
- Rewriting `main` on this machine (`git reset --hard`, `git update-ref`) is not refused: nothing others merged is lost until it is pushed.

Protect `main` on the forge too: that is what covers all of these.

Known limits of the notes, each left open by design:

- A linter silenced, a warning setting weakened or an AWS access key written by an edit gets a note, and the edit runs. The commit check refuses the silenced linter and the key, and the end of the turn sends the weakened setting back.
- A silence or a weakened setting written by a shell command (`sed -i`, a heredoc) gets no note. The same two checks see it.
- A hook flag set for one program that is not git (`HUSKY=0 npm run release`) gets a note, and the program runs. If it commits, those commits skip husky's hooks; the same CI checks see them.
- The AWS note knows access key IDs (`AKIA` and `ASIA`) only.
- On Copilot a call carries no id, so a refusal that both the repository's hook and the machine's hook see is counted twice.

## By design

| id | The way past | What covers it instead | Evidence |
|---|---|---|---|
| M-08 | Anything that is not one of the three stops: `rm -rf` on a system folder, a write to ai-eng's own settings or to `.git/hooks` (removing a hook is refused), `git stash`, the same call many times over, or `bash /tmp/x.sh`, a script that already exists. Releases up to 5.1.0 refused several of these. | The operating system: the folder permissions, a container, a VM or an OS sandbox. The guard refuses only what it recognises, because refusing ordinary work by mistake cost far more than it stopped. | `TABLE` in `src/chain/mod.ts` holds every guard that runs; `tests/three-stops.spec.ts` pins that each of these runs. |
| M-12 | On any host, a hook that is missing, too slow or crashes, and a call the chain cannot read. | Git hooks and CI, which run on their own. The action runs on purpose: a guard that cannot decide must not stop the work. When `ai-eng` itself answers, a note says the action ran unchecked. When it is not there to answer, the host shows its own hook error, or nothing on Copilot. | `tests/adversarial/chain.spec.ts` and `tests/chain-contract.spec.ts` (inside the chain); `tests/hook-launcher.spec.ts` (the hook lines); `docs/surface-capability-matrix.md`, the "Broken guard" column. |
| M-13 | On Codex, the same as M-12, and we have not run the Codex CLI ourselves: that host is wired to deny and unverified. | As M-12. | `docs/surface-capability-matrix.md`, the `codex` row. |
| M-05 | A guard on Claude Code that crashes, cannot start or times out. Release 5.0 closed this with `onFailure: "block"`; the release after 5.1.0 opens it again on purpose, for the reason in M-12. | As M-12. `ai-eng doctor` kills the real hook in its `kill test` row and warns while an older settings file still stops every action. | `tests/doctor-command.spec.ts` (the `kill test` rows) and `tests/update-command.spec.ts` "an install whose line blocked on a crash loses that on update, and your own hook keeps its bytes". |
| M-14 | Two sessions writing in one folder. ai-eng does not see it: it keeps no record of who works where. | A folder and a branch for each session: `git worktree add -b <new-branch> <folder>`. `git worktree list` shows them all. | No guard in `TABLE` (`src/chain/mod.ts`) reads the session's folder; [D-030](../DECISIONS.md#d-030-the-planner-leaves-and-21-skills-stay) removed the record. |
| M-06 | A script written in one call and run in a later call. | Nothing in the chain. Use a container, a VM or an OS sandbox for untrusted code. | [Where it stops](../README.md#where-it-stops) in the README. |
| M-07 | A push that skips the hooks (`git push --no-verify`), a clone where the git shims were never installed, a commit written on the forge, or a merge commit made elsewhere. | Branch protection, review and the CI workflows. No local hook can see these. | `docs/git-floor.md:161-166` (merge commits), `docs/git-floor.md:174-180` (the two bypasses). |
| M-10 | An agent that deletes a failing test or weakens an assertion. | External review. ai-eng does not read what a test checks, so every layer here passes it, except the ArchUnitNET test project: its references and assertions are protected settings, and a change to them comes back to the agent at the end of the turn. | [Where it stops](../README.md#where-it-stops), figure 3 in the README. |
| M-11 | The hosts `zed` and `agy`. They are advisory: skills and advice, never a refusal. | Nothing yet. `zed` has no hook API; no mapping of ours judges an `agy` call. | `src/surfaces/surfaces.json` (the `agy` and `zed` entries and their `can.deny`). |
| M-18 | A `.git` created in a folder below a governed root that already declares itself — directly, or by a command that does not name a `.git` on the line (`git submodule update --init`, copying or extracting a tree that holds one, moving a clone in). | A governed repository nested inside another resolves its own root (D-020), but that moves only the session's own root, never what an ancestor enforces: the chain judges every call under the chosen root and each governed ancestor above it, so the ancestor's guards, local rules and overrides still hold, and the nested root can only tighten them. | `tests/repo-root-precedence.spec.ts`: "a nested governed root may tighten what its ancestor enforces, never relax it" pins the multi-root chain, each root's own override and a declared-only ancestor; `tests/init-command.spec.ts` pins `ai-eng init` creating nested roots only where the folder declares nothing. |
| M-19 | `ai-eng init` in a subfolder. No guard judges the verb, so it runs wherever it is typed. | It is the supported way to create a nested governed repository where the folder declares nothing: the CLI runs `git init` and then writes the declaration, so the new root is governed and takes its place under its host's rules — the ancestor's guards, local rules and overrides still hold, and the new root's own config can only tighten them, never relax them (D-020). In a folder that already declares itself, `initMain` sees the declaration, never runs `git init`, and hands the call to `update`, which writes the host's hook shims: that folder gains no `.git`. | `tests/init-command.spec.ts`: "in a declared subfolder of a governed repo, --yes creates no .git and keeps the declaration" and "--yes in an undeclared subfolder creates a root that still answers to the host's stricter policy"; `tests/repo-root-precedence.spec.ts`: "a nested governed root may tighten what its ancestor enforces, never relax it". |
| M-20 | A protected warning setting weakened and committed inside the same turn, or an agent on a host with no Stop hook. | An Edit or Write that weakens one gets a note, and the commit and its diff are for a person to review; the Stop comparison only sees uncommitted files, so a commit inside the turn leaves no diff to compare and a host that never sends Stop never compares disk with HEAD. | `src/guards/settings-protected.ts` (the uncommitted paths compared with HEAD), `src/stages/stop.ts` (the Stop stage that calls it), `src/guards/stop-checks.ts` (the Stop hook entry), and `tests/settings-protected.spec.ts` (the Stop comparison tests). |

## Closed

| id | The way past | Why it was a hole | Test that fails if it comes back |
|---|---|---|---|
| M-01 | `git commit --no-verify` hidden behind `xargs`: a pipe into it, `-I{}`, or a process substitution. | `xargs` builds the final command from stdin, so the flag was not in the visible text. A flag that is visible is refused; one that may still arrive is a note. | `tests/no-verify.spec.ts` "runs with a note what xargs may complete" |
| M-02 | `bash -c "git commit --no-verify"` and `sh -c`, so a guard saw an interpreter and not the command inside it. | The skipped check sat inside a quoted string. The other half of this row, `bash -c "rm -rf /etc/nginx"`, runs now: see M-08. | `tests/no-verify.spec.ts` "inside an inline shell program" |
| M-04 | A verdict cache the agent can write: an allow planted in the repository would be believed. | A checkout the governed party can write must not store its own allow. | `tests/chain-dispatch.spec.ts` "an allow planted in the repo cache does not let a hook skip through" (the cache lives outside the repo). |
| M-15 | A refusal, not a way past: reading a governed file through a one-line interpreter program was refused. | The guard that refused it is gone, so the read runs. | `tests/three-stops.spec.ts` |
| M-17 | Husky's own disable value written with spaces or quotes around the `=`: `$env:HUSKY = '0'; git commit -m x`. | The flag test matched `HUSKY=0` only as written. | `tests/no-verify.spec.ts`, "a flag that switches the hooks off" |

## How a row gets here, and leaves

- A row cannot be added without evidence: a test, a line, or a command.
- A way past that a stranger finds becomes a row within 48 hours, with their handle on it if they want one.
- When a fix merges, the row moves to Closed and names the test that fails if it reopens.
- Nothing here is renumbered. An id stays with its row for good.

Found one that is not on this page? [`SECURITY.md`](../SECURITY.md) says where to send it.
