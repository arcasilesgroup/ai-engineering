# What this misses

Last verified: 2026-11-29 · `main` at `772dd432` · ai-eng 4.0.0 on npm, the Claude Code fail-open fix not released yet · macOS arm64.
Every row names a test, a line of code, or a command you can run. If a row here is wrong, that is a bug: open an issue or a pull request.

ai-eng catches an agent's visible shortcuts. It does not lock the agent in. This page lists the ways past it that we know of, the worst first, so you do not have to find them yourself. The shorter version, with the host matrix, is [Where the agent still can](../README.md#where-it-stops).

How to read a row: **open** means the way past works today. **closed** means it worked once, and a test now fails if it comes back. **by design** means we chose not to cover it, and the row says what covers it instead.

## Open

| id | The way past | Why it matters | Evidence |
|---|---|---|---|
| M-08 | `bash /tmp/x.sh`, one line, a script that already exists. The policy reads the words of the command, and `bash` plus a path is a program the user may run. | A script prepared outside the call does whatever it contains. | Run `bun -e 'import { evaluate, DEFAULT_MODE } from "./src/guards/policy.ts"; console.log(evaluate("bash /tmp/x.sh", "/workspace/project", DEFAULT_MODE).allowed)'` from a clone: it prints `true`. The class is code `0001` in `src/guards/policy.ts`; `tests/policy-guard.spec.ts:91` pins that code for the two-step form. |
| M-09 | An MCP tool call. The Claude template's `PreToolUse` matcher lists `Bash`, `Edit`, `Write` and a few more, and no `mcp__` name. | An MCP tool can write, send or delete without a guard seeing the call. Only its result is scanned afterwards, for injected instructions. | `templates/settings.claude.json.tpl:6` (the matcher); `templates/settings.claude.json.tpl:30` (`mcp__.*` appears only under `PostToolUse`); `src/chain/mod.ts:57-60` (the `PostToolUse` row, where `mcp__` is reached by `injection` and `loop` only, after the call). |
| M-12 | On Copilot (CLI and VS Code), a hook that times out, or a machine where `ai-eng` is not on `PATH`. | The call goes ahead. The template exits 0 on purpose so a machine without ai-eng is not locked out. | `README.md:270`; `docs/surface-capability-matrix.md:50-54`. |
| M-13 | On Codex, a hook error. Codex proceeds with the tool. | Same as above. We also have not run the Codex CLI ourselves: that host is wired to deny and unverified. | `docs/surface-capability-matrix.md:33`; `README.md:262`. |
| M-14 | Two sessions writing in one folder at the same moment. The lease is read, then written, with nothing that makes the two steps one. | The "one folder, one writer" rule can let two writers in. It is a tidiness rule for lanes, not a security guard. | `src/guards/lease.ts:331-337` (read, then write) and `src/guards/lease.ts:59-69` (a plain write, and a failed write is ignored). No repro script yet: [a good first issue](issues-draft/03-lease-race-repro.md). |
| M-17 | Husky's own disable value written with spaces or quotes around the `=`: `$env:HUSKY = '0'; git commit -m x`, or `$env:HUSKY = 0`. The flag test matches `HUSKY=0` as written, so it does not see these spellings. | Nothing locally. This is open on `main` too: base did not see it either, and V0-03 fixes false refusals without adding new ones. `SKIP_HOOKS` and `PRE_COMMIT_ALLOW_NO_VERIFY` are matched by name, so their spaced forms stay refused. Closing it belongs to V2 with the rest of the flag spellings. | `tests/no-verify.spec.ts` ("known gap M-17"): two `bun test` expected failures (`test.failing`) that assert the deny and turn red when the gap closes. |
| M-18 | A repository made below the governed root without a `.git` on the line: `git submodule update --init` after editing `.gitmodules`, `cp -r` of a tree that already holds a `.git`, extracting an archive that holds one (`tar`, `unzip`), or a clone made elsewhere and then moved in with `mv`. Deferred to V2. | A repository there that declares itself is a root of its own (D-020), so the session moves the policy that governs it. `self-protect` refuses only the direct ways: `git init`, `git clone`, `git worktree add` and `git submodule add` aimed below the root, and a write that creates the `.git` path itself. | `tests/repo-root-precedence.spec.ts`: the `test.failing` cases under "a session cannot make a repository inside the governed one" deny each form and fail today; they pass the day this closes. |

## By design

