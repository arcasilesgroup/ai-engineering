# Changelog

## 6.3.0

### Minor Changes

- [#1019](https://github.com/arcasilesgroup/ai-engineering/pull/1019) [`29c4863`](https://github.com/arcasilesgroup/ai-engineering/commit/29c48636d99c880115eba55e8d757c808b1b200e) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng check run delivery` says which delivery rules a project meets, misses or excepts, with the file that proves it, from engineering-rules 1.6.0. With `--release` it stops a release that lacks notes, tests on its commit, a way back or a check afterwards. `ai-eng init` writes the project's kind, and the CI workflow it installs now runs once per pull request, with time limits and cancel, no longer on every push.

### Patch Changes

- [#1019](https://github.com/arcasilesgroup/ai-engineering/pull/1019) [`29c4863`](https://github.com/arcasilesgroup/ai-engineering/commit/29c48636d99c880115eba55e8d757c808b1b200e) Thanks [@soydachi](https://github.com/soydachi)! - Update the bundled engineering rule catalogue to 1.6.0.

## 6.2.0

### Minor Changes

- [#1015](https://github.com/arcasilesgroup/ai-engineering/pull/1015) [`61521b4`](https://github.com/arcasilesgroup/ai-engineering/commit/61521b4bdc0d3b5acb6c8db4f4bd2a28f7a83d7e) Thanks [@soydachi](https://github.com/soydachi)! - `ai-triage` gains a daily fault round for the Infinitary app: a script reads new issues, failed checks on main, package alerts, websites that do not answer and Arti's crash and freeze files, and each new fault becomes one task. A round with nothing new files and reports nothing.

### Patch Changes

- [#1016](https://github.com/arcasilesgroup/ai-engineering/pull/1016) [`7743e53`](https://github.com/arcasilesgroup/ai-engineering/commit/7743e537e942937a04fa97bc4cd51ac47a516df7) Thanks [@soydachi](https://github.com/soydachi)! - The `ai-triage` fault round no longer reports a run whose jobs GitHub cancelled without giving them a runner, and it says how each task reaches the project that has the fault.

- [#1009](https://github.com/arcasilesgroup/ai-engineering/pull/1009) [`1e083be`](https://github.com/arcasilesgroup/ai-engineering/commit/1e083be4ffb8533b01ab08a3c6bff17d0909e3f7) Thanks [@soydachi](https://github.com/soydachi)! - When `.gitleaksrc.toml` cannot be read, the pre-push check now says the configuration cannot be read and how to fix or remove it, instead of reporting a secret in the unpushed history. `ai-eng doctor` now prints the same gitleaks install line as a refused commit when gitleaks is missing.

- [#1006](https://github.com/arcasilesgroup/ai-engineering/pull/1006) [`e2aefb0`](https://github.com/arcasilesgroup/ai-engineering/commit/e2aefb032e710cde98efb2dece4805e07502fd82) Thanks [@soydachi](https://github.com/soydachi)! - A gitleaks older than 8.19.1 is now named as too old by `ai-eng doctor` and by the refused commit or push, with how to update it. Before, doctor called it present and every commit was refused as if it held a secret. The Linux install hint no longer offers `apt install gitleaks`, because the version in Ubuntu 24.04, Ubuntu 26.04 and Debian 13 is too old.

- [#1014](https://github.com/arcasilesgroup/ai-engineering/pull/1014) [`c928352`](https://github.com/arcasilesgroup/ai-engineering/commit/c928352d2ca3b2abf49b15f711ed2ae76530e771) Thanks [@soydachi](https://github.com/soydachi)! - Update the bundled engineering rule catalogue to 1.5.0.

## 6.1.0

### Minor Changes

- [#1001](https://github.com/arcasilesgroup/ai-engineering/pull/1001) [`74179e2`](https://github.com/arcasilesgroup/ai-engineering/commit/74179e281dbcd9d924013e8835c5c169fea39086) Thanks [@soydachi](https://github.com/soydachi)! - The Infinitary runbook of the engineering rules is now short guidance that blocks nothing, with the rules in one file per topic, and it has a git address: `runbook/arcasiles-engineering-rules`. A second new runbook, `runbook/web-page-check`, asks for the pages a change reaches to be measured before its merge and counts only the faults the change brings.

- [#1005](https://github.com/arcasilesgroup/ai-engineering/pull/1005) [`7a0746a`](https://github.com/arcasilesgroup/ai-engineering/commit/7a0746a808d360c9d7004e64ae4b913b66e14067) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng detect` and `ai-eng detect --json` now print `project.wants-iso-27001` with `.ai-engineering/config.toml` as its evidence when `[facts] "project.wants-iso-27001" = true` is declared there.

### Patch Changes

- [#1002](https://github.com/arcasilesgroup/ai-engineering/pull/1002) [`2e92689`](https://github.com/arcasilesgroup/ai-engineering/commit/2e92689bc39baf849bcabd182e94915c4af5a467) Thanks [@soydachi](https://github.com/soydachi)! - A commit subject that misses the title format or runs past 50 characters is a warning, not a refusal, and the secret stop ignores masked values, test values and a file that is only named.

## 6.0.1

### Patch Changes

- [#999](https://github.com/arcasilesgroup/ai-engineering/pull/999) [`b4f1309`](https://github.com/arcasilesgroup/ai-engineering/commit/b4f1309a4a8f18fee91aaf6a17de458cb3e85642) Thanks [@soydachi](https://github.com/soydachi)! - `ai-engineering` 6.0.1 ships the same skills, guard, CLI and templates as 6.0.0; the only change keeps the runbooks test out of mutation runs so the release campaign can pass.

## 6.0.0

### Major Changes

- [#984](https://github.com/arcasilesgroup/ai-engineering/pull/984) [`5827eb5`](https://github.com/arcasilesgroup/ai-engineering/commit/5827eb5373be445918399a80b543b13e1314741b) Thanks [@soydachi](https://github.com/soydachi)! - BREAKING CHANGE: ai-eng no longer plans your work. It keeps the guard, the checks and 21 skills, and the planner leaves: seven skills, three agents and two commands. Version 5.1.0 is the last one that has them.
  
  What changes when you upgrade:
  
  - These skills are gone: `ai-brainstorm`, `ai-orchestrator`, `ai-pr`, `ai-adversarial-loop`, `ai-visual-recap`, `ai-codegraph` and `ai-writing-behavior`. Plan with your coding agent, open pull requests with git and your forge, and ask `/ai-verify` for proof. [D-030](https://github.com/arcasilesgroup/ai-engineering/blob/main/DECISIONS.md) says what replaces each one.
  - The agents `checkpoint-planner`, `fixer` and `adversarial-reviewer` are gone. `ui-behavior-reviewer` and `ui-visual-reviewer` stay, because `/ai-review-ui` uses them.
  - `ai-eng work` and `ai-eng worktree` are gone. Use `git worktree` and `git branch`. ai-eng no longer deletes landed branches when a session opens or closes.
  - `ai-eng doctor` no longer has a "spec slot" row, and the templates for the brainstorm, PRD, plan, spec, viewer and recap pages are gone.
  - `ai-eng update` removes the seven skills from your computer, including one you edited. To keep your edits, copy that skill before you update to a folder with a name of its own, such as `~/.claude/skills/my-pr`. One thing stays: a real folder in a coding agent's skills folder, under one of the seven names, that differs from ai-eng's copy. The update names it, and it is yours to rename or delete. An installation older than 3.0.0 has no list of what ai-eng installed, so the update leaves those folders and you delete them.
  - In a project, `ai-eng update` writes only ai-eng's own files, such as its lock, its hooks and its check workflow. If the project was set up before this release, edit two files by hand: in `AGENTS.md`, the lines that name `ai-eng work`, `ai-eng worktree` or a removed skill; in `.ai-engineering/config.toml`, `worktrees_dir` and the `[work]` table, which now do nothing.

- [#970](https://github.com/arcasilesgroup/ai-engineering/pull/970) [`d491bf8`](https://github.com/arcasilesgroup/ai-engineering/commit/d491bf886597468c7d5a1fbd6c447c7eee0a1815) Thanks [@soydachi](https://github.com/soydachi)! - The guard now stops an agent for three things only: showing a secret, skipping the project's checks on a commit or a push, and a force push that overwrites `main` or `master`. Everything else runs, and each refusal says in one line what to do instead.
  
  What changes when you upgrade:
  
  - Writes to ai-eng's own files, writes to system folders, repeated calls, `git stash`, a second session in one folder and a plan write without an approved plan are no longer refused. Protect system folders and settings with the operating system, a container or a sandbox.
  - Text that reads like instructions gets a label, and the read goes ahead.
  - A silenced linter, a weakened warning setting and an AWS access key in an edit get a note. The commit check still refuses the silenced linter and the key, and the end of the turn sends the weakened setting back.
  - A guard that is missing or broken, a call ai-eng cannot read and a command it cannot follow all run, with a note. The hook lines no longer say `onFailure: "block"` or `failClosed: true`; run `ai-eng update` to replace the old ones.
  - Commands that search and leave `.env` out, such as `grep --exclude=.env`, are no longer refused as if they read it.
  - `policy_mode`, `loop_window`, `loop_repeats` and `loop_failures` in `config.toml` do nothing. In `overrides.toml` the keys are `no-verify`, `main-branch`, `spoken-secret`, `injection` and `stop-checks`; `ai-eng doctor` names an entry for a guard that is gone.

### Minor Changes

- [#977](https://github.com/arcasilesgroup/ai-engineering/pull/977) [`622cc55`](https://github.com/arcasilesgroup/ai-engineering/commit/622cc5585f5b3cafc00532a5dbcd2c6a266f642c) Thanks [@soydachi](https://github.com/soydachi)! - `ai-write` now writes and rewrites interface text on screens through one short reference: five rules for cutting and plain-writing buttons, labels, errors, empty states and tooltips, plus what an empty state says and a ban on invented numbers.

- [#985](https://github.com/arcasilesgroup/ai-engineering/pull/985) [`13616d5`](https://github.com/arcasilesgroup/ai-engineering/commit/13616d539db766f4e7f423c00e72ebcee3755600) Thanks [@soydachi](https://github.com/soydachi)! - `ai-write` now edits and reviews drafts so they read like their writer and not like AI: what an edit must keep, how to follow a writing sample, the patterns to fix and what to return. It covers what the humanizer and stop-slop skills do.

- [#957](https://github.com/arcasilesgroup/ai-engineering/pull/957) [`b437217`](https://github.com/arcasilesgroup/ai-engineering/commit/b43721745c9e2340b25105d85038cd1d7a32e20d) Thanks [@soydachi](https://github.com/soydachi)! - ai-eng now guards Grok Build, the program that can answer to `cursor-agent` instead of Cursor's own CLI. Shell commands, edits, deletions and reads that a guard denies are blocked there, and a failing Stop check sends its message. Run `ai-eng update` to write its hook file, `~/.grok/hooks/ai-eng.json`; an interactive session runs it once you trust the folder. A machine with only the Claude Code surface is covered too. `ai-eng doctor` names the program behind `cursor-agent` and warns when its hook file is missing.

- [#992](https://github.com/arcasilesgroup/ai-engineering/pull/992) [`36af39d`](https://github.com/arcasilesgroup/ai-engineering/commit/36af39d4fc718713cc014739db533a6f75bdf3d9) Thanks [@soydachi](https://github.com/soydachi)! - `ai-audit-design` now looks for the project's design guide first and lets it win everywhere except accessibility and true facts, asks 25 judgement rules, always runs `@arcasiles/web-quality@1.3.0`'s design pass as warnings, grades each screen and shows before and after. `ai-design-md-planner` stops asking for capitals labels, monospace numbers and a 60 to 75 character measure, records a guide's exceptions in a table, and pins its linter to `@google/design.md@0.4.0`. The generated accessibility job runs `@arcasiles/web-quality@1.3.0` with the design pass on as warnings. Moving that job from 1.0.2 to 1.3.0 also changes checks that fail a run: 1.1.0 serves `--dir` over HTTP, and 1.1.1 measures contrast inside a page-level scroller for the first time, so a project that regenerates its gate may turn red.

- [#956](https://github.com/arcasilesgroup/ai-engineering/pull/956) [`041784d`](https://github.com/arcasilesgroup/ai-engineering/commit/041784d6311983a698e3c9dc14b1ceddd331277b) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng infinitary add` puts the guard inside Infinitary, on every model it serves, and `ai-eng infinitary remove` takes it out. Once you turn the two hooks on in Infinitary, the three things the guard stops are refused in projects set up with ai-engineering, with what to do instead. While the guard is missing or broken, actions run and the hook says they ran unchecked. After `remove`, turn both hooks off in Infinitary too. It does not cover Infinitary's first mate, the app's own actions or Windows.

- [#945](https://github.com/arcasilesgroup/ai-engineering/pull/945) [`f9a88e3`](https://github.com/arcasilesgroup/ai-engineering/commit/f9a88e32bae218f0fba54fa3ee47b18e9b2d05d6) Thanks [@soydachi](https://github.com/soydachi)! - Add `ai-eng rules infinitary` and `templates/infinitary/` to generate a selective Infinitary runbook from `@arcasiles/engineering-rules`, Arcasiles Light and Dark Infinitary themes verified against WCAG and OKLab contrast floors, and a measured brief token budget. The runbook carries every rule's full text, so reading a cited rule needs no `ai-eng` command.

- [#979](https://github.com/arcasilesgroup/ai-engineering/pull/979) [`7ad3243`](https://github.com/arcasilesgroup/ai-engineering/commit/7ad32436bb211944176e2d34b6994f6859c8c681) Thanks [@soydachi](https://github.com/soydachi)! - Public skills now work when copied alone and name no brand or private address. `ai-geo-seo` examples use invented businesses, `ai-write` points to the project's own words instead of a brand glossary, and every skill that renders an HTML artifact carries its own design reference and template. The README explains installing chosen skills in one project or all skills on one computer with no guards.

- [#934](https://github.com/arcasilesgroup/ai-engineering/pull/934) [`a181dbf`](https://github.com/arcasilesgroup/ai-engineering/commit/a181dbf9accb831fa943a2648dce479a53677193) Thanks [@soydachi](https://github.com/soydachi)! - The npm package now carries the Apple silicon binary beside Linux x64, so a global install on a Mac writes hooks that call the compiled binary.

- [#908](https://github.com/arcasilesgroup/ai-engineering/pull/908) [`c850e77`](https://github.com/arcasilesgroup/ai-engineering/commit/c850e776d76dd3b67a99fa02b65c652c96dcc2fd) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng rules` lists the pinned Engineering Rules catalogue, and `ai-eng rules explain <id>` prints one rule with its source and the command that checks it.

- [#931](https://github.com/arcasilesgroup/ai-engineering/pull/931) [`9abb9f3`](https://github.com/arcasilesgroup/ai-engineering/commit/9abb9f3123c8132e74b128d3c8f65225b2d34976) Thanks [@soydachi](https://github.com/soydachi)! - Layer rules now run natively per stack (design 9.4, D-014): one function finds a project's rules in the configuration of its own tool, doctor reports the file, init adds the Rust and .NET architecture runs to both CI templates only when those rules exist, and the Stop hook runs dependency-cruiser or cargo-deny inside its budget when the turn changed a file of that stack. A violation is refused as one line naming the file or crate, the layer it must not use, the rule's reason and the fix; a missing tool or an expired budget is reported as not run, and the .NET architecture test, which needs a build, is recorded as not run at Stop until V2-03. The rule files themselves — dependency-cruiser config, deny.toml bans and ArchUnitNET assertions and references — join the protected settings table, and `/ai-refresh-project` names the Rust and .NET tools when it proposes rules.

- [#936](https://github.com/arcasilesgroup/ai-engineering/pull/936) [`94e339f`](https://github.com/arcasilesgroup/ai-engineering/commit/94e339f83e75fa780cff39d1e2e11c23aacd927a) Thanks [@soydachi](https://github.com/soydachi)! - The Stop stage now lives in one place, called by the Stop hook and by `ai-eng check run --stage stop [--json]`. It compares protected settings with HEAD every time, runs only the stack warning checks and architecture tool whose files changed, and remembers each passing check by a hash of HEAD plus the bytes of its changed inputs and configuration and the names of its deleted ones in `.ai-engineering/cache/stop.json`; a failure, a missing tool or an expired budget is never remembered. The .NET architecture test runs `dotnet test` on the ArchUnitNET project after `dotnet build` inside the same 20 s budget, and `bun run bench --stage stop` prints the stage's `p95_ms` on a fixture.

- [#955](https://github.com/arcasilesgroup/ai-engineering/pull/955) [`ea9c4bf`](https://github.com/arcasilesgroup/ai-engineering/commit/ea9c4bf1a81ab76f1fea8c16bff0743d2059dead) Thanks [@soydachi](https://github.com/soydachi)! - The wave-1 stack packs: both generated pipelines now check TypeScript and JavaScript (with React and Svelte), .NET, Rust, GitHub workflows and shell scripts, installing from a Bun, npm, pnpm or yarn lockfile, so a warning that passed the gate before can fail it. The Stop stage also runs the tests of the changed packages inside its 20 s budget, and a failing test keeps the turn from ending.

### Patch Changes

- [#959](https://github.com/arcasilesgroup/ai-engineering/pull/959) [`f96e9e2`](https://github.com/arcasilesgroup/ai-engineering/commit/f96e9e296ee3ed5b44deb826aff047704e04e931) Thanks [@soydachi](https://github.com/soydachi)! - The guard no longer refuses `git merge`, `git rebase`, `git push`, `git pull`, `git cherry-pick` or `git revert` because a branch, commit or range is in a variable. A variable the same command line fills with `--no-verify` is still refused. A variable filled before that line is taken as a ref.

- [#993](https://github.com/arcasilesgroup/ai-engineering/pull/993) [`579e829`](https://github.com/arcasilesgroup/ai-engineering/commit/579e82932e1aee8ed8ab40b675f2019a4890feec) Thanks [@soydachi](https://github.com/soydachi)! - `ai-audit-docs` now sends you to `/ai-write` to fix docs or review their prose. It named two skills that do not exist, `/ai-edit` and `/ai-review`.

- [#922](https://github.com/arcasilesgroup/ai-engineering/pull/922) [`5a28902`](https://github.com/arcasilesgroup/ai-engineering/commit/5a28902cd485ee03c27dd8f02336a3c0293dd47a) Thanks [@soydachi](https://github.com/soydachi)! - The scripts our skills ship now answer AXI: one `error:`/`code:`/`help[]` shape on stdout with exit `2` for usage errors and `1` for findings or failures, consistent concise `--help`, totals and `help[]` next steps, and `tests/axi.spec.ts` discovers every executable script under `skills/*/scripts/`, holds their shared contract equal, and fails a response that grows past the byte budget measured for it today.

- [#935](https://github.com/arcasilesgroup/ai-engineering/pull/935) [`f0773e0`](https://github.com/arcasilesgroup/ai-engineering/commit/f0773e0ccb588370b0ea6b4d5c9c75796febdfb7) Thanks [@soydachi](https://github.com/soydachi)! - The CI gate `ai-eng init` writes now runs `hygiene.diff` on pull requests too, on GitHub and on Azure, so an added suppression marker or a machine-specific home path fails the generated pipeline as it does the commit hook.

- [#963](https://github.com/arcasilesgroup/ai-engineering/pull/963) [`9d789f5`](https://github.com/arcasilesgroup/ai-engineering/commit/9d789f54ac9f048f3d18d9b8ccb8cd99336b82af) Thanks [@soydachi](https://github.com/soydachi)! - Claude Code's hooks now allow 30 s instead of 5 s, so the first call on a Windows PC that runs them in Windows PowerShell is judged instead of timing out; run `ai-eng update` to refresh an existing install.

- [#940](https://github.com/arcasilesgroup/ai-engineering/pull/940) [`9d4e555`](https://github.com/arcasilesgroup/ai-engineering/commit/9d4e555e345f2863c79abeb9bcf07ea5ac2393de) Thanks [@soydachi](https://github.com/soydachi)! - Claude Code no longer ends a turn while a slow Stop check is still running: its Stop hook now allows 30 s instead of 5 s, more than the 20 s the Stop checks share, so a type check, a build or an architecture test that fails after 5 s blocks the turn; run `ai-eng update` to refresh an existing install.

- [#944](https://github.com/arcasilesgroup/ai-engineering/pull/944) [`f98d971`](https://github.com/arcasilesgroup/ai-engineering/commit/f98d971fb86b65c7a83523cc91384105c7422858) Thanks [@soydachi](https://github.com/soydachi)! - Cursor no longer ends a turn while a slow Stop check is still running: its `stop` hook now allows 30 s instead of 10 s, more than the 20 s the Stop checks share, so a type check, a build or an architecture test that fails after 10 s still sends its follow-up message; run `ai-eng update` to refresh an existing install.

- [#958](https://github.com/arcasilesgroup/ai-engineering/pull/958) [`f05c3c1`](https://github.com/arcasilesgroup/ai-engineering/commit/f05c3c186ed2a582aee23c13dd0db5f870302ea9) Thanks [@soydachi](https://github.com/soydachi)! - The `spoken-secret` guard now refuses printing a private key or `.env` values through the host's `Grep` tool, `find -exec`, `tar`, `git show`, `git diff` and the other `git` commands that show content, and one-line interpreter programs. Run `ai-eng init` again so an existing Claude Code setup sends `Grep` to the guard.

- [#943](https://github.com/arcasilesgroup/ai-engineering/pull/943) [`3d10ebb`](https://github.com/arcasilesgroup/ai-engineering/commit/3d10ebb09574f57455f904bf0aff23a09253aa46) Thanks [@soydachi](https://github.com/soydachi)! - The `spoken-secret` guard now refuses reading a private key in `~/.ssh` or `~/.gnupg`, a gpg secret-key export, or a `.env` file that holds values, from the read tool and the shell, symbolic links included; configuration files, public keys and example `.env` files without secrets stay readable.

- [#949](https://github.com/arcasilesgroup/ai-engineering/pull/949) [`b1c98c5`](https://github.com/arcasilesgroup/ai-engineering/commit/b1c98c51bf65c148b2b95649e7e41ac3f2483812) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng doctor` now checks which program `cursor-agent` is, Cursor's own CLI or Grok Build, and the `surface cursor` row says whether that program is enforced.

- [#990](https://github.com/arcasilesgroup/ai-engineering/pull/990) [`939a662`](https://github.com/arcasilesgroup/ai-engineering/commit/939a6620021b38ee77c407ffedd0a13a8e0d09b0) Thanks [@soydachi](https://github.com/soydachi)! - After you make a coding agent's skills folder writable again, the next `ai-eng update` brings it up to date and says what it did: it adds missing skills, a folder you emptied or deleted included, and removes ai-eng's links and unedited copies of skills it no longer ships. `ai-eng doctor` now names a skills folder it cannot read instead of stopping with an error.

- [#995](https://github.com/arcasilesgroup/ai-engineering/pull/995) [`bf70e6d`](https://github.com/arcasilesgroup/ai-engineering/commit/bf70e6d626a7a3609c4cc331f40102321f89d783) Thanks [@soydachi](https://github.com/soydachi)! - A full review from an installed `ai-verify` now sends each review agent to its lane file, such as `lanes/code-audit.md`. It told each agent to invoke a skill called `code-audit`, `security-audit` and so on, and none of those is installed.

- [#967](https://github.com/arcasilesgroup/ai-engineering/pull/967) [`33d6eb8`](https://github.com/arcasilesgroup/ai-engineering/commit/33d6eb8ae73125b0eac4b34a7c54c1b4e9ebdd3b) Thanks [@soydachi](https://github.com/soydachi)! - The `AGENTS.md` that `ai-eng init` writes now asks for typecheck, lint and the affected tests before a commit, and leaves the one full run to the pull request's required check. A project with no required check still runs the full suite.

- [#929](https://github.com/arcasilesgroup/ai-engineering/pull/929) [`a335842`](https://github.com/arcasilesgroup/ai-engineering/commit/a335842a2012b0d7b5fd3d22724067f72063dbba) Thanks [@soydachi](https://github.com/soydachi)! - The suppression check now knows the markers of every stack named in design 10.10 (TypeScript, Python, C++, Rust, Go, C#, Kotlin, Java, Swift, Shell and the existing allow-list key) through one shared table: an edit that adds one gets a note, and the commit hook and a new `ai-eng check run hygiene.diff --base <ref>` CI check refuse added suppression markers and machine-specific home paths one line per finding. Documents are not judged for markers, the Linux home rule judges only the committing person's own home at commit, an active `no-verify` exception in `overrides.toml` turns findings into warnings, and the repository's existing machine paths are replaced with neutral examples.

- [#897](https://github.com/arcasilesgroup/ai-engineering/pull/897) [`d1c89f6`](https://github.com/arcasilesgroup/ai-engineering/commit/d1c89f6c55dfe8df2ca723f5a65a3aed964bb1b4) Thanks [@soydachi](https://github.com/soydachi)! - The `ai-refresh-project` skill's Done when now requires a cold reader to reach the current task page in at most two reads and to state the project's status from the files alone, V2-08 now requires that consumers invisible from inside the tree are named and updated before a file is deleted or moved, and the `ai-write` documentation-writer reference now requires a quoted line to be findable in its source and a cut never to drop a negation.

- [#996](https://github.com/arcasilesgroup/ai-engineering/pull/996) [`fca7230`](https://github.com/arcasilesgroup/ai-engineering/commit/fca72307032bb0d42930b670239a28184b1b1332) Thanks [@soydachi](https://github.com/soydachi)! - Where links are refused, `ai-eng update` now names every edited copy of a skill ai-eng no longer ships, those dropped before 5.1.0 included, and keeps it.

- [#972](https://github.com/arcasilesgroup/ai-engineering/pull/972) [`cb8c1b5`](https://github.com/arcasilesgroup/ai-engineering/commit/cb8c1b545772eafb42a849debaf15a658beb155f) Thanks [@soydachi](https://github.com/soydachi)! - The `ai-audit-design` skill now measures with the released `@arcasiles/web-quality` instead of a `web-floor` script a project had to declare.

- [#942](https://github.com/arcasilesgroup/ai-engineering/pull/942) [`dd39c5b`](https://github.com/arcasilesgroup/ai-engineering/commit/dd39c5b39d690bc461d58eae3fd6d2215c3ff803) Thanks [@soydachi](https://github.com/soydachi)! - A tool call spends less time in the guards: they now share one reading of each command instead of each parsing it again, which cut what the chain adds over a bare start by about 30% on GitHub's Linux runners.

- [#930](https://github.com/arcasilesgroup/ai-engineering/pull/930) [`0320a9d`](https://github.com/arcasilesgroup/ai-engineering/commit/0320a9d9d3745674a1b4ed8034d268ad780e4956) Thanks [@soydachi](https://github.com/soydachi)! - A tool result that carries a private key, a provider token, a URL password or a three-part JWT now gets one spoken-secret line telling the agent not to repeat, write or send it. On a host whose PostToolUse hook can replace the tool output, the value is replaced before the agent reads it.

- [#988](https://github.com/arcasilesgroup/ai-engineering/pull/988) [`1dcd9cc`](https://github.com/arcasilesgroup/ai-engineering/commit/1dcd9cc7f6f77f6892767aaf44a8133f283ac79a) Thanks [@soydachi](https://github.com/soydachi)! - Where the file system allows neither symbolic links nor Windows junctions, each coding agent's skills folder holds copies. `ai-eng update` now brings the copies it wrote to the installed version, including copies older releases left behind. It keeps a copy you edited and names it, and `ai-eng doctor` says when a copy is out of date instead of calling the folder empty.
  
  From this version on, an older copy nobody edited also goes when ai-eng stops shipping its skill, or when you uninstall ai-eng.

- [#918](https://github.com/arcasilesgroup/ai-engineering/pull/918) [`8b81746`](https://github.com/arcasilesgroup/ai-engineering/commit/8b8174673ae581e977d68f0118a2f1d2f3990f42) Thanks [@soydachi](https://github.com/soydachi)! - The released `ai-eng` (compiled binary or installed npm package) ignores the test-only `AI_ENG_REGISTRY_URL` and `AI_ENG_OPENCODE_MAJOR` overrides, so neither the update check nor the OpenCode carrier can be steered through those variables. `AI_ENG_HOME` still works, and `ai-eng doctor` now shows one warning row with the active path and how to unset it.

- [#915](https://github.com/arcasilesgroup/ai-engineering/pull/915) [`b45251f`](https://github.com/arcasilesgroup/ai-engineering/commit/b45251f8aeab81c4eee1193925df739ba727b8e6) Thanks [@soydachi](https://github.com/soydachi)! - The release check now compares the committed blocking-rule list with its copy at the base commit and fails a changeset below major when the release adds a blocking rule; a test keeps that list equal to the blocking ids of the pinned `@arcasiles/engineering-rules` package.

- [#933](https://github.com/arcasilesgroup/ai-engineering/pull/933) [`f840aa2`](https://github.com/arcasilesgroup/ai-engineering/commit/f840aa2f0a672537bee8afec4f88296067e5b983) Thanks [@soydachi](https://github.com/soydachi)! - The `spoken-secret` guard now refuses, before a shell command or a file read, the short table of credential-printing commands, blanket environment dumps and credential-only files whose single purpose is to show a secret, with a refusal that names what would be shown and the safe form; quoted mentions and values passed on without being shown stay allowed.

- [#926](https://github.com/arcasilesgroup/ai-engineering/pull/926) [`1425757`](https://github.com/arcasilesgroup/ai-engineering/commit/1425757f6f65d79ee4800aa268bb038d053374a8) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng` now redacts recognized secrets before it prints and saves `ai-eng wrap test` output. Provider tokens, PEM private key blocks, three-part `eyJ` JWTs, credential flag and header values (including `curl -u` passwords while keeping the user), URL passwords and `NAME=value` assignments whose name says it is a secret become `<redacted>`, with only the secret value replaced so the surrounding text stays readable.

- [#914](https://github.com/arcasilesgroup/ai-engineering/pull/914) [`5af3fd7`](https://github.com/arcasilesgroup/ai-engineering/commit/5af3fd7f708d2cab6c923cd37d6fb432bd3dafa0) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng check run skills.lint --json` now prints an `arcasiles.check-result/v1` record, the shape `conformance.traceability` already writes, instead of a document of its own; the skill and passing counts stay in the human summary. The old JSON shape was never a released contract, so it is replaced outright with no second format, flag or fallback. `skills.lint` also reads the repository licence from `Cargo.toml` (`[package]` or `[workspace.package]`) when `package.json` declares none, and the copied DESIGN.md specification now names its source, version and Apache-2.0 licence.

- [#959](https://github.com/arcasilesgroup/ai-engineering/pull/959) [`f96e9e2`](https://github.com/arcasilesgroup/ai-engineering/commit/f96e9e296ee3ed5b44deb826aff047704e04e931) Thanks [@soydachi](https://github.com/soydachi)! - The guard no longer reads a device or a named pipe that a command names. `head -c 16 /dev/urandom` made it read without end, using gigabytes of memory until the host gave up.

- [#904](https://github.com/arcasilesgroup/ai-engineering/pull/904) [`2d2d9cf`](https://github.com/arcasilesgroup/ai-engineering/commit/2d2d9cfae8ab9915d8fee42ebcebecd9eee38279) Thanks [@soydachi](https://github.com/soydachi)! - The `spoken-secret` guard now refuses only high-confidence credentials: provider tokens with a known format, URLs/DSNs with an inline non-placeholder password, and standalone unquoted `.env` assignments whose uppercase key ends in an exact secret name (public-by-design keys stay allowed). Those three shapes are refused in any context, while spoken phrases, ordinary prose, quoted or embedded assignment examples with benign values, fixtures, partial keys and short or placeholder values stay allowed by design — chasing ambiguous shapes caused false refusals as costly as the misses it tried to close.

- [#948](https://github.com/arcasilesgroup/ai-engineering/pull/948) [`fbbfac9`](https://github.com/arcasilesgroup/ai-engineering/commit/fbbfac93d46607e3d5ac7883f9bc280d5ca65f7e) Thanks [@soydachi](https://github.com/soydachi)! - A Stop check whose tool ignores the termination signal no longer holds the end of a turn past the 20 s budget: the tool is killed at the budget and reported as not run, so a failure another check already found still blocks the turn instead of being lost when the host cuts the hook off at 30 s.

- [#938](https://github.com/arcasilesgroup/ai-engineering/pull/938) [`40f8652`](https://github.com/arcasilesgroup/ai-engineering/commit/40f8652049c861678996efa149ffdc9177c8a9b7) Thanks [@soydachi](https://github.com/soydachi)! - The Stop stage now runs dependency-cruiser over the whole project when the turn changed its rules file, with or without changed scripts, so a new rule that existing code breaks is refused at the end of the turn instead of waiting for CI.

- [#917](https://github.com/arcasilesgroup/ai-engineering/pull/917) [`7486244`](https://github.com/arcasilesgroup/ai-engineering/commit/748624436dd92dc9f6df5f29fdcb1b24426671eb) Thanks [@soydachi](https://github.com/soydachi)! - A task record may arrive in the same pull request as its code: when the base commit has no record, the head record authorizes its own `inputs.files` and `outputs.files` while `test:` paths still come from the base commit's requirements, and widening an existing record now names the way out.

- [#925](https://github.com/arcasilesgroup/ai-engineering/pull/925) [`775c2d0`](https://github.com/arcasilesgroup/ai-engineering/commit/775c2d04073956595b68ef4b7c5d446eb68d29bb) Thanks [@soydachi](https://github.com/soydachi)! - The traceability gate now measures a branch from the commit where it diverged, so a file that landed on the base afterward is not reported as this branch's change.

- [#907](https://github.com/arcasilesgroup/ai-engineering/pull/907) [`d04f901`](https://github.com/arcasilesgroup/ai-engineering/commit/d04f901f05baba96b441be7ef29951878b7f191f) Thanks [@soydachi](https://github.com/soydachi)! - The release check pins the public platform-contracts 1.0.0 envelope and fails a changeset that is too small for a schema field removed since the base commit. The rule-catalogue bump check comes in a follow-up once `@arcasiles/engineering-rules` is a dependency on main.

- [#916](https://github.com/arcasilesgroup/ai-engineering/pull/916) [`23b45d3`](https://github.com/arcasilesgroup/ai-engineering/commit/23b45d3e38db1b41c05833b63d7babb96afe81ac) Thanks [@soydachi](https://github.com/soydachi)! - An agent that weakens a protected warning setting is sent back to fix it: an Edit or Write to a protected settings file gets a note, and at the end of the turn the Stop hook compares every uncommitted protected settings file with HEAD, so a patch, shell write, symlink, move or deletion that weakens one stops the turn while a file that only became stricter passes. A planted warning in the turn's uncommitted files keeps the Stop hook from ending the turn too. A person's `stop-checks` exception in .ai-engineering/overrides.toml allows it, and a commit by a person settles the change.
  
  Accepted limits: a weakening committed inside the same turn, and an agent on a host with no Stop hook, stay out of reach.

- [#994](https://github.com/arcasilesgroup/ai-engineering/pull/994) [`ac1b0f3`](https://github.com/arcasilesgroup/ai-engineering/commit/ac1b0f3cfc20ebea7c7da2094f8a39e62c1ff3a4) Thanks [@soydachi](https://github.com/soydachi)! - The setup guide in `ai-verify` now says where its review checks are: `code-audit`, `security-audit`, `perf-audit`, `a11y-audit`, `design-check` and `build-check` are files in `skills/ai-verify/lanes/`. It called them separate skills, at a path that does not exist.

## 5.1.0

### Minor Changes

- [#892](https://github.com/arcasilesgroup/ai-engineering/pull/892) [`b78262f`](https://github.com/arcasilesgroup/ai-engineering/commit/b78262fe9c18c768944e4ba64408bf3e7032c0e9) Thanks [@soydachi](https://github.com/soydachi)! - skills: `ai-geo-seo` gets a product found, quoted and recommended by search engines, answer engines (Google AI Overviews, ChatGPT search, Claude, Perplexity, Gemini, Copilot) and agents. A read-only probe (`node skills/ai-geo-seo/scripts/probe.mjs <url>`) checks crawler access per crawler role, `Content-Signal`, the sitemap, canonical, `hreflang`, Open Graph, schema.org JSON-LD, `llms.txt`, page weight, published agent manifests, an IndexNow key, prompt injection and leaked credentials, and reports readiness as checks that pass, never as a citation forecast; `probe.mjs compare` diffs two runs. The skill ships every on-site fix an agent can make without inventing a fact, applies the ten axi.md principles to a product's CLI, API and MCP surfaces, and hands each step only a person can take (Search Console, Bing Webmaster Tools, Google Business Profile, Wikidata, Crunchbase, DNS, stores) as a numbered checklist with exact URLs.

- [#886](https://github.com/arcasilesgroup/ai-engineering/pull/886) [`4a979e6`](https://github.com/arcasilesgroup/ai-engineering/commit/4a979e6a6d0f2453b561f5b14265cf60180686e4) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng --version` prints the full product name and version, `Arcasiles AI Engineering <version>`, instead of `ai-eng <version>`; a script that matched the old line should match the version number alone. `ai-eng --help --json` prints the whole command tree as one JSON document, in the same shape as `aorc --help --json`: `product`, `binaries`, `version`, the global `flags`, and one entry per command with its `name`, `usage`, `description`, `audience` (`human` or `machine`), `subcommands`, `flags` and `note`. The tree is read from the same entries as `ai-eng --help` and `ai-eng <command> --help`, so the three cannot disagree. `ai-eng --help` without `--json` still prints the menu.

### Patch Changes

- [#895](https://github.com/arcasilesgroup/ai-engineering/pull/895) [`71ff067`](https://github.com/arcasilesgroup/ai-engineering/commit/71ff067a17a8da53224cc4546f43b03471141b5f) Thanks [@soydachi](https://github.com/soydachi)! - The `commit-msg` hook now validates an `Assisted-by` trailer in the final Conventional Commits footer block: the value must be `<harness>/<model>` with no spaces, the key is case-insensitive, the space after the colon is optional, and `BREAKING CHANGE:`, `token #value`, git comment lines and the scissors/diff section are handled without spawning a child process.

- [#893](https://github.com/arcasilesgroup/ai-engineering/pull/893) [`1f9e9c0`](https://github.com/arcasilesgroup/ai-engineering/commit/1f9e9c0e830882add2aba1ca14b9cd6a1f35061e) Thanks [@soydachi](https://github.com/soydachi)! - a11y template: the generated web floor step now pins `@arcasiles/web-quality@1.0.2`, whose fix removes the single-glyph alignment false positive that projects had to patch around; existing projects receive it through the standard template update.

## 5.0.0

### Major Changes

- [#850](https://github.com/arcasilesgroup/ai-engineering/pull/850) [`b135aa0`](https://github.com/arcasilesgroup/ai-engineering/commit/b135aa02b89db50057ada16c8e50111f59eb62cf) Thanks [@soydachi](https://github.com/soydachi)! - The floor now refuses a commit subject longer than 50 characters, at `commit-msg` and again at `pre-push`, in `src/floor/index.ts`. `AGENTS.md` has stated that rule all along — "Commit messages: subject ≤ 50 chars; body explains WHY when it is not obvious" — and 77 of the 168 non-merge subjects written since 2026-11-13 broke it, so the number is enforced instead of remembered. That is a new refusal in the hook contract, hence the major: a branch whose own commits carry a longer subject is refused at its next push and needs `git commit --amend`, or an interactive rebase for a commit further back, before it can leave the clone. History inherited from the base stays out of range, and merge commits are still skipped. A refusal names the length it measured, the rule, and the fix: `the message has a 51-character subject and the rule allows 50: "…"` followed by `Keep the subject to 50 characters or fewer, with the detail in the body`.
  
  `.no-mistakes.yaml` now pins `commit.fix_message` to `chore({{.Step}}): apply what the step found`, so a pipeline fix commit no longer stamps its whole verification log into the subject: the previous pin put `{{.Summary}}` there and produced subjects of 2,874, 1,582 and 1,022 characters (`4b85ff81`, `1345b58a`, `769f0b5f`). The summary cannot move into the body through that key — the pipeline documents `commit.fix_message` as its "Auto-fix commit subject template", with `{{.Step}}`, `{{.Summary}}` and `{{.Branch}}` and no body field — so it stays in the pipeline's step logs and the PR body. `tests/pipeline-commit-routes.spec.ts` renders the pin with a whole verification log and holds the log out of the subject, per pipeline step; `tests/floor-gates.spec.ts` drives both hooks at the boundary: 50 characters passes, 51 is refused.
  
  The commits `ai-eng` writes for itself keep the same rule. The landing merge commit, the review invalidation commit and the requested-changes commit now take a bounded subject — `chore: merge <branch>`, `chore: invalidate review <branch>`, `chore: request changes <slug>` — instead of `chore(<branch>): …`, which ran past 50 characters for an ordinary branch name and would have been refused by the rule the tooling had just installed. `tests/floor-gates.spec.ts` renders each generated subject for a branch name too long to fit and asks both hooks.

### Minor Changes

- [#871](https://github.com/arcasilesgroup/ai-engineering/pull/871) [`4568d68`](https://github.com/arcasilesgroup/ai-engineering/commit/4568d6886542de73cc54dff744c9633f929b6bf3) Thanks [@soydachi](https://github.com/soydachi)! - Accessibility switches on by detection, with no file to write. `ai-eng init` now writes the `a11y` job into a generated gate for every tree that has something the job can open — an `index.html` at the root, a built `.html` page git tracks in `dist`, `build`, `out`, `public` or `_site`, the project's own `a11y`, `web:floor` or `web-floor` script, a server framework in `package.json` (`next`, `@remix-run/react`, `gatsby`) together with the `start` script the job serves it through, a site generator (`astro`, `@11ty/eleventy`, `@angular/core`, `@docusaurus/core`) whose own `build` script writes the pages into one of those folders, a reachable base URL in `web-floor.config.json`, or a floor config module (`.js`, `.mjs`, `.ts`) the job loads. A framework name alone is not a page: a server framework without `start`, or a generator without `build`, renders nothing the job could measure, and neither does a repository whose only signal is `"start": "node server.js"`, so none of them gets the job. `public` counts only for a site with no `package.json` at all, the way Hugo builds into it, because an app keeps static assets there (Next's verification page, Rails' `404.html`) — and every tree that renders nothing keeps the gate it already had, byte for byte. A local build git ignores decides nothing, so one commit gets the same gate on every machine. A UI library (`react`, `vue`, `svelte`, `lit` and the like) or a bundler (`vite`) is not evidence on its own, because CLIs, component libraries and library-mode builds carry them too: those apps are detected by the entry page or the built page they have. Two kinds of tree are left alone on purpose, because a red job on every push teaches a project to ignore the gate: a stack whose presets leave no page the job can open, and a site that only its own generator's config names (`hugo.toml`, `_config.yml`, a `config.toml` beside `content/`), where the job can run no generator and no script it asks for would survive the next detection. A web project no longer needs a `web-floor.config.*` to be measured: it is an optional override of the base URL, routes, widths and storage state the engine reads by itself, and only a base URL the runner can reach, or a config module the job loads, makes that file a way in.
  
  The job asks the project's own `a11y`, `web:floor` or `web-floor` script first. With none declared it installs the dependencies with the package manager the lockfile names (`bun install --frozen-lockfile`, `npm ci`, `pnpm install --frozen-lockfile`, or `corepack yarn install` with `--frozen-lockfile` for a classic lockfile and `--immutable` for a Berry one), builds, and runs the published engine, `bunx --bun @arcasiles/web-quality@1.0.0`: against the routes of a config whose `base` the runner can reach; otherwise against the app the `start` script serves, a server-rendered app such as `next start` being started once on `PORT=4399` (or on the port of a local config `base`), measured once it answers, and stopped — one that never answers fails the job with its last output and the fix to make, make the script honour `PORT` or declare the base in `web-floor.config.*`, and never falls back to a static page, so a green run always measured the app; only with no `start` script, against every page the build left in `dist`, `build`, `out`, `_site`, and in `public` for a tree with no `package.json`; otherwise against a copy of the tree that holds the root `index.html`, without `node_modules`, `.git`, coverage or test-report folders, and only for a tree no framework or bundler owns, because that entry is their source. A root `tokens.json` or `*.tokens.json` that declares a colour the engine reads — a hex, or an `srgb` colour in numeric components — is passed as `--tokens`, and only then does a raw hex fail the run; a file in another shape, or a colour space the engine refuses, is not passed. With nothing to measure it fails naming the gap, so nothing to run is never a green job and a browser is never downloaded. The engine stays pinned at `@arcasiles/web-quality@1.0.0`: how a later version reaches the gate is a later task.
  
  `ai-eng doctor` reports the fact the gate was decided from: the evidence that the tree renders a page, and what the `a11y` job will run for it — the project's script, the published engine, or the override the project declared. It reads the same facts once and is green only where it can confirm the job has a page to measure — a floor script, a `start` script alongside a framework or a page, a reachable config `base`, a built page git tracks in an output folder, a root `index.html` in a tree with no framework, or a site generator whose own `build` script writes the pages into one of those folders — and the green row says which source the job measures, in the job's own order. It warns otherwise: a floor config in a tree that renders nothing, a server framework with no `start` script for the job to serve, and a module config that might set the base without doctor reading it. A storage state `web-floor.config.json` names and git tracks is a warning whatever selects the job. A committed fixture (`packages/web-floor/tests/fixtures/web-ui`), measured the way the generated job measures it, proves a raw hex and an unlabeled button fail the run in a tree with a tokens file and no config file.

- [#853](https://github.com/arcasilesgroup/ai-engineering/pull/853) [`5ea9ac1`](https://github.com/arcasilesgroup/ai-engineering/commit/5ea9ac16ffe5d8ffa4abdb5b36ca8a0749bb2c6a) Thanks [@soydachi](https://github.com/soydachi)! - New verb `ai-eng contract suggest`. It reads this repo's receipts and prints at most five lines to add to `AGENTS.md`, each backed by the same guard refusing the same tool in at least two distinct sessions, with one receipt id per session. Receipts hold only the guard and the tool, so nothing else from them is printed, and the verb writes nothing: adding a line stays your edit.

- [#880](https://github.com/arcasilesgroup/ai-engineering/pull/880) [`fed7d04`](https://github.com/arcasilesgroup/ai-engineering/commit/fed7d049adf4ba6217f0ccf6f8b8078c12958a42) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng detect` prints the project profile of design 8.3: one fact per line with the file that proves it, or one JSON document with `--json` (schema `urn:ai-eng:detect:1`). The fact list is the stack facts (`language.*` for TypeScript/JavaScript, Rust, Go, Python, .NET, Java, Kotlin and Swift; `project.has-web-ui`, `project.has-server`, `project.has-ai-features`, `project.has-design-system`, `project.has-api`, `project.has-database`, `project.has-containers`, `project.has-docs`, `project.has-mobile-app`, `project.has-infrastructure`), the infrastructure kinds (`iac.terraform`, `iac.bicep`, `iac.arm`, `iac.cloudformation`, `iac.sam`, `iac.cdk`, `iac.pulumi`, `iac.helm`, `iac.kustomize`, `iac.kubernetes`, `iac.dockerfile`), the cloud providers and service targets (`cloud.azure`, `cloud.aws`, `cloud.gcp`, `cloud.target.*`), the forge from the `origin` remote's host and the CI systems already present.
  
  A fact is printed only when a file in the tree proves it, and the evidence is a non-empty list of at most five repository-relative paths, each of which exists. Nothing is guessed: a repository whose name ends in `-bff` is not a BFF, an owner name or a dependency such as `@arcasilesgroup/brand-tokens` never switches on the customer profile, and `openai` in a description is not an AI dependency. The two facts design 8.3 reads from a declaration — `project.has-customer-profile` from `customer = "<id>"` and `project.has-bff` from `[facts] "project.has-bff" = true` in `.ai-engineering/config.toml` — are proved by that file and by nothing else; the declared customer id is never printed, and neither is a remote URL that can carry a credential, so the output holds no secret and no PII. A tree that proves nothing prints `0 facts proved by this tree` and `facts: []`.
  
  The detector reads files and nothing else: it spawns no command (no package manager, no git, no compiler), imports no project code and resolves no network path. The walk is breadth-first and bounded in depth, file count and bytes read, it skips dependency, build and cache folders, and it never follows a symbolic link, so a tree the process does not own can neither exhaust it nor lead it out of its root.

- [#878](https://github.com/arcasilesgroup/ai-engineering/pull/878) [`4cc099e`](https://github.com/arcasilesgroup/ai-engineering/commit/4cc099ef62d4ef7d71dfcd87043960488cefc1ed) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng doctor --json` prints one JSON document (`urn:ai-eng:doctor:1`) on stdout instead of the human frame, carrying the checks and this machine's p50 and p95 latency for each gate class (per tool call, session start, session end, Stop, commit and push), with a class that has no receipts reporting nulls; the human `ai-eng doctor` output and exit codes are unchanged.

- [#875](https://github.com/arcasilesgroup/ai-engineering/pull/875) [`735f8ef`](https://github.com/arcasilesgroup/ai-engineering/commit/735f8ef8ff7952e3b21bd0b3c678657b5c8d9401) Thanks [@soydachi](https://github.com/soydachi)! - A repository that declares itself is now its own root, even when it sits inside another governed repository: `ai-eng doctor`, the chain and the git floor judge the nearest `config.toml` instead of the outermost one, so a nested governed repository's own surfaces, receipts and hooks are the ones that apply. A nested governed root may tighten what an ancestor governed root enforces, never relax it: every call is judged under the chosen root and each governed ancestor above it, so the ancestor's guards, policy mode, `local_rules`, loop limits and overrides stay in force, and a governed repository cloned into an undeclared folder, added as a submodule or extracted from an archive answers to both. A checkout with a `.git` and no declaration is still governed by the nearest repository above it — the hole the old rule closed stays closed — and so is a folder that declares itself without a `.git`, whose commits the host's floor judges. `ai-eng init --surface` in a nested governed repository now changes that repository's declaration instead of refusing, and the host repository keeps its bytes. `AI_ENG_HOME` is refused anywhere inside the outermost checkout around the call, so a nested repository cannot point it into its host. Since a `.git` is what makes a declared folder a root, a `.git` created in a folder below a governed root, directly or indirectly, is allowed, and that moves only the session's own root: the folder becomes a nested root that still answers to every governed root above it, so its ancestor's guards, policy mode, `local_rules`, loop limits and overrides stay in force and can only be tightened. `ai-eng init` in a subfolder creates a nested repository only where the folder declares nothing; where the folder already declares itself, it hands off to `update` without running `git init`, so that folder gains no `.git`. `.github/workflows/platforms.yml` still builds its demo outside the checkout, now because a folder inside the checkout already inherits this repository's policy before `init`, and `init`, which runs `git init` first, would make it a repository nested inside the CI checkout.

- [#872](https://github.com/arcasilesgroup/ai-engineering/pull/872) [`d2959aa`](https://github.com/arcasilesgroup/ai-engineering/commit/d2959aa716590bc094917ce52f8decfb6db5f5fe) Thanks [@soydachi](https://github.com/soydachi)! - The npm package now carries the compiled release binary for the machine that packed it, in `prebuilt/`, with the build stamp beside it. `bin/ai-eng.js` runs that binary when the stamp names this package's version, and the TypeScript source under Bun otherwise, so a machine whose target is not the packed one runs slower and never wrong; a packaged binary the host cannot start (`EACCES`/`ENOEXEC`) or execute (`SIGILL`) hands the call to the source too. On a machine where the package carries its binary and `ai-eng` on `PATH` resolves to that installed package (never a transient `npx`/`bunx` copy), the hook lines `ai-eng init` writes call that binary by path, so a governed `ai-eng chain PreToolUse` is one compiled process instead of a Bun start plus the whole TypeScript module graph. The tarball grows to roughly 42 MB packed and 94 MB unpacked, with the ceilings stated in `scripts/packed-binary.ts` and checked before any release. `bun run bench` is now a CPU-time gate over 200 calls: the required CI job blocks on the in-process guard chain (10 ms CPU p95) and chain overhead over bare process start (`--binary <path> --overhead-only`, 12 ms CPU p95), with a planted 20 ms delay failing the gate. The installed hook path's total ceiling is amended to 35 ms CPU p95 in a separate non-required CI job (`installed-speed`), reflecting the measured breakdown on a Mac (arm64): 26.8, 26.9 and 31.1 ms CPU p95 over 200 calls, because bare process start (`--version`) alone costs 12.6 ms median and 15.9 ms p95 plus about 7 ms of chain.

- [#854](https://github.com/arcasilesgroup/ai-engineering/pull/854) [`b31a1c6`](https://github.com/arcasilesgroup/ai-engineering/commit/b31a1c60d89056b961e3d5143c17ccaa0cbd9099) Thanks [@soydachi](https://github.com/soydachi)! - `.ai-engineering/overrides.toml` is now the one exception mechanism for every guard that can deny — `self-protect`, `no-verify`, `no-stash`, `policy`, `injection`, `loop`, `spoken-secret`, `checkpoint` and `lease` — not just the loop guard. An entry names one guard by its key, carries a reason, and ends on an `until` date at most 30 days away; an entry without a reason or date, dated further out, naming no guard, or using a wildcard is refused and named by `ai-eng doctor`. A call an exception lets through records `override: [{key, reason, until}]` in its receipt, and the next commit carries a `Governance-Override:` trailer for each exception used since the last commit, with the key, reason and date taken from `overrides.toml` itself — a receipt only says which guard was used, so an edited or forged receipt cannot invent an exception in git history. This tightens `self-protect`'s denial set on purpose, even for a session with no exception in play: the receipts folder is protected from the agent's own writes, like the checkpoint stop counter and the one-writer lease, because a receipt the agent can rewrite is a commit trailer nobody can trust. `ai-eng` itself still writes the receipts. A `self-protect` exception reaches only `arch.rules.json`: `config.toml`, `overrides.toml`, `ai-eng.lock` and its pinned `spec.html`, the git hooks, the surface settings, the machine canon, the stop counter, the lease, the receipts and the secrets gate's files all stay denied.
  
  An entry with no `until` used to keep the loop guard off forever, and an entry dated far out used to count as permanent: both are now refused, including loop entries already in the file. A refusal is no longer silent — the denial that would have been excused says why its entry excuses nothing, `ai-eng doctor` names it, and the entry has to be rewritten with a nearer date to apply again. A `loop` exception is also applied after the guard has counted the call instead of switching it off, so the window and the failure count keep accruing while the exception is live and the guard is on again the moment `until` passes.

- [#847](https://github.com/arcasilesgroup/ai-engineering/pull/847) [`1b6bfe7`](https://github.com/arcasilesgroup/ai-engineering/commit/1b6bfe7e9f1f450bfb1c06be60652c7cf14ae279) Thanks [@soydachi](https://github.com/soydachi)! - Guard refusals and ai-eng doctor now name the cause in plain words: no section codes, no "floor" jargon, one line per doctor check, and the hooks-path row names the real repair. `ai-eng doctor --verbose` also prints each host's caveat under its surface row.

- [#858](https://github.com/arcasilesgroup/ai-engineering/pull/858) [`be3322e`](https://github.com/arcasilesgroup/ai-engineering/commit/be3322efee8aa070d32d97fbd29464d6cda871ad) Thanks [@soydachi](https://github.com/soydachi)! - A plan can no longer reach `ready-to-merge` on the model's word. The checkpoint JSON now carries `schema: 2` and a `plan` that declares, per phase, the files it `generates` and `requires`, and the checkpoint guard refuses a `ready-to-merge` write while any declared file is missing from the working tree, naming each missing file. A blocked checkpoint resuming to `ready-to-merge` is held to the same check, and a new plan must declare `schema: 2` and its `plan`; one already declared cannot be removed or have its `schema` dropped to get around it. A checkpoint written before this release has neither field and finishes under the old rules. The check is existence only: the plan does not measure line counts or exports.

- [#862](https://github.com/arcasilesgroup/ai-engineering/pull/862) [`1c338e8`](https://github.com/arcasilesgroup/ai-engineering/commit/1c338e8b8397fa19523fcb752850ca773c0fc572) Thanks [@soydachi](https://github.com/soydachi)! - Plan tasks may now open with `[P]` (it runs in parallel: different files, no dependency) or `[depends-on: 2,3]` (it waits for those checkpoints), and the checkpoint guard checks each tag against the plan's own `files` and checkpoint order instead of believing it, refusing any tag the plan cannot honour. The tags stay optional, so a plan whose tasks carry no tag-like text and only repo-relative `files` is read and judged as before, and `plan.html` and the `checkpoint-planner` agent document the markup.

- [#882](https://github.com/arcasilesgroup/ai-engineering/pull/882) [`f5392e6`](https://github.com/arcasilesgroup/ai-engineering/commit/f5392e6a0fd335bf839454a976243ec9ca89d172) Thanks [@soydachi](https://github.com/soydachi)! - Add the `skills.lint` check (`ai-eng check run skills.lint [--json]`): it validates every `skills/*/SKILL.md` frontmatter, name grammar and 64-character limit, description presence and 1,024-character limit, missing `SKILL.md` files, the 10,000-token body budget and the licence header against the repository's Apache-2.0. Reconcile the 11 skill headers that declared `license: MIT` to `license: Apache-2.0`; third-party attribution in `NOTICE.md` and `THIRD-PARTY-NOTICES.md` is unchanged.

- [#866](https://github.com/arcasilesgroup/ai-engineering/pull/866) [`d8f452b`](https://github.com/arcasilesgroup/ai-engineering/commit/d8f452b06aa064fe73c134dd1b40c93d5630f0f4) Thanks [@soydachi](https://github.com/soydachi)! - Swift stack pack in `ai-eng init`. A repository with a `Package.swift`, an `*.xcodeproj` or an XcodeGen `project.yml` now receives Swift's real commands in `AGENTS.md` and a `swift` job on `macos-26` in the generated gate that runs them: `swift build` and `swift test` for a package, `xcodebuild` with the project and the scheme the tree names for an Xcode project (after `xcodegen generate` for an XcodeGen tree), and `swift format lint --strict --recursive .` and `swiftlint --strict` for all of them. Warnings become errors where each target declares it: `.treatAllWarnings(as: .error)` in a package's `swiftSettings`, `SWIFT_TREAT_WARNINGS_AS_ERRORS` in an Xcode target's settings. A tree that also carries `package.json`, `Cargo.toml`, `go.mod` or `pyproject.toml` keeps its existing stack. `init` also writes a `.swiftlint.yml` that leaves trailing commas to swift format and excludes `.build`, so the two linters can both pass; a project that already has one keeps its own. SwiftLint 0.65.1 and XcodeGen 2.49.1 are installed from their release archives against a pinned sha256. A `project.yml` that is not XcodeGen's (a spaCy project, for example) selects nothing. The Linux `check` and `security` jobs and every other stack's contract stay byte for byte what they were.

- [#884](https://github.com/arcasilesgroup/ai-engineering/pull/884) [`4a2b5bf`](https://github.com/arcasilesgroup/ai-engineering/commit/4a2b5bf8f3603ac2e833443a51d574dcd79ce59e) Thanks [@soydachi](https://github.com/soydachi)! - Hardens `conformance.traceability` after the V1-11 audit. The 21 seeded requirements with no citing test are now `level: "unverified"` (design 26.3, 11.1), so a full-scope run over the real `spec/requirements.json` passes and reports `unverified_count` and the unverified ids without counting them as tested; CI runs that full-scope gate on pushes to the default branch, while pull requests keep the changed-scope task gate against the pull request base sha. The scanner treats `xdescribe`, `xit` and `xtest` as skipped forms (including tests inside an `xdescribe` block) and `test.failing` as `unverified`, never active coverage. Pull request task scope is read from the base commit: the task record's `inputs.files` and `outputs.files` plus the `test:` paths its `spec_ids` name in the base commit's `spec/requirements.json` form the allowed set, a head task record that adds a pattern, or a head requirement the base task's `spec_ids` name that adds a `checked_by` test pattern, not already covered by that base set fails with `widened-task-scope`, and head changes never expand that set; a head-only task record may land but its inputs, outputs and spec_ids stay empty so it authorizes only its own `spec/tasks/<id>.json` and cannot authorize code changes in the same pull request. Task ids match a branch only on word boundaries (`v2-100` never binds `V2-10`, `v1-01b` never binds `V1-01`), a pull request branch that maps to no task fails with an actionable message instead of silently skipping refusal 5 (automated `changeset-release/*`, `dependabot/*` and `renovate/*` pull requests from the same repository whose author and actor match the trusted bot run changed-scope without `--task`, while fork pull requests are never exempt), and a pull request whose base commit cannot be resolved to something other than HEAD fails closed.

- [#881](https://github.com/arcasilesgroup/ai-engineering/pull/881) [`2e63602`](https://github.com/arcasilesgroup/ai-engineering/commit/2e636021d6cff8bd4e6335071fbae87bcb924527) Thanks [@soydachi](https://github.com/soydachi)! - The traceability gate `ai-eng check run conformance.traceability` now enforces all seven refusals of design 26.3 (missing test, unknown id, unrecorded skip, missing design source, uncovered changed file, undeclared command/flag/schema, unallowed growth) plus the design-lock SHA-256 check that fails closed on a missing lock or document. It emits a `platform-contracts` `arcasiles.check-result/v1` record and a `conformance.json` artefact, takes `--task`, `--base` and `--out`, and runs in `check.yml` on every push and pull request.

- [#868](https://github.com/arcasilesgroup/ai-engineering/pull/868) [`0ddaff0`](https://github.com/arcasilesgroup/ai-engineering/commit/0ddaff05b14dfa29fae615c96f0b2e9170c93c2c) Thanks [@soydachi](https://github.com/soydachi)! - New verb `ai-eng check run conformance.traceability`. It reads the seeded requirements and exits 1 naming each blocking requirement no test cites yet.

- [#864](https://github.com/arcasilesgroup/ai-engineering/pull/864) [`e76ecff`](https://github.com/arcasilesgroup/ai-engineering/commit/e76ecff271d92ebe5708264806862e3abf705548) Thanks [@soydachi](https://github.com/soydachi)! - The unlicensed measurement script inside `ai-audit-design` is gone, and the measurements it made now live in `@arcasiles/web-floor`, a package in this repository under Apache-2.0: one run of the system Chrome measures every page at every width with axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, rendered contrast sampled from a screenshot taken with the glyphs made transparent (so a gradient or a photograph is measured as painted), text printed over text by glyph rectangle, controls smaller than WCAG 2.5.8's 24px (a small native control is a warning to confirm, never an error on its own), containers in one row whose first ink does not start on the same line, sideways scroll at 320px with and without WCAG 1.4.12 text spacing plus horizontal clipping under `overflow: hidden`, same-origin links asked for the answer they give from an anonymous probe that never carries the signed-in session (an HTTP 4xx or 5xx except a protected 401 or 403, a missing file, and a fragment no element on the measured page carries) with another origin never fetched, an optional DTCG 2025.10 colour check that reports colours the tokens file does not define, and cumulative layout shift on load; largest contentful paint is printed and never gated, because a shared runner's jitter makes a millisecond budget red on Tuesday and green on Wednesday. Every finding names the page, the width, the measurement and the floor it missed, and nothing is waived. `--json` records where every run of text was painted, so `--baseline` can say how many moved after a fix. A project declares its base URL, route list, widths and — for a route behind a login — the path to its own Playwright storage state in `web-floor.config.*`, which the engine reads on every run and hands to the browser context (a flag overrides only its own field); the engine never logs in and never writes credentials, the file holds session cookies and must be gitignored, and doctor warns when it is tracked. This package is private and this repository never publishes it. The engine the generated `a11y` job runs is `@arcasiles/web-quality@1.0.0`, published to npm from its own repository, with `web-quality` and `web-floor` as its binaries. `ai-audit-design` now invokes the project's `web-floor` script instead of shipping a script of its own, and its licence reads Apache-2.0 like everything else here. `ai-eng init` switches the `a11y` job on by detection — a tree with something the job can open gets it, and every other project's CI stays byte for byte what it was; the job runs the project's declared script when it has one, and otherwise installs the dependencies the lockfile names and runs the published engine with `bunx --bun @arcasiles/web-quality@1.0.0`, so a run that measures nothing fails instead of passing quietly. `ai-eng doctor` reports the evidence the gate was decided from and what that job will run, and warns when it cannot confirm the job has a page to measure. The fixture suite measures one sound page and one page per defect in real Chrome, is not part of `bun test` (which must pass on a machine with no browser), and runs in the `a11y` CI job.

### Patch Changes

- [#851](https://github.com/arcasilesgroup/ai-engineering/pull/851) [`d7dcd65`](https://github.com/arcasilesgroup/ai-engineering/commit/d7dcd65c72b86414ce07cad2afa3ee661357a7ca) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng chain` now canonicalizes `--surface` the way `init` and `config` already do, so `--surface copilot`, `--surface copilot-vscode` and `--surface vscode` answer in the copilot dialect — the `permissionDecision` JSON on stdout with exit 0 — instead of falling back to the claude one, where a denial exited 2 and said nothing on stdout, which a host that reads the JSON accepts as permission to proceed.

- [#859](https://github.com/arcasilesgroup/ai-engineering/pull/859) [`1fffacc`](https://github.com/arcasilesgroup/ai-engineering/commit/1fffacc48bf1bf06f5496c1dbd367b8fc95508a2) Thanks [@soydachi](https://github.com/soydachi)! - Security fix: on Claude Code a guard that crashed, could not start or timed out let the call through, because Claude Code only blocks on those failures when the hook sets `onFailure: "block"` (Claude Code 2.1.295 and later) and ai-eng did not set it. `ai-eng init` and `ai-eng update` now write it on the `PreToolUse` line — the one that judges tool calls — replacing the older entry in place and leaving your own hooks alone; the session, stop and prompt lines carry no flag, so a broken binary cannot stop a session from starting or ending. On Windows the rendered `PreToolUse` line also sets `$LASTEXITCODE` to 2 before the call, so a shim that cannot start answers non-zero instead of 0 — 2 under PowerShell, which otherwise reports no failure at all, and 127 in Git Bash, where the flag still refuses the call. `ai-eng doctor` has a new kill test: on macOS and Linux it starts the real `PreToolUse` hook and kills it mid-call; on Windows it reads the installed line instead (a live Windows kill test is a follow-up) and warns when that line is the older one without the fail-closed status default. Either way it says whether Claude Code then refuses the call, and it stays honest about the host: `ok` needs `claude --version` at 2.1.295 or later, so an older host, an unreadable version, a missing flag or line, a Windows line without the fail-closed status default, and an unreadable settings file all warn, each naming its own recovery (`npx ai-engineering@latest update`, removing the ai-eng hook entries from `~/.claude/settings.json`, or updating Claude Code). The README's "Crash means refuse" now says who decides on each host, and matches the capability matrix for Copilot and Codex.

- [#870](https://github.com/arcasilesgroup/ai-engineering/pull/870) [`0a8d392`](https://github.com/arcasilesgroup/ai-engineering/commit/0a8d392465bb422da6a5fa8286577d35ad7a7b10) Thanks [@soydachi](https://github.com/soydachi)! - `no-verify` no longer refuses a search for the hook-skipping flag. It matched the flag anywhere on the line, so `grep -n 'HUSKY=0' AGENTS.md` was refused as if it set the flag, and a wrong refusal costs a whole agent turn.
  
  A line passes when it is one plain `grep` whose pattern names the flag and whose only purpose is the search. The accepted options are exactly the read flags this guard models — `-n`, `-i`, `-E`, `-F`, `-w`, `-l`, `-c`, `-r`, `-R`, `-s`, `-q`, `-o`, `-H`, `-h`, `-e` and `--regexp` with a pattern, and the counts `-A`, `-B`, `-C` and `-m` with `--after-context`, `--before-context`, `--context` and `--max-count` — with the flag in the pattern slot or in an `-e` / `--regexp` value, and with none of the characters a shell can execute or chain with: backslash, backtick, `#`, `;`, `&`, `$`, `|`, `<`, `>`, parentheses, braces, a newline, a carriage return or any other control character but a tab. Everything else is a search's own text, so a Spanish letter, a tab or `!` in a pattern or a path is fine. A plain grep that carries any other option (`-v`, `-x`, `-f`, `--file`, `--include`, `--exclude`, `--exclude-dir`, `--color`, `--label`) is still refused as a use: this change narrows one refusal, and V2 measures whether the rest may pass. A single trailing line ending is the end of this command, not a second one; a newline in the middle of the line is not.
  
  Every command the base guard refused is still refused, except that one plain-grep search: `rg` (including `--pre`), `git grep`, `git log -S`, a commit message, `HUSKY=0 git commit`, `env HUSKY=0 …`, `export SKIP_HOOKS`, `$env:SKIP_HOOKS = 1`, `echo 'export HUSKY=0' >> ~/.config/husky/init.sh`, `cat notes.md | grep HUSKY=0`, `grep … | bat --pager=sh`, `./grep HUSKY=0`. Three gaps are deferred and recorded in `docs/what-this-misses.md`: M-15 (a one-line interpreter reading a governed file stays refused), M-16 (`--no-verify` hidden behind a comment's continuation), and M-17 (`$env:HUSKY = '0'`, which base did not see either) — each pinned in `tests/` by a row that turns red the day its recorded behavior changes.
  
  V0-03 was asked to fix two false refusals, and this change fixes one of them, the search for the hook-skipping flag. The other — a one-line interpreter program that only reads a governed file, such as `python3 -c "import json; json.load(open('~/.claude/settings.json'))"` — stays refused, so `self-protect` keeps every deny it has, unchanged from this release's base: matching program text cannot prove that a program only reads, because the program can rebind `open`, keep the file handle, or recover the path from it. That deferral was approved on 2026-12-14 for this task and is recorded as M-15 in `docs/what-this-misses.md`: it waits for V2, where the read-only form is measured on the real-case corpus before a narrower matcher is considered, and `cat` and `jq` read the same file today.

- [#860](https://github.com/arcasilesgroup/ai-engineering/pull/860) [`772dd43`](https://github.com/arcasilesgroup/ai-engineering/commit/772dd432ae6275609b36a073ed24bf347c8a6fb6) Thanks [@soydachi](https://github.com/soydachi)! - The `Governance-Override:` trailer is now keyed on the commit, not the clock. A receipt that records an exception's use also records the commit HEAD stood at, in its body and in its name, and the next commit collects the uses written against HEAD and against HEAD's parent. A use in the same wall-clock second as the previous commit is therefore counted once and on the right commit, and git offers no signal that tells an amend from a new commit — so reading both commits is what keeps an amended commit's trailer whether or not it stages a change. The accepted cost is that it over-reports: a new commit can repeat the previous commit's override line once, which never hides a use. The commit hook reads only the receipts that name the commits it stands on, instead of opening the whole store on every commit. The key, reason and date still come from `overrides.toml`, a trailer in the message that the file does not grant and a receipt does not back is still removed, and a receipt that names no commit counts for none, so receipts written before this change no longer reach a trailer.

- [#883](https://github.com/arcasilesgroup/ai-engineering/pull/883) [`b6b9eea`](https://github.com/arcasilesgroup/ai-engineering/commit/b6b9eea205841403fdd96b0ab510c74849caa050) Thanks [@soydachi](https://github.com/soydachi)! - The release and commit tests of design 24.2 S10 and S11 now guard the version triple and the commit grammar. `scripts/release-version.ts` and `tests/release-version.spec.ts` assert that `package.json`, `CHANGELOG.md` and the local platform-contracts schema fixture name one SemVer 2.0.0 version, and that a changeset adding or promoting a blocking rule, or removing a schema field, declares at least a major bump; the repository's own package and changelog artifacts are the fixtures and each scenario synthesizes its changeset in a scratch tree, and the schema version is the local fixture standing in for `platform-contracts` until that cross-repository check is wired. `tests/commit-msg-fixtures.spec.ts` is the fixture matrix for Conventional Commits 1.0.0: the eleven types, scopes, breaking marks, length boundary, subjects without a type, and a valid `Assisted-by: <harness>/<model>` trailer accepted and preserved beside `Receipt-Id:`. `bun run version-packages` now also syncs `tests/fixtures/release/platform-contracts.schema.json` to the package version so the live release triple holds on the Version Packages PR.

## 4.0.0

### Major Changes

- [#842](https://github.com/arcasilesgroup/ai-engineering/pull/842) [`0e7b134`](https://github.com/arcasilesgroup/ai-engineering/commit/0e7b13489c220014f9cfb8a2598e9e30e23499db) Thanks [@soydachi](https://github.com/soydachi)! - The `ai-eng findings check` verb is removed from the public CLI. It reads the review rounds of one external pipeline, annotates findings and never gates, and nothing shipped to a governed repository (no hook, CI template, skill or agent) ever ran it: it was a maintainer instrument for measuring signal precision on this repository's own reviews. It now lives at `scripts/findings-check.ts` with its tests, run as `bun scripts/findings-check.ts <rounds.json|->` (the `check` word is gone). The package description now reads "Guardrails for the AI coding agents you already run", the same sentence as the README hero.

- [#836](https://github.com/arcasilesgroup/ai-engineering/pull/836) [`03111a3`](https://github.com/arcasilesgroup/ai-engineering/commit/03111a350ea9bfd66e19b2e1444c64e7fd0614d2) Thanks [@soydachi](https://github.com/soydachi)! - The Conventional Commits rule now runs at pre-push as well as at `commit-msg`, over exactly the commits a push introduces, so a subject that arrives by a route the `commit-msg` hook never runs for — the validation pipeline writes its own fix commits and rewrites subjects after the commit exists — is refused before it leaves the clone. That is a new refusal in the hook contract, hence the major: a governed repository whose pipeline keeps the default `no-mistakes({{.Step}}): {{.Summary}}` is blocked on a commit it cannot amend, and gets unstuck by pinning `commit.fix_message` in `.no-mistakes.yaml` to an accepted type (this repository pins `chore({{.Step}}): {{.Summary}}`), plus `test.evidence.commit_message` where that route is turned on. History inherited from the base stays out of the gate, so merging the base into a branch does not refuse the push. `src/floor/index.ts` holds the rule once, and `docs/git-floor.md` maps every commit route, names the bypasses it does not cover (merge commits, a push made with `git push --no-verify` or `git -c core.hooksPath=/dev/null push` or from a clone without the shims, and commits written on the forge), and carries the recorded run that showed which routes were judged.

### Minor Changes

- [#843](https://github.com/arcasilesgroup/ai-engineering/pull/843) [`00ca925`](https://github.com/arcasilesgroup/ai-engineering/commit/00ca925d2eecd29ed22a88d5a4a923b481894a27) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng init --surface` now works on its own, on both paths, instead of only on a fresh `--yes` install. On a first install the flag no longer waits for `--yes` to mean anything: the hosts it names start ticked in the picker, so Enter accepts them and `--yes` still takes them as given. On a repo that is already governed, `--surface` naming hosts other than the declared set goes straight to the surface step — ticked with those hosts, or applied without a question when `--yes` is passed — instead of being silently dropped, which is what it did before while `--ci` and `--global` honoured their flags on the same command line. A `--surface` id this release does not know, or one that cannot govern, is refused before any question is asked on either path, so a typo never reaches `.ai-engineering/config.toml`. `--ci` on a repo that is already governed is now refused with the command that changes the provider, `ai-eng config --ci <provider>`, instead of being accepted and dropped. A folder that is not the root of the repo that governs it — a governed repo nested inside another one — is refused with exit 2 instead of being rewritten: a run there would land in the governing repo's declaration, so the refusal names that repo and its `.ai-engineering/config.toml`, and says that this folder's own declaration is not what the gate reads and is edited by hand. The help text and the verb note that used to say the flag took effect only with `--yes` on a first install now describe what it does, name `ai-eng config --ci <provider>` as the way to change the provider on a governed repo, and name the nested-folder refusal.

- [#839](https://github.com/arcasilesgroup/ai-engineering/pull/839) [`ea597e0`](https://github.com/arcasilesgroup/ai-engineering/commit/ea597e000c86b1fcd59b4361bb4bee5e109f05bb) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng <command> --help` now answers about that command — its usage, its flags and the one thing the flags cannot say — and `ai-eng --help` groups the verbs under two headers, for people and for hooks, CI and agents, with a closing line on how to ask for one verb's help; every claim in that text now matches the command it describes, so `--surface` describes the flag instead of listing hosts and `--ci` reads its provider list from `CI_PROVIDERS`, the constant that validates it; and `.ai-engineering/reviews/` now ignores itself through a file ai-eng owns, so a repo governed before a review report could land there commits nothing from that folder on its next update.

### Patch Changes

- [#840](https://github.com/arcasilesgroup/ai-engineering/pull/840) [`e66a029`](https://github.com/arcasilesgroup/ai-engineering/commit/e66a0291f309ff7b5ee760f3c5bf74c426444877) Thanks [@soydachi](https://github.com/soydachi)! - The checkpoint guard now reads commands through the same shell model as the other guards: it closes the -c and NAME=literal allow-paths and refuses awk programs that could write, -f/--source programs and unknown awk options when they target workflow checkpoints.

## 3.4.2

### Patch Changes

- [#834](https://github.com/arcasilesgroup/ai-engineering/pull/834) [`8e0c357`](https://github.com/arcasilesgroup/ai-engineering/commit/8e0c35745e5b1253f5aea60710364de16b551356) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng --version` and every guard now come from the package the install declares: an installed package runs the source under bun and never a compiled binary left beside it, and a dev checkout runs `dist/` only when the build stamp `bun run build` wrote beside that binary names the current `package.json` version, so an upgrade, or a later cross-build, can no longer answer with an older release.

## 3.4.1

### Patch Changes

- [#825](https://github.com/arcasilesgroup/ai-engineering/pull/825) [`252cf14`](https://github.com/arcasilesgroup/ai-engineering/commit/252cf14613e735cbe6477f7d3ae12c41926cd2fd) Thanks [@soydachi](https://github.com/soydachi)! - The README is now a front page of a hero ("Guardrails for the AI Coding Agents you already run"), twelve short sections, a skills grid and five figures, each figure with a text version, and the install edge cases, CLI verbs, lanes, configuration, troubleshooting and skills catalogue moved to `docs/`.

## 3.4.0

### Minor Changes

- [#823](https://github.com/arcasilesgroup/ai-engineering/pull/823) [`ffda41a`](https://github.com/arcasilesgroup/ai-engineering/commit/ffda41adf29d3b1ec783d6237c16d919f41dcd3d) Thanks [@soydachi](https://github.com/soydachi)! - New `ai-eng findings check <rounds.json|->`: it annotates the review findings a program can disprove — a path no revision has, an absence a diff contradicts, an id a user selection already declined — and prints one count line with the outcome of each signal. It never removes a finding.

## 3.3.1

### Patch Changes

- [#818](https://github.com/arcasilesgroup/ai-engineering/pull/818) [`1dedf41`](https://github.com/arcasilesgroup/ai-engineering/commit/1dedf41f9ccc09a928bd0b2a14a0cabbacd9ad33) Thanks [@soydachi](https://github.com/soydachi)! - The guards read Windows paths as Windows paths.
  
  The write-target check decided "does this file belong to this repository" by joining every
  target onto the repository root. A Windows word arrives after the shell's POSIX escaping has
  eaten its separators — `C:\dir\file` reaches the guard as `C:dirfile` — so a rewrite of the
  temp folder was joined onto the root, looked governed, and a command that silences nothing
  was denied. On a Windows root a target that carries a drive letter is now compared by its
  spelling against the root's own, and only a word without a drive letter is still resolved as
  relative: a silence written into the repository stays denied however it is spelled.
  
  The verdict cache refused a planted symlink with `O_NOFOLLOW`, which libuv defines for POSIX
  only: on Windows the constant is absent, reads as 0 in the flags, and the open followed the
  link quietly. The link is now tested with `lstat` where the open cannot, and it throws the
  same ELOOP, so a symlinked cache is ignored on every platform and the guards decide the call
  again instead of replaying what the link pointed at.

## 3.3.0

### Minor Changes

- [#819](https://github.com/arcasilesgroup/ai-engineering/pull/819) [`8c52e93`](https://github.com/arcasilesgroup/ai-engineering/commit/8c52e9357909bd1fad3c5c366f4d0c387c482e4b) Thanks [@soydachi](https://github.com/soydachi)! - Copilot, and every other IDE, in one measured capability matrix.

  `docs/surface-capability-matrix.md` records, per host, what `ai-eng` enforces and what i
  cannot: the hook event and where it lives, the denial envelope, whether a denied call is
  really denied, how the host treats a broken guard, and whether the prompt hook blocks.
  `ai-eng doctor` closes every `surface <id>` row with `enforced` or `advisory`, the same
  split this table records, and the README's tier table points at it.

  `agy` (Antigravity CLI) is declared there as **advisory**, and `init --surface agy` and
  `config --add agy` refuse it: no mapping of ours judges an agy call yet. Its contract was
  probed on 1.5.14 — a top-level `decision: deny` blocks a call, `{}` and any non-zero exi
  deny, silence allows — but the payload names no repository, only `run_command` /
  `CommandLine` are known, and no rewrite field was measured. Its hook file
  (`~/.gemini/config/hooks.json`) ships as a guarded template only: no command installs it —
  a hand-edited `[surfaces] enabled = ["agy"]` plus `ai-eng update` is the one path — and the
  guard is rendered per OS at write time (the Windows form is rendered but unexecuted, and
  unclaimed). Every line probes for `ai-eng` first and, when the
  app the editor was launched from cannot resolve it, writes one line to stderr and allows
  the call, so a hook that cannot judge never denies a person their editor and stdout stays
  empty for agy's decision channel. The chain keeps that promise one layer down: agy's
  payload names no tool of ours, so a call it cannot read is allowed with a line saying why,
  while a host the chain can judge keeps the fail-closed boundary. Its skills are mirrored
  into `~/.gemini/config/skills`.

## 3.2.4

### Patch Changes

- [#812](https://github.com/arcasilesgroup/ai-engineering/pull/812) [`2bd6853`](https://github.com/arcasilesgroup/ai-engineering/commit/2bd68532f5d7aebabc73d33486529bd251df2369) Thanks [@soydachi](https://github.com/soydachi)! - One design system for every HTML artifact, with the gates that keep it honest.

  `brand/components.css` and `brand/components.js` now carry the component layer —
  diagrams, tabs, copy blocks, filters, steps, checklists, callouts, category chips,
  verdict and terminal cards — beside `brand/tokens.json`. `bun scripts/brand.ts gen`
  inlines them between markers into all eight templates and into `brand/gallery.html`,
  the gallery that shows every part live with the markup that makes it, and `parity`
  fails on a hand edit. Every colour pair a component uses is declared in
  `tokens.json` and measured by `brand.ts contrast`; prose is left-aligned, and code
  wells moved onto `--surface` where a comment clears 4.5:1.

  Two gates protect the result. `tests/artifact-a11y.spec.ts` runs a static
  accessibility gate inside `bun test` — language, one rendered `h1`, heading order,
  table captions and header scope, SVG names, resolvable and unique ids, no external
  request, no inline handler, zoom, and the forced-colours, reduced-motion and prin
  layers — with one failing fixture per rule. `bun run a11y` opens all nine pages in
  the system Chrome at 320, 390, 768 and 1440px and under forced colours, runs
  axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, walks every tab set with the
  keyboard, and proves 320px reflow and the no-script reading. It runs as its own CI
  job so the unit suite still passes without Chrome.

  The templates also ship ready slots — a diagram with a text version, decisions with
  expand all, a stats row and options in tabs — and the page templates now install
  beside the skills.

- [#817](https://github.com/arcasilesgroup/ai-engineering/pull/817) [`30c2f93`](https://github.com/arcasilesgroup/ai-engineering/commit/30c2f93d7c0786e91d0313b95b3a9f2ceaa286f8) Thanks [@soydachi](https://github.com/soydachi)! - The Version Packages PR now carries the CI template pin: `bun run version-packages`
  runs `changeset version` and then `scripts/sync-ci-template-pins.ts`, which rewrites
  `AI_ENG_VERSION` in `templates/ci.yml.tpl` and `templates/azure-pipelines.yml.tpl`
  from `package.json`. A bump can no longer leave the templates pinning the previous
  release, and a template that loses its pin fails the release loudly instead of
  shipping without one.

## 3.2.3

### Patch Changes

- [#809](https://github.com/arcasilesgroup/ai-engineering/pull/809) [`263249e`](https://github.com/arcasilesgroup/ai-engineering/commit/263249ec67b4fcbfb8d4bfe40e7c2c4c7c98de98) Thanks [@soydachi](https://github.com/soydachi)! - `/ai-orchestrator` now resumes one builder for tests, implementation, and verify, then one reviewer reads the diff. A blocker gets one fix. A second failure stops. A passed checkpoint is one commit and the end of the turn.

- [#811](https://github.com/arcasilesgroup/ai-engineering/pull/811) [`4031008`](https://github.com/arcasilesgroup/ai-engineering/commit/4031008756f007d4ecf39c8f4335ddef08f2201a) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng work tidy` and `/ai-pr` now say to run tidy from another checkout while the feature folder is still on its branch, so closing a landed lane removes the folder as well as the branch.

## 3.2.2

### Patch Changes

- [#806](https://github.com/arcasilesgroup/ai-engineering/pull/806) [`3ad5cf4`](https://github.com/arcasilesgroup/ai-engineering/commit/3ad5cf43ef33967672cd366830fe0fda42f88bc6) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng config` no longer ends its summary with "model tiers: .ai-engineering/config.toml": the config template has carried no model tiers for a while, so the line sent you to look for a table that is not there.

## 3.2.1

### Patch Changes

- [#803](https://github.com/arcasilesgroup/ai-engineering/pull/803) [`faac0cb`](https://github.com/arcasilesgroup/ai-engineering/commit/faac0cb65a5e5a8dce7068368f24ad8ea2ddf9b8) Thanks [@soydachi](https://github.com/soydachi)! - Every check that a file is still the one ai-eng read before writing or removing it — project files, machine settings, the machine record and its lock, skill links in the canon — now reads file ids as exact bigints and compares times in nanoseconds. On Windows an NTFS file id passes 2^53, where a JavaScript number drops its low bits, so a file swapped in a moment later could have passed for the one that was judged.

- [#800](https://github.com/arcasilesgroup/ai-engineering/pull/800) [`ecec5f1`](https://github.com/arcasilesgroup/ai-engineering/commit/ecec5f1fe19e5fa576bbcdb2c986ac224b9dc8f4) Thanks [@soydachi](https://github.com/soydachi)! - The command-scope policy no longer blocks `git add` of a file whose name contains "token", "secret" or "credential" (a design-token `tokens.json`, a `secrets-handling.md` page). `git add` copies files into the repository's index; it does not write the files it names, so those paths are now judged as reads, the way `git commit` already judged its message. A real write to such a path is still refused, and a secret staged by mistake is still stopped by the gitleaks commit floor.

- [#801](https://github.com/arcasilesgroup/ai-engineering/pull/801) [`c835dfe`](https://github.com/arcasilesgroup/ai-engineering/commit/c835dfed446cd8eb97dfcf3f1a8b7de3bcc51c16) Thanks [@soydachi](https://github.com/soydachi)! - The self-protect guard no longer carries a rule for `ai-eng adapt apply`: the `adapt` verb was removed in 3.2.0, so the rule guarded a command that no longer exists. `uninstall`, `wrap` and `config --remove` stay refused from inside a governed session.

- [#799](https://github.com/arcasilesgroup/ai-engineering/pull/799) [`06acd8a`](https://github.com/arcasilesgroup/ai-engineering/commit/06acd8a79d990a8be52db8e6c0c201ae2d89ef47) Thanks [@soydachi](https://github.com/soydachi)! - The gitleaks install hint the commit floor prints now leads with what works without administrator rights. On Windows it suggested `choco install`, which needs an administrator; it now suggests `winget install --id Gitleaks.Gitleaks -e`, or putting `gitleaks.exe` from the releases page in a folder on your user PATH. On Linux it suggested `apt install`, which needs sudo; it now suggests the release binary in `~/.local/bin` first. The README gains a short section on installing Bun, ai-eng and gitleaks on a managed PC with no administrator rights.

- [#798](https://github.com/arcasilesgroup/ai-engineering/pull/798) [`24f5084`](https://github.com/arcasilesgroup/ai-engineering/commit/24f50845cb02c31caaf1b4a20fce04909d3de854) Thanks [@soydachi](https://github.com/soydachi)! - On Windows, `ai-eng uninstall` (and the carrier install) sometimes refused to touch `~/.copilot/hooks/ai-eng.json`, saying it "changed while ai-eng was removing its entries, or it is a hard link with a second name". The check that the settings file is not the machine record under a second name compared file ids as JavaScript numbers; an NTFS file id is 64 bits, and past 2^53 two files created a moment apart rounded to the same id. The ids are now compared as exact bigints, so only a real hard link is refused. The checkpoint guard, which finds the checkpoint file a write really lands on by the same id, compares them the same way.

## 3.2.0

### Minor Changes

- [#787](https://github.com/arcasilesgroup/ai-engineering/pull/787) [`556c24e`](https://github.com/arcasilesgroup/ai-engineering/commit/556c24e8d90ddb2307f43c9cb681c86c73f886b4) Thanks [@soydachi](https://github.com/soydachi)! - `/ai-agents-md` and `/ai-config-to-project` are now one skill, `/ai-refresh-project`, run by name. It brings a governed repository back in line with its tree in five steps: `AGENTS.md` and the PRD, the `docs/` folder, stale artifacts (`ai-eng doctor --gc`), orphan branches and worktrees (`ai-eng work`), and the governance files (layer rules, config, overrides), which it proposes on a page for you to apply. The `ai-eng adapt` verb is gone: `ai-eng adapt apply` always refused, because a hash an agent writes cannot prove a person approved the change.

- [#791](https://github.com/arcasilesgroup/ai-engineering/pull/791) [`3e3f358`](https://github.com/arcasilesgroup/ai-engineering/commit/3e3f358b8fd10502e94ccbb8346cb30d0a3e7375) Thanks [@soydachi](https://github.com/soydachi)! - Landed lanes now close on their own. When a session opens, every branch whose landing is proven (its PR merged, `ai-eng worktree merge` recorded it, or a merge brought it into the base) is removed without asking: its tip is kept first in `refs/archive/<branch>`, its folder goes only when it holds no uncommitted work, and a folder another session is writing in, or the branch checked out where the session opens, is left alone. The session is told in one line, with the command that brings a branch back. `ai-eng work tidy` keeps each tip in `refs/archive/` the same way, and fast-forwards the base checked out here when it is clean and behind its upstream.

- [#789](https://github.com/arcasilesgroup/ai-engineering/pull/789) [`74abaa8`](https://github.com/arcasilesgroup/ai-engineering/commit/74abaa8ec8a19cc012b1be7c797833899510ca10) Thanks [@soydachi](https://github.com/soydachi)! - The twelve verification skills `ai-verify` routes to (verify-feature, spec-extract, feature-verify, second-opinion, review-router, code-audit, security-audit, a11y-audit, perf-audit, design-check, build-check and full-review) now live inside `ai-verify` as files in `skills/ai-verify/lanes/`, with their scripts in `skills/ai-verify/scripts/`. None of them changed; they no longer appear as twelve separate skills in your agent's list, and `ai-eng update` removes the old folders. The lanes now read their shared conventions from `ai-verify/references/review/CONVENTIONS.md`, which ships with the skill, instead of a `.claude/review/CONVENTIONS.md` that no project had.

### Patch Changes

- [#792](https://github.com/arcasilesgroup/ai-engineering/pull/792) [`6aba93a`](https://github.com/arcasilesgroup/ai-engineering/commit/6aba93add26e0d4fa1e306edfed617aeb3185863) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng work` now asks Azure DevOps for merged pull requests when the repository's `origin` is an Azure DevOps remote (`dev.azure.com`, `ssh.dev.azure.com` or `*.visualstudio.com`), through `az repos pr list`. A completed PR whose last source commit is the branch tip counts as landed, the same way a merged GitHub PR does through `gh`. Without `az`, or signed out, the board says so and still proves landings from git alone.

- [#793](https://github.com/arcasilesgroup/ai-engineering/pull/793) [`84f3a37`](https://github.com/arcasilesgroup/ai-engineering/commit/84f3a373a80e6a47aa288a62746b04faa83e0271) Thanks [@soydachi](https://github.com/soydachi)! - The `config.toml` that `ai-eng init` writes now tells the truth about itself: the surface list names `copilot-cli` (the id `ai-eng config` accepts), the `[gc]` comment names the folders `doctor --gc` really collects and documents `older_than` and `keep_runs`, and the new-version opt-out reads `[notices] enabled = false`, the key ai-eng reads. The old `notices = false` line, uncommented, landed inside `[gc]` and turned nothing off.

- [#790](https://github.com/arcasilesgroup/ai-engineering/pull/790) [`65b7d61`](https://github.com/arcasilesgroup/ai-engineering/commit/65b7d612a4974537cb5281ab9ade6f618f5e2173) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng doctor --gc` now also clears what piled up unseen: verdict-cache files in `.ai-engineering/cache/verdicts/` untouched for a week, receipt-retention markers from earlier days, and the files under `.ai-engineering/workflow/` (checkpoints, feature pages, test plans) that git already holds and that are older than `[gc] older_than`. As in the other folders, a file cited by DECISIONS.md, NOTICE or the layer rules stays, and a file git does not hold is never deleted.

- [#788](https://github.com/arcasilesgroup/ai-engineering/pull/788) [`5c1e250`](https://github.com/arcasilesgroup/ai-engineering/commit/5c1e2501ecfbbded38325b8d996d4db8e07f1e15) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng work` and `ai-eng work tidy` now see a branch as landed without asking the forge when git can prove it: the branch was merged into the base by a merge commit, its whole change was squash-merged into the base, or `ai-eng worktree merge` recorded merging it. Both commands also run `git fetch --prune` first (best effort, ten seconds at most), so a branch the forge deleted on merge reads as gone. A branch created on the base with nothing of its own still does not count as landed.

- [#786](https://github.com/arcasilesgroup/ai-engineering/pull/786) [`ecd0c3f`](https://github.com/arcasilesgroup/ai-engineering/commit/ecd0c3f0ea9f008380df868897d3de9a9cbefd18) Thanks [@soydachi](https://github.com/soydachi)! - The one-folder-one-writer lease now judges a write in the folder it lands in. When another session held the main checkout, the lease sent you to a worktree and then blocked your `git -C <worktree> commit` or `cd <worktree> && git add` there, because it only looked at where the session started. A git command aimed at a worktree now takes that worktree's lease; one aimed back at the held checkout is still stopped, and a `cd` the shell may not have run first (after `||`, in a subshell or pipeline, or into a folder that does not exist) is not believed. A worktree nested inside the checkout counts as its own folder too.

- [#784](https://github.com/arcasilesgroup/ai-engineering/pull/784) [`edee406`](https://github.com/arcasilesgroup/ai-engineering/commit/edee406dec5fa857f5e8412082867dceabf0342c) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng update` works inside a linked git worktree. It failed there with `ENOTDIR` while writing `.git/hooks`, because in a worktree `.git` is a file and the hooks live in the repository's shared git folder. Update now leaves those shared hooks to the main checkout and keeps them in the lock, so a lock committed from a worktree matches one from the main checkout. `ai-eng doctor` reads the hooks from where git actually runs them.

## 3.1.0

### Minor Changes

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng init` now asks where the project's CI runs: GitHub Actions, Azure Pipelines, or none. The origin remote preselects the answer, and `--ci github-actions|azure-pipelines|none` skips the question. Azure Pipelines projects receive `.azure-pipelines/ai-eng-check.yml`, which verifies the governor's provenance without a GitHub token, and init names the two portal steps (create the pipeline, add the Build validation branch policy). The choice is stored as `[ci].provider` in `.ai-engineering/config.toml`. `ai-eng config` now changes it too: run it with no flags and pick "CI provider", or pass `--ci <provider>`; it rewrites only that key, writes the new gate and removes the old one. Repositories governed before this release have no `[ci]` block and keep their GitHub workflow.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - New `ai-eng work`: one board for every lane in the repo — each branch with its folder and PR, every stash, and every worktree whose folder is gone — computed from git and the forge each time, never stored. A lane leaves by one of three doors: `ai-eng work tidy` removes what provably landed (the forge merged that exact tip, or the base holds it and its remote branch is gone), `ai-eng work park <branch> "<reason>" [--until YYYY-MM-DD]` records why it waits, and `ai-eng work drop <branch>` keeps the tip in `refs/archive/` before the branch goes. A session start in Claude Code or Codex now adds one line about the lanes that need a decision.

  `ai-eng worktree new` refuses a fourth active lane (`[work] max_active`, default 3), a new `no-stash` guard denies creating a stash (reading and restoring one still work), `/ai-pr` closes the lane once the PR is merged, and `AGENTS.md`'s "Where to work" is now seven numbered rules. The `ai-git-cleanup` skill is removed: its merged-branch test missed squash and rebase merges, and `ai-eng work tidy` replaces it.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - New `lease` guard: one folder, one writer. The first session that writes in a folder (a file edit, or a git command that writes the index, a ref or the tree) holds it; another session's write there is denied and sent to a worktree. The hold lives in the folder's git directory, lapses after 15 minutes without a write (`[work] lease_minutes`), ends at once with Claude Code's `SessionEnd`, and `ai-eng work release` frees it by hand. Reading, testing and building are never held, and a host that sends no session id is never judged.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng update` now brings you up to date in one command. It reads the registry once (3 s); when a newer ai-eng exists it shows the version and the release notes, asks, installs it with the package manager that installed ai-eng (`bun add -g` or `npm install -g`), checks that the `ai-eng` on PATH is the new one, and runs it to sync the machine and the repo. With no terminal and no `--yes` it installs nothing and prints the command. Offline, it syncs exactly as before. Outside a repo it updates the machine side only.

  Every human command now ends with up to two lines: a newer ai-eng on the registry, and a repo installed by an older ai-eng than the one running. The registry is read at most once a day, and a failed read is remembered too, so a bad network costs one 3 s wait a day instead of up to 30 s on every command. Claude Code and Codex get the same two lines at session start through a new `SessionStart` hook, read from the cache with no network. `AI_ENG_NO_UPDATE_NOTICES=1` or `[notices] enabled = false` still turns all of it off.

### Patch Changes

- [#782](https://github.com/arcasilesgroup/ai-engineering/pull/782) [`2b6f946`](https://github.com/arcasilesgroup/ai-engineering/commit/2b6f946dcb283e76f4807cfbf4ea8005efeb8b13) Thanks [@soydachi](https://github.com/soydachi)! - An agent can now finish an `ai-eng update` on its own: the self-protect guard lets it `git add` and `git commit` the files ai-eng wrote (the lock, the carriers), while every command that changes their bytes — an edit, a redirect, `git checkout` or `git restore` over them — stays denied. Before, naming the lock in `git add` was refused even though `git add -A` staged it anyway, so updating every project agentically needed a person for each commit.

  The one-writer lease now holds only writes into the leased folder: a second session writing a temp file or a file in another checkout is no longer stopped. Failed or killed mutation runs no longer leave `.stryker-tmp` behind, and the CLI proof hands hooks a native path on Windows.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - The generated CI workflow no longer fails while installing ai-eng: it verified the release's provenance against the tag, but releases are built from main, so the check never passed.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - The CLI now speaks one visual language. Every file row names what happened to it in a fixed column (`installed`, `updated`, `removed`, `unchanged`), while the mark and the colour keep saying how it went. `init`, `doctor`, `config`, `update` and `uninstall` open with the same `verb · folder · ai-eng version` title and close on one next command. `doctor`, `work` and the registry check in `update` show what they are doing while they work. The new-version notice no longer waits on the network at the end of a command: it reads the cache and refreshes it in the background, in blue when a newer ai-eng exists and in yellow when this repo is behind its binary. `--help` gives every verb one line, and `work` colours each lane by the decision it needs.

- [#782](https://github.com/arcasilesgroup/ai-engineering/pull/782) [`2b6f946`](https://github.com/arcasilesgroup/ai-engineering/commit/2b6f946dcb283e76f4807cfbf4ea8005efeb8b13) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng init` no longer asks before installing the global skill canon or adding ai-eng's guard hook to the settings your tools read from your home folder (Claude Code, Pi, Codex, Copilot, OpenCode). A "no" to either left a repo that called itself governed with no guards running, and `update` and `config` already wrote the same files without asking. Your own settings in those files are kept, and running `init` again never adds the hook twice. `init` still asks before creating a git repository and before overwriting an AGENTS.md that is already there.

- [#782](https://github.com/arcasilesgroup/ai-engineering/pull/782) [`2b6f946`](https://github.com/arcasilesgroup/ai-engineering/commit/2b6f946dcb283e76f4807cfbf4ea8005efeb8b13) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng init` no longer writes an empty `.ai-engineering/arch.rules.json` that nothing outside ai-engineering read. Layer rules now belong to your language's own tool (dependency-cruiser, import-linter, or depguard in golangci-lint), and `/ai-config-to-project` proposes them from your code's real imports and your stack's guidelines for you to review and apply. `ai-eng doctor` recognises those tools, no longer warns about a repo with no code yet, and points a repo with code and no rules at the skill. `ai-eng update` removes the old empty file and keeps one you edited.

- [#782](https://github.com/arcasilesgroup/ai-engineering/pull/782) [`2b6f946`](https://github.com/arcasilesgroup/ai-engineering/commit/2b6f946dcb283e76f4807cfbf4ea8005efeb8b13) Thanks [@soydachi](https://github.com/soydachi)! - The binary now carries its skills, agents and templates as plain folders (`bun build --compile --asset`) and reads them by path, so the repository no longer commits a generated asset registry, text copies of skill scripts or the compiled chain bundle. The chain bundle the Oh My Pi, Pi and OpenCode plugins import is built fresh by every build, test run and npm pack. What gets installed is unchanged.

- [#780](https://github.com/arcasilesgroup/ai-engineering/pull/780) [`ee5d69b`](https://github.com/arcasilesgroup/ai-engineering/commit/ee5d69bbf909b853d3c89d2fdaec31a3236c3b70) Thanks [@soydachi](https://github.com/soydachi)! - The pre-push hook now scans for secrets only in the commits the push sends. It used to scan every ref in the clone, so a leak parked on a local `refs/archive/*` ref or in the stash blocked a push that never sent it. A ref the remote already has is measured from its old tip; a new ref is measured from the remote's base branch (`[git] base`, or the remote default), and when that branch is not in the clone the push is refused with the fetch to run. Deletions send nothing and several refs are one scan. The hook also stops naming a `.gitleaksrc.toml` the project does not have, which made gitleaks exit before scanning and was reported as a secret.

## 3.0.8

### Patch Changes

- [#778](https://github.com/arcasilesgroup/ai-engineering/pull/778) [`2666ea5`](https://github.com/arcasilesgroup/ai-engineering/commit/2666ea5929c9e3d840e7f84da4decf98021f5fea) Thanks [@soydachi](https://github.com/soydachi)! - The generated AGENTS.md now says to push only your own feature branch to origin, never the base or integration branch, and to leave opening the PR to a person unless asked.

## 3.0.7

### Patch Changes

- [#771](https://github.com/arcasilesgroup/ai-engineering/pull/771) [`842116f`](https://github.com/arcasilesgroup/ai-engineering/commit/842116f6239bbd7dcaf00b4f291ce5aa79ed972b) Thanks [@soydachi](https://github.com/soydachi)! - The 2025-11-14 review lands: releases gate on green checks (ci-gate polls the dispatched SHA's check runs, platforms runs on v* tags, the version-packages pull request wakes its own CI, SonarCloud waits retry through infrastructure failures), the policy guard reads Windows paths and PowerShell verbs and stops reading commit-message prose as shell, the secrets gate scans the allowlist editor without exemptions and doctor compares the live allowlist against a versioned baseline, skill mirrors fall back to junction and byte-verified copies on Windows, the identity ledger hashes line-ending-normalized text, doctor keeps the newest audits and survives directories, the injection guard never opens a network share, local-rules patterns with catastrophic backtracking shapes die at load, and a long tail of portability, documentation and simplicity fixes (adapters split by job, one path predicate, the learnings log archived).

## 3.0.6

### Patch Changes

- [#768](https://github.com/arcasilesgroup/ai-engineering/pull/768) [`b5a96fa`](https://github.com/arcasilesgroup/ai-engineering/commit/b5a96fa4872f7e7b85388b5a70660a814a9f59cd) Thanks [@soydachi](https://github.com/soydachi)! - opencode: the carrier follows the host's plugin API and stays out of its plugin scan. OpenCode imports every file in `~/.config/opencode/plugins` as a plugin ENTRY, so the chain bundle 3.0.x wrote beside the entry was refused as an invalid plugin and took the provider config hook down with it (`Plugin export is not a function`, then `undefined is not an object (evaluating 'R.config')`). The bundle now lives in `~/.config/opencode/ai-eng/`, imported from there. The entry is written for the installed major: 2.x gets the default `{ id, setup }` definition and gates tool calls by wrapping `tool.execute` (deny = throw, rewrite = args mutation); 1.x gets the `"tool.execute.before"`/`"tool.execute.after"` hooks. `update` retires a scanned bundle a recorded install left behind, and OpenCode's lowercase tool names (`shell`, `read`, `write`, …) now reach the guards under their canonical names instead of being skipped.

## 3.0.5

### Patch Changes

- [#766](https://github.com/arcasilesgroup/ai-engineering/pull/766) [`f447189`](https://github.com/arcasilesgroup/ai-engineering/commit/f4471894d592ef63601bc229036fd592904b6bfd) Thanks [@soydachi](https://github.com/soydachi)! - Every ai-eng question now shows only the titles of its options, without a description beside them:

  - **Surface picker (`init` and `config`):** only the surface names (Claude Code, Cursor, GitHub Copilot (CLI + VS Code)…). The capability notes, which ran to six lines for Copilot, are gone. `ai-eng doctor` still shows them, and `init` still warns after the pick when a surface cannot block tool calls.
  - **Re-running `init` on a governed repo:** the choices read "Update ai-eng's files", "Change agent surfaces" and "Exit".
  - **`uninstall`:** the choices read "This project", "Everything" and "Cancel". The block above the question still explains what each scope removes.

## 3.0.4

### Patch Changes

- [#763](https://github.com/arcasilesgroup/ai-engineering/pull/763) [`461bdd9`](https://github.com/arcasilesgroup/ai-engineering/commit/461bdd9dd3a42144c92838de7a1710b6d0fd7fc2) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng update` now moves the lock to the installed version even when every file is already current. Before, after upgrading the binary, `ai-eng doctor` kept saying "files installed by 3.0.2 → ai-eng update", and `ai-eng update` kept answering "nothing to sync" without moving the version. The warning never went away.

## 3.0.3

### Patch Changes

- [#761](https://github.com/arcasilesgroup/ai-engineering/pull/761) [`c5c7825`](https://github.com/arcasilesgroup/ai-engineering/commit/c5c7825eba0a4556c028b8aa85d06dd930fd3695) Thanks [@soydachi](https://github.com/soydachi)! - The guards stop blocking everyday agent commands for reasons that were not true.

  - The word `ai-engineering` (the repo slug, a checkout folder, the npm package) no longer counts as the `ai-eng` binary. It still counts when it is the command itself, or when a runner such as `npx`, `bunx` or `bun` starts it.
  - `2>&1` is no longer read as a write to a file.
  - `git -C <repo>` is a working folder, like `cd`.
  - The text of `gh pr`, `gh issue` and `gh release` (titles, bodies, comments) is prose, not code.
  - The command-scope policy no longer reads `/usr/bin/git` or a `NAME=value` prefix as a system write.

  What the guards protected before is still protected, and some gaps are closed too:

  - `npx ai-engineering@<version> uninstall` is blocked.
  - So is the package fed to a runner through `xargs`.
  - So is a command stored in `gh config set editor|pager|browser` or in `GH_BROWSER`, `GH_EDITOR` or `GH_PAGER`.
  - So is a write hidden after a `$(…)`, a shell keyword or a redirect glued to `2>&1`.

  A heredoc's lines are still judged as commands, whoever reads them. To pass a commit message or a PR body that names system paths, write it to a file first (`git commit -F <file>`, `gh pr create --body-file <file>`).

- [#758](https://github.com/arcasilesgroup/ai-engineering/pull/758) [`43db82c`](https://github.com/arcasilesgroup/ai-engineering/commit/43db82c1d564304f610e41c4f5cbc0229affad71) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng update`'s plan now reads the way it acts:

  - A shared settings file, such as `.cursor/hooks.json`, says "ai-eng's entries refreshed, your keys kept". It no longer says "overwritten", because it is merged by marker and your keys stay.
  - Each `↳` list of paths now sits under its own heading ("already current", "yours"). Before, it sat under the row above, so the current files seemed to be the ones updated.

## 3.0.2

### Patch Changes

- [#755](https://github.com/arcasilesgroup/ai-engineering/pull/755) [`49a3236`](https://github.com/arcasilesgroup/ai-engineering/commit/49a3236de69caa8069e464c88db8d4bc455f0087) Thanks [@soydachi](https://github.com/soydachi)! - What ai-eng wrote is ai-eng's, and `init`, `update`, `config` and `uninstall` now treat it that way every time — no more half-updated installs.

  - A skill folder ai-eng ships is ai-eng's whole. An edited page in it is rewritten to the installed version, and any file it does not ship is removed (names starting with a dot, such as `.DS_Store`, are left alone) — including the pages older releases left behind that 3.0.1 reported as "cannot prove it wrote" and never deleted. Keep your own skills in a folder with a name of your own: those are never touched.
  - A skill, agent or script ai-eng stops shipping is removed on the next `init` or `update`, with its mirror links in `~/.claude/skills`, `~/.agents/skills` and `~/.config/opencode/skill` and its OpenCode slash command.
  - The slash command of an ai-eng skill, an ai-eng agent copied into `~/.claude/agents`, and a machine carrier module (OpenCode, OMP, Pi) always hold ai-eng's bytes, even after an edit. A link of yours at those names is still never written through.
  - In the repo, `update` no longer asks "What wins?": a file ai-eng wrote (CI workflow, git hook shims, carriers) is rewritten even when edited — an edit you committed stays in git; an uncommitted one (a hook shim is never committed) is overwritten, so copy it first — and `uninstall` removes it. One that ai-eng stops shipping is removed on the next `update`. A git hook shim is the one exception on the way out: `uninstall` removes it only while it still carries the ai-eng shim marker. A file ai-eng never wrote stays yours, and `init` no longer records as ai-eng's a file already there whose bytes differ from ai-eng's.
  - Seeded config is the exception: `.ai-engineering/config.toml`, `overrides.toml` and `arch.rules.json` follow ai-eng while untouched and become yours on your first edit.
  - `doctor` drops the "canon unproven" row: every extra in a shipped skill folder is counted as stale, and `ai-eng update` sweeps it.

## 3.0.1

### Patch Changes

- [#752](https://github.com/arcasilesgroup/ai-engineering/pull/752) [`4ba4aa5`](https://github.com/arcasilesgroup/ai-engineering/commit/4ba4aa50ebfa3ebeb034a15f7f143bbecec53e8c) Thanks [@soydachi](https://github.com/soydachi)! - First install works on Windows, and for anyone who already had a settings file.

  - `ai-eng init` now merges its hooks into an existing `~/.claude/settings.json`, `~/.codex/hooks.json` or `~/.copilot/hooks/ai-eng.json`. 3.0.0 refused to touch any existing settings file, so every person who already used the host got no hooks at all, and `uninstall` could not take them back out.
  - A denial on Claude Code no longer ends the whole turn. The deny carried `continue: false`, which Claude Code reads even on exit 2 and which stops the agent entirely; it now exits 2 with the reason on stderr, so the agent reads why and goes on. On `Stop` this also makes the checkpoint gate keep the turn going instead of ending it.
  - On Windows, hook lines call `ai-eng.cmd` (npm) or `ai-eng.exe` (bun) instead of a bare `ai-eng`, which PowerShell resolves to `ai-eng.ps1` and the default Restricted execution policy refuses to run. Claude's lines also carry the exit status through PowerShell, which otherwise turned a denial into an allow.
  - On Windows, `init` and `update` remove npm's `ai-eng.ps1` for this package, so a bare `ai-eng` works in PowerShell too: for Cursor, whose shared repo hook has no per-OS line, and for a person typing `ai-eng init`.
  - The Copilot hook file gains a `powershell` line beside the POSIX one: the old guard was POSIX-only, and Copilot fails closed, so every tool call was denied on Windows. The same guarded file now serves the repo and the machine scope.
  - VS Code Copilot is covered by the Copilot surface (it reads the same hook files): pick "GitHub Copilot (CLI + VS Code)", or pass `--surface vscode`.
  - New `first-install` CI job: installs the package, inits each surface and runs every written hook line in PowerShell 5.1 (also under the Restricted policy), pwsh, cmd and Git Bash on Windows, Linux and macOS.

## 3.0.0

### Major Changes

- [#749](https://github.com/arcasilesgroup/ai-engineering/pull/749) [`9932b24`](https://github.com/arcasilesgroup/ai-engineering/commit/9932b2494b62c6ccb6be47a7686cedf17cbc23c0) Thanks [@soydachi](https://github.com/soydachi)! - Prepare the 3.0 release with the breaking CLI and checkpoint workflow changes.

### Minor Changes

- [#749](https://github.com/arcasilesgroup/ai-engineering/pull/749) [`9932b24`](https://github.com/arcasilesgroup/ai-engineering/commit/9932b2494b62c6ccb6be47a7686cedf17cbc23c0) Thanks [@soydachi](https://github.com/soydachi)! - Add the human-reviewed `ai-eng worktree merge <slug>` command for managed feature worktrees.

  Add the local workspace hub with governed project discovery, evidence-backed worktree filters and history, and persisted search-root settings with native folder selection.

- [#749](https://github.com/arcasilesgroup/ai-engineering/pull/749) [`9932b24`](https://github.com/arcasilesgroup/ai-engineering/commit/9932b2494b62c6ccb6be47a7686cedf17cbc23c0) Thanks [@soydachi](https://github.com/soydachi)! - Add local worktree lifecycle tracking and remove the checkpoint-plan approval stop.

- [#749](https://github.com/arcasilesgroup/ai-engineering/pull/749) [`9932b24`](https://github.com/arcasilesgroup/ai-engineering/commit/9932b2494b62c6ccb6be47a7686cedf17cbc23c0) Thanks [@soydachi](https://github.com/soydachi)! - Production readiness: the installed command starts with Bun (no Node needed) and a smoke test installs the real packed tarball; the full test suite runs on Linux, macOS and Windows; a release verifies the exact dispatched commit, packs once, publishes that same tarball and ships a runtime-only CycloneDX SBOM; publication requires an annotated tag signed by an allowlisted key and verified redistribution rights. Windows fixes close fail-open paths in the hook chain and self-protect, and the guards now deny shell text they cannot read.
- Floating core keeps the guard floor and orchestration ceremony in core, using the
  user's existing Git, host, and forge for the rest of the workflow.
- The command-scope policy now defaults to `4667` for every install and new projec
  (was `0467`): system read and external write are allowed; system write and execute
  stay denied. Set `guards.policy_mode` in `.ai-engineering/config.toml` to narrow it.
- `ai-eng init` installs every skill and its resources by default, with no pack promp
  or selection; a fresh init writes no `[canon].packs`, and a legacy value is ignored
  with its config bytes preserved.
- `ai-eng init` and `update` create the machine-level Claude, Codex and Copilot carriers when
  they are missing.
- Cleanup and uninstall delete only files ai-eng can prove it wrote, by exact bytes or a
  recorded hash; edited, user-added, linked and unproven files are kept and named. A
  settings file that cannot be changed safely is refused with a warning and left as it was.
- `ai-eng config` changes only `surfaces.enabled` and keeps every other byte, comments and
  line endings included; a layout it cannot edit safely is refused with the file unchanged.
- The checkpoint viewer opens the new current checkpoint during live updates and keeps its
  findings visible, linked from the status banner.
- The pre-push hook denies a direct push to the detected base, and denies when no base can
  be detected.
- Worktree merge and review commits use your own Git identity, and
  `ai-eng worktree rm --force` no longer needs a detected base.
- Automatic receipt retention refuses a linked or escaping `.ai-engineering/receipts`
  folder, deletes only receipt files it wrote, keeps at least one day of history, and never
  changes the host's working directory. Receipt retention opens each receipt only once.
- The checkpoint guard judges where a write lands, so case, link, `cd` and `json.tool -`
  aliases no longer reach the checkpoint file.
- Windows fixes: hooks no longer fail open, because the chain reads stdin before it exits;
  self-protect matches governed paths written with either slash; network-share paths are
  never opened; `AI_ENG_HOME` must stay inside its home; and protected home folders stay
  protected when reached through `..`.
- The shell guards read redirects and quoting, ANSI-C quoting (`$'...'`) and heredoc
  delimiters the way the shell does, and find `git` behind shell keywords and prefix
  commands. Shell text a guard cannot read is denied, and a malformed hook payload is
  denied instead of crashing the chain.
- `ai-eng wrap` keeps a run's evidence when the command's output overflows.
- The README now states the security boundary: what the guards stop and where they end.
- Worktree lifecycle awareness now reads pre-worktree approval from the exact fresh
  brainstorm artifact only when no local feature branch exists, without writing a
  second state store. Existing worktree checkpoints remain authoritative;
  `request-changes` uses the full pending checkpoint-only commit SHA as a
  compare-and-swap token before clearing review pins.
- Worktree creation starts from the invoking checkout's current `HEAD` and accepts
  a branch name only; it does not accept file hints or create a hint manifest. The
  detected base is recorded for integration, not used as the starting commit.
- Worktree cleanup now removes terminal control characters from ignored filenames in
  its output, and a `constructor` slug no longer blocks later worktree creation.
- Azure triage now validates source-linked claims and explains Recommendation and
  Why now alongside dates, discussion, parent/sprint context and evidence coverage.
  Current commitments and blockers can change recommendation order withou
  changing native Priority/Severity; critical risk stays first. Partial chronology
  cannot establish current work. Existing inventory-only and GitHub behavior stays
  intact, and invalid evidence preserves the previous report.
- Add a memory-only synthetic preview for complete, limited and empty Azure
  reports; no live tenant or private report is used.

### 3.0 migration guide

The 3.0 major release removes the `workspace`, `briefing`, `upgrade` and `spec`
CLI verbs and the `worktree rebase` subcommand. Use `ai-eng worktree new`,
`list`, `merge` and `rm` for worktree operations; use the `ai-orchestrator`
skill and `.ai-engineering/workflow/checkpoints/<slug>.json` for feature
checkpoints; use native `git rebase <detected base>` when a feature needs
synchronization. Upgrade the installed package with
`bun add -g ai-engineering@latest`, then run `ai-eng update` to reconcile packaged assets.

Checkpoint lifecycle data now uses `reviewed_base` instead of `reviewed_main`.
The reader accepts the legacy field and normalizes it; new plans and writes use
`reviewed_base`. Every shipped skill now comes from `skills/` and is installed by
`ai-eng init` and `ai-eng update`. Existing `[canon].packs` values are legacy settings:
update preserves their config bytes and ignores their values.

`init` and `update` leave their file changes for review; they do not commit.
Only the explicitly approved worktree merge flow creates its reviewed merge
commit, and the feature checkout remains available afterward. Verify the
migrated installation with `ai-eng doctor`.

## Unreleased

<!-- Nothing pending. List a change here only when it has not shipped in a tagged release. -->

## 2.6.0

### Minor Changes

- [#743](https://github.com/arcasilesgroup/ai-engineering/pull/743) [`3e3bd00`](https://github.com/arcasilesgroup/ai-engineering/commit/3e3bd0099483c31cfd4450fc2fbd60355bcc7cb1) Thanks [@soydachi](https://github.com/soydachi)! - New `ai-github-triage` skill: reads every open issue and pull request of a repository into one ranked page at `.ai-engineering/triage.html` — what to start on first, what is already answered, what to close, each claim pinned to a permalink at a commit SHA — read-only on GitHub.

- [#743](https://github.com/arcasilesgroup/ai-engineering/pull/743) [`3e3bd00`](https://github.com/arcasilesgroup/ai-engineering/commit/3e3bd0099483c31cfd4450fc2fbd60355bcc7cb1) Thanks [@soydachi](https://github.com/soydachi)! - One worktree per feature: a session that writes code works in `<repo>.worktrees/<slug>`, merges into the local `main` when it closes, and never pushes, while the new `ai-eng worktree new|rm|list` verb manages those copies and the human decides the pull request against `origin/main`.

### Patch Changes

- [#742](https://github.com/arcasilesgroup/ai-engineering/pull/742) [`3986acb`](https://github.com/arcasilesgroup/ai-engineering/commit/3986acbb3ff5c84d2de5fc796879fcb10bd7a45c) Thanks [@soydachi](https://github.com/soydachi)! - Fix artifact HTML alignment drift at the source: the artifact design system now
  carries one CSS block instead of two drifted copies, the skills say to copy the
  whole block verbatim (copying only the tokens left each writer inventing layout),
  and a new layout gate (tests/artifact-layout.spec.ts) rejects centered or 68ch-capped
  body text, missing `.container` wrappers, and unaligned notes — the defect tha
  shipped research 007-014 and the audit page. The gate also caught two template
  defects: `--radius-lg` was used 12× but never declared (border-radius computed
  to 0px — square corners — in every verbatim copier) and the shipped carriers
  were missing 18 canonical rules (`.sr`, `.pipe`, `.tiers`, `nav::after`).
  Both templates now carry the canonical block whole. Research gains the same
  guarantee it never had: `templates/research.html.tpl` (carrier nº3, gated by
  the layout and scroll-spy tests) and ai-research now starts from it instead of
  hand-writing a `<style>` block per report.

- [#744](https://github.com/arcasilesgroup/ai-engineering/pull/744) [`cb0e947`](https://github.com/arcasilesgroup/ai-engineering/commit/cb0e947ed78233b2b5ae622c1060d637109e72a8) Thanks [@soydachi](https://github.com/soydachi)! - Briefing: an ungoverned root reads no foreign receipt store. `summarizeReceipts`
  now takes a tri-state `dir` — `undefined` resolves the caller's repository,
  `null` means this root has no store at all, a string means that store — so a
  temp-root briefing stops resolving the process's nearest governed repo and
  scanning the host checkout's receipts (5 s per call → 0 ms).

- [#744](https://github.com/arcasilesgroup/ai-engineering/pull/744) [`cb0e947`](https://github.com/arcasilesgroup/ai-engineering/commit/cb0e947ed78233b2b5ae622c1060d637109e72a8) Thanks [@soydachi](https://github.com/soydachi)! - `ai-git-cleanup`: the pass learns what a squash merge looks like, so a branch a
  squash-merged pull request left behind is no longer stranded as "unmerged"
  forever. A branch (not the current one, not checked out anywhere) whose tree is
  byte-identical to a fetched `origin/main` has provably landed: tag
  `archive/<branch>` as the receipt that its history stays reachable, then delete
  it. It is the pass's only force-delete, earned by the whole-tree comparison; a
  branch whose tree differs is parked and reported, never merged or re-opened on
  the pass's initiative, and without a fetched `origin/main` the step refuses.

- [#740](https://github.com/arcasilesgroup/ai-engineering/pull/740) [`2fda7ea`](https://github.com/arcasilesgroup/ai-engineering/commit/2fda7ea5c991615b8cb08a1d2567ad7c219b00ba) Thanks [@soydachi](https://github.com/soydachi)! - npm: drop the eight `ai-engineering-<target>` platform packages. They never
  existed on the registry — OIDC trusted publishing cannot create a package
  (npm: "Package must exist"), so every release died at their publish with
  ENEEDAUTH while `ai-engineering` itself published fine. The launcher now runs
  `src/` under the bun that `engines` already requires (the v0.13.0
  `requires-python` contract, in npm terms), and the GitHub release keeps
  shipping the eight compiled binaries for the client's CI.

## 2.5.0

### Minor Changes

- [#734](https://github.com/arcasilesgroup/ai-engineering/pull/734) [`5da899e`](https://github.com/arcasilesgroup/ai-engineering/commit/5da899e45e4b4d26adbc77aebf73ddd39616bd21) Thanks [@soydachi](https://github.com/soydachi)! - skills: ai-git-cleanup v3 — action-first cleanup: phase 0 automatically makes the checkout safe to move (auto-stash a dirty tree, switch to the default branch, ff-only pull pinned to that branch as destination with HEAD already there, WARN-and-continue), phase 1 classifies every local branch deterministically in code with protection filtered before triage and named evidence on every batch entry, phase 2 asks exactly once per delete batch (delete all, pick, or stop — never zero confirmations), and phase 3 executes the batch then prints the per-branch report (previous branch, stash state, and action/reason/upstream/ahead/behind rows) — local git only: no push, no remote deletion, no reflog GC, no CI.

All notable changes, written for someone reading what changed, not how. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Historical notes (unreleased at the time)

These entries preserve earlier release history. Current 3.0 behavior is described
in the migration guide above.

### Added

- Earlier worktree lifecycle flow used a managed rebase to sync a clean feature with local `main`, then removed the reviewed feature checkout after merge. 3.0 removes that managed rebase step: synchronization uses native `git rebase <detected base>`, and `worktree merge` checks the reviewed feature and `reviewed_base` against the detected base while retaining the feature checkout.
- `ai-git-cleanup` skill: list finished local branches and worktrees with the evidence behind each recommendation, then remove only what a person approves at two confirmation gates — local git only.
- `ai-git-cleanup` v2: the two gates become one — a single view shows the full analysis table with its per-row command plan, the `fetchStatus` of the initial best-effort fetch, and the `postSync` post-cleanup sync (`git worktree prune` only when a worktree removal is queued, `git pull --ff-only` on the default branch only when it is behind its upstream, the ahead count reported — never pushed), and that one approval covers deletions and sync alike — local git only, still never zero confirmations.
- `ai-git-cleanup` v3: the flow turns action-first — phase 0 migrates to the default branch automatically and reversibly (auto-stash a dirty tree, `git switch` to the default, `git pull --ff-only` pinned to the default branch as destination with HEAD already there, WARN-and-continue), phase 1 classifies branches deterministically in code with protection filtered before every category, phase 2 asks exactly once per delete batch (delete all, pick, or stop — never zero confirmations), and phase 3 executes the batch then prints the per-branch report: default branch, previous (pre-migration) branch, stash state, and an action/reason/upstream/ahead/behind row for every branch — local git only; the analysis-first two-gate flow and `references/merge-evidence.md` are…
- Earlier Git worktree guidance required feature branches to start from local `main`, required clean design slots, and described merge-time checkout removal. The 3.0 contract starts `worktree new` from the invoking checkout's `HEAD`, reports dirty design files while leaving them in the source checkout, and merges to the detected base without deleting the feature checkout. The `ai-git-cleanup` and `ai-pr` notes that follow preserve the earlier flow's other behavior: `ai-git-cleanup` was rewritten into one automatic pass that removes dead worktrees and branches already merged into local `main`, keeps anything unmerged, unprovable, detached or dirty, force-deletes nothing and asks no question or name; `ai-pr` replaced `ai-pr-loop-fix`, cutting the pull-request branch from local `main` without a worktree, pushing, opening the pull request against `main`, watching CI and review comments, fixing only obvious failures in bounded iterations and merging with a merge commit (auto-merge on by default and switched off on request — "open the pull request" stops before the merge). `ai-audit-code` gained a `## Findings` block (every finding cites its `file:line` or a path, verify before deleting, a test that only asserted a symbol is not a consumer) and `ai-security` stated that CRITICAL through LOW take no severity without an attack path, with the validator never the author of the proof-of-concept it judges.
- `ai-triage` replaces `ai-github-triage` as the single public backlog skill for GitHub and Azure DevOps Services. It preserves complete, read-only GitHub issue and pull-request triage and adds one explicitly scoped Azure DevOps backlog per report; ambiguous scope stops before reads, and Azure access uses the already-authenticated `az` CLI with its Azure DevOps extension without writing credentials.

### Changed

### Fixed

- Checkpoint viewer: a missing or broken plan now shows the empty drop with an offline badge and an “Open a feature plan” h1; the journey row fits at 320px without sideways scroll; Technical details clears a 44px tap target; template and planted viewer stay byte-identical.

### Removed

- `ai-eng spec run` and the `ai-proof` skill. Checkpoints run the feature. `spec open`, `spec approve` and `spec close` stay.

## [2.4.0]

### Changed

- [`d5fe006`](https://github.com/arcasilesgroup/ai-engineering/commit/d5fe006a2ee2f883b7a6446039be6a7108308659) Thanks [@soydachi](https://github.com/soydachi)! - Block direct pushes to main via pre-push hook, security fixes (ReDoS, Snyk taint chain), and cognitive complexity refactors across doctor/init/uninstall/commands

## [2.3.0]

### Changed

- [`83b942f`](https://github.com/arcasilesgroup/ai-engineering/commit/83b942fbe86d6f39852df4a9c75924115946ba60) Thanks [@soydachi](https://github.com/soydachi)! - Governance by observability, not by more stoppers (research/001 R1+R2). `doctor`'s receipts line is no longer four numbers: it names the top denier guard/tool, the ledger's repeat count, and WARNs when the last 7 days of denies pass 3x the prior week. The gc that already collects receipts now merges a 90-day daily series into `summary.json` instead of overwriting it, and prunes the new `receipts/denies.json` ledger (age + newest-500) instead of deleting it. The ledger is the cross-session memory OWASP ASI01/ASI06 need: when a guard denies a call this exact machine already denied, the human message says `· this exact call has been denied N times before`. Signal only — no verdict, no new config, no dependency; deny receipts finally carry their real tool instead of `unknown`.

- [`57efe8e`](https://github.com/arcasilesgroup/ai-engineering/commit/57efe8ea66aedd7ed46296d371a6faa9669c02a5) Thanks [@soydachi](https://github.com/soydachi)! - Session handoff improvements (research 006 R1/R2/R3). `ai-eng briefing` generates a session handoff briefing with spec gates, plan step, recent denies, and receipt summary — closing the "rebuild state from scratch" gap (20/90 sessions needed manual "continua"). Receipts now carry `session_id` and `summarizeBySession()` groups them for per-session queries. Research cache (`research-cache/`) persists findings between sessions with doctor reporting and gc auto-prune for entries >30d.

### Fixed

- [`83b942f`](https://github.com/arcasilesgroup/ai-engineering/commit/83b942fbe86d6f39852df4a9c75924115946ba60) Thanks [@soydachi](https://github.com/soydachi)! - Docs, comments and specs now describe the product as it is, not as it was. The canon carried ghosts of the v1 Python era and the deleted ai-rtk skill: `ai-verify`'s eval harness claimed "Python 3.8+" while running on Bun, `ai-explore`'s example diagram cited a `chain.py` that does not exist, `ai-write` cited "spec 039/033" from the dead v1 spec-number registry, `ai-visual-recap` routed readers to the out-of-canon visual-plan skill, and `blueprint.html`/`recap.html` still listed ai-rtk in the canon trees, lineage and lifecycle tables and pinned version 0.13.0. Root docs drifted too: `AGENTS.md` pinned 2.2.0 and the retired `tsc --noEmit`, `THIRD-PARTY-NOTICES.md` listed dependencies package.json does not carry, `brand/README.md` documented a nonexistent `brand.ts legacy` subcommand, and `NOTICE.md` omitted the shipping ai-stress-test. Source comments narrating past bugs ("used to…", "no longer…") were rewritten to state the present rule; blueprint stamps now read 2.2.3, and ai-stress-test is listed where the canon is enumerated. No behavior changed — every diff is prose, verified against the tree.

## [2.2.3]

### Fixed

- [#727](https://github.com/arcasilesgroup/ai-engineering/pull/727) [`7504041`](https://github.com/arcasilesgroup/ai-engineering/commit/75040413fc3e0877fba4948d8a4ce77ac07779e5) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng` crashed on startup under Bun 1.3.x: the banner frame painted the brand hex `#00ED64` through `styleText` (node:util), whose runtime validation accepts only named formats — strict runtimes threw `ERR_INVALID_ARG_VALUE` on the first render, and lenient ones (Bun 1.4, Node ≥ 24.1) silently dropped the colour, so the banner shipped unpainted there. The banner now emits the truecolor SGR sequence for the declared hex itself, degrading to plain text under `NO_COLOR` or a non-TTY stdout — the same rule the rest of the frame follows. `BANNER_META` keeps its named format through `styleText`.

## [2.2.2]

### Fixed

- [`c46c261`](https://github.com/arcasilesgroup/ai-engineering/commit/c46c26132bb2336a41e65ec1c82c5d97d134ecb3) Thanks [@soydachi](https://github.com/soydachi)! - npm install -g ai-engineering@2.2.1 was broken: `src/assets.ts` imports seven fixture scripts with `with { type: "file" }` from `scripts/.embed/`, but the npm `files` whitelist did not include it, so the tarball shipped without them and `ai-eng` aborted on first run ("Cannot find module '../scripts/.embed/..."). The whitelist now ships `scripts/.embed`; verified by installing the packed tarball and running `ai-eng --version` + `doctor`.

## [2.2.1]

### Fixed

- [#724](https://github.com/arcasilesgroup/ai-engineering/pull/724) [`a045fa9`](https://github.com/arcasilesgroup/ai-engineering/commit/a045fa9cf172b3edc05d54ca70ad60cd7ea05f16) Thanks [@soydachi](https://github.com/soydachi)! - `ai-security` findings now say where they stand, not only that they were real. A confirmed finding carried `verdict: "confirmed"` and nothing else, so one fixed in the same session kept reading as a live vulnerability: the next audit re-derived it, `REPORT.md` was the only artifact that said "fixed", and the milestone CHECK "zero open HIGH findings" had nothing in the machine-readable half to evaluate.

  Every confirmed finding now carries a `disposition` — `{"status": "open"}` while the vulnerability is in the tree, or `{"status": "fixed", "landed_in": "<sha>"}` once the fix has landed. The schema refuses `fixed` without the commit that carries it, so no report can claim a fix nobody can resolve. Phase 5 requires the field, and the prior-run ledger reads it: a `fixed` finding is closed ground, an `open` one is where the next run digs.

  A `findings.json` written before this change is refused by `validate-findings.cjs` until it is stamped, which is the point — the two runs this repository keeps were stamped with the commits that carry their fixes.

- [#724](https://github.com/arcasilesgroup/ai-engineering/pull/724) [`a045fa9`](https://github.com/arcasilesgroup/ai-engineering/commit/a045fa9cf172b3edc05d54ca70ad60cd7ea05f16) Thanks [@soydachi](https://github.com/soydachi)! - The session can write its own artifacts again: `self-protect` was denying the session everything under `.ai-engineering/`.

  That protection was a plain directory literal, so it covered every child of the directory — the four milestone slots (`spec.html`, `plan.html`, `brainstorm.md`, `recap.html`), the receipts, the cache, and the artifacts the canon's own nodes promise in their `Writes:`: `ai-research` writes `research/NNN-{name}.html`, `ai-security` writes `security/run-N/findings.json` and `REPORT.md`, `ai-design` writes `design/direction.html`. Nothing else writes those files, so the guard denied the only writer there is — a `brainstorm.md` came back as "this file governs you", and a research or security node could not leave the artifact its own contract requires. It also shadowed the pin check: an approved contract is frozen by the sha256 in the lock, and that check was never reached while the directory literal answered first.

  The fence is now the machinery and only the machinery: the four files the chain itself reads (`config.toml`, `overrides.toml`, `ai-eng.lock`, `arch.rules.json`), the git floor, the machine-side canon and carriers, and `spec.html` once its sha256 is in the lock. Everything else under the directory is the session's own material. The directory itself is matched as a terminal segment, never a prefix — `rm -rf .ai-engineering` names the machinery in one word and stays denied, while `.ai-engineering/research/002.html` is not the directory and is a write like any other.

  The four slot names still live in one place, `src/shared-slots.ts`, because `spec` sweeps them at `spec close`; the guard no longer needs the list, since it no longer carves an exemption out of a directory literal.

- [#724](https://github.com/arcasilesgroup/ai-engineering/pull/724) [`a045fa9`](https://github.com/arcasilesgroup/ai-engineering/commit/a045fa9cf172b3edc05d54ca70ad60cd7ea05f16) Thanks [@soydachi](https://github.com/soydachi)! - `ai-eng update` reports both halves it owns, and a no-op is no longer printed as a write. The machine half was visible only when something was wrong: a healthy canon, an unchanged git floor and a carrier already at the binary's bytes printed nothing, so a run that verified everything looked exactly like a run that never looked — and the module carriers were rewritten and counted every time, which is how "all 7 assets current — nothing to sync" arrived with a line claiming the machine side was the work.

  The repo and the machine now each report as one block, every part named with its outcome: `Repo assets` lists the files it holds when there is nothing to write, `Machine side` names the canon, each declared surface's carrier, the git floor and the machine ledger, and the closing line says whether anything was written at all. Identical bytes are skipped rather than rewritten, so `written` means a change.

  What an existing install will notice: the second `ai-eng update` in a row now ends in "Nothing written — the repo and the machine already match ai-eng <version>" instead of the counts of a run that looked like it had done something.

## [2.2.0]

### Changed

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - A gate whose check prints nothing is no longer ticked: `test -f X` and `ls X >/dev/null` exit 0 while saying nothing, so the box rested on an exit code and the ledger carried the silence as evidence. The executor now leaves such a gate UNMET and writes the remedy into its `EVIDENCE` line, and `templates/spec.html.tpl` + the ai-proof canon teach the alternative in place of the existence probe they used to show.

  What an existing install will notice: a milestone that already had gates of this shape reports them UNMET on the next `ai-eng spec run`. The fix is one line per gate — make the check print what it found (`test -f X && echo "X $(wc -c < X) bytes"`), or assert its output with `EXPECT: <text|/regex/>`. Nothing is unticked by the tool: the box stays as its author set it and the evidence is what stops counting, which is the same rule the executor already applied to a check that fails.

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - The carrier moves to where each host reads it, and the repo declares itself: `.ai-engineering/config.toml` existing, parsing and naming its surfaces is the single gate every verb asks. A governed repo keeps two carriers — Cursor's and Copilot's, whose cloud readers only see the checkout — while Claude Code, Oh My Pi, OpenCode, Codex and Pi are written once per machine, at the path that host actually loads (the OMP carrier lived in `.agents/hooks/`, which no OMP code path reads, and doctor called it green).

  Files the user also owns are merged by marker and never written whole; a settings file this installer would have to reformat is refused and named instead of rewritten. `init.templateDir` makes every new clone be born with the git floor, the shim asks the same gate, a foreign `templateDir` keeps its own hooks, and `uninstall` restores what was there. `doctor` separates the machine carrier, the repo declaration and the version state, and names a downgrade and Codex's `/hooks` re-approval instead of assuming green.

  What an existing install will notice: `ai-eng update` moves the carriers out of the repo, sweeps the ones that used to live there, writes the machine side, and records which version wrote what in `~/.ai-engineering/machine.json`.

  `AI_ENG_HOME` also redirects the one setting the floor writes outside a home: with it set, the global `init.templateDir` lives inside the override instead of the developer's git config, unless the caller already chose a `GIT_CONFIG_GLOBAL` of its own.

### Fixed

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - ai-goal finds the milestone on its own: Step 0 reads the spec slot from `ai-eng doctor`, then spec.html's context chain, plan.html, the handshake doc at `.ai-engineering/brainstorm.md` and the `[budget]` section, so a fresh session is launched as `/ai-goal` with no briefing prompt. ai-plan says where its working file lives: the slot, never a `.wayfinder/` map beside it.

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - init offers the global canon instead of installing it in silence: inside a repo on a machine that has no canon, the machine side is asked for before anything outside the repo is written, and a no leaves it untouched. §14.5b path 2.

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - The CI workflow `init` installs no longer reddens a project between milestones. Its spec-run step called `ai-eng spec run` unconditionally, and the binary is right to exit 2 when there is no `spec.html` — so a project with no live contract, which is the normal state after a contract closes, had a failing gate for a state that is not a failure. The step distinguishes the two now: no `spec.html` and no pin in the lock is "nothing to enforce between milestones" (exit 0), while a lock that still pins an approved contract whose `spec.html` has vanished fails and names the reason, because that is a contract someone deleted. A live contract still runs, and a check that cannot run is still a FAIL — the guard is about the state, never about a check.

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - The surface picker stops promising what the measurements contradict: its group headers stated a capability that neither row under them had ("experimental — rewrite may be partial" for a Cursor with no output rewrite and a Codex that replaces the whole input), and the row that matters carries its own measured degradation, with the source. The registry gains the state it was missing — `deny: "host-only"` — for a host like Zed, which denies through its own `agent.tool_permissions` and its `always_deny` regexes while offering no hook for the chain to run in; the picker used to print "can't block tool calls" about a host that can, and now says which of the two facts it means. `doctor` prints that caveat from the one place it is written instead of guessing it from a substring.

- [#720](https://github.com/arcasilesgroup/ai-engineering/pull/720) [`793714f`](https://github.com/arcasilesgroup/ai-engineering/commit/793714fba0956ea0bdba29dba746e721b3c6c88a) Thanks [@soydachi](https://github.com/soydachi)! - `update` now reaches the machine half even when the repo is already current. A repo whose assets all match the binary returned from the sync plan before the declared surfaces' carriers and the git template dir were touched — so a machine that had lost its carrier, which is exactly the state `doctor` answers with "→ ai-eng update", could not be repaired by the verb it named: the remedy ran, printed "all N assets current — nothing to sync", and changed nothing. The machine-side work moved into its own step, and both paths run it.

  What an existing install will notice: on a machine that lost a carrier (a wiped home, or `uninstall` at machine scope), `ai-eng update` now rewrites it and says which file it wrote, instead of reporting that nothing needed doing.

## [2.1.0]

### Changed

- [`f2e5ee1`](https://github.com/arcasilesgroup/ai-engineering/commit/f2e5ee196ad65ede7339477d619afe64f25cd678) Thanks [@soydachi](https://github.com/soydachi)! - skills: ai-agents-md gains the audit path. A repo that already ships an AGENTS.md set is
  inspected before anything is written: a rule the code already states, a child that repeats its
  parent, a command that no longer runs, a zone an agent must work in with no route. The findings
  and the target set are proposed first, and only an answer earns the edit. The written set is
  mirrored per directory (a sibling `CLAUDE.md` to each `AGENTS.md`), ai-write now routes to its
  README, CONTRIBUTING and SECURITY references instead of shipping them unread, and the
  unreferenced `agents-md-writer` reference is gone.

### Fixed

- [`1f862ef`](https://github.com/arcasilesgroup/ai-engineering/commit/1f862ef3c43cb5d5d65e0c88bbf6ac13167cfb29) Thanks [@soydachi](https://github.com/soydachi)! - fix(chain): overrides.toml now loads — the only guard-off switch had never worked

  `readOverrides` looked up the literal TOML key `guard.off`, but `[[guard.off]]`
  parses as `{ guard: { off: [...] } }`: a dotted key nests, and the literal never
  exists. Every file returned an empty list, so §09.1's sole mechanism for turning a
  guard off was inert — a written exception with a reason and an end date changed
  nothing, and the guard kept denying.

  Doctor now also dates what it reads: an override renders as `expires in 3d`, an
  entry with no `until` is named as never-expiring, and an entry whose date has
  passed is reported with the removal it needs, so dead config stops hiding behind
  `none active`.

  `doctor` now answers the question existence cannot: for every surface that runs the
  guard in-process, the planted `ai-eng-chain.ts` is compared byte for byte agains
  the chain this binary ships. A stale or hand-patched bundle reports `is NOT the
  chain this binary ships → ai-eng update` instead of passing as present.

  `ai-eng <typo>` no longer answers with a bare `unknown verb`: the nearest verb is
  named, or the help line that follows it (§14.5b).

All notable versions land here. The only notification channel for versions: no
push, no auto-update (§07). Versioning and changelog automation: changesets
(see [.changeset/README.md](.changeset/README.md)).

## [2.0.0] - 2026-09-01

First v2 stable line (blueprint v17). Version bumps and the changelog now flow
through changesets; tag pushes still build the 8 cross-compiled binaries + SBOM.

### Changed
- Version line jumps to 2.0.0 (the 0.x experiment is over; the surface is stable).
- Single version source: `src/version.ts` reads package.json — no drift.
### Added
- `ai-eng chain` — the guard dispatcher: no-verify, self-protect, injection, loop, wrap.
  Fail-closed on any guard crash; verdict cache keyed on one physical tool call.
- `ai-eng git` — the surface-independent floor: pre-commit (diff --check, gitleaks dir
  over staged files, DECISIONS.md gate), commit-msg (convention + Receipt-Id trailer +
  override reason), pre-push (gitleaks over history).
- `ai-eng wrap test -- <cmd>` — deterministic test-output filter (failures grouped, one line).
- `ai-eng spec run|open|approve|close` — executable contract slots; a spec whose sha256
  is not pinned in ai-eng.lock refuses to run (no approval, no execution, §9.3).
- `ai-eng init` (two phases: machine canon + repo contract), `doctor` (12 checks + real
  adversarial probe + p95 latency), `config`, `update` (zero network re-plant),
  `upgrade` (delegates to bun/npm), `uninstall` (keeps the user's four contracts).
- Global canon of 19 ai-* skills (10 core + 9 on demand) integrated per §11 with
  NOTICE.md attribution and machine-global symlinks per surface.
- 4 contract files per repo: AGENTS.md, DECISIONS.md, .ai-engineering/spec.html +
  plan.html; overrides.toml is the only guard-off switch (reason + until required).
- CI in three tiers: pre-commit floor, PR fast lane, merge gate (§17); SBOM on release.
