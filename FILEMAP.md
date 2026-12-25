# File map

What each file and folder is for.

The source tree is generated from the tree itself by `bun run filemap`. Adding, moving
or removing a file under `src/` or `scripts/` fails `bun test` until `scripts/filemap.ts`
describes it, so this half of the map cannot drift. Everything after the closing marker
is written by hand.

<!-- filemap:source begin -->
```
src/                             The governor: the CLI, the chain of guards, the git floor and the installers
  branding.ts                    The terminal identity: the palette comes from the generated src/theme.ts, never from here
  chain/                         What a host calls once per tool call, and how a denial is written for each surface family
    dialect.ts                   One denial protocol per surface family: JSON on stdout, plus a status where the host reads one
    mod.ts                       The dispatcher: the event-to-guards table, the verdict cache and one process per call
  cli.ts                         Raw argv and the prompts for what is missing; every human verb gets a line in --help
  commands/                      One module per CLI verb
    check-result.ts              The check-result record, kept here since its source platform-contracts was retired at 1.0.0, and the tool stamp every check writes
    check.ts                     `ai-eng check run`: the check catalogue, conformance.traceability with its conformance.json artefact, skills.lint, hygiene.diff, and an exit code a gate can read
    config-ci.ts                 The CI half of `ai-eng config`: the [ci].provider rewrite and the gate file swapped with it
    config.ts                    `ai-eng config`: add or remove surfaces, or switch the CI provider
    contract.ts                  `ai-eng contract suggest`: AGENTS.md lines argued by refusals that repeat across sessions, printed and never written
    detect-facts.ts              The fact reader behind `ai-eng detect`: a bounded, link-refusing walk and the marker tables of design 8.3
    detect.ts                    `ai-eng detect`: the project profile, one fact per line with the file that proves it, or one JSON document
    doctor.ts                    `ai-eng doctor`: the check registry, a real adversarial payload and measured latency
    hygiene-check.ts             `hygiene.diff`: the added-line scan for suppression markers and home-directory paths, one finding line per hit
    infinitary.ts                `ai-eng infinitary add | remove`: put the guard inside Infinitary or take it out, and time it
    init-shared.ts               The install entries for one surface set, shared by init and update so the two never disagree
    init.ts                      `ai-eng init`: install the governor in this repository, asking about the machine side first
    rules-infinitary.ts          `ai-eng rules infinitary`: the Infinitary runbook, themes and brief token budget built from the catalogue
    rules.ts                     `ai-eng rules`: the pinned Engineering Rules catalogue, one line per rule or one record
    skills-lint.ts               `skills.lint`: SKILL.md frontmatter, name and description limits, body token budget and licence-header sweep
    traceability-gate.ts         The seven refusals of conformance.traceability, the design-lock hash check and the conformance report it builds
    traceability.ts              The requirement record, the test-title scanner and which blocking requirements have an active citing test
    uninstall.ts                 `ai-eng uninstall`: two scopes, sweeping every file the lock declares ai-eng's
    update-binary.ts             The binary half of `ai-eng update`: one registry read, the install delegated to the package manager
    update.ts                    `ai-eng update`: the binary first, then the machine and this repository brought up to date
    work.ts                      `ai-eng work`: the lane board and its three doors out — tidy, park, drop
    worktree.ts                  The `ai-eng worktree` parser; merge transactions live in src/git/merge.ts
  embed.ts                       The binary is the payload: every skill and template is read from folders the binary carries
  env.ts                         Machine and repo paths, session identity and config reads: the floor every module needs
  floor/                         What the three-line git shims exec into: commits and pushes judged without an agent
    entry.ts                     `ai-eng git <hook>`: the entry the three-line shims exec into
    hooks.ts                     The hooks the floor answers, named once: the shims to install, check and remove
    index.ts                     The git floor itself: the DECISIONS.md gate, the secret scan, the added-line hygiene scan and the push rules
    template.ts                  Uninstall's restore of global Git template state recorded by older versions
  git/                           Git: the one runner, the context resolver, lanes, merges and worktree reads
    context.ts                   resolveContext: root, branch or detached head, linked worktree, and the base with where it came from
    lanes.ts                     The lane model: one task, one branch, one folder and, where there is a forge, one PR
    merge.ts                     Reviewed-SHA merge transaction: exact parents and tree, base-ref compare-and-swap, safe refresh
    run.ts                       The one Git runner: status, raw stdout and stderr, optional config isolation, commit identity — `isolatedGit` for every read outside a hook, `personalGit` for the declared exceptions that need the person's own config
    shared-worktree.ts           Where a worktree lives, what a slug may be, and the git argv every `ai-eng worktree` verb runs
    worktree.ts                  The reads every worktree verb shares: location, registered list, cleanliness, in-progress operation
  guards/                        The guards, each a predicate over the payload or over the shared shell model
    arch-rules.ts                The one place that finds a project's layer rules: dependency-cruiser, import-linter, depguard, cargo-deny wrappers and ArchUnitNET
    aws-key-write.ts             The edits and commands that write an AWS access key into a file
    checkpoint.ts                The workflow gate: checkpoint schema, lifecycle, gate order and Stop enforcement in the chain
    command-writes.ts            The files a shell line writes, and where each lands once its links are followed
    computed-ref.ts              Which computed words of a git command are taken as refs, from what their own line shows
    force-push.ts                Whether a shell line force pushes onto the main or master branch
    indirect-readers.ts          What find -exec, tar, git, interpreters and the search tool would print without naming the file as a reader does
    injection.ts                 Instruction-shaped text in whatever the agent is about to consume, judged by where it came from
    lease.ts                     One folder, one writer: a second session's write in a folder written in the last fifteen minutes
    local-rules.ts               The declarative local rules the injection guard matches against a scope of the input
    loop.ts                      The same call repeated, or the same failure retried with the arguments tweaked each time
    no-stash.ts                  Work never leaves its branch for the stash, which belongs to no branch and shows on no board
    no-verify.ts                 Anything that skips .git/hooks, and every comment that silences a linter or type checker
    policy-files.ts              Which files hold the person's policies, which an agent proposes changes to and never writes
    policy.ts                    Command-scope policy: the classification core of bash-guard, ported and verified against the original
    private-files.ts             Which paths hold private keys or environment values, as written and as the file a link lands on
    real-path.ts                 Where a path really lands, following links that exist or are about to
    result.ts                    The verdict union every guard answers with, declared once so a new member lands in all of them
    self-protect.ts              Writes against the things that govern the agent, and nothing else
    settings-protected.ts        The settings guard: one table of protected line patterns, and the end-of-turn comparison with HEAD
    shell.ts                     Just enough POSIX shell grammar to read a command the way the shell will
    spoken-secret.ts             The spoken-secret guard: a submitted prompt, a command or read whose purpose is to show a secret, or a tool result that carries a credential of a known shape
    wrap.ts                      Test-command detector and the rewrite to `ai-eng wrap test` before the command runs
  install.ts                     The installer behind init, update and uninstall: templates to disk, idempotent, one rule per file
  notice.ts                      Two signals decided in one place: a newer release on the registry, and a repo installed by an older binary
  payload.ts                     Payload normalization and shared call fingerprints: both host spellings, one shape
  receipts.ts                    The receipt: one JSON per execution, append-only; the signature is the Receipt-Id trailer git keeps
  redact.ts                      Deterministic secret redaction: one table of credential shapes, shared with the spoken-secret guard
  shared-hash.ts                 The SHA-256 file hashing helper its callers share
  shared-hygiene.ts              The marker table and home-path regex shared by the agent guard, the commit hook and the CI check
  shared-project-fs.ts           Root-bound reads, rewrites and removals: no links and no path that leaves the repository
  shared-regex.ts                ReDoS screening for patterns that arrive from configuration and run inside the hook
  shared-verbs.ts                The verb vocabulary and its suggestion line: an unknown verb is answered with what to type instead
  stages/                        The delivery pipeline's stages, shared by the hooks and `ai-eng check run --stage`
    stop.ts                      Stage 2, at the end of a turn: protected settings, the warning check of each stack whose files changed, and the project's architecture tool inside one 20 s budget
  surfaces/                      Each host: what it supports, where its carrier lives, and what wrote it on this machine
    adapters.ts                  The surfaces registry and carrier table, read from surfaces.json
    canon-install.ts             Install the global canon once per machine and mirror it into the hosts' skill folders
    carriers-install.ts          Write and remove the carriers: the machine-side hook or plugin and the chain bundle beside it
    infinitary.ts                The two hook entries Infinitary runs, written into and removed from the person's Claude Code settings
    machine-state.ts             Custody of machine.json, the machine-side record of what wrote each carrier
    surfaces.json                What each host can enforce, measured: the table doctor and the docs follow
  theme.ts                       GENERATED from brand/tokens.json by `bun scripts/brand.ts gen`; never edited by hand
  ui.ts                          The CLI's prompts and messages over @clack/prompts, styled by src/theme.ts
  version.ts                     The product version read from package.json, the one place a version number is written
  workflow/                      The workflow checkpoint the chain gates on
    checkpoint.ts                Checkpoint codec, legacy normalization and lifecycle transitions
  wrap/                          The deterministic test-output filter `ai-eng wrap test`
    index.ts                     `ai-eng wrap test --base64 <cmd>`: run the real command, print only failures and a summary
    paint.ts                     Pure painters for `ai-eng wrap test`: text in, failure blocks out, one shape per runner
scripts/                         Maintenance and release tooling, none of it on the shipped binary's runtime path
  agy-hook-proof.ts              Run the rendered agy hook line under cmd.exe on a Windows runner: absent allows with one reason line, present denies on stdout
  artifact-a11y.ts               The static accessibility gate: the part of WCAG 2.2 AA that markup alone can prove
  artifact-axe.ts                The browser gate `bun run a11y`: axe-core in system Chrome, keyboard, reflow, no script
  bench-chain.ts                 `bun run bench`: the chain's CPU budget, in process and through the installed command; a gate
  brand.ts                       The brand system compiled: brand/tokens.json into src/theme.ts, the CSS and the gallery
  build.ts                       The one build entry point: compile the binary to a scratch file and rename it into place
  chain-bundle.ts                Build the chain module the in-process hosts import, as one self-contained file
  chain-entry.ts                 The `ai-eng chain` entry point those hosts import: chain(event, payload, opts)
  filemap.ts                     This generator: the source tree in FILEMAP.md, derived from the tree
  findings-check.ts              Maintainer instrument: annotate a review round's findings with the evidence Git can check; never a gate
  findings-signals.ts            Pure review-finding signal checks, tallies and round parsing for findings-check.ts
  first-install-probe.ts         The first-install judge: init every surface and run each written hook line in the host's shells
  mutation-plan.ts               The mutation campaign's budget judge: the measured ceiling, the estimate and the refusal that names both
  mutation-shards.ts             Splits the nightly mutation campaign into shards and scores the whole core from their reports
  pack-binary.ts                 Stage the host binary and, when the release job left it, the signed macOS binary, into prebuilt/
  package-consumer-smoke.ts      Pack or take a tarball, install it in temp npm and Bun consumers, run `ai-eng --version`
  packed-binary.ts               What the packed tarball may carry, and the hook line a shipped target must name: prebuilt/ai-eng-<target>
  proof-bare-folder.sh           The compiled binary on a folder nothing governs: init, doctor, uninstall, on a throwaway runner
  proof-cli-ux.sh                Sandbox proofs for the CLI experience gates: EVIDENCE lines, exit 0 only when all hold
  proof-cli.sh                   Every human verb and lane flow end to end, against a real binary in a bare repo
  proof-installed-ci.sh          The pipeline the governor installs into a repo, exercised on this commit's code: machine side, workflow, gate, pins
  quickstart-video.ts            Analyze the real VHS quickstart recording, then render the brand cards, captions and highlights
  readme-assets.ts               Render the README's five figures, dark and light, from the repository, with no image model
  readme-figures.ts              The README's five figures as data and drawing: nodes, one-anchor edges, captions, text versions
  record-list.ts                 The weekly list of merged changes without a complete task record, kept in one issue; never a gate
  release-flags.ts               The version decides the release flags: a prerelease never claims Latest
  release-policy.ts              Release gate: a signed annotated tag on the dispatched SHA by an allowlisted key, NOTICE.md rights
  release-sbom.ts                Runtime-only CycloneDX SBOM for a packed tarball, named by its sha256
  release-version.ts             Release test for design 24.2 S10: package and changelog agree, the envelope copy (kept here; platform-contracts is retired at 1.0.0) matches its pin, and a schema field removed since the base commit needs a major bump
  report-scheduled-failure.sh    One open issue for failed scheduled runs, with the end of each log
  surface-docs.ts                `bun scripts/surface-docs.ts`: writes docs/configuration.md's standing table and the README's host lines from src/surfaces/surfaces.json
  sync-ci-template-pins.ts       `bun run version-packages` step: rewrite AI_ENG_VERSION in both CI templates from package.json
  system-scope.ts                Which systems platforms.yml runs: those whose code a pull request touches, all on a night or a release
  test-shard.ts                  One time-balanced shard of the test suite, for the four Windows pull-request runners
  tokens.ts                      `bun run tokens`: skill-frontmatter and AGENTS-template byte counts
  toolchain.sh                   The CI toolchain, installed only by download with bytes checked against the publisher
```
<!-- filemap:source end -->

