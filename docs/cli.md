# CLI

Every `ai-eng` verb, by who runs it.

`ai-eng --help` lists the verbs in two groups. `ai-eng <command> --help` prints that verb's own
usage, its flags and the one thing the flags cannot say; the global menu is only the answer when no
verb was named.

`ai-eng --version` prints the full product name and version: `Arcasiles AI Engineering <version>`.
`ai-eng --help --json` prints the whole command tree for a program, in the same shape as
`aorc --help --json`: `product`, `binaries`, `version`, the global `flags`, and one entry per command
with its `name`, `usage`, `description`, `audience` (`human` or `machine`), `subcommands`, `flags` and
`note`. It is read from the same entries as the menu and each verb's `--help`.

Eight commands for people:

```bash
ai-eng init        # install the contract here (--global: this machine only)
ai-eng doctor      # run every check, plus one real attack payload
ai-eng config      # change the surfaces or the CI provider
ai-eng update      # install a newer version if you agree, then sync this repo
ai-eng infinitary add    # guard Infinitary's agents; after remove, turn them off there too (infinitary.md)
ai-eng contract suggest  # AGENTS.md lines the repeated refusals argue for; prints, never writes
ai-eng uninstall   # remove everything it installed, keep your files
ai-eng rules       # list the engineering rules, or explain one record
```

Five commands for hooks, CI and agents:

```bash
echo "$PAYLOAD" | ai-eng chain PreToolUse   # judge one tool call: JSON in, JSON out
ai-eng git pre-commit                       # the pre-commit, commit-msg and pre-push checks
ai-eng wrap test --base64 <encoded command> # run tests, print only the failures
ai-eng check run conformance.traceability   # refuse the seven traceability failures and check the design lock
ai-eng check run skills.lint                # check SKILL.md headers, name, description and body budget
ai-eng check run hygiene.diff --base <ref>  # refuse suppressions and home paths on added lines
ai-eng check run delivery                   # what the project meets, misses or excepts of the delivery rules
ai-eng check run --stage stop --json        # run the Stop stage by hand and print its check-result record
ai-eng detect --json                        # the project's facts, each with the file that proves it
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

## `ai-eng rules`

`ai-eng rules` lists every rule in the pinned `@arcasiles/engineering-rules` catalogue,
one line per rule: its id, its level (`blocking` or `advisory`) and its source.
`ai-eng rules explain <id>` prints that one record, including the source and the
`checked-by` command. `<url>` and `<file>` in a command stand for the project's own
values. An unknown id exits 2 and names the closest ids.

`ai-eng rules --json` prints one JSON document on stdout:

| Field | Meaning |
|---|---|
| `schema` | `"urn:ai-eng:rules:1"` — the version of this document |
| `version` | the running `ai-eng` version |
| `catalogue` | the catalogue version, `1.6.0` for this release |
| `rules` | one entry per rule, sorted by `id`: `{ id, level, source }` |

`ai-eng rules infinitary [--out <dir>] [--json]` generates the Infinitary runbook
from the pinned `@arcasiles/engineering-rules` catalogue, along with the Arcasiles Light
and Dark Infinitary themes (`themes.json`) and the measured brief token budget
(`token-budget.json`). The runbook puts a short pointer in a brief; its skill folder holds
each rule's statement, source and any check it names in one file per topic, so whoever it
guides needs no `ai-eng` command to read one. It leaves out the few rules the app already
holds. Without `--out`, it prints the measured token budget and theme contrast summary; with
`--out <dir>`, it writes the full pack into `<dir>`. Installing the pack into a person's
Infinitary asks their permission on a card first.

`source` is the list of clauses the rule cites. `ai-eng rules explain <id> --json`
prints the catalogue record itself, not that list document: the same fields the
human record shows, including `checked-by`. Exit 0 means the catalogue answered;
exit 2 means the arguments did not fit or the id is not in the catalogue.

The catalogue is imported as JSON and bundled into the binary, so the command works
offline. The rule text (`statement`, `fixes-by-itself`, `unchecked-because`) is
CC-BY-4.0. Credit Arcasiles Engineering Rules, Arcasiles Group.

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
<id>`, and with `--base <ref>` the diff against the common ancestor of that ref and HEAD. It refuses:

