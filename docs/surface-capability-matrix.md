# Surface capability matrix

Measured: **2026-11-23** · binaries exercised on the measuring machine (macOS arm64).

This table records the live probes behind every claim `ai-eng` makes about an agent host,
written from those probes and the host's own documentation, never from the README. It does
not set the label a document prints: the standing comes from the registry
([`src/surfaces/surfaces.json`](../src/surfaces/surfaces.json)), where `can.deny` decides
enforced or advisory and a `verified` date decides whether a probe has seen the denial. So a
host changes here first, then in the registry, and the README and `docs/configuration.md`
follow from it.

## Legend

- **Enforced** — `ai-eng chain` runs synchronously before the tool call, in the governed
  repo the call belongs to, and a denial blocks it. The host's `can.deny` is `true`
  (JSON/exit-status) or `throw` (in-process).
- **Advisory** — `ai-eng` has no synchronous deny to reach: the host only lets it observe
  (async notification), the host denies through its own permissions with no judge of ours
  in the path (`zed`), or the carrier ships but nothing of ours maps the host's tool calls
  yet, and it fails open with a stated reason rather than deny (`agy`).
- **Fail closed** — a crashed or non-zero-exiting guard denies the call.
- **Fail open** — a crashed guard (or one that times out) lets the call proceed.

## Matrix

