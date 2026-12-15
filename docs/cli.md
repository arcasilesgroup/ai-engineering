# CLI

Every `ai-eng` verb, by who runs it. The lanes have their own page: [lanes.md](lanes.md).

`ai-eng --help` lists the verbs in two groups. `ai-eng <command> --help` prints that verb's own
usage, its flags and the one thing the flags cannot say; the global menu is only the answer when no
verb was named.

Seven commands for people:

```bash
ai-eng init        # install the contract here (--global: this machine only)
ai-eng doctor      # run every check, plus one real attack payload
ai-eng config      # change the surfaces or the CI provider
ai-eng update      # install a newer version if you agree, then sync this repo
ai-eng work        # list the lanes; tidy, park or drop one
ai-eng contract suggest  # AGENTS.md lines the repeated refusals argue for; prints, never writes
ai-eng uninstall   # remove everything it installed, keep your files
```

Five commands for hooks, CI and agents:

```bash
echo "$PAYLOAD" | ai-eng chain PreToolUse   # judge one tool call: JSON in, JSON out
ai-eng git pre-commit                       # the pre-commit, commit-msg and pre-push checks
ai-eng wrap test --base64 <encoded command> # run tests, print only the failures
ai-eng worktree new <branch>                # start a lane checkout (also: list, merge, rm, request-changes)
ai-eng check run conformance.traceability   # name every blocking requirement no test title cites
```

Only the `wrap` guard writes its form: it encodes a recognised test command and hands the agent
`ai-eng wrap test --base64 <encoded test command>`, which runs the real runner and prints the
failures. The encoded form is the whole command as one shell-safe token, so nothing is re-quoted and
nothing is escaped twice.

`ai-eng contract suggest` reads the receipts this repo already holds and prints at most five lines to
add to AGENTS.md by hand. A suggestion carries no verbatim quote on purpose: a receipt stores the
guard and the tool that refused, never the command or the prompt, so the ledger keeps no PII and no
secrets, and the receipt ids a suggestion names are the evidence. In a repo no guard governs there
is nothing to read, and the verb says so instead of blaming thin evidence.

## `ai-eng doctor --json`

`ai-eng doctor --json` prints one JSON document on stdout instead of the human frame, and exits as
the human run does (0 when no check failed, 2 when one did). The schema is `urn:ai-eng:doctor:1`;
its fields are:

| Field | Meaning |
|---|---|
| `schema` | `"urn:ai-eng:doctor:1"` — the version of this document |
| `version` | the running `ai-eng` version |
| `generated_at` | ISO-8601 time the document was produced |
| `healthy` | `true` when no check has status `fail` (the same condition as exit 0) |
| `checks` | one entry per doctor check: `{ name, status: "ok"\|"warn"\|"fail", detail }` |
| `receipts_read` | how many receipt files on disk the latency numbers were read from |
| `gate_classes` | one entry per gate class, always present: `{ samples, p50_ms, p95_ms }` |

Latency fields are in milliseconds; `p50_ms` and `p95_ms` are nearest-rank percentiles (the same
arithmetic `ai-eng doctor` already used: sort ascending, take index `floor(q * samples)`, clamped to
the last sample). `samples` is the number of receipts the two numbers were computed from. A class
with no samples prints `samples: 0` with `p50_ms: null` and `p95_ms: null` — never 0.

Gate classes come from the receipt's own `event` and `surface` fields, nothing else:

| Class | Receipt events | Design 7.3 ceiling |
|---|---|---|
| `per-tool-call` | `PreToolUse`, `PostToolUse`, `UserPromptSubmit` (not `surface: "wrap"`) | 15 ms |
| `session-start` | `SessionStart` | 100 ms |
| `session-end` | `SessionEnd` | — |
| `stop` | `Stop` | 20 s |
| `commit` | `git-pre-commit`, `git-commit-msg` | 1 s |
| `push` | `git-pre-push` (no receipt writer yet, so always null today) | 2 s |
| `unclassified` | any other event, and a `surface: "wrap"` receipt (the wrapped runner's own duration, not a hook gate) | — |

Every receipt file the store holds is read (`receipts_read`), bounded by the receipts retention
window; doctor's own synthetic chain-test probe is excluded, since it measures an in-process call,
and so is a receipt whose `latency_ms` is not a finite non-negative number. That is why the class
sample counts can sum to less than `receipts_read`. The human `ai-eng doctor` output is unchanged.