1. a blocking requirement with no citing test;
2. a test citing an unknown requirement id;
3. a cited test that is skipped with `.skip`, `.todo`, `skipIf`, `todoIf`, `if`, `runIf` or
   `onlyIf` on `test` or `it`, or the disabled `xdescribe`, `xit` or `xtest` forms, or inside an
   enclosing `describe` or `xdescribe` carrying one of those modifiers, or marked `[unverified]`
   or `[not_applicable]` right after its requirement citations, without a recorded reason (a
   `[unverified: reason]` or `[not_applicable: reason]` marker, `reason: …` in the title, or a
   `reason:` comment on the test's line or the line above); a `test.failing` is `unverified` and
   never proves a requirement;
4. a requirement citing a design section or decision that does not exist;
5. with both `--task <id>` and `--base <ref>`, a changed file that no task record lists;
6. a public command, flag or schema in the code that `spec/contracts.json` does not declare;
7. with `--base`, a new core module under `src/` or a new dependency in `package.json` that no
   requirement allows (allowed by naming `module:src/<name>` or `dep:<package>` in a requirement's
   `checked_by`).

Requirement levels follow design 26.3 and 11.1: `blocking` requires a citing test and refuses the
merge, `advisory` is counted and does not block, and `unverified` is a requirement whose check
cannot run yet. A full-scope run refuses only `blocking` requirements and reports the `unverified`
count and ids in `unverified_count` and `unverified`; it never counts them as tested or green.
The seeded `spec/requirements.json` marks the 21 requirements that have no citing test yet as
`unverified`, so a full-scope run passes and reports them honestly. CI runs the full-scope gate on
every push to the default branch; a push to any other branch measures against the merge-base with
the default branch, with `--task` when the branch names one, never against HEAD itself, and falls
back to a full-scope run when no base other than HEAD resolves. Pull requests run the changed-scope
gate with `--task` and the pull request's base sha. A pull request branch with no task fails,
except an automated release or dependency pull request from the same repository whose branch and
both author and actor match the trusted bot: `changeset-release/*` with `github-actions[bot]`,
`dependabot/*` with `dependabot[bot]`, or `renovate/*` with `renovate[bot]`/`app/renovate`. Those
run changed-scope without `--task`; fork pull requests and other branches are never exempt. A pull
request whose base commit cannot be resolved to something other than HEAD fails closed.

With `--task <id>` and `--base <ref>`, the task record is the authority for refusal 5. When the
base commit already holds the task record, its `inputs.files` and `outputs.files`, together with
the `test:` paths its `spec_ids` name in the base commit's `spec/requirements.json`, form the
allowed set. A head task record that adds an input or output pattern not already covered by that
base set, or a head `spec/requirements.json` change that adds a `checked_by` test pattern for a
requirement the base task's `spec_ids` name not already covered by that base set, fails with
`widened-task-scope`; head changes never expand the allowed set, so a pull request cannot
authorize its own changes by widening an existing task record or a requirement's `checked_by`, and
a follow-up brings a new record with a longer id. When the base commit has no task record and the
change brings one, that head record is the authority: its `inputs.files`, `outputs.files` and
`spec_ids` form the allowed set, so the record may arrive in the same pull request as its code,
while the `test:` paths its `spec_ids` name still come from the base commit's
`spec/requirements.json`, so editing `spec/requirements.json` in the same change cannot authorize
a path. A changed file outside the set is refused as `uncovered-file` and named in the message.

A missing, unreadable or malformed `spec/design.lock`, a missing design document and a SHA-256
mismatch all fail closed: the gate never passes on absence. Without flags, refusal 1 covers every
blocking requirement. `--task <id>` narrows it to the task's own requirements; `--base <ref>`
without `--task` narrows it to the change-touched requirements; `--task <id>` with `--base <ref>`
unions the task's requirements with them. The change-touched requirements are those cited by
changed tests, those whose `checked_by` `test:` path changed, and those the diff adds or edits in
`spec/requirements.json`. Every run writes its `conformance.json` artefact (default
`.ai-engineering/cache/conformance.json`, or `--out <path>`); `--json` prints that same document,
whose `record` field is the `arcasiles.check-result/v1` record. That format lives in
ai-engineering (`src/commands/check-result.ts`); it was copied from `platform-contracts`,
which is retired at version 1.0.0. Exit 1 means a refusal; exit 2 means the command or
the record file is wrong.

## `ai-eng detect --json`

`ai-eng detect` reads the tree at the repository root and prints the project profile of
design 8.3: a list of facts, each with the file that proves it. It needs no configuration,
imports and runs no project code, runs no package manager and resolves no network path —
the walk is bounded (depth, file count, bytes read) and never follows a symbolic link, so a
tree this process does not own can neither exhaust it nor lead it out of its root. The only
things it reads are marker files it names.

`ai-eng detect --json` prints one JSON document on stdout: the schema is `urn:ai-eng:detect:1`,
and its fields are:

| Field | Meaning |
|---|---|
| `schema` | `"urn:ai-eng:detect:1"` — the version of this document |
| `version` | the running `ai-eng` version |
| `generated_at` | ISO-8601 time the document was produced |
| `facts` | one entry per proved fact, sorted by `id`: `{ id, evidence }` |

`evidence` is a non-empty list of at most five repository-relative paths (shallower paths
first), and each one exists in the tree. A fact with no file behind it is not printed, and a
tree that proves nothing prints `facts: []` — never a guess. The exit code is 0 whenever the
tree was read; 2 means the arguments did not fit. The human run prints the same list, one
`fact  file, file` line per fact.

The fact list and the marker each one is read from:

| Fact | Proved by |
|---|---|
| `language.typescript` | `tsconfig.json` (and the `package.json` beside it) |
| `language.javascript` | `package.json`, when no `tsconfig.json` is present |
| `language.rust` | `Cargo.toml` |
| `language.go` | `go.mod` |
| `language.python` | `pyproject.toml` |
| `language.dotnet` | `*.csproj`, `*.sln` |
| `language.java` | `pom.xml`, `build.gradle*` — a Gradle file that applies the Kotlin or Android plugin is Kotlin's evidence instead |
| `language.kotlin` | a Gradle file applying a Kotlin or Android plugin, `AndroidManifest.xml`, `*.kt` |
| `language.swift` | `Package.swift`, `*.swift`, a file inside `*.xcodeproj` / `*.xcworkspace` |
| `project.has-web-ui` | a front-end framework (`next`, `astro`, `vite`, `svelte`, `nuxt`, `@remix-run/*`, `@angular/core`, `react-dom`) in the dependencies, or `index.html` at the root or a web root (`public`, `src`, `app`, `web`, `client`, `site`, `static`, `www`) |
| `project.has-design-system` | a DTCG token file (`*.tokens.json`, `tokens.json`, `design-tokens.json` carrying `$value`/`$type`), `tailwind.config.*`, a CSS `@theme` or `@import "tailwindcss"`, or a known design-system package (Primer, Polaris, Carbon, Fluent, Material, Atlassian, Chakra) |
| `project.has-ai-features` | a model SDK in the dependencies (`@anthropic-ai/sdk`, `openai`, `@google/genai`, `ai`, `langchain`, `@langchain/*`, …) |
| `project.has-server` | a server framework (`express`, `fastify`, `hono`, `@nestjs/core`, ASP.NET, `axum`, `actix-web`, FastAPI, Flask, Django, Spring Boot, Gin, …) or a `Dockerfile*` |
| `project.has-api` | `openapi.{yaml,yml,json}` or `swagger.{yaml,yml,json}` |
| `project.has-database` | a migrations folder, `*.sql`, `schema.prisma`, `alembic.ini`, or a database driver in the dependencies |
| `project.has-containers` | a `Dockerfile*`, a Compose file, a Kubernetes manifest, a Helm `Chart.yaml` or a `kustomization.yaml` |
| `project.has-docs` | a file under `docs/`, a `*.md` file, or a docs generator config |
| `project.has-mobile-app` | `AndroidManifest.xml`, `Info.plist`, an Xcode project whose `project.pbxproj` declares an application target, or the `com.android.application` plugin |
| `project.has-infrastructure` | any `iac.*` fact below |
| `project.has-customer-profile` | `.ai-engineering/config.toml` declaring `customer = "<id>"` — never an owner name, never a dependency |
| `project.has-bff` | `.ai-engineering/config.toml` declaring `"project.has-bff" = true` under `[facts]` — detection does not guess a BFF from a repository name or a framework pair |
| `project.wants-iso-27001` | `.ai-engineering/config.toml` declaring `"project.wants-iso-27001" = true` under `[facts]`, opting the project in to ISO 27001 rules |
| `iac.terraform` | `*.tf` |
| `iac.bicep` | `*.bicep`, `*.bicepparam`, `bicepconfig.json` |
| `iac.arm` | a JSON template whose `$schema` is a `deploymentTemplate.json` |
| `iac.cloudformation` | `template.yaml`/`template.yml`/`template.json` with `AWSTemplateFormatVersion` or `AWS::CloudFormation::` |
| `iac.sam` | `samconfig.toml`, or `template.yaml`/`template.yml`/`template.json` with an `AWS::Serverless::` resource |
| `iac.cdk`, `iac.pulumi`, `iac.helm` | `cdk.json`, `Pulumi.yaml`, `Chart.yaml` |
| `iac.kustomize` | `kustomization.yaml` / `kustomization.yml` |
| `iac.kubernetes` | a YAML file whose top-level keys carry both `apiVersion` and `kind` |
| `iac.dockerfile` | a `Dockerfile*` |
| `cloud.azure` | a `Microsoft.*` resource type, an `azurerm_*`/`azapi_*` Terraform resource or provider, `bicepconfig.json`, `staticwebapp.config.json` |
| `cloud.aws` | an `AWS::*` resource type, an `aws_*` Terraform resource, data source or provider, `samconfig.toml`, `cdk.json` |
| `cloud.gcp` | a `google_*` Terraform resource, data source or provider, `app.yaml`, a Functions Framework dependency |
| `cloud.target.azure-functions` | `host.json` plus function code (`function.json`, `[FunctionName]`, `app.http(`, a Python trigger) |
| `cloud.target.logic-apps` | a `workflow.json` |
| `cloud.target.container-apps` | a `Microsoft.App/*` or `azurerm_container_app` resource and a `Dockerfile` |
| `cloud.target.aks` | a `Microsoft.ContainerService/managedClusters` or `azurerm_kubernetes_cluster` resource |
| `cloud.target.app-service` | a `Microsoft.Web/sites` (not a function app), `azurerm_*web_app` or `azurerm_app_service` resource |
| `cloud.target.api-management` | a `Microsoft.ApiManagement/service` or `azurerm_api_management` resource |
| `cloud.target.static-web-apps` | `staticwebapp.config.json` |
| `cloud.target.lambda` | an `AWS::Serverless::Function`, `AWS::Lambda::Function` or `aws_lambda_function` resource |
| `cloud.target.step-functions` | an `AWS::Serverless::StateMachine`, `AWS::StepFunctions::StateMachine` or `aws_sfn_state_machine` resource |
| `cloud.target.ecs` | an `AWS::ECS::TaskDefinition` or `aws_ecs_task_definition` resource and a `Dockerfile` |
| `cloud.target.eks` | an `AWS::EKS::Cluster` or `aws_eks_cluster` resource |
| `cloud.target.app-runner` | an `AWS::AppRunner::Service` or `aws_apprunner_service` resource |
| `cloud.target.api-gateway` | an `AWS::ApiGateway*` resource, an `aws_api_gateway_*` or `aws_apigateway*_api` resource, or a `google_api_gateway_*`/`google_apigee_*` resource |
| `cloud.target.cloud-run-functions` | an `@google-cloud/functions-framework` or `functions-framework` dependency |
| `cloud.target.cloud-run` | a `google_cloud_run_service`, `google_cloud_run_v2_service`, `google_cloud_run_job` or `google_cloud_run_v2_job` resource and a `Dockerfile` |
| `cloud.target.gke` | a `google_container_cluster` resource |
| `cloud.target.app-engine` | `app.yaml` |
| `forge.github` | `.git/config` naming `origin` on `github.com` |
| `forge.azure-devops` | `.git/config` naming `origin` on `dev.azure.com` or `*.visualstudio.com` |
| `ci.github-actions` | a workflow file under `.github/workflows/` |
| `ci.azure-pipelines` | `azure-pipelines.yml` / `azure-pipelines.yaml` |

Facts whose marker in 8.3 is a heuristic rather than a file are not printed: the repository
name ending in `-bff`, or "the server routes call other services over HTTP". The remote URL
is never printed — only the fact and the path `.git/config` — so a remote carrying a
credential never reaches the output. A linked worktree keeps its `.git/config` outside the
tree, so no `forge.*` fact is printed there. Folders that hold copies of other trees
(`node_modules`, `vendor`, `dist`, `build`, `.git`, …) and this tool's own `.ai-engineering`
state are not walked; `config.toml` is read directly by path for its three declarations.

## `ai-eng check run skills.lint`

`ai-eng check run skills.lint` validates every `skills/<name>/SKILL.md` against design 24.1
S6. It exits 1 when any of these fails, and 0 when every skill passes:

1. the directory has no `SKILL.md`;
2. the frontmatter block is missing or cannot be parsed;
3. `name` is missing, longer than 64 characters, or uses anything but lowercase letters,
   digits and hyphens, or does not match its directory;
4. `description` is missing, empty, or longer than 1,024 characters;
5. `license` is missing or does not equal the repository's `license`, declared in
   `package.json` or, when that declares none, in `Cargo.toml` (`[package]`, else
   `[workspace.package]`);
6. the body after the frontmatter is over the 10,000-token budget (bytes ÷ 4, the same
   estimate `bun run tokens` uses).

When neither manifest declares a readable `license`, the check assumes none and fails with a
`repository-license-missing` finding on `package.json` (or on `Cargo.toml` when there is no
`package.json`) instead of judging skills against a licence the repository never declared.

`--json` prints one `arcasiles.check-result/v1` record, the same shape `conformance.traceability`
writes under its `record` field: `schema`, `check` (`skills.lint`), `command`, `tool`, `outcome`,
`exitCode`, `findings` (each with `rule`, `severity`, `message`, `file`), `durationMs` and
`startedAt`. The human run prints one summary line — the skill count, the passing count and the
findings count — then one line per finding.

## `ai-eng check run hygiene.diff`

`ai-eng check run hygiene.diff --base <ref>` runs the commit hook's added-line scan against
the change from `<ref>`. It judges only lines the diff adds, so an older marker or path never
blocks a new change. Each finding is one line naming the file, the line, the rule and the fix:

- `integrity.no-suppression`: a linter-suppression marker of any supported stack (TypeScript,
  Python, C++, Rust, Go, C#, Kotlin, Java, Swift, Shell or the configuration allow-list).
  Markdown and MDX documents are not judged for markers, so a document can name one;
- `privacy.no-machine-paths`: a macOS or Windows home-directory path with a separator after
  the account name, or at commit only the committing person's own Linux home when it lives
  under the Linux home root. CI has no Linux rule because its home belongs to the runner.

A prose mention of a path is not a finding. While `.ai-engineering/overrides.toml` holds a
valid `no-verify` entry with a reason and an end date, the findings print as warnings and the
check exits 0; an expired entry refuses again. Exit 1 means at least one finding; exit 2 means
the base ref or the diff could not be read.

The GitHub and Azure gates `ai-eng init` writes run this check on every pull request, against
the branch the change goes to. The GitHub gate runs once per change, on its pull request, with a
time limit, and a newer push to it cancels the run before. An Azure run for a plain push skips
this step, because it does not say where the branch goes: the commit hook is what judges it.

## `ai-eng check run delivery`

`ai-eng check run delivery` prints, for each delivery rule of the project's kind, `met`,
`missing`, `excepted` or `cannot tell`, with the file or setting behind the answer. The kind is
`[delivery] kind` in `.ai-engineering/config.toml`: `website`, `app`, `package` or `tool`.
`ai-eng init` writes it from what the tree shows, and `ai-eng init --kind <kind>` changes it.

The rules, their kinds and which of them hold a release come from the pinned
[Engineering Rules](https://github.com/arcasilesgroup/engineering-rules). The command reads the
repository's files and Git history. It runs no project code, asks nothing over the network and
starts no CI run. A rule only a reader can judge is `cannot tell`.

A daily run exits 0 whatever it finds. Add `--release` in a release step: it exits 1 while a
rule that holds a release is neither `met` nor `excepted`, `cannot tell` included. Those rules
are release notes, tests on the released commit, a written way back and a check after release.

An exception is an entry in `.ai-engineering/overrides.toml`:

```toml
[[delivery.except]]
rule   = "release.way-back"
reason = "the way back is being written"
until  = "2027-03-01"
```

A decision of the project's owner may carry `owner-decision = "2026-12-29"`, the day it was
taken, in place of `until`: it stands until they change it. An entry with no reason, no date,
a past `until` or an unknown rule excuses nothing, and the command says which.

A monthly GitHub ceiling for a private repository is
`[delivery] github-ceiling = "<amount> a month"` in `config.toml`.

## `ai-eng check run --stage stop`

`ai-eng check run --stage stop [--json]` runs the Stop stage (design 7.2 stage 2) by hand.
The Stop hook calls the same stage, so the terminal and the command can never disagree. It
compares every uncommitted protected settings file with HEAD, runs the warning check of each
stack whose files the turn changed (`tsc`, `eslint`, `svelte-check`, `dotnet build`, `cargo`,
`actionlint`, `shellcheck`), and runs the project's architecture tool for the stack the turn
touched: dependency-cruiser, cargo-deny, or `dotnet test` on the ArchUnitNET test project after
`dotnet build`. dependency-cruiser reads the JavaScript files the turn changed; when the turn
changed its rules file, it reads the whole project, because code the turn never touched can
break a new rule.

Last, it runs the tests of the changed packages, one command per changed package. For JavaScript that is
`<package manager> run test` in the nearest folder whose `package.json` declares a `test` script,
with the package manager read from the lockfile at the root. For Rust it is `cargo test --offline`
in the nearest folder with a `Cargo.toml`, and for .NET `dotnet test` at a root that holds a
solution or a project, or else in the folder of the nearest solution above the changed file, or
else of its own project. A test or a build that fails keeps the turn open; a runner that could not
start (a dependency missing while offline, a command not found) is reported as not run. The tests
use what the other checks left of the budget.

Every tool shares one 20 s budget. A tool still running when the budget ends is
killed. For a test run, the programs it started are killed with it, except on Windows. For the
other tools they may keep running: on Windows that includes the tool itself when a
`.cmd` file starts it. A missing tool or an expired budget is reported as not run,
never as a pass. On Claude Code, Cursor and Grok Build the Stop hook may run for 30 s, so the host
does not cut a slow check short and end the turn. Older installs allow 5 s on Claude Code and 10 s on Cursor
until `ai-eng update` refreshes them.

A passing check is remembered in `.ai-engineering/cache/stop.json` by the SHA-256 of HEAD plus
the bytes of every changed file the check reads and every configuration file that selects it,
plus the names of the files it reads that the turn deleted, so a changed configuration
(`tsconfig.json`, `package.json`, an ESLint config, `Cargo.toml`, `Directory.Build.props`) or
a deleted file is a cache miss. The rule in one line: the key covers HEAD, the changed and
deleted inputs and the check's own configuration. A second Stop with the same files runs
nothing; a failure, a missing tool and an expired budget are never remembered; a missing,
broken or unwritable cache file only makes the check run again. The settings comparison costs
milliseconds and always runs.

`--json` prints one `arcasiles.check-result/v1` record with `check` `stage.stop` and one of
three outcomes: `pass` when no check failed and nothing was left not run; `fail` when a
planted warning, a failing test, a weakened setting or a layer-rule violation is open; `unverified` when a
check that had to run could not run and nothing failed. Findings carry the problems as errors
and the not-run lines as warnings. Exit 0 means `pass`; exit 1 means `fail` or `unverified`;
exit 2 means the stage name or the command is wrong. The human run prints the findings and one
summary line.