| id | The way past | What covers it instead | Evidence |
|---|---|---|---|
| M-06 | A script written in one call and run in a later call. | Nothing in the chain. Use a container, a VM or an OS sandbox for untrusted code. | `README.md:274-276`. |
| M-07 | A push that skips the hooks (`git push --no-verify`), a clone where the git shims were never installed, a commit written on the forge, or a merge commit made elsewhere. | Branch protection, review and the CI workflows. No local hook can see these. | `docs/git-floor.md:142-147` (merge commits), `docs/git-floor.md:155-161` (the two bypasses). |
| M-10 | An agent that deletes a failing test or weakens an assertion. | External review. ai-eng does not read test content, so every layer here passes it. | `README.md:278`; figure 3 in the README. |
| M-11 | The hosts `zed` and `agy`. They are advisory: skills and advice, never a refusal. | Nothing yet. `zed` has no hook API; no mapping of ours judges an `agy` call. | `README.md:263`; `src/surfaces/surfaces.json` (the `agy` and `zed` entries and their `can.deny`). |
| M-15 | Not a way past but a refusal we keep: reading a governed file through a one-line interpreter program, such as `python3 -c "import json; json.load(open('~/.claude/settings.json'))"`, is refused. The guard treats an interpreter that names a governed file as a writer, because matching program text cannot prove that the program only reads. | `cat` and `jq` read the same file and are allowed. The read-only form is deferred to V2, where it is measured on the real-case corpus before a narrower matcher is considered. | `src/guards/self-protect.ts` (an interpreter is not a read-only command). Run `bun test tests/self-protect-readers.spec.ts -t "a one-line program"`: it passes while the read is refused. |
| M-16 | A `--no-verify` that appears only after a comment's continuation, a CRLF continuation inside a comment, a comment whose last character is `>`, `2>` or `&>`, or a PowerShell `<# … #>` block comment: `true #\` then a newline then `git commit --no-verify -m x`. The token reader follows the shell it models, and that command is not in the text it reads. | Nothing locally. This is open on `main` too and V0-03 did not touch it: the environment flags were the half this change judges on the raw text, and a flag under the same trick is refused. A person's review and the forge's branch protection are what catch a skip that reaches a push. | `tests/no-verify.spec.ts` ("known gap M-16"): six `bun test` expected failures (`test.failing`) that assert the deny. They pass while the gap is open and turn red when a later change closes one, which is the point at which the row moves to Closed. |
| M-19 | `ai-eng init` in a subfolder of a governed repository. `self-protect` refuses the raw `git init` there, and lets the CLI through. | It is the supported way to create a nested governed repository: the CLI writes the declaration as well as the `.git`, so the new root is governed and wins over its host (D-020). A session that only runs raw `git init` gets no declaration, and that is what the guard refuses. | `tests/repo-root-precedence.spec.ts`: "allows the supported way to declare a nested repository, and refuses the raw git command that does not declare one" runs the guard on both commands in one subfolder. |

## Closed

| id | The way past | Why it was a hole | Test that fails if it comes back |
|---|---|---|---|
| M-01 | `git commit --no-verify` hidden behind `xargs`: a pipe into it, `-I{}`, or a process substitution. | `xargs` builds the final command from stdin, so the flag was not in the visible text. | `tests/no-verify.spec.ts:276-283` |
| M-02 | `bash -c "rm -rf /etc/nginx"` and `sh -c`, so the policy saw an interpreter and not the command inside it. | The dangerous part sat inside a quoted string. | `tests/policy-guard.spec.ts:337-339` |
| M-03 | A file bigger than the injection scan cap: the injected text sat past the first 400,000 bytes, where the scan stopped. | A prefix is not a verdict. | `tests/injection-loop.spec.ts:190-198`; the cap is `MAX_BYTES` at `src/guards/injection.ts:92`. |
| M-04 | A verdict cache the agent can write: an allow planted in the repository would be believed. | A checkout the governed party can write must not store its own allow. | `tests/chain-dispatch.spec.ts:465-478` (the cache lives outside the repo, and a planted allow is ignored). |
| M-05 | A guard on Claude Code crashes, cannot start or times out. Claude Code lets the call through unless the hook line sets `onFailure: "block"`, and the template did not set it. | The README said "crash means refuse"; on this host that held inside the chain, not across the host boundary. | `tests/doctor-command.spec.ts:934` (the `kill test` row kills the real hook and reports that Claude Code refuses the call) and `tests/update-command.spec.ts:426` (an install from before the flag gains it on update). The line itself is `templates/settings.claude.json.tpl:12`. |

## How a row gets here, and leaves

- A row cannot be added without evidence: a test, a line, or a command.
- A way past that a stranger finds becomes a row within 48 hours, with their handle on it if they want one.
- When a fix merges, the row moves to Closed and names the test that fails if it reopens.
- Nothing here is renumbered. An id stays with its row for good.

Found one that is not on this page? [`SECURITY.md`](../SECURITY.md) says where to send it.
