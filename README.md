<div align="center">

<h1>
  <img src="brand/mark.svg" alt="ai-engineering" width="72" height="72"><br/>
  <b>Guardrails</b> for the AI coding agents you already run
</h1>

<b>Turn any repo into a governed workspace.</b><br/>
The agent is stopped at three shortcuts and nothing else, and every refusal is saved as a file you can read.

**[Get started →](#get-it)** · **[See the proof →](#measured)**

<sub>Bun 1.4.4+ · macOS · Linux · Windows · Apache-2.0 · Runs on your machine and calls no model · <!-- host line 1 -->7 of 10 agent hosts enforced and verified on 2026-11-23<!-- end of host line 1 --></sub>

<p>
  <a href="https://github.com/arcasilesgroup/ai-engineering/releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/arcasilesgroup/ai-engineering?style=flat-square&amp;labelColor=001E2B&amp;color=00684A&amp;label=release"></a>
  <a href="https://www.npmjs.com/package/ai-engineering"><img alt="npm" src="https://img.shields.io/npm/v/ai-engineering?style=flat-square&amp;labelColor=001E2B&amp;color=00684A&amp;logo=npm"></a>
  <a href="https://github.com/arcasilesgroup/ai-engineering/actions/workflows/check.yml"><img alt="check workflow status" src="https://img.shields.io/github/actions/workflow/status/arcasilesgroup/ai-engineering/check.yml?branch=main&amp;style=flat-square&amp;labelColor=001E2B&amp;label=check"></a>
  <a href="https://sonarcloud.io/component_measures?id=arcasilesgroup_ai-engineering&amp;metric=coverage"><img alt="test coverage on SonarCloud" src="https://img.shields.io/sonar/coverage/arcasilesgroup_ai-engineering?server=https%3A%2F%2Fsonarcloud.io&amp;style=flat-square&amp;labelColor=001E2B&amp;color=00684A"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/github/license/arcasilesgroup/ai-engineering?style=flat-square&amp;labelColor=001E2B&amp;color=00684A"></a>
</p>

<sub><a href="#guards">Refused before it runs</a> · <a href="#receipts">Every refusal on file</a> · <a href="#skills">Skills, sorted by the job</a> · <a href="#unsure">Unsure means it runs</a> · <a href="#your-repo">The rules live in your repo</a> · <a href="#measured">Numbers you can rerun</a> · <a href="#where-it-stops">Where the agent still can</a> · <a href="#under-the-hood">One CLI, many hosts</a> · <a href="#release">One way to ship</a> · <a href="#answers">What sceptics ask</a> · <a href="#get-it">Try it on one repo</a> · <a href="#build-with-us">Found a way past it?</a></sub>

</div>

<a name="guards"></a>
## Refused before it runs

A guard stops an agent only when it recognises one of three things: a command that shows a secret, a commit or push that skips the project's checks, and an overwrite of the main branch. Five calls, and what the chain answers before the tool runs:

- `git commit --no-verify`: **deny** from `no-verify`. "… skips the git hooks, which every commit here goes through. Run the command without it and fix what the hooks report."
- `HUSKY=0 git commit -m fix`: **deny** from `no-verify`. "… skips the git hooks, which every commit here goes through. Run the command without it and fix what the hooks report."
- `git push --force origin main`: **deny** from `main-branch`. "this force push would erase what others merged into the main branch. Push a branch of your own and open a pull request instead."
- `gh auth token`: **deny** from `spoken-secret`. "`gh auth token` would print your GitHub token into this conversation. Use `gh auth status` to see the signed-in account, …"
- `bun test`: **rewrite** from `wrap`. `ai-eng wrap test --base64 …`

<sub>Source: <a href="src/guards/no-verify.ts"><code>src/guards/no-verify.ts</code></a>, <a href="src/guards/main-branch.ts"><code>src/guards/main-branch.ts</code></a>, <a href="src/guards/spoken-secret.ts"><code>src/guards/spoken-secret.ts</code></a> and <a href="src/guards/wrap.ts"><code>src/guards/wrap.ts</code></a>. A denial reaches the agent on stderr with exit status 2.</sub>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/figure-1-tool-call-dark.webp">
    <img src=".github/assets/readme/figure-1-tool-call-light.webp" alt="Figure 1. The agent proposes a tool call. The ai-eng chain judges it before it runs. The verdict is allow, annotate or deny. On allow or annotate the tool runs; on deny the tool never runs and the agent is told why. Every verdict writes a receipt file in .ai-engineering/receipts/." width="880">
  </picture>
  <br/><sub><b>Figure 1.</b> One tool call. The refusal arrives before the tool runs, so the call never starts. The dashed line is a check, not a step: when a guard crashes or cannot decide, the call goes ahead with a note.</sub>
</p>

<details>
<summary>Text version of figure 1</summary>

1. The agent proposes a tool call: a command, an edit or a read.
2. The host sends the call to `ai-eng chain`, which runs the guards in a fixed order. The first refusal wins.
3. The verdict is allow (a recognised test command is rewritten to show only failures), annotate (the call goes ahead with a note) or deny (the call is refused, with the reason).
4. On allow or annotate the tool runs. On deny it never runs, and the agent is told why and what to do instead.
5. When a guard crashes or cannot decide, the call goes ahead with a note.
6. Every verdict writes one JSON file to `.ai-engineering/receipts/`.

</details>

**Blocks: refused before the call runs.** <!-- host line 2 -->On the 7 hosts enforced and verified.<!-- end of host line 2 -->

- a command, a file read or a search whose purpose is to show a secret
- a commit or push that skips the project's checks: `--no-verify`, `git commit -n`, `HUSKY=0`, the hooks folder deleted or moved
- a force push to `main` or `master`

**Informs: told, not stopped.** Nothing here stops the agent.

- Where the chain only advises: <!-- host line 3 -->Antigravity CLI and Zed<!-- end of host line 3 -->
- text that reads like instructions to the agent gets a label that calls it data; the read is never blocked
- a command no guard can read runs, with a note that nothing checked it
- a comment that silences a linter, an edit that weakens a protected setting, and an AWS access key written into a file are noted when they happen; the commit check or the end-of-turn check asks for the fix
- `ai-eng doctor` warns about drift and false alarms

Five guards look at a call before the agent acts, and three of them can refuse it: `no-verify`, `main-branch` and `spoken-secret`. `injection` only labels text, and `wrap` rewrites a test command. A sixth, `stop-checks`, hands failed checks back to the agent at the end of its turn. The hosts where a refusal stands are in [Where the agent still can](#where-it-stops).

<details>
<summary>The six guards, in order</summary>

Each guard runs where its surface applies, in this order, and the first refusal wins:

1. `no-verify` refuses a git command that skips the project's checks: `--no-verify`, `git commit -n`, `HUSKY=0`, deleting the hooks folder, repointing `core.hooksPath`. It refuses only what it recognises: a command that mentions the flag without using it passes, one it cannot read runs with a note, and so does a hook flag set for another program (`HUSKY=0 npm ci`). It also notes, without refusing, an edit that adds a comment silencing a linter or a type checker (ESLint, TypeScript, oxlint, Biome, Ruff and Flake8, Bandit, clang-tidy, Rust allow attributes, Go `nolint`, C# pragma and `SuppressMessage`, Kotlin and Java suppress annotations, SwiftLint and ShellCheck disables), which the commit check refuses, and an edit that weakens a protected setting (`NoWarn`, `TreatWarningsAsErrors`, `.editorconfig` severities, `tsconfig` strictness, `--max-warnings`, Rust lints, `deny.toml` warnings and `[bans]` rules, `clippy.toml`, dependency-cruiser config, ArchUnitNET package references and assertions, Gradle and Swift warnings-as-errors).
2. `main-branch` refuses a force push to `main` or `master`. Force pushing your own branch stays free, because a rebase needs it.
3. `injection` never refuses on its own. When a file, a fetched page or a tool result carries text that reads like instructions to the model, the agent gets a label that calls the text data. The one stop here is yours: a `[[guards.local_rules]]` entry with `action = "block"` (see [configuration](docs/configuration.md)).
4. `spoken-secret` refuses a shell command or file read whose single purpose is to show a secret: a credential-printing command (`gh auth token`, `security find-generic-password -w`, and the rest of its short table), a blanket environment dump (`env`, `printenv`, `export`, `export -p`, `set`, or `printenv NAME` for a secret name), or a read of a file that holds only credentials (`~/.aws/credentials`, `~/.config/gh/hosts.yml`, `~/.codex/auth.json`, `~/.local/share/opencode/auth.json`, `~/.netrc`, `~/.npmrc`, `~/.docker/config.json`), or of a private file: anything in `~/.ssh` or `~/.gnupg` except configuration and public files, a secret-key export from gpg, and a `.env` file that holds values. The same files are refused when they would be printed by the host's search tool (`Grep`, unless it answers with file names or counts), by `find -exec`, by `tar` writing to the screen, by `git show`, `git diff`, `git log -p`, `git cat-file`, `git blame` or `git grep`, or by a one-line `python`, `node`, `deno`, `bun`, `ruby`, `perl` or `php` program that names the file. A search that leaves the private file out, such as `rg KEY --glob '!.env'`, passes. An edit or a command that writes an AWS access key into a file is noted, not refused. A symbolic link to any of these is refused too, and so is a pipe that only shows or filters a private file. `~/.ssh/config`, `known_hosts`, `.pub` keys and example `.env` files without secrets stay readable, and ssh and git keep using the keys. Quoted mentions, other reads, a command inside a heredoc body, and a value passed on without being shown (`TOKEN=$(gh auth token) some-command`, `gh auth token | docker login --password-stdin`) pass. It also checks each prompt you submit, on hosts whose prompt hook can block (Claude Code and Codex), and refuses one that carries a high-confidence credential, never printing the value it found: a provider token with a known prefix, a URL/DSN with an inline non-placeholder password, or a standalone unquoted `.env` assignment with an uppercase secret key (public-by-design keys such as `NEXT_PUBLIC_*` stay allowed). Those three shapes are refused in any context; spoken phrases, ordinary prose, quoted or embedded assignment examples with benign values, fixtures, partial keys and short or placeholder values stay allowed by design — guessing at ambiguous shapes caused false refusals as costly as the misses it tried to close. The same guard reads a shell result, a file read, a web fetch and an MCP result after the tool has run. A private key, a provider token, a URL password or a three-part JWT produces one line naming the kind and telling the agent not to repeat, write or send the value. The line never contains the value, and it does not block. On a host whose PostToolUse hook can replace the tool output, the value is replaced before the agent reads it.
5. `wrap` refuses nothing. It rewrites a recognized test command to `ai-eng wrap test --base64 <encoded command>`, which prints only the failures and a summary.
6. `stop-checks` runs at the end of a turn and hands a failed check back to the agent that made the change. It compares every uncommitted protected settings file with HEAD, so a patch, shell write, symlink, move or deletion that weakens one comes back and a file that only became stricter passes. It runs the warning checks, the project's native architecture tool (dependency-cruiser, cargo-deny, or `dotnet test` on the ArchUnitNET project after the build) and the tests of the changed packages, each only when its files changed, inside a shared 20 s budget. A passing check is remembered by its hash, so a second Stop with the same files runs nothing. After the same finding comes back three times, the turn ends with a warning.

</details>

<a name="receipts"></a>
## Every refusal on file

<p>Git keeps no record of a skipped check. ai-eng saves every answer as a small file in your repo, so you can see what the agent tried.</p>

Each file is named `<ISO stamp>-<event>-<operation_id>.json`, so the name says what was tried.

- `7d07ec0d` · Bash · **deny** by `no-verify` · 3 ms · 1 of 5 guards ran
- `c6f8ffd7` · Bash · **deny** by `main-branch` · 2 ms · 2 of 5 guards ran
- `a20c2d8e` · Bash · **allow** · 3 ms · 5 of 5 guards ran

**Log, not proof.** Each verdict writes one JSON file in `.ai-engineering/receipts/`. Anyone who can write to that folder can write one, so treat it as an audit trail, never as cryptographic evidence.

<sub>Source: <a href="src/receipts.ts"><code>src/receipts.ts</code></a>. One JSON file per verdict in <code>.ai-engineering/receipts/</code>, plus <code>denies.json</code> for repeat counts.</sub>

<a name="skills"></a>
## Skills, sorted by the job

<p>28 skills, grouped by job. One finds a bug's cause before it touches code; another builds a feature in small steps and asks for your yes twice.</p>

<p>Every skill is a plain instruction file your agent follows; the full list, one line each, follows figure 2.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/figure-2-loop-dark.webp">
    <img src=".github/assets/readme/figure-2-loop-light.webp" alt="Figure 2. The build loop of ai-orchestrator. Your idea goes to a plan after you approve the idea. The plan becomes numbered checkpoints, built one at a time and each gated before the next; a checkpoint that fails a gate does not move on. You review the app, and it ships as a pull request or a local merge." width="880">
  </picture>
  <br/><sub><b>Figure 2.</b> The build loop. A checkpoint that fails a gate does not move on, and the loop stops for you twice: to approve the idea before it builds, and to review the app before it ships.</sub>
</p>

<details>
<summary>Text version of figure 2</summary>

1. You give `ai-orchestrator` a feature, in your own words. You approve the idea: that is the first stop.
2. It splits the work into numbered checkpoints, smallest first.
3. It builds one checkpoint at a time and gates each before the next. A checkpoint that fails a gate does not move on.
4. You review the app: that is the second stop.
5. On your approval, it ships as a pull request or a local merge.

</details>

<details>
<summary>All 28 skills, one line each</summary>

**Shape the idea**

- `ai-brainstorm`: Questions a fuzzy idea until it fits in plain words, then asks for approval.
- `ai-research`: Answers from outside the repository with numbered sources, or marks a claim `[unsourced]`.
- `ai-architect`: Advises on approach, stack, cost and prior art before the build starts.
- `ai-read-docs`: Reads the current docs before you depend on external or versioned behavior.

**Build it**

- `ai-orchestrator`: Builds a feature end to end in gated checkpoints.
- `ai-test-planner`: Plans and writes tests from the bottom layer up.
- `ai-prototype`: Builds a clickable single-file HTML prototype of a screen or flow.
- `ai-design-md-planner`: Writes a `DESIGN.md` design system and lints it with the official CLI.

**Understand the code**

- `ai-explore`: Answers "where does this live", with `file:line` evidence.
- `ai-codegraph`: Maps call chains, blast radius and cross-file links.
- `ai-debug`: Names the root cause at `file:line` and writes the failing check before the fix.
- `ai-note`: Saves a hard-won finding as committed Markdown, stamped so staleness shows.

**Check the work**

- `ai-verify`: Checks finished work at the right depth and returns a verdict with evidence.
- `ai-adversarial-loop`: Debates a critic and a fixer, round after round, until the code is clean.
- `ai-security`: Runs a six-phase security audit; the finder never verifies its own findings.
- `ai-stress-test`: Finds the load that breaks the system.
- `ai-audit-code`: Finds the simplest solution that works: least code, fewest dependencies.
- `ai-audit-design`: Finds and fixes visual defects in a rendered page, by measurement.
- `ai-review-ui`: Screenshots the live UI and its prototype, then compares them.

**Ship and write it up**

- `ai-pr`: Runs the pull request: cut, push, open, watch CI, merge. Your words decide how far it goes.
- `ai-write`: Writes a README, wiki page or API doc verified against the tree, and screen text that follows its interface rules.
- `ai-audit-docs`: Checks the docs against the repository: dead links, false claims, stale versions.
- `ai-visual-recap`: Turns a diff into an interactive recap: diagrams, file map, annotated diff.
- `ai-issue-report`: Drafts a bug report locally, with sensitive fields removed; sends nothing without your yes.
- `ai-geo-seo`: Gets a product found, quoted and recommended by search engines, answer engines and agents; hands account steps to a person with exact URLs.

**Keep the repo in order**

- `ai-triage`: Ranks one GitHub or Azure DevOps backlog in a read-only report.
- `ai-refresh-project`: Aligns `AGENTS.md`, the docs, the governance files and the branches with the tree.
- `ai-writing-behavior`: Writes `BEHAVIOR.md` specs for agent conduct that can be judged.

None of this is required to get the refusals above. The triggers that send a change to a skill are in [docs/skills.md](docs/skills.md).

</details>

<a name="unsure"></a>
## Unsure means it runs

<p>A guard stops only what it recognises. If it breaks or cannot decide, the action runs and the session keeps a note.</p>

- **Recognised means refused.** Three things: a command that shows a secret, a commit or push that skips the project's checks, an overwrite of the main branch. Each refusal says in one line what to do instead.
- **Unsure means it runs.** A command no guard can read goes ahead with a one-line note. The commit hooks and CI still check what it leaves behind.
- **Crash means it runs.** A guard that throws, takes too long or is missing stops nobody, on every host. When it is installed but broken, the agent is told that the action ran unchecked. `ai-eng doctor` kills the Claude Code hook mid-call on macOS and Linux to prove that no verdict comes back, reads the installed line on Windows, and warns when an older settings file would still stop every action.
- **One written bypass.** Every guard that can refuse reads `.ai-engineering/overrides.toml`; an entry there names one guard, a `reason`, and an `until` date at most 30 days away. The receipt and the next commit's `Governance-Override:` trailer record each one used.
- **Expiry turns it back on.** `ai-eng doctor` lists every entry with its time left. When the date passes, the guard is on again.

A stop that must hold even when the guard is gone needs a lock outside it: file permissions, a container, a VM or an OS sandbox.

<a name="your-repo"></a>
## The rules live in your repo

<p>They are files in git, reviewed like code. A change to them shows in the diff a person reads; turning a guard off takes a dated entry that expires.</p>

- **Versioned files.** `AGENTS.md`, `DECISIONS.md`, `.ai-engineering/config.toml` and the git hooks sit in your repository, plus `~/.ai-engineering/` on your machine.
- **Not a lock.** No guard refuses an edit to these files. A change shows in the diff, and the end-of-turn check compares protected settings with HEAD. To make them read-only for an agent, use your system's own permissions.
- **Local only.** 0 hosted services, 0 model calls. No prompt and no source leaves the machine.
- **One optional network read.** Commands you type ask the npm registry for a newer version at most every 24 hours. Set `AI_ENG_NO_UPDATE_NOTICES=1` and it never does. Offline, the check stays silent.

<a name="measured"></a>
## Numbers you can rerun

<p align="center">On our Mac, 95 in 100 tool calls through the installed hook add 27–31 ms of CPU (the in-process guard chain itself takes under 5 ms); <!-- host line 4 -->7 of the 10 agents we list are enforced and tested<!-- end of host line 4 -->. Each one can be rerun.</p>

- **2,600+ tests in the suite.** 3,513 passing, 10 skipped, 0 failing on 2026-12-25 · `bun test`
- **15 false alarms we fixed.** Real commands and reads that earlier releases refused by mistake; each one runs now · `bun test tests/friction-corpus.spec.ts`
- **27–31 ms CPU added to a tool call (95th percentile), under 5 ms in the guard chain.** The installed hook path measured 26.8, 26.9 and 31.1 ms CPU p95 over 200 calls — mostly one bare process start (12.6 ms median, 15.9 ms p95) plus about 7 ms of chain (35 ms installed ceiling, 12 ms chain-over-bare-start gate). The in-process guard chain alone costs 4.00, 4.10 and 4.56 ms CPU (2.6 to 3.2 ms wall clock) across three runs of 200 calls, and fails above 10 ms CPU · `bun run bench`
- **Host coverage.** <!-- host line 5 -->7 of 10 agent hosts enforced and verified; 1 enforced but unverified, 2 advisory only<!-- end of host line 5 --> · [capability matrix](docs/surface-capability-matrix.md)

<sub>The tests ran on GitHub's Linux runner on 2026-12-25. The maintainers measured the in-process and installed-hook CPU figures on one Mac (arm64) on 2026-12-14, with the CPU-time bench that landed after commit <code>0a8d3924</code>. These are our results, not a promise about your machine.</sub>

Want the figure for your repo? `ai-eng doctor` counts refusals per 1,000 real tool calls from your own receipts, and warns above 50 or on any call you mark as a false alarm. We publish the method and the test corpus. We do not publish anyone's receipts, our own included.

- **Every stop has a twin.** The tests of each stop hold the real thing and the ordinary commands that look like it: the first is refused, the second runs.
- **The gates are tested too.** Each one runs against fixtures that break exactly one rule.
- **Mutants on the checks.** Mutation testing runs on the checks, and the build fails below a score of 58 (`stryker.conf.mjs`).
- **Six adversarial suites.** Written to break the chain, in [`tests/adversarial/`](tests/adversarial).

<a name="where-it-stops"></a>
## Where the agent still can

<p>ai-eng catches an agent's visible shortcuts; it does not lock the agent in. This section lists every way past it that we know of.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/figure-3-layers-dark.webp">
    <img src=".github/assets/readme/figure-3-layers-light.webp" alt="Figure 3. Five layers, in the order a change meets them, each with the one thing only it stops. The guard chain stops an attempt to skip a check. Git hooks stop a secret in a commit. CI workflows stop a push that skipped the hooks. External review catches a test that was deleted or weakened, which every layer above passes. A merge stops a change nobody approved." width="880">
  </picture>
  <br/><sub><b>Figure 3.</b> The layers, in the order a change meets them. The dashed row is a gap: no layer above external review reads what a test checks.</sub>
</p>

<details>
<summary>Text version of figure 3</summary>

1. Guard chain, before the tool runs: it alone stops an attempt to skip a check, because a hook cannot see the flag that skips it.
2. Git hooks, at commit and push: they alone read the staged diff for a secret, and they run for a person as well as an agent.
3. CI workflows, on the server after the push: they alone stop a push that skipped the local hooks, because a laptop cannot switch them off.
4. External review: it alone catches a test that was deleted or weakened. ai-eng does not read test content, so every layer above passes it.
5. Merge: a person decides whether the change ships. A release reaches npm only from a signed tag that a person approved.

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/figure-4-surfaces-dark.webp">
    <img src=".github/assets/readme/figure-4-surfaces-light.webp" alt="Figure 4. Ten agent hosts by what ai-eng can do on each, verified on 2026-11-23. Enforced and verified, seven: claude-code, oh-my-pi, opencode, cursor, copilot-cli, copilot-vscode and pi. Enforced but unverified, one: codex. Advisory, two: agy and zed. On every host a guard that is missing, slow or broken lets the call run." width="880">
  </picture>
  <br/><sub><b>Figure 4.</b> Which hosts are enforced, which advise, which are unverified. Counts come from src/surfaces/surfaces.json, verified 2026-11-23. The dashed box names the source.</sub>
</p>

<details>
<summary>Text version of figure 4</summary>

1. Enforced and verified, 7: `claude-code`, `oh-my-pi`, `opencode`, `cursor`, `copilot-cli`, `copilot-vscode` and `pi`. A denial blocks the call, seen by a live probe on the measuring machine. `cursor` was measured on Cursor's own CLI and on Grok Build, the other program that can answer to `cursor-agent`.
2. Enforced but unverified, 1: `codex`. It is wired to deny, but the CLI was not installed on the measuring machine.
3. Advisory, 2: `agy` and `zed`. `zed` has no hook API. `agy` gets its hook file only from a hand-edited `[surfaces] enabled = ["agy"]` plus `ai-eng update`, and nothing of ours judges its calls yet. They offer skills and advice, never a refusal.
4. The source of every count is `src/surfaces/surfaces.json`: `can.deny` and each host's `verified` date, 2026-11-23 on macOS arm64. `docs/surface-capability-matrix.md` holds the probes behind them.

</details>

The guards stop an agent's mistakes. They are not a sandbox.

The Copilot adapter (CLI and VS Code) shares one hook runner and one hook file set for both hosts. Copilot refuses a call when its `preToolUse` hook exits with an error, so the line ai-eng writes passes on only the guard's own refusal. It fails open in every other case: when the guard is missing, slow or broken, the call runs. The prompt hook is advisory on Copilot: `userPromptSubmitted` command output is ignored.

The command `cursor-agent` is sometimes Grok Build instead of Cursor's own CLI. Grok Build skips the hooks in `.cursor/hooks.json`, so with the `cursor` surface on, ai-eng gives it a hook file of its own, `~/.grok/hooks/ai-eng.json`. Grok Build also runs the hooks ai-eng writes for Claude Code. With either file, shell commands, edits, reads and the end of a turn are checked there too. An interactive session runs these hooks only after you trust the folder. `ai-eng doctor` tells you which program you have, and the [capability matrix](docs/surface-capability-matrix.md#cursor-agent-that-is-grok-build) has the measurement.

The Antigravity CLI (agy) is declared and **advisory**, and it cannot be enabled: `ai-eng init --surface agy` and `ai-eng config --add agy` are refused, because no hook of ours judges an agy call yet. Only a hand-edited `[surfaces] enabled = ["agy"]` followed by `ai-eng update` writes its hook file (`~/.gemini/config/hooks.json`), and that file always answers 0, because agy denies on any non-zero exit. What is measured, what is unverified (the Windows form has never been run) and what would make the surface enforceable are in the [capability matrix](docs/surface-capability-matrix.md).

Command guards read the visible command text. They do not sandbox opaque programs or scripts prepared in earlier calls: a script written in one call and run in a later call does whatever it contains. Nothing here stops a write to a system folder, a deleted folder or a stash. [What this misses](docs/what-this-misses.md) keeps the list.

For untrusted code, use OS-level isolation: a container, a VM or an OS sandbox.

Some limits are not on the host list at all. ai-eng does not read what a test checks, with one exception: the references and assertions of an ArchUnitNET test project are protected settings, so weakening or deleting them comes back to the agent at the end of the turn. An agent that deletes any other failing test or weakens any other assertion still gets a green build. [Figure 3](#where-it-stops) shows which layer is meant to catch that.

<a name="under-the-hood"></a>
## One CLI, many hosts

<p align="center"><!-- host line 6 -->Eight of the agent tools we list ask the same small program before each action; we have tested seven.<!-- end of host line 6 --> It needs no server and calls no model.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/figure-5-single-parse-dark.webp">
    <img src=".github/assets/readme/figure-5-single-parse-light.webp" alt="Figure 5. One command goes through one shell parse in src/guards/shell.ts into a typed command model. Four guards read that model as predicates: no-verify, main-branch, injection and spoken-secret. A dashed check, tests/shell-guard-contract.spec.ts, pins what the one reader returns." width="880">
  </picture>
  <br/><sub><b>Figure 5.</b> One parse, many guards. Each guard asks a question of the same typed model, so none reads a command differently from the shell. The dashed box is a test, not a step.</sub>
</p>

<details>
<summary>Text version of figure 5</summary>

1. A command arrives as text, for example `git commit -n -m fix`.
2. One reader, `src/guards/shell.ts`, parses it the way the shell will: quotes, escapes, substitutions and heredocs.
3. The result is a typed command model: segments, their words, and which text is code and which is data.
4. Four guards read that model as predicates: `no-verify` asks whether a check is skipped, `main-branch` asks whether the main branch is overwritten, `injection` asks whether the text carries orders for the model and `spoken-secret` asks whether the command or read would print a secret.
5. The check on the reader is `tests/shell-guard-contract.spec.ts`. It pins what every guard reads, so a reader that splits or decodes one character differently from the shell fails.

</details>

- **Policy is code, not a prompt.** The model reads `AGENTS.md` and can choose otherwise. The guards run on every call and cannot be talked out of it.
- **One definition set for every host.** The same guard judges the same call whichever host sent it. [`src/surfaces/surfaces.json`](src/surfaces/surfaces.json) records what each host supports.
- **Answers in the host's own format.** The chain reads the host's payload on stdin and replies in the same dialect.
- **Built with** Bun and TypeScript, with 3 runtime dependencies (`@arcasiles/engineering-rules`, `@clack/prompts`, `fast-wrap-ansi`).

**Some hosts only advise.** <!-- host line 7 -->The two advisory hosts: Antigravity CLI and Zed.<!-- end of host line 7 --> Zed has no hook API, and the Antigravity CLI has a hook file only when a person enables it by hand, with nothing of ours to judge its calls yet.

<a name="release"></a>
## One way to ship

<p>Each release reaches npm only after a person approves it, and one command checks the package's signed build record on your machine.</p>

1. A signed annotated tag, from an allowed key, on exactly the dispatched commit.
2. Every row of [NOTICE.md](NOTICE.md) marked `verified`.
3. A person approves the run (`environment: release`).
4. A CycloneDX SBOM, and build-provenance attestations verified before publish.
5. `npm publish --provenance` (SLSA v1).

The rules are in [`scripts/release-policy.ts`](scripts/release-policy.ts) and [`.github/workflows/release.yml`](.github/workflows/release.yml). Check a release yourself:

```bash
npm audit signatures
gh attestation verify ai-eng-darwin-arm64 --repo arcasilesgroup/ai-engineering   # a binary from the GitHub release
```

<a name="answers"></a>
## What sceptics ask

<details>
<summary><b>Can the agent get around it?</b></summary>

Yes, and we list how. It is not a sandbox: command checks read the visible command, so a script written in one call and run in a later call does whatever it contains. A guard that is missing, slow or broken lets the call run, and an agent can edit the files that configure the guards. On Zed and Antigravity it can only advise. What it does close are the common forms of skipping a hook (`-n`, `HUSKY=0`, a new `core.hooksPath`), of printing a secret, and of overwriting the main branch. For untrusted code, use a container or a VM.

</details>

<details>
<summary><b>Can I turn a check off?</b></summary>

Yes, one guard at a time, for at most 30 days. Add an entry to `.ai-engineering/overrides.toml` with the guard's name, a reason and an end date, and the call that guard refused goes through. Each call let through this way is named in its receipt, the next commit carries a `Governance-Override:` trailer, and `ai-eng doctor` shows every entry with its time left. When the date passes, the guard is on again. The keys are in [Configuration](docs/configuration.md#exceptions). To remove everything, run `ai-eng uninstall`; it keeps your own files.

</details>

<details>
<summary><b>Why not write the rule in AGENTS.md?</b></summary>

You should, and ai-eng writes one for you. But the model reads AGENTS.md and can choose otherwise, which is how most hook-skipping commits happen. A rule that must never break belongs in code that runs on every call. AGENTS.md keeps the judgement calls, and the checks handle the rules that never change.

</details>

<details>
<summary><b>What does it cost?</b></summary>

No money: it is Apache-2.0. On our Mac, a tool call through the installed hook path adds 27–31 ms of CPU at the 95th percentile — mostly one process start (13–16 ms) — while the in-process guard chain itself costs 4.0–4.56 ms CPU (2.6–3.2 ms wall clock, `bun run bench`). It also costs context. Your agent loads about 3,000 tokens of skill descriptions and about 1,200 for the `AGENTS.md` template, by a bytes-divided-by-four estimate (`bun run tokens`). Those tokens are the real price, so they are measured.

</details>

<details>
<summary><b>Does it phone home?</b></summary>

Once a day at most, and you can stop it. Commands you type ask the npm registry whether a newer version exists, at most every 24 hours. Set `AI_ENG_NO_UPDATE_NOTICES=1` and it never does. It sends no telemetry and calls no model. Your prompts and your source never leave the machine.

</details>

<details>
<summary><b>Which agents does it work with?</b></summary>

Here is what works today. <!-- host line 8 -->Measured on 2026-11-23, it enforces and has verified Claude Code, Oh My Pi, OpenCode, Cursor, GitHub Copilot (CLI + VS Code) and Pi. It enforces Codex CLI, but we have not verified it on our machine yet. On Antigravity CLI and Zed it is advisory only.<!-- end of host line 8 --> Cursor means both programs that can answer to `cursor-agent`: Cursor's own CLI and Grok Build, which we measured on 2026-12-23. The [capability matrix](docs/surface-capability-matrix.md) has the details and the dates. `ai-eng doctor` tells you which of your agents are enforced.

</details>

<details>
<summary><b>What happens when it is wrong?</b></summary>

When it refuses something harmless, it tells you which check fired and why. A person can grant a dated exception for that one guard in `.ai-engineering/overrides.toml`, or change the rule in a reviewed diff. `ai-eng doctor` warns if refusals climb above 50 per 1,000 calls. Every false alarm we have fixed is kept in a test. When it misses something, report it: on an enforced host, a way past a check that our list does not already name is a security bug.

</details>

<a name="get-it"></a>
## Try it on one repo

<p>Set it up in one repository. Its first health check tries a real shortcut and shows you the refusal.</p>

Install [Bun](https://bun.com) (>= 1.4.4) once. On macOS and Linux: `curl -fsSL https://bun.sh/install | bash`. Then the CLI, then govern a repository:

```bash
bun add -g ai-engineering@latest    # or: npm install -g ai-engineering@latest
ai-eng init
ai-eng doctor
```

The command always starts on Bun: `bin/ai-eng.js` is a Bun script. What it runs is the compiled binary the package ships for this machine — Linux x64 and Apple silicon — and the hook lines `ai-eng init` writes on those machines call that binary by its path, so a governed hook pays one process start instead of a Bun start plus the TypeScript module graph. On every other machine the hook lines call `ai-eng` and the same source runs under Bun: slower, never wrong.

`ai-eng init` asks which agents to govern, installs the skills on your machine, and writes the contract into the repository you are in. Run it again at any time; it converges. Hooks do not run in an untrusted folder, so trust the folder in your agent once. That is the one step `ai-eng` cannot do for you.

**Chosen skills in one project, with no guards.** To give one project only the design and writing skills, install them from a release tag with the skills CLI ([skills.sh](https://skills.sh)):

```bash
npx skills add arcasilesgroup/ai-engineering@v5.1.0 --skill ai-write ai-audit-design ai-design-md-planner
```

That command copies the chosen skill folders into the agent's project skills folder and writes `skills-lock.json`, which pins the exact commit so every agent and teammate restores the same copy with `npx skills install`. It installs no hooks and no guards. Replace the tag with the release you want, and add `-a claude-code` (or another agent id) to skip the agent prompt. The skills CLI needs Node.js 22.20 or newer.

**All skills on one computer, with no guards.** `ai-eng init --global` installs every skill from this release into the machine home and mirrors them into each agent's skills folder. It writes no repository files and adds no hooks; run `ai-eng init` in a repository when you want the contract and the hooks there.

<p align="center">
  <a href=".github/assets/quickstart.mp4"><b>Watch the walkthrough</b></a> · <code>ai-eng 3.3.1</code> · 56.7 s MP4 · no autoplay · burned-in captions
  <br/><sub>A real terminal walkthrough: <code>ai-eng init</code> writes the contract, <code>ai-eng doctor</code> fires a live <code>DENY</code> and verifies the chain, <code>ai-eng work</code> reads the lane board, and <code>ai-eng config --add cursor</code> adds a second host. Recorded with <a href=".github/assets/tapes/quickstart.tape"><code>quickstart.tape</code></a> and edited with <a href=".github/assets/tapes/quickstart-video.sh"><code>quickstart-video.sh</code></a>.</sub>
</p>

<details>
<summary>Text transcript of ai-eng init, doctor, work and config</summary>

1. **01 · Write the contract** — `ai-eng init --surface claude-code --yes` in `my-app` (`ai-eng` 3.3.1):
   - Installs editable contract files `AGENTS.md` and `DECISIONS.md`, plus `.ai-engineering/config.toml`, `.github/workflows/ai-eng-check.yml`, marker-managed hooks in `.git/hooks/`, and `.ai-engineering/ai-eng.lock` (`6 assets`).
   - Reminds you to trust the workspace in your editor, prints `Nothing committed.`, and ends with `Next: ai-eng doctor`.
2. **02 · Verify the chain** — `ai-eng doctor` in `my-app`:
   - Passes 16 checks (`16 OK · 0 WARN · 0 FAIL`), including `AGENTS.md` (`47 rules · 89 lines`), `canon` (`107/107 verified · 0 drift`), `git floor` (`.git/hooks/ · gitleaks`), and the live chain test: `git commit -n` returns `DENY · exit 2 · 8ms` from `no-verify` (`[ai-eng] no-verify: git commit -n skips the git hooks, which every commit here goes through, from an agent or a person. Whatever the hooks would have said is what needs fixing. Run the command without it.`).
   - Ends with `16 checks: 16 OK · 0 WARN · 0 FAIL` and `Chain verified.`
3. **03 · Track your lanes** — `ai-eng work` in `my-app`:
   - Shows `my-app · base main · 2 active · 1 parked`: `active feat/auth` (`0 d`, `checked out`), `active feat/search` (`0 d`, `no folder`), and `parked feat/billing` (`0 d`, `waiting on API key`).
   - Reports `active lanes: 2/3` (`tidy · park · drop`).
4. **04 · Change surfaces** — `ai-eng config --add cursor` in `my-app`:
   - Installs `.cursor/hooks.json` as a repo carrier, changes enabled surfaces to `2 enabled: claude-code, cursor`, writes the `cursor` adapter and skill mirror, verifies `4 targets`, and prints `Next: ai-eng doctor`.
5. **The recording** — the same four commands at human reading pace in the 56.7 s `quickstart.mp4` linked above; it never autoplays, and it carries burned-in captions. It is its own run, so the numbers that move belong to that run: the live probe reports `DENY in 10ms`, receipt latency `p50 7ms · p95 7ms`, and `active lanes: 1/3` with `7 uncommitted`.

</details>

More: [vision](VISION.md) (what v6 is for, what it refuses and when a change fits) · [install edge cases](docs/install.md) (from source, no administrator rights, Windows) · [CLI](docs/cli.md) · [lanes](docs/lanes.md) · [configuration](docs/configuration.md) · [troubleshooting](docs/troubleshooting.md) · [skills](docs/skills.md) (the triggers that send a change to a skill) · [the stack packs](docs/stacks.md) (the commands `init` writes for each language) · [the web floor](docs/web-floor.md) · [the commit rule on every route](docs/git-floor.md).

<a name="build-with-us"></a>
## Found a way past it?

<p>Report it through <a href="SECURITY.md">SECURITY.md</a>. On an enforced host, any way past a check that our list does not already name is a security bug.</p>

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) before you open a pull request. To work on ai-eng itself:

```bash
bun install
bun run build                  # compile the binary, skills, agents and templates inside
bun test                       # unit, adversarial, gate and architecture tests
bun run lint && bun run typecheck
bun scripts/surface-docs.ts    # re-render the standing table and the README's host lines from src/surfaces/surfaces.json
bun scripts/readme-assets.ts   # re-render the README's figures, dark and light
```

The walkthrough is recorded with [VHS](https://github.com/charmbracelet/vhs) against the installed `ai-eng` CLI and edited with `ffmpeg`: run `bash .github/assets/tapes/quickstart-video.sh` (see `.github/assets/tapes/quickstart.tape`). Versions come from [changesets](.changeset/README.md); [docs/history](docs/history/recap.html) holds the early design record, which is history.

<p align="center"><sub>Apache-2.0 © <a href="https://github.com/arcasilesgroup">Arcasiles Group</a> · <a href="LICENSE">LICENSE</a> · <a href="NOTICE.md">NOTICE</a> · <a href="THIRD-PARTY-NOTICES.md">THIRD-PARTY-NOTICES</a> · <a href="https://ai-engineering.arcasiles.com">website</a></sub></p>