| Surface | Host CLI (measured) | Hook mechanism | Denial | Denied call really denied | Broken guard | Prompt hook | Enforced? |
|---|---|---|---|---|---|---|---|
| `claude-code` | claude 2.1.330 | sync pre-tool (`PreToolUse`) in `.claude/settings.json` | exit 2 + stderr | yes (verified in `tests/surfaces.spec.ts`) | fail closed: a throwing guard exits 2, and the `PreToolUse` line sets `onFailure: "block"`, so a crash, a start failure or a timeout blocks the call too (Claude Code 2.1.295+; older hosts fail open there). Every Claude Code line but `SessionEnd` allows 30 s, so a first, cold Windows PowerShell start (2.3 to 7.6 s measured on fresh runners) fits inside the limit. The other event lines carry no flag, so a broken binary cannot block a session's start or end; Claude Code ignores the flag on `Stop` and ends the turn when that hook times out, so the `Stop` line allows 30 s, more than the 20 s its checks share; `ai-eng doctor` kills the `PreToolUse` hook to show it, and its warning names the recovery that works without the binary: `npx ai-engineering@latest update`, or removing the ai-eng hook entries from `~/.claude/settings.json`. On Windows the rendered line sets `$LASTEXITCODE` to 2 before the call, so a shim that cannot start answers non-zero instead of answering nothing — 2 under PowerShell, 127 in Git Bash, and `onFailure: block` refuses the call on either; the kill itself is proven on POSIX hosts only, so there the doctor row reads the flag and that default (a live Windows kill test is a follow-up), and it reports `ok` only when `claude --version` is 2.1.295 or later — an older or unreadable host warns | `UserPromptSubmit` blocks via exit 2 | **enforced** |
| `oh-my-pi` | omp 19.1.0 | in-process module (`.omp/agent/hooks/pre/ai-eng.ts`) | throw in-process | yes | fail closed (throw) | none (no prompt-submit event) | **enforced** |
| `opencode` | opencode v2.2.7 | in-process plugin (`.config/opencode/plugins/ai-eng.ts`) | throw in-process | yes | fail closed (throw) | none | **enforced** |
| `cursor` | Cursor's own cursor-agent 2026.11.22 | sync pre-tool (`preToolUse`) in `.cursor/hooks.json` | stdout JSON `permission: deny`, exit 0 | yes | fail closed (`failClosed: true`). On `stop` the flag blocks nothing: Cursor answers a timed-out hook with an empty reply and ends the turn, so the `stop` line allows 30 s, more than the 20 s its checks share | `beforeSubmitPrompt` not wired | **enforced** |
| `cursor`, when `cursor-agent` is Grok Build | grok 2.0.13, measured 2026-12-23 | sync pre-tool (`PreToolUse`) in `~/.grok/hooks/ai-eng.json`; it runs nothing of `.cursor/hooks.json` by default | exit 2 + stderr | yes (see [below](#cursor-agent-that-is-grok-build)) | fail closed (`failClosed: true`): a crash and a missing `ai-eng` both block the call. The `Stop` line allows 30 s, more than the 20 s its checks share | `UserPromptSubmit` blocks via exit 2 | **enforced** |
| `codex` | **not installed** | sync pre-tool (`PreToolUse`) in `.codex/hooks.json` | stdout JSON `hookSpecificOutput.permissionDecision: deny` | not verified here (CLI absent) | fail open on hook error ("hook fails, tool proceeds") | `UserPromptSubmit` blocks: the same hook command runs `ai-eng chain UserPromptSubmit --surface codex` | **enforced** (unverified) |
| `copilot-cli` | copilot 1.0.115-7 | sync pre-tool (`preToolUse`) in `.github/hooks/ai-eng.json` + `~/.copilot/hooks/ai-eng.json` | stdout JSON `permissionDecision: deny`, exit 0 | yes | fail **closed** on crash/non-zero exit; fail **open** on timeout and when `ai-eng` missing | `userPromptSubmitted` output ignored → advisory | **enforced** (tool calls) |
| `copilot-vscode` | VS Code Copilot harness (shared) | same harness and hook files as the CLI | same as above | yes | same as above | same advisory prompt hook | **enforced** (tool calls) |
| `pi` | pi 1.6.0 | in-process extension (`.pi/agent/extensions/ai-eng.ts`) | return `{ block, reason }` | yes | fail closed (block) | none | **enforced** |
| `agy` | agy 1.5.14 | sync pre-tool (`PreToolUse`) in `~/.gemini/config/hooks.json` — **a template in the binary, not an installed hook**: nothing writes it (init and config refuse the surface), so only a hand-edited `[surfaces] enabled = ["agy"]` plus `ai-eng update` puts the file on disk | stdout JSON `decision: deny`, exit 0 (probed live; no mapping of ours judges an agy call yet) | no: the chain has nothing to judge — no tool mapping, and the payload names no repository | fail **closed** on a call it judges; a call it cannot read on a host with no judge of ours is **allowed with a reason**, because agy turns one non-zero exit into a lockout (the carrier's own guard covers the missing binary the same way) | none (`PreInvocation` can terminate, does not inspect the prompt) | **advisory** |
| `zed` | zed 1.28.1 | none (WASM extension API cannot intercept a tool call) | — | — | — | — | **advisory** (skills only) |

## Copilot, CLI and VS Code separately

Copilot reaches one hook harness from two hosts, so it is split here even though both read
the same files.

- **Copilot CLI** and **Copilot in VS Code** share one harness and one hook format
  (docs.github.com/en/copilot/reference/hooks-reference: "VS Code, the GitHub Copilot app,
  and GitHub Copilot CLI share this harness and its hook format"). One carrier set
  (`.github/hooks/*.json` in the repo, `~/.copilot/hooks/*.json` on the machine) serves both,
  and the same `preToolUse` command hook denies a call in both. `--surface copilot-cli`,
  `--surface copilot`, `--surface copilot-vscode` and `--surface vscode` all select it.
- What each **can** enforce today:
  - Both: `preToolUse` is synchronous and **fails closed on a crash or non-zero exit**, but
    **fails open on timeout**; the template also exits 0 (allows) when `ai-eng` is not on
    `PATH`, so a machine without it is not locked out.
  - Both: `userPromptSubmitted` command-hook output is **ignored** — the spoken-secret
    prompt guard does not run on Copilot; prompt rewriting is SDK-only.
- What is **CLI-only** (not VS Code): the `permissionRequest` hook (fires before the
  permission service, `behavior: allow|deny`), the `exec`+`args` no-shell form, autopilot
  mode where `ask` becomes `deny` (no user to answer), and the cloud-agent sandbox (bash
  only, pre-approved tool calls). These are host features, not things `ai-eng` adds.

## agy, probed once and shipped fail-soft

PROBE (2026-11-23, agy 1.5.14, a `.agents/hooks.json` at a project root — a repo carrier
this release does not ship, so the shipped carrier is the machine one in the table above —
headless print mode `agy --print-timeout 90s -p "…"`):

1. The `PreToolUse` hook fired with a camelCase protojson payload:
   `toolCall.name` (`run_command`) and `toolCall.args.CommandLine` carry the command.
2. `{"decision":"deny","reason":"…"}` on stdout blocked the command.
3. A non-zero exit denied the call (fail closed).
4. Empty stdout (silence) allowed the call.
5. `{}` (empty JSON object) **denied** the call — the opposite of Copilot, where `{}` is
   "no decision".
6. `PostToolUse` fired but carried no result content, so the fetched-content containment
   arm cannot run on agy.

What the probe did not settle (2026-11-23, the same day):

- The payload names **no repository**, and the hook runs with its process cwd set to the
  directory that holds `hooks.json`. The chain resolves the governed repo from a top-level
  `cwd`/`workspaceRoot`/`workspacePath` or from `process.cwd()`; it finds neither inside a
  governed repo and allows every call.
- A carrier line that says bare `ai-eng` **bricks the editor**: agy denies on any non-zero
  exit, so when the app the user launched (not the shell they installed from) cannot
  resolve the binary, every tool call is denied with no reason.
- Only `run_command` / `CommandLine` were measured, and no rewrite field was: every other
  agy tool name would have to be measured and mapped before a guard could judge it.

So `agy` is a registry declaration, a skill mirror, and a **carrier template that nothing
installs**: `ai-eng init --surface agy` and `ai-eng config --add agy` are refused with one
sentence — *no hook of ours judges its calls yet* — because enabling the surface would
claim a guarantee it cannot keep, so no shipped command writes the file. A reader who
hand-edits `[surfaces] enabled = ["agy"]` and runs `ai-eng update` is the only way
`~/.gemini/config/hooks.json` ever lands on a machine, and `doctor` then reads it and still
serves `advisory`. The skills mirror at `~/.gemini/config/skills` is the only thing install
writes for agy (recorded as unverified: it rests on the same claim about
`~/.gemini/config/` that the hook path rests on).

If that file is there, its line is guarded, not bare, and the guard is **rendered per OS
when the carrier is written** — next to the launcher rewrite, never chosen at runtime:

- **POSIX (macOS, Linux)**: `command -v ai-eng >/dev/null 2>&1 || { echo ai-eng: not found
  in PATH, allowing this call >&2; exit 0; }; ai-eng chain <Event> --surface agy`.
- **Windows** — rendered and, since 2026-11-29, **executed on a real `windows-latest`
  runner**: `where ai-eng.cmd >nul 2>nul || ( echo ai-eng: not found in PATH, allowing this
  call 1>&2 & exit /b 0 ) & ai-eng.cmd chain <Event> --surface agy`. `command -v` and
  `{ …; }` do not exist in cmd.exe (it uses `where` and `( … )`), and `;` there only breaks
  tokens, never starts the next command, so the call is joined with `&`; the probe names the
  shim the call names. The measurement is `scripts/agy-hook-proof.ts` in the
  `agy-hook-windows` job of `platforms.yml`: it renders the line from the template artifact,
  prints the bytes it runs, and asserts both directions through `cmd.exe /d /s /c` — absent
  allows, with exactly one reason line on stderr and an empty stdout, and present lets the
  chain's `decision: deny` reach stdout. Both lines pass against the golden fixtures in
  `tests/fixtures/agy-hook/`: run
  [46257393350](https://github.com/arcasilesgroup/ai-engineering/actions/runs/46257393350),
  2026-11-29.
- **Which shell agy picks is still an open measurement.** What is now measured is that the
  rendered line parses and behaves under `cmd.exe`, the shell its syntax targets. Nothing
  here establishes that agy itself runs a `command` hook through cmd.exe on Windows, and
  this repo already ships a separate `powershell` field for Copilot for exactly that reason.
  If agy ran the hook through PowerShell, that string would not parse, would exit non-zero,
  and agy would deny every tool call. The surface stays advisory everywhere for a different
  reason, which no hook line can change: `can.deny` is `host-only` and no mapping of ours
  judges an agy call yet, so there is nothing for an enforced guard to answer with.
- **The reason goes to stderr, never stdout.** agy reads stdout as its decision document:
  silence allows, `{}` denies, and plain prose there was never probed. Stderr keeps stdout
  empty, the one shape the probe proved allows.
- **That trade is honest because the alternative is a lockout.** The host denies on any
  non-zero exit, so a bare line would deny every tool call of a user whose app (a macOS GUI
  app gets a minimal `PATH`) cannot see the binary installed from their terminal. A hook we
  cannot run judges nothing either way; the only difference between the two failure shapes
  is whether the editor still works. The surface already advertises itself as advisory, so
  failing open costs no guarantee that was ever claimed.
- **A call the chain cannot read takes the same road.** agy's payload names
  `toolCall.name`, and no mapping of ours reads it, so `tool_name` arrives empty — the
  shape every governed surface denies as *no tool name*. On a surface whose `can.deny` is
  `host-only` (nothing of ours judges it) that deny would land as exit 2 on **every** call,
  which is the same lockout one layer deeper. So an unreadable payload there is allowed
  with the same one-line reason on stderr, while a surface the chain CAN govern keeps the
  fail-closed boundary unchanged: the deny means something only where a mapping exists.
- **What would change the verdict:** a measured mapping of agy's other tool names and
  argument keys (only `run_command` / `CommandLine` were ever probed) and a payload that
  carries the repository the call belongs to. Until then the chain has nothing to judge,
  whatever the carrier does.

## cursor-agent that is Grok Build

The command `cursor-agent` can be one of two programs. Cursor's own CLI answers `--version`
with a date, such as `2026.11.22-e9042b2`. Grok Build answers `grok 2.0.13 (…)`. Each one
reads its own hook file, and ai-eng installs both for the `cursor` surface:

| Program | Hook file |
|---|---|
| Cursor's own CLI | `.cursor/hooks.json`, in the repository |
| Grok Build | `~/.grok/hooks/ai-eng.json`, on the machine (or the `hooks` folder of `GROK_HOME`) |

Grok Build also runs the hooks in `~/.claude/settings.json`, so a machine with only the
`claude-code` surface is covered too. The two files carry the same commands, and Grok runs a
command that both name once per call.

PROBE (2026-12-23, grok 2.0.13, macOS arm64, headless `cursor-agent --trust -p … --yolo`
with a local stand-in model and no sign-in). The model asked for each call in a governed
repo. The results were the same with the `cursor` surface alone, with the `claude-code`
surface alone, and when the program was started as `grok`:

| The model asks for | Before | Now |
|---|---|---|
| `git commit --no-verify` in the shell | the commit landed | blocked by `no-verify` |
| Write or edit a governed file | the file changed | blocked by `self-protect` |
| Delete a governed file | the file was gone | blocked by `self-protect` |
| Read a file with planted instructions, with the read tool or `cat` | the model got the text | blocked by `injection` |
| End the turn with a shell script that `shellcheck` fails | the turn ended | the model gets the failure as a message and keeps working |
| Read an ordinary file | the model got the text | the same |

More live runs of the same date:

| Case | Result |
|---|---|
| `ai-eng` crashes, or is not on `PATH`, with either surface | the call is blocked |
| A call so long that Grok cuts it before the hook reads it | the call is blocked, and the reason says to split it |
| A token in the result of a read, a shell command or an MCP tool | the model gets `<redacted>` |
| A token in the user's prompt | the prompt is blocked |
| A subagent, then its parent, write in the same folder | both writes run |
| A command inside an `Execute` cell | judged like a shell command |
| `GROK_CURSOR_HOOK_ENTRIES=1`, which also runs Cursor's shell hook | still blocked |
| A headless run in a folder nobody trusted | still blocked |

- **A tool name nobody measured is judged by what the call carries.** A `command` is judged as
  a shell command, a file path as a write. A call with neither runs. Grok updates itself, and
  a renamed tool must not slip past the guards ([D-027](../DECISIONS.md)). Copilot refuses a
  name we did not map; on the other hosts it still runs unjudged.
- **An interactive session needs your trust first.** Grok holds back every hook, also the ones
  in your home folder, until you trust the folder. A headless run (`-p`) does not wait.
- **A person can switch a hook off** in Grok's `/hooks` list. An agent cannot: `self-protect`
  refuses a write to `~/.grok/disabled-hooks` and to the hook file.
- **Not covered:** a rewritten command (Grok ignores the rewrite, so a test run prints its
  whole output), what an `Execute` cell or a search prints, and a command a person types after
  `!`.
- **`ai-eng doctor` says which program you have.** When `cursor-agent` is Grok Build, the
  `surface cursor` row names the file it runs. Without our entries in that file the row warns
  and ends with `NOT enforced on this cursor-agent`; `ai-eng update` writes them.
- **Not measured:** a signed-in session, the Grok Build and Cursor desktop apps, Cursor cloud
  agents, and Grok Build on Windows or Linux.

## What the matrix does not claim

- **Prompt inspection** (`spoken-secret` on `UserPromptSubmit`) is enforced only on hosts
  with a blocking prompt hook: `claude-code` and Grok Build (`UserPromptSubmit`, exit 2) and
  `codex` (`UserPromptSubmit`, JSON deny in `hookSpecificOutput`). On Copilot the hook output is
  ignored; `Cursor` HAS a `beforeSubmitPrompt` event but it stays unwired (research/009
  did not fire it); OpenCode, Oh My Pi, Pi and agy have no prompt-submit event at all.
  The tool-result arm is a different event; see below.
- **Secret-dump refusal** (the pre-tool arm of `spoken-secret`) runs on every host whose
  registry `can.deny` is `true` or `throw`, the same as the other command and read guards; only the prompt
  arm above depends on a prompt-submit hook.
- **Fetched-content containment** (`injection` on `PostToolUse`) needs the tool result in
  the payload; agy's `PostToolUse` does not carry it, so that arm cannot run there even
  once a carrier ships.
- **`codex` is `not verified here`** — the CLI is not installed on the measuring machine.

## PostToolUse tool-output replacement

Read 2026-12-19. `spoken-secret` annotates a shell result, a file read, a web fetch or an
MCP result that carries a private key, a provider token, a URL password or a three-part
JWT. The value is replaced only where that host's own PostToolUse contract says a hook
may change the tool output. Where it does not, the annotation is the whole behaviour.

| Host | What the contract says | What this arm does |
|---|---|---|
| claude-code | `hookSpecificOutput.updatedToolOutput` replaces the tool result before Claude reads it, and the value must match the tool's output shape. `additionalContext` is added beside the result. `decision: "block"` still shows the original output. `updatedMCPToolOutput` is the MCP-only legacy field. In a Cowork cloud session both replacement fields are ignored for some tools (`AskUserQuestion`, `ExitPlanMode`). [Hooks reference](https://code.claude.com/docs/en/hooks) | Emits `updatedToolOutput` in the same shape as `tool_response`, with the credential spans replaced, plus `additionalContext`. |
| copilot-cli | `postToolUse` output may modify the result. `modifiedResult` is `{ resultType: "success", textResultForLlm }` and replaces the text the model reads. `additionalContext` is appended. `{}` or empty output keeps the original. Command hooks honor `modifiedResult`. [Hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference) | Emits `modifiedResult` and `additionalContext`. No `permissionDecision` on this path. |
| cursor | `postToolUse` output `updated_mcp_tool_output` replaces the result for MCP tools only. `additional_context` is documented as context inserted after the result. Shell, read and fetch have no replacement field. [Hooks](https://cursor.com/docs/hooks) | MCP: `updated_mcp_tool_output` plus the annotation. Shell, read and fetch: the annotation only (`permission: "allow"`, `agent_message`, `additional_context`). |
| cursor, when `cursor-agent` is Grok Build | Claude Code's fields are honoured: `updatedToolOutput` replaced the result of a read, a shell command and an MCP tool in a live run (grok 2.0.13, 2026-12-23). | The same as claude-code. What a search or an `Execute` cell prints is not scanned. |
| codex | `additionalContext` is added as developer context. `updatedMCPToolOutput` is parsed and not supported: the hook is marked failed and the original result continues. `decision: "block"` replaces the result with the hook feedback and does not undo the tool. [Hooks](https://learn.chatgpt.com/docs/hooks), and `unsupported_updated_mcp_tool_output_fails_open` in `codex-rs/hooks`. | The annotation only. `updatedMCPToolOutput` is not sent. |
| pi | A `tool_result` handler may return `content`, which replaces the result the model sees. [Extensions](https://docs.pi.dev/latest/extensions) | The plugin returns the note and the redacted text, and leaves a review that has no replacement prepended to the original content. |
| oh-my-pi | The current runtime binds `pi.on` handlers, the same extension events as Pi, so a `tool_result` handler can return `content` and replace what the model sees. `docs/hooks.md` describes the legacy subsystem and points new integrations at extensions. [Hooks](https://github.com/can1357/oh-my-pi/blob/main/docs/hooks.md) | Same as pi. |
| opencode | `tool.execute.after` receives the result and can replace it before the model reads it. [Plugins](https://opencode.ai/docs/build/plugins/server) | The plugin returns the result with the scanned text replaced. A review with no replacement leaves the result as it was. |
| agy | `PostToolUse` carries no result content, so this arm cannot run. | Nothing. |
| zed | No hook API. | Nothing. |

A Cursor staff reply on 2026-03-29 (forum thread 156157) says `additional_context` on `postToolUse` is logged and not delivered to the model, and that a non-MCP response is discarded. The table above follows the written contract. That delivery gap is a limit of the host, not a second replacement path.
