# Configuration

`ai-eng init` writes `.ai-engineering/config.toml` with each key commented and set to its
default. You edit it by hand; the chain reads it and never writes it.

| Table | What it sets |
|---|---|
| `[surfaces]` | the agents this repository is governed on (`ai-eng config` rewrites `[surfaces].enabled` in place) |
| `[ci]` | the CI provider (`ai-eng config --ci` rewrites `[ci].provider` in place) |
| `[guards]` | your own rules, each a note or a stop |
| `[delivery]` | `kind` (what the project is) and `github-ceiling` (the monthly limit on GitHub checks), read by [`ai-eng check run delivery`](cli.md) |
| `[gc]` | what `ai-eng doctor --gc` keeps, and how long receipts live |
| `[git]`, `[notices]` | commented out: the branch your work merges into, the update notice |
| `customer`, `[facts]` | what the tree cannot prove, read by [`ai-eng detect`](cli.md#ai-eng-detect---json): `customer = "<id>"`, `"project.has-bff" = true` and `"project.wants-iso-27001" = true` |

`[[guards.local_rules]]` adds a **rule of your own**: a text to look for in a call, and what to
do when it is there. `action = "review"` lets the call run with a note, `action = "block"` refuses
it. A block rule is the only way to add a stop to the three that ship.

Some settings of earlier releases do nothing now: `policy_mode`, `loop_window`, `loop_repeats`,
`loop_failures`, `worktrees_dir` and the whole `[work]` table. You can delete them.

## Environment variables

| Variable | Effect |
|---|---|
| `AI_ENG_HOME` | Moves the folder that holds this machine's canon, carriers, rules and git template to that path. `ai-eng doctor` shows a warning row while it is set; `unset AI_ENG_HOME` returns to the default. An empty value counts as unset, and a path inside a repository is refused. |
| `AI_ENG_NO_UPDATE_NOTICES` | Skips the registry check and the update notice. |
| `AI_ENG_REGISTRY_URL` | Source runs in a checkout and tests only: points the update check at another URL. The released `ai-eng` ignores it. |
| `AI_ENG_OPENCODE_MAJOR` | Source runs in a checkout and tests only: pins the OpenCode major version for its carrier. The released `ai-eng` probes the installed host instead. |

Nothing here stops an agent from writing these files: a change to them shows in the diff, and a
person reviews it there. A governed repository nested inside another resolves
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

The skills in a host's folder are links to the ones in `~/.ai-engineering/skills`, or in the
`skills` folder of `AI_ENG_HOME` when that is set. Where the file system allows neither symbolic
links nor Windows junctions, they are copies. `ai-eng update` recognises a copy by its text: a
folder that holds exactly what ai-eng published is brought to the installed version, even one you
copied by hand, and one you edited is kept and named. `ai-eng doctor` says when a copy is out of
date.

`ai-eng update` also brings a skills folder back up to date after it fell behind, for example
because it was read-only during an earlier update. It adds the skills the folder is missing, a
folder you emptied or deleted included, and removes ai-eng's links and unedited copies of skills
ai-eng no longer ships. A folder that still cannot be read is named until you make it readable,
and `ai-eng doctor` names it too.

A folder under the name of a skill ai-eng no longer ships, one dropped before 5.1.0 included, that
differs from what ai-eng published stays where it is. Every `ai-eng update` names it, so you can
delete it or keep it. That includes a skill of your own that happens to use one of those names.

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

`.ai-engineering/overrides.toml` is the one way to turn a guard off. It is a person's file: an
agent asks for an exception and does not write one, and nothing stops a write, so review the diff
of this file. Each entry names one guard by its key, says why, and ends on a date:

```toml
[[guard.off]]
name   = "main-branch"
reason = "main is rewritten once, to take a leaked file out of its history"
until  = "2026-12-20"
```

| Key | What the exception lets through |
|---|---|
| `no-verify` | a commit or push that skips the project's checks, or an added-line hygiene finding at commit or in the CI scan |
| `main-branch` | a force push that overwrites the main branch |
| `spoken-secret` | a prompt that carries a credential, or a shell command, file read or content search whose purpose is to show a secret, private keys and `.env` values included |
| `injection` | a call one of your own `block` rules refuses |
| `stop-checks` | the end of a turn with a planted warning, a layer-rule violation or a weakened protected setting |

The chain refuses an entry that has no reason, no `until`, an `until` more than 30 days
after today, a key not in the table, or a wildcard such as `*`. The denial a refused entry
would have excused names the entry and why it excuses nothing, so an entry dated years out has
to be rewritten with a nearer date before it applies again. An entry for a guard that earlier
releases had (`self-protect`, `no-stash`, `policy`, `loop`, `checkpoint`, `lease`) excuses
nothing, because that guard stops nothing any more: `ai-eng doctor` asks you to remove it. The
`wrap` rewrite and the git floor take no
exception, except the added-line hygiene scan: a `no-verify` entry turns its findings into
warnings and records the use in the receipt like any other guard.

`[[delivery.except]]` entries in the same file turn off no guard: they record a delivery rule the
project does not meet, for [`ai-eng check run delivery`](cli.md#ai-eng-check-run-delivery).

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
