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

The **command-scope policy** is four octal digits: system, external, network and workspace.
Each digit adds read (4), write (2) and execute (1). The default, `4667`, allows system
reads, external and network reads and writes, and everything in the workspace.

A change an agent proposes to these files is applied by a person, outside the agent session:
`self-protect` denies the agent's own write.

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
The [capability matrix](surface-capability-matrix.md) is the measured truth for what
each host can and cannot enforce; [Global carriers](global-carriers.md) explains how
the carrier files are installed and removed.
