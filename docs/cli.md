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
ai-eng check run conformance.traceability   # refuse the seven traceability failures and check the design lock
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
| `receipts_read` | how many parsed receipt objects were read for the latency report (see below) |
| `gate_classes` | one entry per design 7.3 gate class (see below), always present: `{ samples, p50_ms, p95_ms }` |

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
| `push` | `git-pre-push` | 2 s |

`ai-eng chain SessionStart` and `SessionEnd` write no receipts in this version, so `session-start`
and `session-end` report `samples: 0` with `p50_ms: null` and `p95_ms: null` until such receipts
exist. The pre-push floor writes no receipt either, so `push` reports the same nulls when no
`git-pre-push` receipts are present.

`receipts_read` counts every parsed receipt object the store holds, whatever its age (the folder is
not filtered by the retention window), except `summary.json`, `denies.json`, doctor's own synthetic
chain-test probe (which measures an in-process call, not a hook), and files that cannot be parsed.
A receipt whose `latency_ms` is not a finite non-negative number, and a receipt that falls in no
design 7.3 gate class (a `surface: "wrap"` receipt, or an event outside the table), still counts
in `receipts_read` but is excluded from the samples; the synthetic probe is excluded from both.
That is why the class sample counts can sum to less than `receipts_read`. The human `ai-eng doctor`
output is unchanged.

## `ai-eng check run conformance.traceability`

`ai-eng check run conformance.traceability` is the gate of design 26.3. It reads
`spec/requirements.json`, the test titles under `tests/`, `spec/design.lock` against the design
document it names, `spec/contracts.json` against the code, `spec/tasks/<id>.json` with `--task
<id>`, and with `--base <ref>` the diff. It refuses:

1. a blocking requirement with no citing test;
2. a test citing an unknown requirement id;
3. a cited test that is skipped with `.skip`, `.todo`, `skipIf`, `todoIf`, `if`, `runIf` or
   `onlyIf` on `test` or `it`, or inside an enclosing `describe` carrying one of those modifiers,
   or marked `[unverified]` or `[not_applicable]` right after its requirement citations, without a
   recorded reason (a `[unverified: reason]` or `[not_applicable: reason]` marker, `reason: …` in
   the title, or a `reason:` comment on the test's line or the line above);
4. a requirement citing a design section or decision that does not exist;
5. with both `--task <id>` and `--base <ref>`, a changed file that belongs to no requirement of the open task;
6. a public command, flag or schema in the code that `spec/contracts.json` does not declare;
7. with `--base`, a new core module under `src/` or a new dependency in `package.json` that no
   requirement allows (allowed by naming `module:src/<name>` or `dep:<package>` in a requirement's
   `checked_by`).

A missing, unreadable or malformed `spec/design.lock`, a missing design document and a SHA-256
mismatch all fail closed: the gate never passes on absence. Without flags, refusal 1 covers every
blocking requirement. `--task <id>` narrows it to the task's own requirements; `--base <ref>`
without `--task` narrows it to the change-touched requirements; `--task <id>` with `--base <ref>`
unions the task's requirements with them. The change-touched requirements are those cited by
changed tests, those whose `checked_by` `test:` path changed, and those the diff adds or edits in
`spec/requirements.json`. Every run writes its `conformance.json` artefact (default
`.ai-engineering/cache/conformance.json`, or `--out <path>`); `--json` prints that same document,
whose `record` field is the `arcasiles.check-result/v1` record of `platform-contracts` v1
(`schemas/records/check-result.schema.json`). Exit 1 means a refusal; exit 2 means the command or
the record file is wrong.
