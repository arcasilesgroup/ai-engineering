# Configuration

`ai-eng init` writes `.ai-engineering/config.toml` with each key commented and set to its
default. You edit it by hand; the chain reads it and never writes it.

| Table | What it sets |
|---|---|
| `[surfaces]` | the agents this repository is governed on (`ai-eng config` rewrites `[surfaces].enabled` in place) |
| `[ci]` | the CI provider (`ai-eng config --ci` rewrites `[ci].provider` in place) |
| `[guards]` | the loop thresholds, the command-scope policy and your own injection rules |
| `[gc]` | what `ai-eng doctor --gc` keeps, and how long receipts live |
| `[git]`, `[work]`, `[notices]` | commented out: worktree folder, lane limits, update notice |
| `customer`, `[facts]` | what the tree cannot prove, read by [`ai-eng detect`](cli.md#ai-eng-detect---json): `customer = "<id>"` and `"project.has-bff" = true` |

The **command-scope policy** is four octal digits: system, external, network and workspace.
Each digit adds read (4), write (2) and execute (1). The default, `4667`, allows system
reads, external and network reads and writes, and everything in the workspace.

## Environment variables

| Variable | Effect |
|---|---|
| `AI_ENG_HOME` | Moves the folder that holds this machine's canon, carriers, rules and git template to that path. `ai-eng doctor` shows a warning row while it is set; `unset AI_ENG_HOME` returns to the default. An empty value counts as unset, and a path inside a repository is refused. |
| `AI_ENG_NO_UPDATE_NOTICES` | Skips the registry check and the update notice. |
| `AI_ENG_REGISTRY_URL` | Source runs in a checkout and tests only: points the update check at another URL. The released `ai-eng` ignores it. |
| `AI_ENG_OPENCODE_MAJOR` | Source runs in a checkout and tests only: pins the OpenCode major version for its carrier. The released `ai-eng` probes the installed host instead. |

A change an agent proposes to these files is applied by a person, outside the agent session:
`self-protect` denies the agent's own write. A governed repository nested inside another resolves
its own `config.toml` and may tighten what any governed ancestor enforces, never relax it
([D-020](../DECISIONS.md#d-020-a-governed-repository-nested-in-another-resolves-its-own-root)).

## Surfaces

A surface is an agent host: an IDE or a CLI. `ai-eng` writes one set of definitions,
enables them per surface you choose, and mirrors the skills into every host's skill folder,
so the same guard judges the same call whichever host sent it.
[`src/surfaces/surfaces.json`](../src/surfaces/surfaces.json) records what each host supports,
and each host's standing comes from it alone: `can.deny` decides enforced or advisory, and a
`verified` date decides whether a live probe has seen the denial. `copilot-cli` is one surface
for two hosts, the Copilot CLI and Copilot in VS Code, because both read the same hook files.

<!-- The standing table is written from src/surfaces/surfaces.json by `bun scripts/surface-docs.ts`. -->

| Standing | Meaning | Hosts |
|---|---|---|
| enforced, verified | a denial blocks the call, and a live probe saw it do so | `claude-code`, `oh-my-pi`, `opencode`, `cursor`, `copilot-cli`, `copilot-vscode`, `pi` |
| enforced, unverified | wired to deny, but no live probe has seen a denial yet | `codex` |
| advisory | skills and advice, never a refusal of ours | `agy`, `zed` |

<!-- End of the standing table. -->

`ai-eng config --add <id>` and `ai-eng config --remove <id>` turn a surface on or off and
regenerate its files (`agy` and `zed` are declared but refused: see the matrix). `ai-eng
doctor` reports, per surface, whether its hook file is where that host reads it, and whether
the surface is **enforced** (synchronous pre-tool deny) or **advisory** (observation only).
For `cursor` it also asks `cursor-agent` which program it is: Grok Build reads a hook file of
its own, `~/.grok/hooks/ai-eng.json` unless `GROK_HOME` moves it, and without it the row says
it is not enforced (see the [matrix](surface-capability-matrix.md#cursor-agent-that-is-grok-build)).
The [capability matrix](surface-capability-matrix.md) is the measured truth for what
each host can and cannot enforce; [Global carriers](global-carriers.md) explains how
the carrier files are installed and removed.

Infinitary is not a surface a repo declares: its guard is set up once per machine, with
[`ai-eng infinitary add`](infinitary.md).

## Exceptions

`.ai-engineering/overrides.toml` is the one way to turn a guard off, and only a person writes
it: `self-protect` denies the agent's own write. Each entry names one guard by its key, says
why, and ends on a date:

```toml
[[guard.off]]
name   = "loop"
reason = "batch migration: 400 identical failures expected this week"
until  = "2026-12-20"
```

| Key | What the exception lets through |
|---|---|
| `self-protect` | a write to `arch.rules.json` |
| `no-verify` | a skipped hook, a silenced check, an added-line hygiene finding at commit or in the CI scan, or an edit that weakens a protected setting (a warning setting or a layer rule) |
| `no-stash` | `git stash` |
| `policy` | a command outside the command-scope policy |
| `injection` | a read the injection scan refuses |
| `loop` | a repeated call, or a tool failing again |
| `spoken-secret` | a prompt that carries a credential, or a shell command, file read or content search whose purpose is to show a secret, private keys and `.env` values included, or a write of an AWS access key into a file |
| `checkpoint` | a checkpoint gate: a plan write, a stop with work open, or a stop with a planted warning, a layer-rule violation or a weakened protected setting |
| `lease` | a write in a folder another session holds |

The chain refuses an entry that has no reason, no `until`, an `until` more than 30 days
after today, a key not in the table, or a wildcard such as `*`. A refused entry is silent no
longer: the denial it would have excused names the entry and why it excuses nothing, so an
old loop entry dated years out has to be rewritten with a nearer date before it applies
again. A `self-protect` exception reaches only `arch.rules.json`: `config.toml`,
`overrides.toml`, `ai-eng.lock` and its pinned `spec.html`, the git hooks, the surface
settings, the machine canon, the checkpoint stop counter, the one-writer lease, the receipts
and the secrets gate's files all stay denied. The `wrap` rewrite and the git floor take no
exception, except the added-line hygiene scan: a `no-verify` entry turns its findings into
warnings and records the use in the receipt like any other guard.

An exception leaves three marks. The receipt of a call it let through carries
`override: [{key, reason, until}]` and the commit HEAD stood at. The next commit carries a
`Governance-Override: <key> (until <date>) — <reason>` trailer for every exception a
receipt shows was used while HEAD stood at that commit or at its parent, with the key,
reason and date read back from `overrides.toml`: a receipt says which guard was used, never
what it promised, so an edited or forged receipt cannot put an exception in git history that
nobody granted. Each receipt also spells that commit in its name, so the trailer follows
the commit, never the clock: a use in the same second as a commit still lands on the right
one. Those two commits are the window because git gives the message hook no way to tell an
amend from a new commit: an amend replaces HEAD, so reading HEAD's parent keeps the trailer
it already carried, and reading HEAD catches what was used since it. The cost is that it
over-reports — a new commit can repeat the previous commit's line once — which is the safe
direction: it never hides a use. A receipt that names no commit counts for none, and a
`git commit -n` skips the hook, so the use it excused is left for the next commit that runs
one. Either way the exception still applied and its receipt still records it. In a nested governed
repository, each governed root's `overrides.toml` excuses only that root's own denials — never an
ancestor's — and `commit-msg` reads active overrides from both the nested root and its governed
ancestors so the trailer still lands on the commit. `ai-eng doctor`
lists every entry with its days left, and names an expired or refused one with what to
change. When `until` passes, the guard is on again.