## The rest of the repository, the entries worth naming

The rows below name the entries a reader or an agent is likely to want. `git ls-files` is
the full inventory and `ls <folder>` lists what a folder holds, so only the source tree
above claims to be complete.

```
AGENTS.md                      Project instructions + Project config read by skills/agents
DECISIONS.md                   Standing decisions (## D-NNN)
CHANGELOG.md                   User-facing change log, written by changesets
CONTRIBUTING.md                How a change is made: branch, commits, checks, review
LEARNINGS.md                   Promoted rules (## Rules); its append-only log lives in docs/history/learnings-log.md
FILEMAP.md                     This file
NOTICE.md                      Attribution per skill: source, author, license, URL, redistribution
THIRD-PARTY-NOTICES.md         What ships from third parties, and under which license
PERMISSIONS.md                 Azure DevOps triage read routes and scope boundaries
README.md                      What the product is, the guards, the install and the limits
SECURITY.md                    How to report a vulnerability
CODE_OF_CONDUCT.md             Contributor Covenant: how we treat each other in issues, PRs and reviews
LICENSE                        Apache-2.0: the terms this project ships under
package.json                   Version, scripts, the three runtime dependencies, published files
tsconfig.json                  Type checked paths: src, tests, scripts and packages
.gitattributes                 Keeps LF line endings on every checkout, Windows included
.gitignore                     What git must never ship: build output, installs, local state
.gitleaksrc.toml               The secret scan's config: gitleaks' default rules, loaded on purpose, no path exempted
.gitleaksignore                Fixture secrets the scan may skip, one fingerprint each, never a path or a rule
.no-mistakes.yaml              Settings for the no-mistakes gate this repo runs on its own changes
.snyk                          Snyk's two named code exclusions: the offline eval scorer and src/chain/mod.ts
bunfig.toml                    Bun's runtime settings for this repo's scripts and tests
bun.lock                       The dependency lockfile: one resolved version per package
sonar-project.properties       SonarCloud scope and quality gate settings
stryker.conf.mjs               Mutation testing: both campaigns, and what they must not mutate
.changeset/
  config.json                  Changesets configuration
  <slug>.md                    Pending package version and release summary
.codegraph/
  .gitignore                   Local code-graph cache settings; the cache itself never ships
.cursor/
  hooks.json                   Cursor's hook wiring, so the editor runs the chain like the other hosts
.github/                       CI workflows, dependency and release automation, and the README image assets
bin/
  ai-eng.js                    The published entry point: runs the stamped binary (prebuilt/ or dev dist/) or falls back to src/cli.ts under Bun
brand/
  components.css               Style body spliced between the brand CSS markers
  components.js                The page script: scroll-spy, tabs, copy, filters, expand all
  gallery.html.tpl             The reference page: every component live, its markup and its do and don't
  mark.svg                     The {ai} mark, copied byte for byte from the website's favicon; the README hero draws it as an image
docs/
  global-carriers.md           Host carrier paths and their machine/repository scope
  surface-capability-matrix.md What each host can enforce, measured; the registry decides the standing docs print
  install.md                   Install edge cases: from source, no administrator rights, the Windows gitleaks fallback
  cli.md                       Every CLI verb, by who runs it
  lanes.md                     One task, one lane: list, tidy, park, drop, worktrees
  configuration.md             config.toml tables, the command-scope policy, the guard exceptions, the per-host standing table
  git-floor.md                 Every commit route, which ones the subject rule (convention and length) judges, and the bypasses it writes down
  troubleshooting.md           Symptom, cause, fix
  what-this-misses.md          Every known way past the guards, open, by design and closed, each with a test, a line or a command
  demo-30-seconds.md           The script for the 30-second recording: a dead guard still refuses, and the control where it does not
  posts/                       Research posts, drafted here and published by the captain: the fail-open finding first
  issues-draft/                Good-first-issue drafts, written and checked, not yet opened on GitHub
  skills.md                    The build loop, its triggers and the catalogue of all 28 skills
  web-floor.md                 The web floor: what it measures, the project's config, where it runs, and what it is not
  v6/
    design.md                  The v6 design: the specification spec/design.lock hashes and spec/requirements.json cites
  history/                     Records, never rewritten: the early blueprint, the recap, the learnings log
spec/
  contracts.json               The public commands, flags and schemas the gate checks the code against
  design.lock                  The SHA-256 of docs/v6/design.md, so conformance.drift can tell the design moved
  requirements.json            Every requirement record: id, statement, level, design source and the check that proves it
  tasks/                       One brief per task, <ID>.json, the task record design 25.1 defines
.ai-engineering/
  PRD.html                     Product scope, roles, business rules
  brainstorm.html              The interview behind this feature: what was wanted, what was refused
  config.toml                  This project's settings: surfaces, guards, policy, CI provider, git base
  overrides.toml               The only guard-off switch: one guard key per entry, a reason, an end date at most 30 days out
  ai-eng.lock                  Every file the install wrote, by sha256, and the version that wrote it
  arch.rules.json              The layer rules tests/arch.spec.ts enforces
  allowlist-baseline.txt       Doctor's recorded secrets allow-list: .gitleaksignore fingerprints and .gitleaksrc.toml paths
  research/                    Numbered research records, kept as written (001-… .html)
  workflow/
    checkpoints/               /ai-orchestrator plans (<slug>.json) + viewer.html
    features/                  /ai-orchestrator feature records
    test-plans/                /ai-test-planner plans (<slug>.json)
    reviews/                   /ai-adversarial-loop debate threads
skills/                        Installed skill canon
  ai-brainstorm/SKILL.md       Interview, classify and record approved feature intent
  ai-orchestrator/SKILL.md     Gated feature workflow in the selected checkout
  ai-pr/SKILL.md               Provider-neutral PR base selection and review loop
  ai-verify/                   Verification router, setup guide and shared review conventions
  ai-triage/                   Provider-neutral GitHub and Azure backlog analysis
  ai-design-md-planner/        Product taste interview and DESIGN.md creation
  ai-audit-design/             Measured browser-based interface audit
  ai-visual-recap/             User-invoked HTML recap procedure and assets
  ai-writing-behavior/         Agent behavior specification and calibration
  ai-stress-test/              Adversarial stress-test planning
  ai-geo-seo/                  Search, answer-engine and agent discoverability: probe, recipes, human checklist
  <skill-name>/                Every other shipped skill and its resources
packages/                      Code that ships on its own terms, next to the governor
  web-floor/                   `@arcasiles/web-floor`: the engine behind ai-audit-design; private, never published here (the gate runs the published `@arcasiles/web-quality`)
templates/                     Scaffolds init and update write into a governed repo
  *.tpl                        Page, settings, hook and config shells, installed or embedded
  FILEMAP.md.tpl               The file map a governed project starts from
agents/
  checkpoint-planner.md        Checkpoint plan schema and initial lifecycle
  adversarial-reviewer.md      The reviewer that hunts what the diff breaks
  fixer.md                     The reviewer's counterpart: fixes each open finding or disputes it with evidence
  ui-behavior-reviewer.md      Prototype against live UI behavior, from the capture fingerprints; read-only
  ui-visual-reviewer.md        State-matched screenshot pairs, judged proportionally; read-only
tests/
  git-context.spec.ts          Git runner and context resolver over real temp repos with isolated config
  checkpoint-guard.spec.ts     Checkpoint schema, lifecycle gates and Stop enforcement
  workflow-checkpoint.spec.ts  Checkpoint codec, legacy normalization and lifecycle transitions
  readme-assets.spec.ts        Every README image exists and is used; alt text, captions and text versions match the figures
  docs-lint.spec.ts            CLI verb citations and relative Markdown/HTML link integrity
  filemap.spec.ts              FILEMAP's source tree matches the tree, and every file is described
  worktree-command.spec.ts     CLI contracts for worktree creation, registered-checkout lifecycle and safe removal
  skills-lint.spec.ts          Skill frontmatter, Lifecycle, relative links and workflow contracts
  token-budget.spec.ts         Core token budgets and silent successful-hook output
  brand-templates.spec.ts      Exact-byte brand marker splice, drift and parity line
  artifact-a11y.spec.ts        The static accessibility gate on every page, and one failing fixture per rule
  skills.spec.ts               Skill contracts, including the local recap handoff
  ceremony-contract.spec.ts    Every skill, agent, script and template ai-orchestrator cites exists and ships embedded
  arch.spec.ts                 The layer rules in .ai-engineering/arch.rules.json, enforced
  generated-payload.spec.ts   Assert generated assets match their source files
  triage-*.spec.ts             Synthetic GitHub, Azure, routing and report contract tests for skills/ai-triage
  axi.spec.ts                  The ten AXI assertions against every executable script under skills/*/scripts/, with a byte budget per fixture response
  test-hygiene.spec.ts         No suite writes under tests/; sandboxed suites restore env and cwd
  package-consumer.spec.ts     The packed tarball installs and reports its version, Bun-only PATH included
  release-sbom.spec.ts         The SBOM lists only the installed runtime graph, deterministically
  release-workflow.spec.ts     release.yml builds from the dispatched SHA, packs once and publishes that tarball
  release-policy.spec.ts       Tag, signer and NOTICE.md refusals of the release policy
  check-workflow.spec.ts       check.yml's update step syncs with this checkout's binary, never a release installed behind it
  pull-request-checks.spec.ts  What a pull request and a release wait for, read from the workflows
  system-scope.spec.ts         A pull request runs the Windows or macOS suite when its changed lines name that system
  report-scheduled-failure.spec.ts  A failed scheduled run opens one issue with its log, or adds to the open one
  chain-contract.spec.ts       Dispatcher receipts, repo resolution, verdict cache and malformed-payload denial
  repo-root-precedence.spec.ts Which root a call belongs to: a governed repo nested in another wins, an undeclared one still inherits
  checkpoint-guard-contract.spec.ts  Exact checkpoint-guard refusals and allowed writes
  self-protect-contract.spec.ts      Exact self-protect verdict per shell shape and the layer that gives it
  shell-guard-contract.spec.ts       The shared shell reader: segments, quoting, redirects and substitutions
  guards-contract.spec.ts      Exact verdicts of the smaller guards and the override switch
  floor-contract.spec.ts       Uninstall's git-template restore and pre-push through the hook entry
  gitleaks-fixtures.spec.ts    Fixture secrets are skipped by fingerprint; a key outside that list still fails
  findings-check.spec.ts       Both-sided signal checks, counter invariants, round selection and Git-fact contracts
  receipts-retention.spec.ts   Daily, batched receipt retention triggered by the chain
  adversarial/                 Attack payloads the chain must refuse, per surface
  fixtures/
    findings/                  Captured multi-round review fixture (`rounds-hardening.json`) for findings checks
    env-snapshot.preload.ts    Records env and cwd before and after every suite for test-hygiene.spec.ts
    sandbox-env.ts             Snapshot/restore of AI_ENG_HOME, PI_CODING_AGENT_DIR, GIT_CONFIG_GLOBAL for sandboxed suites
    private-stdin.ts           A suite-owned stdin for prompt-driving suites, so runner input never answers a prompt
    fake-command.ts            Writes a PATH stand-in for a tool: shell script on POSIX, batch file on Windows
    git-recorder.ts            Records the git commands a test's code starts, on every platform
    gitleaks-shim.ts           Compiles and configures a `gitleaks` stand-in the floor finds on PATH
    gitleaks-shim-main.ts      The program behind gitleaks-shim.ts; answers from gitleaks-shim.json
    worktree-command.ts        In-process worktree command harness with isolated cwd, env and captured output
    triage-azure-signals-preview.mjs  Synthetic writer preview on loopback, memory-only reports
    verify-tiers/evals/        Test-only verifier scoring tools and evaluation fixtures
```

<!-- Add the app's own files below as they're created. -->
