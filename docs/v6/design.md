# Arcasiles Agent Platform v6: design and roadmap

**Status:** approved on 2026-12-14.

This is the one current version of the design. Every fact is written as it stands on the approval date.

## Summary

The Arcasiles platform lets one person run several coding agents across many projects, with every change checked, mapped to the laws and standards that reach the build, and proven. You talk to one agent; it runs the others, and behind them sit the guards, hooks, scripts and CLIs that check every change the same way before any model reads it, and the rules that make the work comply with the laws and standards that reach it: the GDPR, the EU AI Act, DORA, NIS2, ISO/IEC 27001, EN 301 549. Work is planned in order, carried to the last step and closed, and what breaks on the way is fixed or brought to you as one decision, so you are asked only what takes judgement. That discipline is firstmate's, kept and improved here: the agent works ahead while the checks run behind it, and a restart loses nothing (sections 4.4 and 7.3).

**The products** (section 1; decision DV1 confirms the names):

| Product | Slug and binary | What it does | Licence |
|---|---|---|---|
| Arcasiles Agent Orchestrator | `agent-orchestrator` | the agent you talk to; runs the other agents, watches them at zero tokens, routes decisions to you | private, proprietary by contract |
| Arcasiles AI Engineering | `ai-engineering` (binary `ai-eng`) | the deterministic engine of every governed repository: guardrails, checks, the pipeline stages that ask no model, the pull request body and the evidence pack | public, Apache-2.0 |
| Arcasiles Web Quality | `web-quality` | measures accessibility, layout and design tokens in real Chrome | public, Apache-2.0 |
| Arcasiles Engineering Rules | `engineering-rules` | the one versioned rule set; each rule has an ID, a source, a level and the command that checks it | public; text CC-BY-4.0, data Apache-2.0 |
| platform-contracts | `platform-contracts` | JSON Schemas for every event and record, with TypeScript and Rust types | public, Apache-2.0 |
| Arcasiles Artifacts | `artifacts` | local, versioned review of HTML artifacts: compare, annotate, pick | private, proprietary by contract |
| Arcasiles Compliance Profiles | `compliance-profiles` | sector profiles and the audit dossier an auditor reads | private, proprietary by contract |
| Arcasiles Brand | the brand repository, `@arcasilesgroup/brand-tokens` and the `arcasiles-brand` MCP server | the canon, and the first customer profile (1.6) | private, internal: not sold (19.2) |

**The questions of this review, answered:**

1. **The exact flow** (section 2). You choose the coding agent that hosts the orchestrator once, at `aorc setup`, which asks three questions: your name, your coding agent, and how to reach you when you are away. Each day you open a terminal and run `aorc`. Saying "hi" returns a digest: what finished, what waits for you, what runs. Then it continues the pending work. Setup never writes into a project: it queues one "Install Arcasiles AI Engineering" pull request per project for you to merge.
2. **No validation daemon** (sections 5 and 15.3). no-mistakes has one so that long review rounds survive an agent's tool timeout. Here, stages 1-4 run inside hooks, stages 5-6 run as a herdr-core child terminal of the lane that the orchestrator starts, and stage 7 is CI. Two services run all day: herdr-core and the orchestrator's watcher.
3. **An Arcasiles Tech product** (section 19). An open core that a bank can read and approve, under Apache-2.0. The orchestrator, Artifacts and Compliance Profiles are sold by contract with assisted delivery, with source access or escrow and exit terms for clients. This answers DORA Art. 28 and 30 and the Cyber Resilience Act's duties (DV11 A).
4. **One agent per task, grouped per project** (section 4). Each task gets its own agent and isolated copy. A project is one workspace, with at most three tasks running at once. A request that matches an open task is merged into it. tasks-axi holds the task list, and every change to it is an event (DV14 A). Running `aorc` again in the same home joins the running conversation. Separate work, such as a client, gets its own home: an independent orchestrator with its own queue, projects and secrets (section 4.5, DV15 A).
5. **Remote and cloud** (section 5). Everything that runs all day can run on a Linux server, with the Mac and the phone as clients. This follows the fleet cloud hosting study, which measured the Mac asleep 40% of the time. Access is over SSH. When the machine has Tailscale configured, every Artifacts link and review board opens on your phone over the tailnet, HTTPS and private, never public (section 5.6, your words of 2026-12-13); without it, links stay `http://127.0.0.1:4387/…` through an SSH port forward (DV9 A). Secrets sit behind one port with two adapters: the operating system's keyring on machines with a desktop, and an `age` file whose key the TPM seals on servers, so a server restarts after a power cut with no person present (section 5.8, decided by you).
6. **platform.arcasiles.com** (section 20). One site that tells the story and sells the service. `/docs` is public for the open core only, generated from the tools so it cannot drift.
7. **Chrome per measurement** (section 13). Keep Chrome. Web Quality runs one browser per run with a fresh context per measurement. It uses `chrome-headless-shell` for axe-core and screenshots and full Chrome for Lighthouse. Lightpanda is rejected: it has no layout engine and is AGPL.
8. **How the orchestrator opens every message** (section 3). With your name ("<Name>, …"), then the outcome, the consequence and at most one decision. A fixed reply says that nothing changed. `message-lint` checks every message before you read it (DV13 A).
9. **Two coding agents** (section 6, diagram 1). v6 promises two coding agents, Claude Code and Pi (DV43). Pi runs most of the work today. V3 builds those two. Support comes in three tiers, which `doctor` reports. The other agents stay in the table as information, and every other row is marked not tested.
10. **Arcasiles Artifacts** (section 14). It is a review surface that runs on your machine, replacing Lavish. Every publish is an immutable version with a hash. You compare versions and pick one, annotate elements and text, and talk to the agent in a side panel; each pick and note becomes an event. It is compared with Lavish and with Claude artifacts in 14.3 and 14.4.
11. **All engineering, laws kept visible** (sections 9 and 11). Coverage reaches front end, back end and APIs, data, infrastructure and documentation. One map shows every law and standard with what it asks of engineering, our rules, the evidence and its deadline. The map covers the EU AI Act, the CRA, the PLD, the GDPR, the EAA with EN 301 549, NIS2, DORA, the ISO standards, NIST, OWASP and SLSA.
12. **Setup installs what each machine needs** (section 16.3). `aorc setup` installs from `toolchain.lock`, which pins each tool by version, SHA-256 and signature, in tiers: the platform on every machine; the forge tools per remote; a language toolchain, the browser and Web Quality only when a registered project needs them; release-only tools only in CI. Node.js is on every machine because the agent tools run on it, not because a project is TypeScript; Bun is not, because AI Engineering ships as a compiled binary. `doctor` re-verifies the hashes daily.
13. **Several orchestrators** (section 4.5, diagram 8). Running `aorc` again in the same home attaches to the conversation already running: one conversation in two windows, no second agent, no tokens spent twice. `--read-only` shows status with no model. Work that must stay apart, such as a client, gets its own home: an independent orchestrator with its own lock, queue, projects, secrets and coding agent. A project is written by one home per machine. There is no main home routing requests: `aorc homes` shows every home at zero tokens, and a request moves to another home only when you confirm (DV15 A).
14. **Kotlin/Android and Swift/iOS** (sections 8, 9.6, 11 and 16). Both are first-class stacks with full support in V6 (wave 2, DV19). Detection reads `build.gradle.kts` or `settings.gradle.kts` with the Kotlin or Android Gradle plugin, `AndroidManifest.xml` and `*.kt`, and `Package.swift` or an Xcode project for Swift. Each pack maps every Engineering Rule to native commands, from Gradle and Android Lint with warnings as errors to SBOMs. CI runs on Linux with a pinned JDK and Android SDK, and on macOS for iOS. Mobile apps fall under the EAA through EN 301 549 clause 11. Two new rules cover mobile accessibility audits and store readiness.
15. **A short command** (sections 1.2, DV1). `agent-orchestrator` is taken on Homebrew (a cask that installs `ao`), npm and crates.io, and is long to type. The daily command becomes `aorc`; the product keeps its name and the long form stays as an alias.
16. **Which binary is which** (sections 1.2, 2.5). You type `aorc` (the orchestrator) and, in a project, `ai-eng` (AI Engineering, today 4.0.0, `package.json:8-10`). Everything else the orchestrator runs for you. Section 2.5 lists the commands in the order you meet them; every day you say "hi" and get the digest.
17. **Agent-native, and any interface on top** (sections 17.7, DV18). The core exposes one contract: CLI JSON, the event log, a small read-only local API with an event stream, and agent tools, all versioned in `platform-contracts`. Any interface stays current by following the events. Generative UI (A2UI, AG-UI, MCP Apps) comes later as a closed catalogue styled by the customer's tokens, only where a wrong layout is harmless; audit screens stay fixed.
18. **The Artifacts review page** (sections 14). Variants are gone; annotate stays; a side panel lets you talk to the agent, and every note, message and reply is an event. The comparison with Claude artifacts is a feature-by-feature audit.
19. **Arcasiles is one customer like any other** (sections 1.6, DV16). The code was not coupled; the design was. A customer profile (brand, tokens, copy check, compliance profile, forge, model providers) is declared per project or per home, never inferred from the owner name. Arcasiles is the first profile.
20. **Products and the website form** (sections 1.2, 20, DV17). One list of eight products, the same in section 1, the sitemap (with a new `/products`) and `/docs`. The site gets a trial and meeting form stored in our own database, with GDPR consent, double opt-in and no third-party trackers.
21. **Every stack, fully** (sections 9.2, DV19). Every stack gets the same 11-point "full support" checklist. Wave 1 (TypeScript/JavaScript, React, Svelte, .NET, Rust, YAML, Bash, infrastructure as code) lands in V2; wave 2 (Go, Python, Java, Kotlin/Android, Swift/iOS) in V6. Nothing stays at Partial or Hint.
22. **Back end, BFF, cloud and infrastructure as code** (sections 9.7, DV20). BFF, Azure, AWS, Google Cloud and infrastructure as code were missing. Now one rule covers them: checks run on the declared files with no cloud account (OpenAPI lint, Bicep, Terraform/OpenTofu, CloudFormation/SAM, Kubernetes, Helm, Dockerfile); local runs are an optional smoke test.
23. **Design values on every framework** (sections 13.3, DV21). Plain CSS, CSS modules and the style blocks of Svelte, Vue and Astro are checked by stylelint with strict values; React inline styles by an ESLint rule; Tailwind 4 by a Tailwind-aware ESLint plugin. Runtime CSS-in-JS is the one gap, caught only in the rendered page.
24. **The Security and Code style rules** (sections 10.10). Each line is an Engineering Rule. The hook-bypass and secrets checks exist today; the suppression guard is extended to every stack, and a new check catches machine-specific paths (24 found in today's repository, some holding a real home folder). Lines that need judgement go to the review stage and the PR body, never to a fake gate.
25. **Windows is a first-class platform** (section 5.4, DV22 revised). On 2026-12-13 you said the second and third points of the WSL2 analysis — a company that switches WSL off, and the regulated profile's secret store — "lo vamos a tener en muchas empresas", so native Windows is now the first mode, not the exception. It gets a native installer and `doctor` (winget and MSI, PowerShell, proxy detection, a per-user install when there is no administrator), the Windows Credential Manager through keyring-rs so the regulated profile is satisfied without the file fallback, .NET Framework, MSBuild and Visual Studio detected as a stack, hooks and guards that start one native executable and no shell, long paths and CRLF handled and tested, a Windows leg in the CI matrix and in the parity tests, and each host coding agent on Windows at its documented tier. WSL2 stays an option where it fits (Linux-only toolchains, Claude Code's sandbox, Windows on ARM). V8 grows from 11 to 14 days, V1 and V2 by two each.
26. **Build or adopt, tool by tool** (sections 15.12, DV23-DV25). Build only the Azure DevOps adapter (in Rust, after the cutover): ado-axi puts a personal account on a bank's credential path. Wrap quota-axi, adopt treehouse behind a port, adopt the rest. Rust for what we build.
27. **firstmate's state, model roles, Enola** (sections 17.3, 17.4, 15.13, DV26). 24 firstmate records and behaviours are each kept (5), improved (13) or dropped (6); nothing you rely on is lost. Each model role has named skills, tools and a "never" list. From Enola we take four ideas and test it in a one-day spike.
28. **Today's ai-engineering, audited and redesigned** (sections 7.7-7.9, DV31-DV33). Every command, module, guard, skill, agent and template has a verdict with its reason. AI Engineering is two products in one today: an engine and a second orchestrator (a planning workflow and a lane manager). v6 keeps the engine and gives the rest to the Agent Orchestrator: 12 skills instead of 27, no agents, 18 templates instead of 31, about 5,540 source lines deleted. The planning workflow was measured first: one feature in 21 days, stopped by you as too slow, so it goes, and the brief-and-board flow the fleet already uses takes its place (DV32). The pull request body gains an ordered "What changed". TDD is the rule (`quality.test-first`); Gherkin stays skipped (section 18).
29. **Dependencies** (sections 11.7, DV29). Measured on 2026-12-12: 16 known vulnerabilities (1 critical, 3 high), all in development tools, none in what ships; all 11 direct dependencies are outdated. CI audits every push, but nothing runs on a schedule and nothing checks for outdated packages. A weekly job and a daily audit are added in V0.
30. **Human days or agent time** (section 21.7). Section 21.1 counts the working days of one or two people. Calibrated on this fleet's 153 merged pull requests (median 1.8 hours from spawn to merge, about 3 lanes at once), the fleet compresses implementation, not your reviews, live verification, the 15-day shadow or external waits. The roadmap now plans on the agentic estimate: the cutover decision between 2027-02-05 and 2027-02-23.
31. **Changing what setup chose** (section 2.6). `aorc config` shows your name, the coding agents, the away channel and the projects; `aorc config set <key> <value>` and `aorc project add|remove` change one answer each. Each command is idempotent, asks nothing, and records a `config.changed` event; re-running `aorc setup` asks again with your answers as defaults.
32. **Full permissions, hard guardrails** (section 6.4, DS2). As you decided, every agent runs with its coding agent's full permissions, so nothing waits on a prompt. A table names the exact flag per agent, with sources, and the deterministic guardrail that enforces each rule instead of a prompt. Every gap is named, with the milestone that closes it or as a known limit.
33. **When review or the pull request fails** (section 7.2). Now that the orchestrator runs stages 5 and 6, eight failures each have a set response and a test that proves it (P17 to P23): a review that crashes or hangs, a provider error or rate limit, an orchestrator restart, a pull request that fails or already exists, an expired forge token, red CI, a finding that needs you, and two lanes on one branch. Tooling failures are retried a bounded number of times; failures of the change are never retried; no step is paid for twice and no pull request is opened twice. no-mistakes' good habits are kept; the one it lacks is fixed: an agent can no longer settle a question meant for you.
34. **Fast by design: every gate has a measured budget** (sections 7.3, 7.2, 11). Measured on 2026-12-13: each tool call pays 37 ms (p95 42 ms) for AI Engineering's hook, of which 35 ms is starting the program and 2.6 ms is the guards; a commit costs 135 ms more than an ungoverned one; a push 134 ms; CI gives its verdict in about 4 minutes on `main` and 8-13 minutes on a pull request, held by the Windows leg (12.7 minutes). Today's floor is fast. What would have made it slow is what v6 planned to add: the full test suite (5 minutes here), Chrome measurements and scanners at Stop and push. So every gate class now has a ceiling (per tool call 15 ms, Stop 20 s, commit 1 s, push 2 s, CI 10 minutes), and anything heavier leaves the agent's path: it starts in the background the moment a commit lands, the way firstmate supervises (the worker keeps going; the check is ready when it is needed). Results are cached by the content they checked, so nothing runs twice. CI proves each budget with a number on every run. Calling the release binary directly cuts the hook from 37 ms to 12 ms, measured, with no change of language. The biggest speed cost found was not latency: four refusals of harmless commands in about 80 shell calls, each costing a turn.
35. **An agentic factory, a better firstmate** (sections 1, 4.4, DV34, DV35). In current practice (StrongDM, Dan Shapiro, OpenHands, Addy Osmani, Sonar), a software factory takes a requirement in and gives a verified change out, unattended, with people setting intent and deciding only where judgement is needed. v6 is that factory at the "gated" level: you decide at real decisions and at the merge. It keeps what makes firstmate fast (one agent per task, a zero-token watcher, the worker never waits for supervision) and does better where measured: events arrive in milliseconds instead of a 15-second poll (35 s measured), gates run inside the lane, only you answer questions, and a restart loses nothing. You decided both factory questions on 2026-12-13: a change merges on green with no person when its risk assessment is low and it has no web surface to review (DV34), and requirements enter only from your conversation (DV35).
36. **Thirteen ideas from your own projects** (section 15.14). Each of the 13 Downloads takes is placed in a component and milestone and costed against the speed budget: 12 kept (8 in v6 milestones, 4 in arcasiles-skills, outside the v6 path) and 1 deferred, the first-time-user check, because it needs a model-driven session of minutes on every run. None adds latency to a blocking gate.
37. **No step is skipped, even though the steps are spread out** (sections 7.2, 7.3). no-mistakes runs nine steps on every change, and its own run lets a step be skipped with `--skip`. v6 keeps all nine, on every change, and makes skipping impossible: every step writes one result to the change's run record, keyed to the exact head; `ai-eng pr prepare` refuses to open a pull request without a passing result for every required step; the protected CI re-checks the set (`pipeline.parity`) and re-runs every check itself. A missing or stale result blocks, and a cache hit counts because it is a result for the same inputs. The only waiver is a person's, recorded, on the path without the orchestrator. On top of the nine steps v6 adds the Compliance Profiles and the law map, the guards on every tool call, Web Quality and the evidence pack, so the pull request arrives with at least no-mistakes' quality and more security. P24 proves each refusal.
38. **When a piece does not install, the doctor repairs it with your agent** (section 16.4). Setup is built to work on every company's machine, but a proxy, an MDM, a PATH a company controls, a missing permission, Windows, or an offline laptop can still break one piece. So the platform checks the install at session start, cheaply and silently, and repairs what a script can (`aorc doctor --fix`); what a script cannot, the coding agent you chose fixes, with your guards unchanged and the doctor re-verifying every repair. You are asked only for what needs your rights: an administrator password, a sign-in, a keychain unlock, or a company policy. Nothing is ever disabled to get green.
39. **The organisation layer: what a company declares, and how the agent picks it up** (section 10.11, DV36). Our defaults stay standard: linters, style, commit and branch conventions, the rule set, all sourced from official standards. A company declares what it needs on top in one organisation pack — skills, docs, approved packages and registries, project templates, conventions, "use X instead of Y" — in its own signed, versioned repository, registered once. The agent loads the pack at task start (skills, docs in context, substitutions), the scaffolding uses its templates, and two checks enforce what a command can (`deps.approved-source`, `imports.allowed`); where no command can decide, the review lens checks the same declared entry. Rule tightening, a recorded relaxation with an expiry, and parameter replacement stay the small case, with the regulated profile refusing a named list. On 2026-12-13 you decided DV36 A: one layered organisation pack. The pack, with V2-12 to V2-15, waits until after the switch to v6 and adds no day (DV44).

40. **Conformance to every standard it names** (section 24). Forty entries, from CloudEvents and SemVer to the GDPR and WCAG 2.2: each with its primary source and version, the clauses that reach a build, the control that applies it, the command that proves it, and a status. 26 conform and 14 are gaps, every gap with the task that closes it. Six claims were false as written and are fixed here: the event envelope was not CloudEvents-valid, the agentic OWASP list was cited with a range shorter than the published list, SemVer and Conventional Commits were enforced but never cited, OpenTelemetry was missing although the design demanded metrics, one control ran a different tool than the standard it claimed, and the event count in 10.9 contradicted 17.3.
41. **A backlog a worker can start from** (section 25). V0, V1 and V2 are 34 task files, and V2-12 to V2-16 wait until after the switch (DV44). They add no day: inputs, outputs, the command that decides completion, what each depends on and the sections it implements, plus the 6 tasks of VP and V6 that close the matrix. A worker with the repository and this design opens its pull request without asking a question; what is still missing, and whose it is, is listed in 25.7.
42. **The guarantee, over months** (section 26). Requirements are data with IDs; tests cite them; `conformance.traceability` refuses a merge on an untested requirement, an orphan test, an uncovered file or an undeclared command. `conformance.decisions` holds all 47 decisions to an invariant: 34 as a check, 8 as a named reviewer, DV37 to DV39 and DV41 through the conformance suite itself, and DV40 through the release workflow that publishes each package to its registry. `conformance.drift` compares the design's declared surface with the code. Thresholds stop the line on coverage, drift, budgets, friction and escaped defects, and a weekly audit by a model family that wrote none of the code reads what no command decides. It adds under 6 s of background work per commit.

**Decisions** (section 22): none open. On 2026-12-19 you decided **DV41 to DV44** with "sí a las cuatro", and **DV45** with "si y que tengamos en v6 que esto también se vaya definiendo e iterando para ir mejorando en todos los proyectos." You also decided **DV46**: "https://github.com/kunchenguid/backpass -> y esto sobre todo, queremos tener esta funcionalidad en v6 también." On 2026-12-14 you decided **DV40** with your own option 2: "Espera igual tiene más sentido la 2? Si podemos moverlo?" and "Mover lo que ya tenemos publicado" — public packages under `@arcasiles` on npmjs.com, private ones under `@arcasilesgroup` on GitHub Packages, and the three already-published public ones moved and deprecated. On 2026-12-14 you decided **DV37, DV38 and DV39** with option A, as recommended: the conformance traceability gate, the weekly independent audit, and OpenTelemetry as the telemetry standard. Before that, on 2026-12-13 you decided **DV36 A**: "DV36. ¿Cómo pone una empresa su forma de trabajar encima de la nuestra? -> A", that is one signed organisation pack (skills, docs, approved feeds, templates, conventions, "use X instead of Y") layered over our baseline, with rule relaxations the small, recorded case. On 2026-12-13 you decided **DV34** with your own option: "del risk assessment cuando es low y no tiene nada de web a revisar", that is, a pull request merges on green with no person when the risk its body computes (7.4) is low and the web checks find no UI change to review. And **DV35** B: "B solo conversación", so requirements enter only from your conversation. Before that: on 2026-12-12 you decided DV1 yes with `aorc` and option A for DV3 to DV30. On 2026-12-13 you decided DS2 (full permissions) and option A for DV31, DV32 and DV33 ("sí, A en las tres"). DV31: the orchestrator runs model review and opens the pull request, so the public engine asks no model and holds no credential. DV32: the planning workflow is deleted and the brief-and-board flow stays; it replaces DV27 and DV28. DV33: `ai-eng work` and `ai-eng worktree` are deleted; treehouse and the orchestrator own lanes. DS1, secrets, is also decided (section 5.8).

**Roadmap** (section 21, with DV31-DV35 decided and DV22 revised; V2-12 to V2-16 wait until after the switch and add no day, DV44): 166 build days plus 15 days of shadow running; 20 of them come after the cutover (wave-2 stacks, two Web Quality additions, the Rust Azure DevOps adapter, the generated docs). The speed budget, the factory's metrics and its merge rule (DV34), the kept takes and phone access over the tailnet (5.6) add 11 days (V0 +1, V2 +4, V3 +2, V4 +1, V5 +1, V6 +2 after the cutover); making native Windows first-class adds 7 (V1 +2, V2 +2, V8 +3). With two people, the critical path is 76 days, of which 74 remain; the second person carries 85 days before the cutover, so in human days the cutover decision lands on 2027-04-16, or early July 2027 with one person. The roadmap plans on the agentic estimate, calibrated on this fleet's own merged pull requests (section 21.7): the cutover decision between 2027-02-05 and 2027-02-23. The first slice, V0, ships in 6 days: it publishes Web Quality, switches accessibility on by detection, and makes every tool call three times cheaper.

**How to read this.** Five parts. Part I is the platform and how you use it (sections 1-6). Part II is what it checks (sections 7-13). Part III is the tools and the architecture (sections 14-18). Part IV is the business and the plan (sections 19-23). Part V is conformance and build readiness (sections 24-26): every standard with its source and its check, the task backlog a fleet starts from, and the mechanism that keeps the promise true after every merge. Each section opens with its outcome. Measured facts carry their command or `path:line`, and anything not verified is marked so. Section 23 lists the evidence and the limits.

# Part I · The platform and how you use it

## 1. What the platform is

The Arcasiles platform is a stack of four layers. You talk to one agent. That agent runs other coding agents. They work inside products that Arcasiles builds and signs. Those products call everyday tools that Arcasiles adopts and pins. The shape comes from firstmate ("not a monolith, a stack"). One difference matters for enterprise use: layer 3 is ours, so every rule a regulated customer must trust lives in code Arcasiles maintains and signs.

**It is an agentic software factory, built to be fast.** The term has a settled meaning in current practice. A software factory is "a repeatable delivery system in which AI agents perform coordinated development tasks, while people define the intent, the constraints, the acceptance criteria, and the approval policies. Work goes in as a ticket, a specification, or an incident signal. Verified, releasable changes come out" ([Sonar, 2026-11-02](https://www.sonarsource.com/resources/library/what-is-an-agentic-software-factory/)). A *dark* factory removes the person from review entirely: Dan Shapiro's level 5, "a black box that turns specs into software" ([quoted by Simon Willison, 2026-01-28](https://simonwillison.net/2026/Jan/28/the-five-levels/)), which StrongDM runs under two rules, "Code must not be written by humans" and "Code must not be reviewed by humans" ([StrongDM, 2026-02-06](https://factory.strongdm.ai/)). OpenHands describes the path between the two: assisted, supervised, *gated* autonomy (the agent runs alone until the pull request), then narrow and finally broad lights-out work, each step resting on "standardized inputs, deterministic verification, and continuous instrumentation" ([OpenHands, 2026-09-23](https://www.openhands.dev/blog/what-is-an-ai-dark-factory)).

The platform is that factory at the gated level, and goes lights-out only where a check makes it safe:

| What a factory needs | Where v6 has it |
|---|---|
| A requirement goes in | your words become a task brief with a done-when a command can check (7.8); your conversation is the only intake (DV35) |
| Agents work unattended | one agent per task in its own copy (4), full permissions with deterministic guardrails (6.4), a zero-token watcher (5.3) |
| Verification a machine can trust | the eight stages (7.2): deterministic checks first, a bounded model review, CI as the verdict. The brief's done-when lives with the task, outside the repository the implementer edits, so it works as StrongDM's holdout scenarios do |
| Instrumentation | every step is an event in the log (17.3); every check writes a record with its duration (7.3) |
| People only at real decisions | decisions reach you one at a time; you merge (DV6), except a change whose risk assessment is low and that has no web surface to review, which merges on green on its own (DV34) |
| Fast | every gate has a measured latency ceiling, and anything heavier runs in the background, never in the agent's path (7.3) |

What it keeps from firstmate, what it does better and what is still missing is in 4.4.

### 1.1 Four layers

| Layer | What it is | Examples |
|---|---|---|
| 1. You | one conversation with the orchestrator; the Herdr app on the desktop and the phone to see terminals; Arcasiles Artifacts to review and decide | a terminal tab, the Herdr app, `http://127.0.0.1:4387` |
| 2. The orchestrator | the agent you talk to. It turns requests into tasks, runs coding agents in herdr-core terminals, watches them at zero tokens, and brings you only decisions and finished work | Arcasiles Agent Orchestrator, `agent-orchestrator` |
| 3. Arcasiles products | what governs a repository, measures a website, reviews an artifact and holds the rules | AI Engineering, Web Quality, Artifacts, Engineering Rules, Compliance Profiles, Brand |
| 4. Adopted tools and everyday CLIs | tools we do not build. They are pinned, verified, and keep their own names | git, gh-axi, ado-axi, treehouse, herdr-core (`hc`), Chrome, Node.js, Bun, the scanners, and the coding agents (v6 builds Claude Code and Pi; the others are not tested, DV43; section 6) |

### 1.2 Products and names

One rule: each product has one slug, and the slug is its repository name and its package name. The binary is the slug too, unless a short command is named: `ai-eng` for AI Engineering today (`package.json:8-10` declares only `ai-eng`), and a short command for the orchestrator, proposed below. The product name is "Arcasiles" plus the slug in words. GitHub ships `cli/cli` as GitHub CLI, and Microsoft ships `playwright` as Microsoft Playwright, in the same way: the brand is in the product name, the interface, the README and `--version`, not glued to every command. Commands are noun, then verb, in whole words.

| Product | Slug, repository, binary | Visibility and licence | What it does |
|---|---|---|---|
| Arcasiles Agent Orchestrator | `agent-orchestrator`, with the daily command `aorc` (DV1) | private, proprietary, licensed by contract with assisted delivery (DV11) | the agent you talk to: turns requests into tasks, runs coding agents in herdr-core terminals, watches them at zero tokens, brings you only decisions and finished work |
| Arcasiles AI Engineering | `ai-engineering` (repository and npm package); the binary is `ai-eng`, permanent | public, Apache-2.0 (exists, public today) | governs one repository: guardrails, checks, the delivery pipeline (our replacement for no-mistakes), evidence, the pull request for people |
| Arcasiles Web Quality | `web-quality` (npm `@arcasiles/web-quality`). Today it is the private package `@arcasiles/web-floor` 0.1.0 with the binary `web-floor` (`packages/web-floor/package.json:2-4,9`) | public, Apache-2.0 | measures any rendered website: accessibility WCAG 2.2 AA and EN 301 549, design-system adoption, declared tokens, layout at every width |
| Arcasiles Artifacts | `artifacts` | private, proprietary (DV11) | a versioned review surface: an agent publishes an HTML artifact; you navigate its versions and proposals, compare, annotate and pick one; feedback returns as events (section 14) |
| Arcasiles Engineering Rules | `engineering-rules` (npm `@arcasiles/engineering-rules`, plus a JSON file per release) | public; rule text CC-BY-4.0, data Apache-2.0 | the base rule set. Each rule has an ID (also its check ID), a source (a WCAG success criterion, an EN 301 549 clause, a law article, a standard), a level, an applies-when fact and the command that checks it |
| Arcasiles Compliance Profiles | `compliance-profiles` | private, proprietary (DV11), new | sector rule profiles (banking and DORA, healthcare, public sector) and the audit-dossier exporters: AI Act Annex IV technical documentation, CRA technical file, EN 301 549 conformance report, DORA register-of-information entries |
| `platform-contracts` (its own repository, release and generated docs) | `platform-contracts` | public, Apache-2.0 | JSON Schemas for every event, record and `--json` output; generated TypeScript (npm) and Rust (crate) types |
| Arcasiles Brand | the existing private brand repository, `@arcasilesgroup/brand-tokens`, the `arcasiles-brand` MCP server | private | the Arcasiles canon, and the first customer profile (1.6). Nothing outside it names Arcasiles |

Arcasiles Artifacts replaces the earlier working names "Review Board" (Beanbag's established Review Board, reviewboard.org, collides) and "Review Room". You chose "Arcasiles Artifacts". The V1 name check still runs against the trademark registers (EUIPO, USPTO), npm, crates.io and Homebrew. The bare name "agent-orchestrator" is taken in three places, checked on 2026-12-12: a Homebrew cask `agent-orchestrator` (a desktop app from orchestrator.inc, version 0.16.0, which installs a command called `ao`), an npm package `agent-orchestrator` ("Multi-track orchestration tool that parallelizes AI coding agents"), and a crate `agent-orchestrator`. Sources are in the short-command table below. So the product keeps its full name "Arcasiles Agent Orchestrator", which is distinct, and the daily command gets a short name that nobody has claimed.

**The short command (DV1).** "agent-orchestrator" is long to type every day, so the daily command should be short. `ai-engineering` already works this way: its binary is `ai-eng`. The same pattern fits here: the repository, package and product name stay `agent-orchestrator` and "Arcasiles Agent Orchestrator", and the command is a short name. The long form stays as an alias, so scripts and documentation keep working. Candidates, each checked this session:

| Candidate | Homebrew (formula, cask) | npm, crates.io | Other use of the name |
|---|---|---|---|
| `ao` | none | npm: a user-agent detection package; crate: bindings to Xiph.org's libao | the Homebrew cask `agent-orchestrator` installs a binary called `ao`, and ComposioHQ's Agent Orchestrator uses `ao`. Same job, so a direct clash |
| `arca` | none | npm: a Dropbox download tool; crate: a utility library | our own `arca-*` skills and the brand prefix, so it reads as the company, not this product |
| `aor` | none | npm: an empty 0.0.0 placeholder; crate: AgentOps-Runtime core contracts, a library in the same field | no CLI found by web search |
| `orch` | none | npm: a distributed RPC library; crate: a language-model orchestration library | generic word |
| `aso` | none | npm: app store optimization tools; crate: none | "ASO" is the common short form of app store optimization |
| `aorc` | none | none on npm, none on crates.io | no CLI found by web search |
| `arc` (for reference) | cask `arc` is the Arc browser | npm and crates.io taken | Phabricator's `arc` (arcanist) |

None of these names exists on this Mac (`command -v` found nothing). Checks: `https://formulae.brew.sh/api/formula/<name>.json` and `.../cask/<name>.json`, `https://registry.npmjs.org/<name>`, `https://crates.io/api/v1/crates/<name>`, plus web searches for CLIs of the same name. What was not checked: binaries that other Homebrew formulae install under these names (the formula index lists names, not binaries), PyPI, apt, winget, and trademark registers.

**Recommendation: `aorc`** (Arcasiles ORChestrator): four letters, and the only candidate that is free in all three registries with no CLI of that name found. Runner-up: `aor`, one letter shorter, with the AgentOps library as the risk. `ao` is out because of the clash above. Two consequences:
1. The Homebrew cask `agent-orchestrator` makes `brew install agent-orchestrator` ambiguous. Our tap formula would be named after the command: `brew install arcasilesgroup/tap/aorc`.
2. Everywhere this design writes `aorc setup`, the command is then `aorc setup`; `agent-orchestrator` stays as the alias. You decided DV1 on 2026-12-12, so the design writes `aorc` throughout.

**Which binary is which.** Seven things have a command. Plain words, and who types each one:

| Command | Product | What it is | Who types it |
|---|---|---|---|
| `brew` | Homebrew (adopted) | installs the orchestrator, once | you, once |
| `agent-orchestrator` (short form `aorc`) | Arcasiles Agent Orchestrator | the assistant you talk to. `setup` prepares the machine, with no argument it opens the conversation, `doctor` checks health, `brief` prints the digest | you, every day. `brief` is run by the orchestrator itself |
| `ai-eng` (package `ai-engineering`) | Arcasiles AI Engineering | the guard and the checks of one repository: hooks that stop a mistake, checks, the pull request body. Today `ai-eng --help` lists `init`, `doctor`, `config`, `update`, `work`, `uninstall` for people, and `chain`, `git`, `wrap`, `worktree` for hooks, CI and agents; v6's command set is in 7.8 | you, once per repository when you use it without the orchestrator. With the orchestrator, the hooks and checks run for you |
| `web-quality` (today `web-floor`) | Arcasiles Web Quality | measures a rendered web page and says what to fix | you or CI on any site; with the orchestrator, the agent's pipeline runs it |
| `artifacts` | Arcasiles Artifacts | opens a page where you compare versions of a design and pick one | the orchestrator runs it and puts the link in its message; you click the link |
| `hc` | herdr-core (adopted) | the terminal runtime. The Herdr app shows it | the orchestrator; you use the Herdr app |
| no command | Engineering Rules, `platform-contracts`, Arcasiles Brand | data: the rules, the JSON Schemas, the brand tokens and its MCP server. Compliance Profiles adds one command, `compliance-profiles export --law <law> --pack <folder>`, which turns AI Engineering's evidence pack into an auditor's dossier (7.8) | other products load them |

The order in which you meet these is in 2.5. Every binary answers `--version` with its full name and `--help --json` with its whole command tree, which the documentation site renders (section 20). Today `ai-eng --version` prints `ai-eng 4.0.0`; the full product name is what the design adds.

**Why Web Quality and the Rules are separate repositories.** Both are used without AI Engineering: Web Quality by any team's CI, the Rules by any tool that wants to cite them. A separate repository gives each its own release pace, issue tracker and audience. AI Engineering depends on both by pinned version.

**What is not a product, so it keeps its own name.**
- **Adopted tools** keep their own names: gh-axi, ado-axi (`@jeffreyhaen/ado-axi`, MIT; adopted pinned, with a contract test and a fork trigger), chrome-devtools-axi, tasks-axi, quota-axi, treehouse (always) and herdr-core (`hc`).
- **Skills** ship inside the product whose commands or knowledge they carry, and the prefix names it: `ai-*` in AI Engineering, `web-*` in Web Quality, `aorc-*` in the Agent Orchestrator, `arcasiles-*` in Arcasiles Brand (7.7).
- **Components** inside a product keep plain technical names: `event-log`, `model-router`, `forge`, `message-lint`, `task-store`, `worktree-pool`, `quota-reader`, `browser-pool`.
- **Check IDs** are `<area>.<what>`, for example `web.contrast-minimum` or `pqc.hybrid-tls`. A check ID is also its rule ID in the Rules (section 10).

### 1.3 What Arcasiles AI Engineering is within it

It is the engine underneath. It governs any repository and its CI on its own, with or without the orchestrator, and the orchestrator requires it. It has four modules:

1. **Guardrails:** agent and git hooks that stop a mistake while it is being made.
2. **Checks:** every check that applies to the repository, each a command with a JSON result.
3. **Pipeline:** the stages that ask no model (1-4 and 7 of the eight), and the body of a pull request written for people. Model review and opening the pull request belong to the orchestrator (DV31).
4. **Evidence:** the results, the pull request body, the SBOM and the signed pack.

Section 7 describes each. It lives in its own repository, apart from the orchestrator, so a bank that approves the engine never approves code that holds forge credentials or spawns agents.

### 1.4 The five firstmate rules, enforced in code

firstmate's five hard rules carry over as the `platform.*` rules of the Arcasiles Engineering Rules. Each moves from prose into a check, because "a decision that always comes out the same is code, not a prompt" (`ai-engineering/AGENTS.md`).

| Rule | Where the orchestrator enforces it |
|---|---|
| `platform.never-write-to-a-project` | the orchestrator holds no write path into a registered project; lanes write only in leased worktrees; the AI Engineering `self-protect` guard. This is why `setup` queues "Install Arcasiles AI Engineering" pull requests instead of writing into projects (section 2) |
| `platform.never-merge-without-your-word` | `lane land` is a person verb that the guards deny to every agent tool call; `auto-on-green` is per project, opt-in, and never for high-risk or regulated-profile changes (DV6); your standing word in DV34 lets a change with a low risk assessment and no web surface to review merge on green |
| `platform.never-tear-down-unlanded-work` | `lane close` has a landed-work test and no agent force flag |
| `platform.workers-never-address-you` | worker output reaches you only as events the orchestrator folds in. The orchestrator's `hc send` is the only writer into a lane. Lane terminals are read-only in the Herdr app where herdr-core allows it; otherwise any direct typing is ingested and recorded as an event (section 5) |
| `platform.report-outcomes-faithfully` | a check that compared nothing is `unverified`; `done` with an open decision is refused; the pull request's check table is generated, not written. To finish a task the agent passes `--decisions none` or a list of recorded decisions: closing without that answer is refused, an unknown decision is refused, and `none` passes. The orchestrator refuses to record `finished` when the task's commit is not on the server or on main. It writes a `closing` record before cleanup starts |

### 1.5 What changes against v5, and why

| Area | v5 settled | v6 | Why |
|---|---|---|---|
| Orchestrator packaging | `ai-eng crew …` inside one binary | its own private product, `agent-orchestrator`, in its own repository | ai-engineering is "only a part"; the zero-network hot path of the guardrails stays physically apart from the credential-holding orchestrator; a bank can adopt the engine alone |
| Terminal runtime | headless child per lane, optional tmux or herdr viewer (D1) | herdr-core is the runtime and the view | herdr-core gives push events, OSC 7501 state, and desktop and phone clients |
| Supervision source | one supervisor process per lane | the `hc events` stream, folded by one `aorc watch` | native push removes the polling that v5 measured as 48% idle wakes |
| Review surface | `ai-eng board`, optional; Lavish dropped | Arcasiles Artifacts, built from scratch: versions, compare, pick, feedback as events | you review through Lavish today; one record for decisions; Lavish has no versions and its agent long-polls |
| Delivery checks | the no-mistakes daemon | AI Engineering's pipeline, in hooks and commands; stages 5-6 run as a herdr-core child terminal; no validation daemon | section 5 |
| Worktree pool | treehouse if installed, else our pool | treehouse, always | one code path |
| Gates | G01-G30 and L1-L6 | the same, renamed into a control catalogue with the law next to each, plus overlays for the AI Act, regulated sectors, post-quantum, brand and agent provenance | v5 had no compliance coverage at all |
| Roadmap order | M0 friction, then M1 crew | V0 compliance floor first, beside the orchestrator core | value in days to every repository; v5 has not started (no commit since 2026-11-29) |
| Unchanged | workspace layout, events model, wake classes, task states, verdict keys, model-review caps, parity suite P1-P16 (extended to P23 for stages 5-6, 7.2), shadow then cutover, person verbs, a 3k-token cap on the orchestrator's contract | | settled in v5 and still right |

**Done when:** on a clean machine, `aorc doctor` lists every installed product with its full name, version, licence and health, and each binary's `--version` prints its full product name.

### 1.6 Arcasiles is one customer profile, like any other

You asked that Arcasiles work the way any other company would, and that this be documented. The rule: no product names a customer. What is specific to one company lives in a **customer profile**, a small set of data files that the products load. Arcasiles is the first profile.

**What the code does today (audit).** Command: `grep -rIin arcasiles` over `src`, `packages`, `templates`, `skills`, `scripts`, `agents` and `brand` of the AI Engineering repository. Result:
- No check and no branch in `src/` tests for the Arcasiles name. Two hits are our own URLs as publisher: the release-notes link (`src/commands/update-binary.ts:15`) and an install hint (`src/floor/index.ts:26`).
- The CI templates pin our repository as the signer of the binary (`templates/ci.yml.tpl:39-45`, `templates/azure-pipelines.yml.tpl:54-65`). That is the publisher's identity, a security pin, not a customer setting.
- The measurement engine is already generic. Tokens come from `--tokens <path>` (`packages/web-floor/src/cli.ts:58`), and its config holds only base URL, routes, widths and storage state (`packages/web-floor/src/config.ts:1-30`).
- The one skill hit names the package scope (`skills/ai-audit-design/SKILL.md:28,128`).

So the code is not coupled. The coupling was in this design, and these are the changes:

| Was | Now |
|---|---|
| fact `project.is-arcasiles`: owner `arcasilesgroup` or a dependency on `@arcasilesgroup/brand-tokens` (section 7) | `project.has-customer-profile`: true when the project declares a customer. An owner name or a dependency never switches a check on. Detection may suggest a profile; a person confirms |
| `brand.copy` "for Arcasiles projects only"; overlay B2 (`brand = "arcasiles"`) (sections 11 and 13.3) | `brand.copy` runs when the active profile has a `[copy]` section. The rule ID is the same for every company |
| `arcasiles-design-system` loaded "on Arcasiles projects" (13.5) | the skills named by the profile's `brand.skills` |
| "Arcasiles" in the registry of known design systems (13.4) | removed. A company's design system is found through its profile, or as any DTCG token file |
| Web Quality "has one optional profile for Arcasiles" | Web Quality reads tokens, components and copy rules from the active profile, whoever's it is |

**What a profile holds.** The key names are a proposal, fixed in V1.

| Field | What it drives | Arcasiles value |
|---|---|---|
| `brand` | the skills loaded at design time | `arcasiles-design-system` |
| `tokens.source` | the DTCG token file or package for measurements A and C, and `--tokens` | `@arcasilesgroup/brand-tokens` |
| `tokens.components` | the component list for measurement B | the brand repository's components |
| `copy.rules`, `copy.checker` | the `brand.copy` check: voice rules and banned words as data, and an optional command that returns findings | the `brand_check` tool of the `arcasiles-brand` MCP server; no CRITICAL or HIGH finding |
| `compliance` | the sector profile and overlays (section 11), for example `regulated` | none by default |
| `forge` | forge kind, organisation, reviewers | GitHub, `arcasilesgroup`; clients may use Azure DevOps |
| `models` | model providers and the role sets (DV7) | the roles in section 17 |

```toml
# profiles/arcasiles/profile.toml: illustrative; a customer writes theirs the same way
id = "arcasiles"
[brand]
skills = ["arcasiles-design-system"]
[tokens]
source = "@arcasilesgroup/brand-tokens"
[copy]
rules = "copy-rules.json"
checker = "arcasiles-brand brand_check"
[compliance]
profile = "none"
[forge]
kind = "github"
org = "arcasilesgroup"
```

**How a project picks its profile.**
1. A line in the project's `.ai-engineering/config.toml`: `customer = "<id>"`. The key is `customer`, because `profile` already names the compliance profile there (`profile = "regulated"`).
2. Or the default of the orchestrator home (section 4.5), so a client home applies its profile to every project it registers.
3. No match means no profile. Every check that needs no profile runs. The brand and copy checks report "not configured", never green (rule `platform.report-outcomes-faithfully`).

**Three rules.**
1. No file under `src/` of AI Engineering, Web Quality or the orchestrator contains "arcasiles", except an allow-list of publisher identity (release URLs, the signer pin, the package scope). The existing architecture test (`bun test tests/arch.spec.ts`) enforces it.
2. A profile is data. It can name an external checker, run through the same tool port as any tool. It cannot add code to a product.
3. A customer's profile stays in that customer's home and is never published. It may hold internal names.

**Done when:** two fixture profiles, `arcasiles` and `example-co` (its own tokens, its own banned words, no copy checker), run the same three measurements and the same `brand.copy` check on two fixture sites. The reports have the same shape and different values, and the allow-list test passes. The loader is built in V1, with `detect`; the measurements that use it are V6.

## 2. How you work with it, step by step

You open a terminal, and a coding agent starts with the orchestrator's instructions loaded. You type in plain words. Nothing is cloned. Everything behind that terminal is a product. This is the whole flow, from the first install to the end of the day. Every message in it passes `message-lint` (section 3).

### 2.1 Who chooses the coding agent, and when

You do, once, at `aorc setup` (question 2 of 3). You can change it at any time with `aorc config set host <agent>` (2.6). For one session only, use `aorc --host pi`. The agent that does the work in each task (the worker) is a separate setting with the same default, `aorc config set worker <agent>`; roles are in section 17.

### 2.2 Screen by screen

1. **Install.**
   - macOS: `brew install arcasilesgroup/tap/aorc`.
   - Linux: the signed install script, or the `.tar.gz` (cargo-dist builds both).
   - Windows: native first, because a company may switch WSL off by policy and the regulated profile needs the Credential Manager; the native run is V8's core work, and WSL2 stays an option where it fits (herdr-core 0.1.23 and treehouse 3.1.8 ship Windows builds, section 5.4).
   - The orchestrator is private (DV11), so a client gets access with the engagement: a private tap or registry token issued at onboarding.
2. **`aorc setup`.** It is idempotent and prints one line per step. It asks three questions in total:
   1. "What should I call you?" Default: your first name from `git config user.name`.
   2. "Which coding agent will you talk to?" It offers Claude Code and Pi when they are installed, and names every other installed agent as not supported yet (DV43).
   3. "Where should I send messages when you are away?" None (default), an ntfy topic, or a Telegram bot.

   Then it works with no more questions:
   - it installs the pinned toolchain (section 16), each tool verified;
   - it signs in to the forges it finds in your git remotes (browser flows such as `gh auth login` and Azure `az login` or Entra); sign-ins are not counted as questions;
   - it finds git repositories under the folders it scans (default `~/repos`, `~/src`, `~/code`, `~/Projects`) and shows them to you;
   - it registers the ones you keep;
   - it starts the two background services (section 5);
   - it ends with `aorc doctor`: all green, or one line per problem with its exact fix.

   Every answer can be changed later with one command, `aorc config set` (section 2.6). Running `aorc setup` again asks the three questions again, with your current answers as the defaults.
3. **Setup never writes into a project.** Installing AI Engineering in a project is a change to that project, so rule `platform.never-write-to-a-project` forbids setup from doing it. Instead, setup queues one task per registered project, "Install Arcasiles AI Engineering", and each is delivered as a pull request that you merge. That is the first work you see.
4. **`aorc` opens a conversation.** It opens, or re-attaches to, a herdr-core workspace "orchestrator" with one tab running your coding agent, in `~/.arcasiles/orchestrator/`. The release wrote the agent's instruction file there: `AGENTS.md`, plus `CLAUDE.md` importing it for Claude Code. The files come from the installed release, so every machine runs the same version. The instructions that the orchestrator loads in every session have a stated maximum size. The first message is the orchestrator's:

```text
<Name>, setup is done. Three projects are registered: arcasiles.com, ai-engineering and web-quality.
Each one gets a pull request that installs AI Engineering; the first is ready in about ten minutes.
What should I work on first?
```

5. **Every day: say hi.** Type `aorc`, or open the Herdr app on the desktop. The tab is already there, because herdr-core kept it. Whatever you type first ("hi", "morning", a task), the orchestrator first runs `aorc brief`. That is our equivalent of firstmate's `bin/fm-session-start.sh` plus its `bearings` skill. The brief reads the event log since you last looked, the open decisions, the ready pull requests, the blocked or failed work and the queue. The orchestrator replies with the digest, then resumes queued work up to capacity without asking. If your first message was a task, the digest is one line and the task follows.

```text
<Name>, while you were away two changes became ready and one needs a decision.
- Ready: the contrast fix on arcasiles.com, https://github.com/arcasilesgroup/arcasiles.com/pull/418
- Ready: Azure DevOps sign-in renewal, https://github.com/arcasilesgroup/ai-engineering/pull/871
- Decision: keep masked card numbers in the export, or none? I recommend none.
Three queued tasks have started again. Reply "merge 418", "merge 871", or "none".
```

6. **Giving work.** You write in plain words. The orchestrator shapes each request into a task (it asks one question only if the outcome is unclear), checks capacity, starts the task or queues it, and acknowledges in one line:

```text
<Name>, started: the flaky login test on arcasiles.com. Dark mode is queued behind it, same project.
```

7. **While agents work: silence,** except decisions and blockers, which are batched. You can watch any tab. You never need to.
8. **Work ready.** You get a message with the full pull request URL, what was checked, the risk, and one question. Visual work also gets an Arcasiles Artifacts link: the tailnet link first when Tailscale is configured, `https://<machine>.<tailnet>.ts.net:4387/a/<artifact>/v<n>`, so it opens on your phone, then `http://127.0.0.1:4387/a/<artifact>/v<n>` (5.6).
9. **Review in Arcasiles Artifacts** (section 14). Open the link, switch versions, compare them, annotate, then choose "Pick this version" or "Send notes".
10. **Merge.** You reply "merge 418". The orchestrator lands it (a person verb that agents cannot call), cleans up, and confirms in one line with the URL.
11. **Away.** Messages go to the channel you chose in question 3. On the phone, the Herdr app shows the terminals when herdr-core is reachable (stated by Herdr, not tested by us).
12. **End of day.** Nothing to do. Agents keep working and the watcher keeps watching. The next "hi" brings the digest.

### 2.3 How firstmate works today, for comparison

- You install it by authenticating `gh` and cloning the repository (`README.md:88-92`); "the cloned repo is the distro" (`README.md:39`).
- You start a supported harness inside the clone, for example `claude` (`README.md:94-100`).
- `bin/fm-session-start.sh` runs once at session start (`AGENTS.md:70-75`).
- Missing tools are offered for install once you approve (`README.md:66`).
- Workers open as tmux windows or Herdr tabs (`README.md:45`).
- Decisions arrive in the chat and on Lavish boards (`AGENTS.md:365`).
- There is no phone channel (`.agents/skills/afk/SKILL.md:19`).

### 2.4 Same and different

| | firstmate today | Arcasiles Agent Orchestrator |
|---|---|---|
| Where you talk | a coding agent in a terminal, started in the firstmate clone | **same:** a coding agent in a terminal, started by `aorc` in its state folder |
| Which coding agent | any supported harness; Claude Code, Grok and Pi recommended (`README.md:71`) | **same shape, two agents:** Claude Code and Pi (DV43). V3 builds those two. Every other agent is not tested |
| What it says first | `bin/fm-session-start.sh` and the `bearings` skill | **same idea:** `aorc brief` |
| How it writes to you | the etiquette in `AGENTS.md`, with "captain" in every message | **same etiquette**, checked by `message-lint`; it addresses you by your name (section 3) |
| Install | `git clone`; tools offered on first run | **different:** `brew install`, then `setup`; signed, pinned releases; every tool installed and verified |
| Instructions | `AGENTS.md` in the clone | **different:** generated from the installed release, per host |
| Terminals | tmux by default; Herdr optional (`README.md:45, 64`) | **different:** herdr-core always; the Herdr app on desktop and phone |
| Waking you | a bash watcher, armed by the Claude Stop hook | **different:** a Rust service that starts with the machine |
| Visual review | Lavish boards | **different:** Arcasiles Artifacts, with versions and compare |
| Delivery checks | the no-mistakes daemon | **different:** AI Engineering's pipeline, in hooks and commands; no validation daemon |
| Phone | none (`.agents/skills/afk/SKILL.md:19`) | **different:** a first-class message channel chosen in setup, plus the Herdr app |
| State | inside the clone (`state/`, `data/`) | **different:** `~/.arcasiles/`, apart from code |

**Done when:** on a clean Mac, `brew install`, `aorc setup` and `aorc` produce the first message above. `setup` asks exactly three questions, plus the forge sign-ins, and ends with `aorc doctor` all green.

### 2.5 The commands you meet, in order

Most of the platform runs without you typing anything. These are the commands you meet, in the order you meet them. The last column says who types each one.

| # | Command | What it does, in plain words | Who types it |
|---|---|---|---|
| 1 | `brew install arcasilesgroup/tap/aorc` | downloads the orchestrator and nothing else | you, once |
| 2 | `aorc setup` | asks three questions, installs every tool the platform needs (including `ai-eng`, `web-quality`, `artifacts` and `hc`), finds your repositories, starts two background services, ends with a health check. Safe to repeat | you, once |
| 3 | `aorc` (the long form `agent-orchestrator` still works) | opens the conversation in the coding agent you chose | you, every day |
| 4 | `hi` | not a command: the first thing you type in the conversation. The orchestrator then runs `aorc brief` itself and answers with the digest | you type "hi"; the orchestrator runs `brief` |
| 5 | plain words, for example "fix the flaky login test" | the orchestrator makes a task, an isolated copy of the repository and a coding agent in its own terminal (`hc`) | the orchestrator |
| 6 | `ai-eng` hooks and checks, `web-quality measure` | while the agent works, hooks refuse a mistake as it happens, and checks run at each stage of the pipeline | the orchestrator and its agents; you do not |
| 7 | `artifacts open <file> --task <id>` | publishes a design for you to review and prints the link | the orchestrator; you click the link in its message |
| 8 | `merge 418` | not a command: a reply in the conversation. The orchestrator then runs `aorc lane land`, which agents are not allowed to run | you say it; the orchestrator runs it |
| 9 | `aorc doctor` | checks that every product is installed and healthy, and says how to fix a problem | you, when something looks wrong |
| 10 | `aorc config`, `aorc project add <path>` | shows what setup chose and changes one answer at a time: your name, the coding agent, the away channel, the registered projects (2.6) | you, when you change your mind; or the orchestrator, when you ask it in the conversation |

Without the orchestrator, in one repository or in CI, you type the products yourself:
- `ai-eng init` installs AI Engineering in a repository; `ai-eng doctor` checks it; `ai-eng check run` runs every check that applies (section 7.8 lists the whole command set).
- `web-quality measure https://example.com` measures any website. Today the binary is `web-floor`.

**Done when:** a person who has never seen the platform reads this table and the first screen of 2.2, and can say which command they type on day one (rows 1 to 3), which words they type every day (row 4), which commands they never type (rows 5 to 8), and which command changes a setup answer (row 10).

### 2.6 Changing what setup chose

**Outcome.** Each of setup's answers has one command that shows it and one that changes it. Nothing has to be re-installed, and no file has to be edited by hand.

Setup chooses four things: your name, the coding agent you talk to, where messages go when you are away, and the projects it governs. They live in the home's `config.toml` (section 4.5), and in the home's project list. The worker agent is a fifth setting with the same default as the host.

```text
aorc config
home: default (~/.arcasiles/homes/default)
settings[5]{key,value,set}:
  name,<Name>,2026-12-12
  host,claude-code 2.1.346 (tier Full),2026-12-12
  worker,claude-code 2.1.346 (tier Full),2026-12-12
  away,ntfy:<your-topic>,2026-12-12
  projects,3 registered,2026-12-12
help[3]:
  Run `aorc config set host pi` to talk to Pi from your next session
  Run `aorc config set away none` to stop messages while you are away
  Run `aorc project add <path>` to register one more repository
```

**The commands.**

| Command | What it changes | When it takes effect | What else it does |
|---|---|---|---|
| `aorc config` | nothing: it shows the five settings, the date each was set and the command to change it | — | `--json` for machines |
| `aorc config set name <name>` | how the orchestrator addresses you (DV13) | the next message | — |
| `aorc config set host <agent>` | the coding agent of your conversation | the next `aorc`. The running conversation keeps its agent until you close it; no work is lost, because the state is in the event log | offers Claude Code and Pi, and names any other installed agent as not supported yet (DV43); refuses an agent that is not installed and prints the install command |
| `aorc config set worker <agent>` | the coding agent of new tasks | the next task that starts. Running lanes keep their agent | same checks as `host` |
| `aorc config set away <none\|ntfy:<topic>\|telegram>` | where messages go while you are away | after a test message reaches the channel | a Telegram bot token goes into the secrets port (5.8), never into `config.toml`. A person verb (below) |
| `aorc project list` | nothing: the registered projects with their detected profile | — | — |
| `aorc project add <path>` | registers a repository in this home | at once | runs `ai-eng detect`, installs any language toolchain the project needs (section 16), and queues the "Install Arcasiles AI Engineering" task. Refuses a repository that another home on this machine writes (4.5) |
| `aorc project remove <name>` | unregisters a repository | at once | refuses while the project has open tasks or unlanded lanes (`platform.never-tear-down-unlanded-work`). Never touches the repository itself. A person verb |
| `aorc setup` | asks the three questions again, with the current answers as defaults | at once | safe to repeat; it also re-checks the toolchain |

**The AXI contract (15.10), applied.**
- Idempotent: setting a value that is already set prints `unchanged` and exits 0.
- No prompts: every value is an argument, so an agent can run each command.
- Structured errors on stdout: an unknown key exits 2 with `error:`, `code: UNKNOWN_KEY` and a `help[]` line that lists the five keys.
- Every change is an event, `config.changed`, with the key, the old value and the new value. For `away`, the event carries the channel kind only, never a token.
- The orchestrator's message confirms the change in one line: "<Name>, done: from your next session you talk to Pi."

**Who may run them.** You, in any terminal. The orchestrator may run `name`, `host`, `worker`, `project list` and `project add` when you ask in the conversation ("call me D", "add the web-quality repository"). Two commands are person verbs that the guards deny to every agent tool call, the same as `lane land` (1.4): `config set away`, because it redirects where your messages go, and `project remove`, because it stops governing a repository. The orchestrator offers them as a decision, and you answer it.

**Where it is documented.** The command reference is generated from `aorc --help --json` (section 20.4), so it cannot drift. Setup's last line points at it: "Change any answer later: `aorc config`".

**Done when:** each command above runs twice in a row, and the second run prints `unchanged`; `aorc config set host pi` makes the next `aorc` open Pi; an agent tool call of `aorc config set away none` is denied with `guardrail.denied`; the event log holds one `config.changed` per real change.

## 3. How it talks to you

The orchestrator opens every chat message with your name. A component, `message-lint`, checks every message before you read it. The model for all of it is firstmate's etiquette, which is good. This section keeps its mechanisms, changes one, and turns the prose into rules that code checks.

### 3.1 What firstmate does today

- It addresses you as "captain" "at least once in every chat message … without forcing it into every sentence" (`AGENTS.md:10`), also for bad news ("Captain, the build broke - …", `AGENTS.md:11`).
- It never uses the address in commits, pull requests, briefs, code or comments (`AGENTS.md:12`).
- It has one fixed reply for a true no-op: `Captain, shipshape.` (`AGENTS.md:355`).
- It reports outcomes, not mechanics (`AGENTS.md:319-322`).
- It bans internal vocabulary and gives the rewrite: worktree becomes "local copy", teardown becomes "cleanup", crewmate becomes "worker" (`AGENTS.md:322-334`).
- It never relays a worker's report verbatim (`AGENTS.md:336`).
- An escalation has evidence, consequence, options and a recommendation (`AGENTS.md:339-340`).
- The final message stands alone (`AGENTS.md:320-326`).
- It stays silent on routine progress and batches the rest (`AGENTS.md:352`, `AGENTS.md:358`).
- Full pull request URLs are copied from records, never rebuilt (`AGENTS.md:360`).

What makes it work: a guaranteed personal address (it gets your attention and sets a calm tone), a fixed no-op string, a vocabulary firewall, a fixed order (evidence, consequence, options, recommendation), a self-contained final message, links that are copied, and silence by default.

### 3.2 Our version: address you by name (DV13 A)

The orchestrator opens every chat message with your name, set at setup (question 1): "<Name>, …". It is personal, not role-play, and it works in any company: an engineer at a bank is not a "captain". The fixed no-op reply is "<Name>, all clear." The address never appears in artifacts, commits, pull requests or code.

| Option | What it does | Verdict |
|---|---|---|
| **A. Your name, set at setup** | "<Name>, …" at the start of every message | recommended |
| B. A role word you choose | "Captain, …", or any word you pick | works, but a role word is awkward in a client's team |
| C. No address | messages start with the outcome | loses the attention signal that makes the first line land |

All of firstmate's other mechanisms are kept, as `voice.*` rules in the Arcasiles Engineering Rules (section 10).

### 3.3 The shape of every message

1. **First line: the outcome,** in your nouns, after your name: what finished, what is waiting, or what stopped.
2. **Second line: the consequence** for the project.
3. **Then, only if needed, one decision,** with 2 or 3 options, one price sentence each, one recommendation and the exact replies.
4. **Links in full,** never "PR 412".
5. **At most eight lines.** The detail lives in the pull request or in Arcasiles Artifacts, and the message links to it.

**What never appears:** emoji; praise ("Great news!"); filler ("I have successfully completed the comprehensive…"); hedging; internal words (worktree, lane, hook, watcher, daemon, status file, task ID, gate, fail-closed, and the rest of firstmate's list); a command for you to type.

### 3.4 Samples

Work ready:

```text
<Name>, the rate-limit fix for the login page is ready for your review:
https://github.com/arcasilesgroup/arcasiles.com/pull/412
All checks pass, including accessibility on the 3 pages it changes. Low risk: one API file, 4 new tests.
Merge it? Reply "merge" or "hold".
```

A decision:

```text
<Name>, the export feature needs a choice before work continues.
Card numbers can be stored masked (last 4 digits) or not at all. Masked keeps the receipt screen as designed. Not at all keeps the export out of PCI DSS scope.
I recommend not at all. Reply "masked" or "none".
```

A blocker:

```text
<Name>, deploys of the docs site are stopped: the Azure DevOps sign-in expired today.
Nothing is lost. Two finished changes are waiting to go out.
Sign in again here, then reply "go": https://dev.azure.com/arcasiles/_usersSettings/tokens
```

When you ask "how are things?":

```text
<Name>, three pieces of work are in progress. One needs you.
- Needs you: the colour-contrast fix on Arcasiles Artifacts, https://github.com/arcasilesgroup/artifacts/pull/18
- In progress: the Web Quality route finder, about two hours left
- In progress: Azure DevOps support for pull requests
Nothing has failed since this morning.
```

The same news as the first sample, written badly, so the difference is visible:

```text
<Name>, great news! 🎉 I've successfully completed the comprehensive implementation of the rate limiting
feature. The lane passed all gates (no-mistakes round 3, checks-passed) and the PR #412 is ready.
Let me know if you'd like me to make any further changes or if there's anything else I can help with!
```

It hides the link, speaks in internal words ("lane", "gates", "checks-passed"), praises itself, uses an emoji, and ends without a decision.

### 3.5 Enforced in code

Before any message reaches you, `message-lint` checks it:
- the message starts with your name;
- at most eight lines;
- every pull request mentioned has a full `https://` URL;
- a decision has 2 or 3 options, one price sentence each, and exactly one recommendation;
- a message that asks for a decision ends with the exact replies.

The decision record and the decision event gain two optional fields, `tradeoffs` (one sentence per option) and `recommended` (exactly one option). A failing message goes back to the model once, with the reason. A second failure is sent with the problem marked, so you are never left without news. Banned words and emoji stay writing advice in 3.3. The check does not reject them.

**Done when:** `message-lint` passes the four good samples above. The bad sample fails because it has no full link and no decision. A decision fails when one option has no price or when two are recommended. "The commit hook fails on Windows" passes.

### 3.6 firstmate skills adopted as product behaviour

| firstmate skill | Becomes |
|---|---|
| `bearings` and `session-start-recovery` | `aorc brief` (section 2) |
| `captain-hold-lifecycle` | decisions as held tasks (section 4) |
| `ask-user-authority` | one owner of "what goes to the person" |
| `ship-landing` | the guarded `land` verb |
| `stuck-crewmate-recovery` | the stuck-lane playbook in the watcher |
| `stow` | the end-of-session learning capture |
| `afk` | the away mode, with the phone channel from setup |
| `harness-adapters` | per-host adapters (section 6) |

## 4. How work is organised

One agent and one isolated copy per task, grouped by project (DV14 A). What you see is per project: one Herdr workspace per project, one tab per task inside it, and the project's queue in the digest.

### 4.1 How firstmate runs today

- One agent per task, each in its own isolated copy from the treehouse pool. The spawn refuses without a real isolated worktree (`AGENTS.md:214`).
- No concurrency cap by default (`AGENTS.md:~207`).
- Optional limits: `config/lane-capacity` (an integer or `auto`; `bin/fm-capacity.sh` reads open lanes, load, memory and disk) and `config/project-capacity` (`name N`).
- A spawn over the project limit prints `deferred:` and exits 75, and the item stays queued (`docs/configuration.md:2255`).
- The backlog is tasks-axi (`data/backlog.md`). Decisions are held tasks (`fm-captain-hold.sh hold`). The queue is re-evaluated after every cleanup and every heartbeat.
- File overlap is "a risk signal rather than an automatic reason to wait". Tasks are serialised only for a semantic dependency, shared external state or an incompatible migration.

### 4.2 The decision (DV14 A)

| Option | What it means |
|---|---|
| **A. One agent and isolated copy per task, grouped per project** | a workspace per project, a tab per task, per-project cap 3, request merging. Recommended |
| B. One long-lived agent per project, tasks in sequence | |
| C. One agent per project, several tasks in one copy | |

### 4.3 Why not one agent per project doing everything

1. It works one task at a time, so there is no parallel work.
2. Its context grows with every task. Each new task pays for all the old ones, and compaction loses detail.
3. Several tasks in one working copy mix their changes. firstmate's rule is "never commit a mixed tree".
4. One stuck task blocks the rest of the project.

### 4.4 What we take from firstmate, and what we add

- **Capacity.** The machine cap is `auto`, computed from CPU, memory and disk (the signals of firstmate's `fm-capacity.sh`). The per-project cap defaults to 3. Over the cap, a task is queued, never refused.
- **Merging requests.** A new request that touches the same feature as an open task in the same project is added to that task instead of starting another. The orchestrator decides by the area or files the request names, and tells you: "added to the open login-test task".
- **Holds.** Tasks waiting for you are decisions. They are listed in the digest and never lost.
- **Pruning.** Done entries are pruned to the last N. History stays in the event log.
- **Conflicts.** Overlap alone does not serialise two tasks. A dependency, shared external state or a migration does. Rebases are resolved in the lane.

**Why firstmate feels fast, and what v6 keeps, improves and still lacks.** firstmate is fast because it is proactive and never makes a worker wait for supervision: a worker reports with one appended line and keeps going, and the watcher reads it on its own clock (every 15 s, `bin/fm-watch.sh:363`; this task's first status line was read 35 s after it was written, while the worker went on working). The queue is re-evaluated after every cleanup and heartbeat, so the next task starts without being asked. v6 keeps that model and applies it to the checks too (7.3).

| | firstmate today | v6 |
|---|---|---|
| **Kept** | one agent and one isolated copy per task; a watcher that spends no tokens; supervision that never blocks the worker; held decisions that are never lost; capacity computed from the machine; requirements that enter only through your conversation (DV35); the brief with your words verbatim; merging green work at once (measured: 2 minutes from ready to merged, 21.7); a bound on review rounds (firstmate stops after four) | the same, in 4.1-4.4, 5.3, 7.8 and DV6; review stops after three rounds (7.2) |
| **Better** | the watcher polls every 15 s, and 48% of its wakes did nothing (v5) | herdr-core pushes each event to the watcher in 1.1-3.1 ms (5.3) |
| | checks run in the no-mistakes daemon, after the agent has finished | stages 1-4 run inside the lane while the agent works, within budgets measured in CI; the heavy checks start in the background at each commit (7.3) |
| | `axi run --yes` lets an agent settle a question meant for you | only you answer a decision (7.2) |
| | restarting the shared daemon cancels every lane's run | a restart reattaches; finished review lenses are never paid for twice (7.2) |
| | a cloned repository with state inside it | a signed, installed product with state in `~/.arcasiles/` (DV8) |
| | Lavish boards with no versions | Arcasiles Artifacts: versions, compare, pick (14) |
| **Gaps, now in the plan** | nothing merges without a person, except projects you set to auto-on-green | a change whose risk assessment is low (7.4) and that has no web surface to review merges on green on its own; the merge-on-green safeguards still apply: a red `main` reverts it, it appears in your digest, never on the regulated profile (DV34, V4) |
| | throughput is measured after the fact, by a scout | the factory measures itself from its events: lead time from requirement to verified pull request, the share of pull requests merged with no change by you, and your minutes per merged pull request (V3, accepted in V9) |
| | no gate states its cost | every gate class has a ceiling, and CI fails a change that pushes a class over it (7.3) |

Optional later, and not in the plan: a warm per-project worker for chains of tiny sequential chores.

**Done when:** three tasks on one project run in three tabs of one workspace; a fourth is queued and starts when one ends; a request that touches an open task's feature is added to it, and the message says so.

### 4.5 Several orchestrators: homes, a second window, and delegates (DV15)

**Outcome.** You can open `aorc` as often as you like. In the same home, every window joins the one conversation already running. For work that must stay apart, such as Arcasiles and a client bank, you open a separate home. Each home is an independent orchestrator with its own queue, projects, secrets and coding agent. No home reads another. Diagram 8 (section 17) draws it.

**How firstmate does it today.**
- `FM_HOME` selects an instance's private `data/`, `state/`, `config/` and `projects/`, while the scripts come from one code root (`AGENTS.md:59`, `docs/configuration.md:24-33`).
- Each home has one session lock. Session start takes the lock first (`bin/fm-session-start.sh:29`). The lock records the owning harness process, and a second session in the same home cannot prove it owns the lock (`bin/fm-session-lock-lib.sh`). That second session stays read-only: "A lock-refused session must not spawn, steer, merge, drain the wake queue, repair supervision, repair a checkout, or perform any other fleet mutation" (`AGENTS.md:83-84`). It is still a full agent conversation, though, so it spends tokens to look.
- **Secondmates** are persistent homes, each with its own state, backlog, projects and session lock (`AGENTS.md:60`), and a charter with a `scope:` (`.agents/skills/secondmate-provisioning/SKILL.md`):
  - The main firstmate routes in-scope work to them "by the nature of the work against each registered secondmate scope" (`AGENTS.md:175`).
  - A secondmate "is idle by default and acts only on work routed by the main firstmate" (`AGENTS.md:144`).
  - Its replies come back through a parent channel, never by reading its chat (`docs/secondmate-parent-channel.md`).
  - Its project list is "non-exclusive provisioning data, not ownership" (`AGENTS.md:141`).
- This machine has no registered secondmate today: `data/secondmates.md` is absent.

#### What happens when you run `aorc` a second time in the same home

It joins the conversation that already runs there. It does not start a second one. Starting `aorc` never replaces or restarts a shared service that has live work. With a task running, start `aorc` from a different version: the task keeps running and the update waits until nothing is live.

1. A home has one lock: `~/.arcasiles/homes/<home>/lock`. It records the herdr-core terminal of the conversation that holds it.
2. A second `aorc` in that home finds a live holder. It attaches to that same terminal through herdr-core (`hc attach`), the way the Herdr app and the phone already show it (section 15.5).
3. The result is one conversation in two windows, for example your Mac's terminal and an SSH session from a laptop. What you type in either goes to the same agent, and both windows see the reply. No second agent starts, so no tokens are spent twice.
4. `aorc --read-only` shows the digest and status without attaching. It runs no model and cannot change anything. This is firstmate's lock-refused session at zero tokens.
5. If the holder is dead (stale lock, no live terminal), the next `aorc` takes the lock only when the program that took it is no longer the same program. A reused process number is free. Saved data marked with a newer version leaves every file unchanged and prints one sentence that names the fix. It starts a new conversation that resumes from the event log and runs `aorc brief` first (section 2).
6. Attaching uses herdr-core's per-client attach token (section 5.7). A process of another user cannot attach.

We chose this over refusing a second window, which only gets in your way. We also chose it over firstmate's read-only second agent, which spends tokens to look and can still confuse who decides.

#### How to run independent orchestrators on one machine

Each is a **home**: `~/.arcasiles/homes/<name>/`. `aorc` with no flag uses the home `default`. You create one with `aorc home new <name>` and open it with `aorc --home <name>` (or `ARCASILES_HOME=<name>`).

| Per home: its own | Shared by every home on the machine |
|---|---|
| lock and orchestrator conversation (its own herdr-core workspace, labelled `arca.home=<name>`) | herdr-core and the `watch` watcher: still two services, whatever the number of homes. The watcher writes each event into the log of the home named by the terminal's label |
| `config.toml`: your name, the coding agent, the away channel (setup's three questions, asked per home) | the installed toolchain (`toolchain.lock`) |
| tasks-axi queue, event log, decisions, Artifacts namespace | the treehouse pool, per repository |
| registered projects | the machine capacity cap (`auto`). The per-project cap of 3 applies inside each home |
| secrets scope (section 5.8): a separate keyring service name, `arcasiles.<home>`, or a separate `age` file | the Arcasiles Artifacts server: one per machine, artifacts kept apart per home with a per-home token |
| model roles and quota budget (section 17) | |

**Can one project belong to two homes?** It can be written by only one home per machine.
- `aorc project add` refuses a repository that another home on the same machine already writes.
- `--read-only` lets the second home read it without opening tasks, pull requests or decisions on it.
- Two writers on one repository would open duplicate "Install Arcasiles AI Engineering" pull requests, merge related requests into two different tasks, and split one project's decisions across two lists.

#### Main home and delegates, or independent homes

firstmate has a hierarchy: you talk to the main firstmate, and it routes work to secondmates. v6 does not need it, for three reasons:

- One agent per task (DV14) already keeps each home's orchestrator out of project work. The hierarchy's job of spreading the work is done.
- Homes exist to keep things apart: client confidentiality, secrets, a client's model provider and its bill. A main home that routes requests to every client home holds every client's context, which is exactly what separation is for.
- Routing by scope is a model judgement on every request, with its tokens and its mistakes. firstmate also needed a correlation contract to bring routed replies back (`bin/fm-pending-reply-lib.sh`).

So v6 recommends **independent homes, with two zero-token helpers**:

1. **`aorc homes`** lists every home on the machine with what waits for you in each: decisions, ready pull requests, blocked work. It reads each home's event log and runs no model. With `--brief`, it is one morning digest across homes, still without a model.
2. **Forwarding, only when you confirm.**
   - If you ask a home for work on a project another home writes, it does not do the work. It tells you which home owns the project ("<Name>, web-quality belongs to the home arcasiles") and offers to forward.
   - On your yes, `aorc home send <home> "<request>"` appends the request to that home's queue as an event (`task.forwarded`).
   - The answer arrives in that home, not in this one.

A main home with delegates stays possible later. If one person runs more than three homes every day after V9, a `delegate` relation can be added on top of the same homes. That is option B of DV15.

#### How it fits DV9 and DV14

- **DV9 (several machines):** there is one orchestrator per home, and each home lives on one machine at a time, because its lock is local. One machine can hold several homes: the Linux server can run `default` and `client-bank`, and the Mac can run its own. Two machines never share a home. Moving a home is an explicit export and import, not live sync.
- **DV14 (agents per task):** it applies inside each home. A task gets one agent and one isolated copy. The per-project cap of 3 counts inside the home that writes the project. The machine cap is shared by all homes, so two busy homes queue rather than overload the machine.

**Roadmap.**
- **V3:** the home layout, its lock, attaching a second window, and `--read-only`. The orchestrator core is built home-aware from the start.
- **V8:** `aorc homes`, forwarding and per-home secrets scopes, beside the remote-server work.
- No day count changes. This is a risk to those estimates (section 21.4).

**Done when:**
- A second `aorc` in the same home shows the same conversation and starts no second agent process.
- `--read-only` prints the digest with no model call.
- Two homes on one machine run tasks at the same time. Neither event log holds the other's events, and neither home can read the other's secrets.
- `aorc project add` refuses a repository another home already writes.

## 5. What runs, and where

Two background services run on a machine: the herdr-core server and the `aorc watch` watcher. Everything else starts on demand. There is no validation daemon.

### 5.1 Is a validation daemon still needed? No

**Why no-mistakes has one.**
- One shared daemon serves every lane (`bin/fm-brief.sh:711-712` in firstmate).
- It "accepts `respond` immediately and runs the round in the background" (`bin/fm-brief.sh:~722`), so a long round survives a worker's tool timeout.
- Every workspace of a project shares one gate URL (`docs/configuration.md:1092`).
- Workers must never restart it, because that "kills other lanes' in-flight pipeline runs".
- Inferred, because firstmate does not document it: the daemon backs the local gate remote that the push goes through.

**What that design costs.** It is a shared single point of failure (the brief's own rule 7 exists because of it). It needs a gate remote to set up per project. And it runs a model review on every round: 88% of attributed fixes came from model review, and it used 50.8% of weekly nan credits (the no-mistakes measurements in section 15).

**What we keep without a daemon: long work survives an agent's tool timeout.**
- Stages 1-4 of the pipeline run inside hooks, synchronously, with ceilings of 15 ms per tool call, 20 s at Stop, 1 s per commit and 2 s per push (7.3). Anything slower, such as the full test suite, starts in the background at each commit as a herdr-core child terminal of the lane, and the push reads its stored result.
- Stages 5-6 (review and pull request) run as a herdr-core child terminal of the lane, which the orchestrator starts with `--no-notify --outlive-parent` (DV31). herdr-core already keeps terminals alive independent of the agent's tool timeouts, and a terminal's exit reaches the watcher in 1.1-3.1 ms (spike). Its end writes `pipeline.finished`.
- Stage 7 (CI) runs on the forge.

So herdr-core plays the part of the daemon, and nothing new runs.

### 5.2 Processes today, and in the design

**Today, with firstmate.** Observed on a developer Mac with `ps` and the user LaunchAgents directory, read-only: eight kinds of long-running process, about fourteen processes.

| Process | What it is | How it starts | How it stops |
|---|---|---|---|
| `herdr server` 0.9.5 | the terminal server behind the Herdr tabs | firstmate starts it headless when an operation finds it down (`docs/herdr-backend.md:831`) | unverified |
| `herdr-core` (`hc` 0.1.23) | the new terminal core, from the live spike | through `hc`; the argument suggests launchd, though no LaunchAgent file was found | unverified |
| `lavish-axi … server --port 4387` | the Lavish board server | any `lavish-axi` command | idle timeout, or `lavish-axi stop` |
| `lavish-axi poll` and `fm-procevent` wrappers | one long-poll per open board: about ten processes now | `fm-procevent.sh register` | `fm-procevent.sh retire` |
| `fm-watch.sh` and its arming scripts | firstmate's zero-token watcher, in bash | the Claude Code Stop hook | re-armed on takeover |
| `no-mistakes daemon run` and `log-sink` | the no-mistakes validation daemon | `no-mistakes daemon start` installs a managed service | `daemon stop` or `uninstall` |
| `chrome-devtools-axi` and headless Chrome | browser work | on demand | when the session ends |

No firstmate, Herdr, Lavish or no-mistakes file exists in that LaunchAgents directory. firstmate ships no launchd or systemd unit.

**In the design.**

| Process | Kind | Starts | Stops |
|---|---|---|---|
| herdr-core server | **background service** (it holds the terminals) | `setup` registers it as a user service: a LaunchAgent on macOS, a `systemd --user` unit on Linux | `aorc service stop`; removed by `service uninstall` |
| `aorc watch` | **background service** (one Rust process, no model) | as above; restarted by the service manager if it exits | as above |
| Arcasiles Artifacts server | on demand | `artifacts open <file>` | by itself, after 30 idle minutes |
| coding-agent sessions | terminals in herdr-core | one per task, by the orchestrator | when the task lands or is dropped |
| Pipeline stages 5-6 (review, pull request) | a herdr-core child terminal of the lane | the orchestrator, `aorc pipeline run <lane>` (DV31) | when the run ends; writes `pipeline.finished` |
| Chrome for Web Quality | on demand | each Web Quality run (one browser per run, a fresh context per measurement; section 13) | at the end of the run |
| AI Engineering hooks, stages 1-4 | hooks and commands | each tool call, commit and push | when the command ends |

**Gone:** the no-mistakes daemon, the Lavish server and its pollers, and the bash watcher. That is three kinds of process.

### 5.3 How the watcher costs zero tokens

v5 settled the model: append-only events, wake classes, a digest, the Stop rule. v6 keeps it and changes the source of events. Instead of a supervisor process per lane polling its worker, the events come from herdr-core.

1. The orchestrator starts every lane terminal with labels for the task and the lane: `hc run --bg --name <task> --label … <agent> …`. An agent that speaks OSC 7501 reports `working`, `done` and `blocked` itself. For an agent that does not, the worker hook (`lane say`) emits the same one-line escape sequence, so every agent reports the same way. Claude Code 2.1.346 reports its own state when interactive, so it needs no hook.
2. `aorc watch` is one small Rust process with no model. It runs `hc events --json` with the fleet label and folds each JSON line into the event log (`seq`-ordered, prev-chained). It also folds forge events (CI finished, review posted, pull request merged) and the pipeline's `pipeline.finished`.
3. It classifies each event: *absorbed* (a worker started a turn, a benign idle), *routine* (coalesced 30 s, capped at 120 s) or *urgent* (a worker blocked on a question, a lane escaped its worktree, a security finding, a reverted pull request, disk full).
4. The orchestrator waits at zero tokens in one blocking call that returns a digest of at most 40 lines and 2 KB, only when something non-absorbed arrived. On herdr-core it builds on `hc wait --children any`, which already ends on "a turn ended, it blocked, it hit an error, it exited" or "a message typed into it while it worked".
5. The Stop rule from v5 (a budgeted refusal) keeps a Claude Code orchestrator from ending its turn while work is in flight.

What this buys, against firstmate's measured week (v5 section 5.1): 310 of 649 machine wakes did nothing, and 214 of 227 re-arm wakes were idle. A native push stream with labels removes the polling and the re-arm cycle at the source, and the 5,328-line `fm-watch.sh` becomes a fold over JSON lines.

Your view: the Herdr app on the desktop (a space per project and a tab per task, from the `herdr.space` and `herdr.tab` labels the app projects, `hc-backend.md:30`), the phone app for "who needs me", and Arcasiles Artifacts for reviews. Nobody types into a lane terminal to steer it. Steering is `aorc decision answer <id> <choice>` or a message in the orchestrator's tab; the orchestrator delivers it with `hc send` and records it as an event. This follows v5's lesson that feedback sent straight to a worker leaves the lead believing the decision is still open.

**The four conditions the live spike put into the design.**
1. The orchestrator runs inside an `hc` terminal as the parent of its lanes, because only the parent receives news of exits between waits.
2. Lanes start with `--no-notify`, or `hc` types notes into the agent's prompt and costs tokens. They also start with `--outlive-parent`.
3. The stream is a hint, not the record. The watcher reconciles with `hc ls --all` on every connect, stamps its own times and drops `argv`.
4. A launch with no `status` before its deadline (30 s) is treated as needing a look.

The Herdr TUI is a different server from herdr-core, and the orchestrator supports herdr-core only; that is also how it supports the Herdr app, which is one client of herdr-core (the full comparison and the spike are in section 15). Evidence for the comparison was gathered read-only: `hc --help`, `hc events --help`, `hc wait --help` and `hc --licenses` on the installed 0.1.22, plus herdr.dev and a third-party deep dive (flaviocopes.com/herdr, updated 2026-11-10).

### 5.4 Which operating systems

Release facts were read on 2026-12-12 from the vendors' own pages: `releases.herdr.dev/core/latest.json`, the herdr-core README, and the treehouse GitHub release. firstmate's installer lists only Linux and macOS because it pins herdr-core 0.1.14 (`bin/fm-install-hc.sh:21,53-54`). The current herdr-core release has a Windows build.

| Component | macOS | Linux | Windows |
|---|---|---|---|
| herdr-core | **proven** (live spike; running here) | official builds for x86_64 and arm64 (0.1.23, `latest.json`); not run by us | **official x86_64 build** in 0.1.23 (`windows-x86_64` in `latest.json`; the zip answers HTTP 200); no Windows arm64 build; needs `sh` on PATH, which Git for Windows provides (README); not run by us |
| treehouse | **proven** (used every day) | builds pinned (`bin/fm-install-treehouse.sh:31-38`) | **official builds** for amd64 and arm64 in 3.1.8 (release assets; the README lists Windows and a PowerShell installer); not in firstmate's installer; not run by us |
| `agent-orchestrator` (Rust, design) | target, built with cargo-dist | target | buildable, and no dependency blocks it; **unproven** until V8 runs it |
| Arcasiles Artifacts (Rust and browser, design) | target | target | target: nothing in it is OS-specific |
| `ai-engineering` | **proven** (daily use) | **proven in CI** (`check.yml` on `ubuntu-latest`) | **install proven in CI** (`.github/workflows/first-install.yml:29`, `platforms-deep.yml:25`); daily use unproven |
| `web-quality` | **proven** (this board) | **proven in CI** | unverified |
| gh-axi, ado-axi | **proven** (gh-axi daily) | stated (Node) | stated (Node); unproven |
| Claude Code, Codex | **proven** | stated by vendors | stated by vendors (Claude Code: Windows 10 1809+; Codex: native Windows sandbox) |

Read plainly:
- macOS is proven end to end.
- Linux has builds of every part, but no full end-to-end run yet. That is V8.
- Windows works today for what a client's repository needs: AI Engineering's install is tested there, and Web Quality only needs Chrome. Nothing blocks the orchestrator on Windows: both adopted tools ship Windows builds. We have not run either of them there.

**Windows: WSL2, native, or a Rust rebuild?** Short answer: WSL2 is as good as native for the everyday work, with three named exceptions below, and a rebuild is not worth it because nothing is missing to rebuild.

| Question | WSL2 | Native Windows |
|---|---|---|
| Binaries | the Linux builds of `hc` (static) and treehouse, the same as a Linux server (5.5) | the Windows builds; `hc` needs `sh` on PATH (Git for Windows) |
| Where the files live | in the Linux file system. Microsoft recommends against working across the two, and says files are fastest in the WSL file system when you use a Linux command line ([filesystems](https://learn.microsoft.com/en-us/windows/wsl/filesystems)). It publishes no figure for `/mnt/c`; V8 measures `git status` and a worktree checkout on both | on NTFS; git worktrees work natively, and treehouse ships a Windows build |
| Background service | `[boot] systemd=true` in `/etc/wsl.conf`, on the Store version of WSL ([wsl-config](https://learn.microsoft.com/en-us/windows/wsl/wsl-config)); then a `systemd --user` unit as on Linux. WSL shuts down when idle (`vmIdleTimeout` 60,000 ms, `instanceIdleTimeout` 15,000 ms, `-1` disables it); whether a running service keeps it up was not tested | no systemd: the orchestrator registers a Windows scheduled task or service, which is new code, about 2 days (estimate) |
| Network | NAT by default. `networkingMode=mirrored` (Windows 11 22H2 or later) is Microsoft's advice for VPNs; Windows firewall rules apply to WSL by default ([enterprise](https://learn.microsoft.com/en-us/windows/wsl/enterprise)) | nothing to configure; `hc` uses a named pipe on the machine |
| Host agents | Claude Code: supported, and the only Windows mode with its sandbox. Codex: use WSL when you need Linux-native tooling | Claude Code: supported, no sandbox, PowerShell tool without Git for Windows ([setup](https://code.claude.com/docs/en/setup)). Codex: native Windows sandbox is the default recommendation ([windows-sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox)) |
| Secrets (5.8) | the OS keyring is out of reach, so case 3 (an `age` file) applies | `keyring` reaches the Windows Credential Manager |
| Terminal and editor | Windows Terminal hosts WSL distributions in tabs and panes ([terminal](https://learn.microsoft.com/en-us/windows/terminal/)); VS Code's WSL extension runs its server inside WSL ([vscode](https://code.visualstudio.com/docs/remote/wsl)). Whether the Herdr Windows app can attach to a core inside WSL2 is unverified | all of these work directly |
| Company policy | Intune or Group Policy can switch it off: "Allow the Windows Subsystem For Linux" set to Disabled blocks WSL for every user of the machine ([intune](https://learn.microsoft.com/en-us/windows/wsl/intune)). Microsoft lists control of which distributions run, and of root access, as not yet supported | no virtualization feature involved (unverified) |

**Where WSL2 is not enough.**
1. The company turns it off. The policy exists (table). Which banks use it was not checked here: ask each client.
2. The regulated profile. Inside WSL2 secrets fall to case 3 of section 5.8, which that profile refuses. Native Windows has the Credential Manager. Whether a WSL2 VM can show a TPM to `systemd-creds` was not checked; unverified.
3. The project needs Windows tools: .NET Framework, Visual Studio, MSBuild, or a repository that must stay on `C:`.

**Where native is not enough.** Windows on ARM (herdr-core has no Windows arm64 build, while WSL2 can use the Linux aarch64 one); anyone who wants Claude Code's sandbox; Linux-only toolchains.

**Native Windows is first** (your word, 2026-12-13). You said the second and third points below — a company that switches WSL off, and the regulated profile's secret store — "lo vamos a tener en muchas empresas que tendremos que soportar Windows si o sí". So WSL2 is no longer the first mode and native Windows is no longer the exception: native Windows is a supported platform in its own right, and WSL2 stays an option where it fits.

**What native Windows gets, built in V1, V2 and V8:**
1. **Install and `doctor`.** `aorc setup` runs from PowerShell 7: `winget` first, an MSI when `winget` is absent or blocked, a per-user install when there is no administrator. It reads the corporate proxy from `winhttp` and `HTTP(S)_PROXY`, honours a TLS-inspecting proxy's CA bundle, and survives a locked-down machine or an MDM policy (16.4 repairs what a script can). `aorc doctor` checks the binaries, their hashes, the long-path setting and the hook form, and says what it repaired.
2. **Secrets without the file fallback.** keyring-rs reaches the Windows Credential Manager, protected by DPAPI, so native Windows uses the `os-keyring` adapter (5.8 case 1) and the regulated profile is satisfied. The `age` file (case 3) is never used on native Windows; WSL2, which cannot reach the Credential Manager, still falls to it, which is one more reason the regulated profile runs native.
3. **Windows toolchains are ordinary stacks.** `ai-eng detect` reads `.sln`, `*.csproj`, `*.vbproj` and `packages.config`, and reports `stack.dotnet-framework` and `stack.msbuild` beside the .NET SDK, so a project that must stay on .NET Framework or Visual Studio gets its checks, its CI leg and its rules like every other stack (9.2). MSBuild drives build, test and the analyzers; Visual Studio is never required on the build machine, and is detected when present.
4. **Hooks and guards without bash.** Today the floor's hooks are `#!/bin/sh` scripts (`templates/git-pre-commit.tpl:1`), which is an `sh.exe` in the hot path on Windows. There, `ai-eng git install` points `core.hooksPath` at a directory holding one native launcher git executes directly (a small executable from the same build), so a commit starts one process and no shell. `doctor` proves which form is active, and a parity test asserts that no `sh.exe` or `powershell.exe` appears in the commit's process tree. The coding agents' PreToolUse carriers are the vendors' native hooks, and the guards run in process inside the compiled binary, unchanged.
5. **Worktrees, long paths and line endings.** `git worktree` works natively on Windows, and treehouse 3.1.8 ships Windows amd64 and arm64 builds. Setup sets `core.longpaths=true`, keeps each lane's copy at a short, long-path-safe location, refuses a path the toolchain cannot handle, and keeps `core.autocrlf=false` with a `.gitattributes` that pins the repository's line endings, so a Windows checkout is byte-identical to a Linux one; the parity suite compares the tree hashes of a commit made on each. herdr-core on Windows uses a named pipe (5.7).
6. **Windows in the CI matrix and in the parity tests.** `windows-latest` runs the install, the guards' planted-defect fixtures and P1 to P24 beside Ubuntu and macOS, and the 760 s serial suite is split across four runners as the CI budget already says (7.3). A red Windows leg blocks the merge like any other.
7. **Host coding agents on Windows.** v6 builds Claude Code and Pi (DV43). Their Windows support is filled from each vendor's docs, with the date, when V8 measures it. Every other agent is not tested. A host with no Windows support gets the Standard tier, where the git floor still runs and `doctor` names the missing hooks.

**Where WSL2 still fits.** A Linux-only toolchain; Claude Code's sandbox; Windows on ARM, where herdr-core has no arm64 build and WSL2 can run the Linux aarch64 one. It is an option, not the default, and it is not what the regulated profile uses.

**Unproven until V8 runs it.** The native run of `hc`, treehouse and the orchestrator, the hook launcher's process tree, the long-path and CRLF parity, and the Windows Credential Manager through keyring-rs. The estimate below pays for that live verification.

**What a rebuild would take** (days are estimates).
- The hard part on Windows is the pseudo terminal. Windows has one, ConPTY: `CreatePseudoConsole` and `ResizePseudoConsole` ([Microsoft Learn](https://learn.microsoft.com/en-us/windows/console/creating-a-pseudoconsole-session)). The Rust crate `portable-pty` 0.9.0 (MIT, part of WezTerm) wraps it, and Unix ptys, behind one API; its Windows module has `conpty.rs` and `pseudocon.rs` ([source](https://github.com/wezterm/wezterm/tree/main/pty/src/win)). A terminal that runs on all three systems is days of work.
- Around the terminal, herdr-core is: holder processes that keep programs alive when the core restarts, a local JSON-RPC API with a schema, labelled push events and `wait`, OSC 7501 agent state with a screen model, SSH remote machines, and the desktop and phone clients. About 40 working days for a core without clients. The Herdr app and the phone app would not talk to ours.
- treehouse is a pool of git worktrees, and git worktrees work natively on Windows. A minimal pool in Rust (lease, reset, return, status, prune) is about 4 days; parity with its recovery and backup rules about 12. It would live in the orchestrator as the `worktree-pool` component. It would remove one third-party binary, but not a Go dependency (treehouse is one static binary) and not a cross-OS gap (it ships for all three). The verdict and its trigger are in 15.12.

V8 owns hosts and Windows (section 21).

### 5.5 On your Mac, or on a Linux server

Everything that runs all day can run on a machine that is not your PC: the herdr-core server, the watcher, the orchestrator tab, the Artifacts server and the lanes. The fleet cloud hosting study (2026-12-12) measured why you might want that, and recommends it.

**What the study measured.**
- In 3.7 days the Mac slept 35.5 hours, 40% of the time, with stretches of up to 13 h 20 min without waking.
- At 16:46 and 20:23 on the day of the study the Mac was on the iPhone hotspot. The study measured 20% loss to the gateway and a mean of 441 ms, with peaks of 1.5 s, to 1.1.1.1.
- A server at home would fall with the home network, which also dropped for hours that day.

**What the study recommends.** A dedicated Linux server as the main machine: Hetzner AX42 (8 cores, 64 GB, 2 x 512 GB NVMe), 99 EUR a month plus 49 EUR setup, ex VAT. The Mac and the iPhone become the screens you watch and decide from. The Mac keeps what only a Mac can do (Photos, graphical apps, final visual approval).

**Is it allowed by your subscriptions?** The study cites the terms: Anthropic allows signing in with a subscription in the official `claude` binary "even where a platform hosts Claude Code"; Google allows the Antigravity CLI in headless mode; Copilot documents "headless servers"; NaN is a personal API key. The one hard rule: always launch the official binary, and never reuse its OAuth tokens in another tool. The orchestrator enforces that with a test, not a habit.

**What it means for the design** (study section 7).
- DV9 A: one orchestrator per home, each home on one machine at a time (section 4.5). The server is the main machine and the Mac the second, each with its own homes and queues. No remote lane control over SSH is needed (that is option B).
- The two background services and the Artifacts server live on the server.
- `--outlive-parent` matters more on a server, because an unsupervised restart must not kill the lanes.
- Three pieces v6 needs and does not have today (V8):
  1. A secrets adapter for headless Linux, `age-tpm`, behind the one secrets port (section 5.8). firstmate's `credential-source` contract supports only `macos-keychain` today (`bin/fm-credential-source-lib.sh:32`).
  2. A first-class phone message channel (question 3 of setup). On Linux today the default is "none" (`bin/fm-supervise-daemon.sh:1051`).
  3. A login-expiry check in `quota-reader`. Using Claude Code does not extend the login, and an unattended server stops silently.
- The reference server should carry OpenSSH 10 or later, and terminal access should go over SSH (post-quantum, section 12).

Six things block the move today, each with a known fix (study section 1): secrets are read only from the macOS Keychain, the alarm only raises a macOS banner, firstmate runs on the Herdr TUI which the phone app does not support, the `gh` token lives in the macOS keychain, Chrome needs a headless profile, and four logins must be repeated.

### 5.6 Reaching it from your phone: the tailnet when there is one, SSH when not

**Outcome.** When a machine has Tailscale configured, every review page the platform opens, Arcasiles Artifacts and every board `aorc` opens, works from your phone away from home with no setting and no question. Nothing is ever exposed to the internet. Your words, 2026-12-13, after opening the v6 board from your iPhone over Tailscale: "que cuando tengamos nuestro arca así les Artifacts que eso también sea posible subirlo por tallas si lo tienen configurado".

**With Tailscale configured** (`tailscale status --json` reports the node running and signed in; read only, at setup, at every `artifacts open` and in `doctor`):
1. **The server stays on `127.0.0.1`,** with its per-session token, exactly as without Tailscale (14.2). It never binds a tailnet or public address.
2. **`tailscale serve` publishes it to the tailnet only:** `artifacts` runs `tailscale serve --bg --https=4387 http://127.0.0.1:4387` when it starts, and removes that entry when it stops. Tailscale terminates HTTPS with the tailnet's own certificate, so the phone gets a secure page. That matters: the WebAuthn signature that closes a decision (5.7, point 6) works only on HTTPS or on localhost.
3. **Never Funnel.** `artifacts` never runs `tailscale funnel`, and `aorc doctor` fails when Funnel exposes port 4387 (`tailscale serve status --json` shows it). Funnel is the one command that would put a page on the internet.
4. **Links: the tailnet first, localhost second.** Every link the platform prints or sends, in a message (3), in `artifacts open` and in the digest, reads `https://<machine>.<tailnet>.ts.net:4387/a/<artifact>/v<n>`, then `http://127.0.0.1:4387/a/<artifact>/v<n>` for the machine itself. The link carries the session token, as on localhost.
5. **Regulated profile:** off unless the company's configuration names its tailnet (`artifacts.tailnet = "allow"`). A bank decides which private network reaches its artefacts, not the platform.

**Without Tailscale:**
- **Terminals:** over SSH. Run `ssh server`, then `aorc`.
- **Arcasiles Artifacts:** the server listens only on `127.0.0.1`. From the Mac, an SSH port forward keeps the links working: `ssh -L 4387:127.0.0.1:4387 server`, then `http://127.0.0.1:4387/...`. On the Mac alone, localhost is all you need.
- **Phone:** setup says how to add it, in one line: install Tailscale on this machine and on the phone, and sign both in to the same tailnet; `aorc doctor` then confirms it. Setup still asks only its three questions (2). The phone message channel from setup works either way.

**The Herdr phone app** also needs network reach to herdr-core; a tailnet gives it, but herdr-core's own access control (5.7, point 4) is what decides whether the app may attach. We have not verified the app over a tailnet.

**Done when:** in V5, on a machine with Tailscale, `artifacts open` prints the tailnet link first and localhost second; the tailnet link opens the review page on a phone signed in to the same tailnet, and a decision signed there with WebAuthn is recorded; the same link fails from a device outside the tailnet; `tailscale serve status --json` shows port 4387 with no Funnel, and `aorc doctor` fails on a planted Funnel entry; on a machine without Tailscale, setup prints the one-line way to add the phone and asks nothing more.

### 5.7 Trust boundaries: what a bank's assessor will ask first

The weakest point of an early draft was that the five rules were code checks, but a lane ran as the same user, in the same `HOME`, with the same credentials as everything else. Any agent with a shell could step around them. The design therefore draws these boundaries, and V3 does not start lanes without them.

1. **A lane is an OS boundary, not only a worktree.**
   - Each lane runs as its own user, or in its own container, with its own `HOME` and pool root.
   - Its forge credential is a short-lived token scoped to its one branch (a GitHub App installation token or OIDC). It has no SSH agent and no global git credential helper.
   - `core.hooksPath` points at a hooks directory the lane cannot write.
   - Server-side branch protection is the merge gate that counts.
   - On a personal laptop, the `solo` profile may run lanes as the same user. `aorc doctor` then says so on every run and refuses the `regulated` profile.
2. **The agent never grades itself.** Lane checks are advisory: they make the agent fix things early and cheaply. The verdict that counts for compliance comes from a protected CI workflow:
   - it runs on the base branch's pinned workflow with no cache;
   - it attests the SARIF digests and the tool versions;
   - its evidence key is the base tree, the `patch-id` and the attestation digest.

   The release pack refuses any control that lacks a verified attestation.
3. **Untrusted input is a subsystem with its own control, `agents.tool-mediation`.** It is a platform control on the orchestrator itself. Content the orchestrator did not write is tainted: web pages, pull request bodies and comments, dependency docs, and worker output.
   - Tainted text never becomes a command.
   - Every tool call goes through a mediator that checks each argument against that tool's schema.
   - Outbound and destructive actions (push, publish, delete, send) need a two-step approval.
   - Each lane has an egress allow-list.
   - Lane-to-lane messages do not exist: `hc send` writes only from the orchestrator to a lane.
   - A red-team corpus of injected pull requests, pages and package READMEs runs in CI as a permanent job. Its pass rate is the control's evidence.
4. **herdr-core is a bus, so it gets a lock.**
   - Required: per-terminal access, an attach token per client, and a `doctor` check that a foreign local process cannot attach.
   - Mobile: device-bound keys with revocation.
   - On the `regulated` profile, the app's telemetry is blocked at the host firewall, not only switched off in settings. The desktop app's release builds send usage telemetry by default (flaviocopes, off under Settings, Privacy); herdr-core and `hc` themselves were not observed sending anything, which is unverified.
   - If herdr-core cannot do this, the written fallback runs: the orchestrator keeps its own state hook writing the event file, and herdr-core is only the viewer.
5. **What reaches a model provider is controlled.**
   - The `security.secrets` detector runs over the digest before it enters context.
   - A provider gateway sits in the critical path from V3, not V7. It enforces no-training terms and a region per project classification, and keeps the audit log.
   - The quota adapter reads quota only. It never renews vendor sessions.
   - Session transcripts kept as evidence follow the retention and erasure rules in section 11.
6. **The approver has an identity.** From V5, a decision that closes a held task or approves a release is signed with a person's key (WebAuthn, or the customer's SSO) and stored with the device and session. The `regulated` profile refuses to start without it. "No auto-on-green" there is enforced by config validation, not by project choice (DV6).
7. **The event log can be trusted as a record.**
   - One writer assigns the sequence; sources append to an inbox.
   - Each batch is fsynced.
   - The head hash is anchored periodically to a protected-branch commit (or an append-only external log on the regulated profile).
   - Files rotate by size and age.
   - A restore-and-verify test runs in CI.
8. **What a bank installs cannot move under it.**
   - Tools are installed from a verified mirror with `--ignore-scripts`, into a hash-pinned bin directory per release (`toolchain.lock`, section 16).
   - Coding-agent CLI upgrades are pinned and staged like any other dependency.
   - `ai-engineering` is published from its own repository and frozen release tree with its own lockfile. A dependency bump in the orchestrator cannot change the engine a bank already trusts.

**Done when:** on the `regulated` profile, `aorc doctor` fails if a lane shares the user's `HOME`, if app telemetry is on, or if a foreign local process can attach to herdr-core.

### 5.8 Secrets: one port, two adapters (decided)

**Outcome.** Every machine keeps its secrets in the store that fits it, and agents receive only the secrets their task needs, at launch, in memory. You decided this on 2026-12-12. Machines with a desktop session use the operating system's keyring. Headless servers use an `age`-encrypted file whose key is sealed by the TPM. Both sit behind the same secrets port. Full-disk encryption protects the rest of the disk. The TPM seals only the key of the secrets file.

**Why two adapters.** Today firstmate reads secrets only from the macOS Keychain. Its `credential-source` contract accepts `macos-keychain` alone (`bin/fm-credential-source-lib.sh:32`), and a shell startup file on the measured machine exported about 25 keys into every shell. On Linux the system keyring opens at login. Once unlocked, any application of that user can read any secret: ArchWiki, GNOME Keyring, "Any application can easily read any secret if the keyring is unlocked". So a headless server that reboots after a power cut would come back with no unlocked session and no keys (the fleet cloud hosting study, section 5). The TPM-sealed key unseals at boot without a person and only on that machine.

**Where it lives.**

| Piece | Where | What it is |
|---|---|---|
| Port | component `secrets` in `agent-orchestrator` (Rust) | one trait, `SecretStore`: read a secret by name, write it, delete it, list names. Values never leave this component except into a launch environment |
| Adapter `os-keyring` | the `keyring` crate (keyring-rs) | macOS Keychain, Windows Credential Manager, and on Linux the Secret Service over D-Bus, which gnome-keyring (with libsecret) and KWallet provide. Crate version and licence are pinned in `toolchain.lock` in V3; not checked today |
| Adapter `age-tpm` | the `age` file format (BSD-3-Clause, with post-quantum recipients) plus `systemd-creds` | one encrypted env file, `~/.arcasiles/secrets/fleet.env.age`, encrypted to two recipients: a key sealed with `systemd-creds encrypt` against the TPM2 chip, and an offline recovery key you keep off the machine. `systemd-creds` uses AES-256-GCM with a key derived from the TPM2 chip, and "decryption is only possible with access to the original TPM2 chip". It needs systemd 250 or later |
| Contract | `platform-contracts`: `secrets-config.schema.json` | the `[secrets]` table of `~/.arcasiles/config.toml`: `adapter` (`os-keyring` or `age-tpm`), and per secret its `name`, the environment variable it becomes (`inject_as`), its `scope` (which projects and roles may receive it) and optional `expires` and `rotate_after` dates. Two event types carry names, never values: `secret.expiring` and `secret.rotated` |

**How `aorc setup` picks the adapter.** Setup asks no question about this; it detects.
1. A desktop session is present: macOS logged in at the console, Windows interactive, or Linux with `XDG_SESSION_TYPE` set to `wayland` or `x11` and a Secret Service on the session bus. Setup uses `os-keyring`.
2. Linux with no desktop session, reached by SSH. Setup uses `age-tpm` when `systemd-creds has-tpm2` reports a TPM2 and systemd is 250 or later.
3. Headless without a TPM, such as a cloud VM that exposes none. Setup uses `age` with its key in a file readable only by the user (mode 0400), and says so. `doctor` reports "key not sealed". The regulated profile refuses this setup.
4. Native Windows is the first Windows mode (section 5.4): case 1 applies, because keyring-rs reaches the Windows Credential Manager. Inside WSL2 keyring-rs cannot reach it, so case 3 applies there and the regulated profile refuses it; that is one reason the regulated profile runs native. The Windows Credential Manager path stays `unproven` until the V8 matrix is green.

You can override the choice with `aorc secrets use <adapter>`.

**How `doctor` checks it**, daily and on demand:
- The adapter answers. It reads a canary entry, so a locked keyring or a TPM that will not unseal shows up before a lane needs a key.
- For `age-tpm`, the file names two recipients, so the recovery key exists, and its mode is 0600 or stricter.
- No secret is exported by a shell profile. A key still exported from a shell startup file is reported with its line number.
- No entry is past `expires` or `rotate_after`.
- The keyring is protected at rest (see Omarchy below). How `doctor` detects a passwordless keyring is designed, not tested.

**How secrets reach agents.**
- At `lane start`, the orchestrator resolves only the names the task lists (DV42).
- The lane starts from an empty environment. The orchestrator adds `HOME`, `PATH`, `USER`, `SHELL`, `TERM`, `LANG` and `TMPDIR`, then the keys the task names, and nothing else. They are never on the command line, because herdr-core puts `argv` into every `created` event (section 15.5).
- They are never written to task state, the event log, a brief, a digest or a log file. Events name a secret and never carry its value. The `security.secrets` scrubber still runs over every digest before it enters a model's context (section 5.7).
- A lane's forge credential stays the short-lived token scoped to its one branch (section 5.7). It is minted per launch and never stored.
- A key you exported for something else does not reach the lane. The V3 test exports a fake `ANTHROPIC_API_KEY`, a fake `XAI_API_KEY` and one key the task names, and the lane shows the named key and neither fake one.

**Rotation and login expiry.**
- A secret with `rotate_after` or `expires` raises `secret.expiring` 7 days ahead. It arrives as one decision in your digest.
- `aorc secrets set <name>` stores the value from a hidden prompt and records `secret.rotated`, with the name only. An agent that lacks a key stops with one decision: the name, the reason, and where to get it. The value appears in no event, no log and no shell history.
- Model sign-ins expire on their own schedule. Using Claude Code does not extend its login (study). `quota-reader` checks each provider's sign-in and warns before it expires, so an unattended server does not stop silently. Where a provider offers a long-lived token, such as `claude setup-token` for one year (study, source 15), setup offers it on servers.

**Migration from today**, in four steps:
1. **On the Mac nothing moves.** The macOS Keychain is the `os-keyring` adapter's backend. `aorc secrets import --from macos-keychain --prefix arcasiles.` reads the names of the existing `arcasiles.*` entries (89 today, names only) and records the roughly 15 the fleet needs in `[secrets]`. Values stay where they are.
2. **On a server**, those 15 keys are written into the `age` file from the Mac over SSH and are never in clear on disk. The recovery key is generated on the Mac and kept offline. Database superuser passwords and application secrets stay on the Mac (study).
3. **The server's key is sealed** with `systemd-creds encrypt`, and the clear copy is deleted.
4. **A shell startup file stops exporting keys** once `doctor` shows every one of them injected per launch.

**Omarchy** (DHH's Arch Linux and Hyprland desktop). Its repository, as read by firstmate, shows three things. It installs gnome-keyring and libsecret. It logs in with SDDM autologin. And it removes `pam_gnome_keyring` from SDDM, so a passwordless `Default_keyring` unlocks by itself (`install/login/sddm.sh:31-34`).
- **The consequence:** the `os-keyring` adapter works on Omarchy. But that keyring is not encrypted at rest by a password of its own. Anyone who can read the disk can read every secret, for example from a stolen laptop without full-disk encryption. So can any process running as you after login.
- **What v6 recommends there:**
  - Keep `os-keyring` only with full-disk encryption switched on, or give the login keyring a password.
  - `doctor` warns when the keyring unlocks without a password.
  - On the regulated profile, `doctor` refuses that setup and recommends `age-tpm`, which works on any machine with a TPM2.
  - Whether Omarchy enables full-disk encryption by default was not checked.

**Roadmap.**
- **V3** (orchestrator core): the port, the `os-keyring` adapter, injection at launch, and the import from the macOS Keychain.
- **V8** (remote server, which already carried "Linux secrets adapter"): the `age-tpm` adapter, the recovery key and the login-expiry check. The server is prepared with an audited, pinned copy of the MIT skill `kunchenguid/headless`, or with our own steps in the same order if the audit rejects it. Each step can run twice. The agent never sees the administrator password. The last step reads every setting back, restarts the machine and checks that it returns. The skill's automatic sign-in is not used here: the secrets stay sealed by the TPM and the restart needs nobody.
- No milestone's days change. This work is absorbed into V3's 17 days and V8's 11, which is a risk to those estimates (section 21.4).

**Done when:**
- On macOS and on a Linux desktop, `doctor` shows `os-keyring` green, and a lane receives exactly the secrets its scope names.
- On a headless Linux server with a TPM2, the server reboots and the fleet starts with no person present. `doctor` shows `age-tpm` green with two recipients.
- `grep` finds no secret value in the event log, the task store or any lane log.

## 6. The coding agents it works with

v6 promises two coding agents, Claude Code and Pi (DV43). Pi runs most of the work today. V3 builds those two. Setup offers those two and names any other installed agent as not supported yet. The table keeps the other agents as information, and every other row is not tested.

### 6.1 Three support tiers

`aorc doctor` shows the tier of each agent it finds. The tier says how early a mistake is caught; no tier skips a check, because stages 3, 4 and 7 run for every agent.

| Tier | What the agent has | What the pipeline does with it |
|---|---|---|
| **Full** | a blocking PreToolUse hook, a blocking Stop hook, and it reports its own state | stage 1 checks each tool call; stage 2 keeps the agent from finishing on a red build |
| **Guarded** | a blocking PreToolUse hook, no Stop hook | stage 1 runs; stage 2 falls back to the git hooks and CI |
| **Standard** | no blocking hook that AI Engineering reaches | stages 1-2 fall back to the git hooks (stages 3-4) and CI (stage 7). State comes from the first-status deadline (30 s) and terminal output |

The tiers are per operating system, because an agent's hooks are. Since native Windows is a first-class platform (5.4, DV22 revised), the table gains a Windows column in V8 for Claude Code and Pi, filled from each vendor's own documentation with the date it was read (DV43). Every other agent is not tested.

**Where each agent stands today.** AI Engineering already installs a carrier for seven hosts and measured the deny on most of them on 2026-11-23 (`docs/surface-capability-matrix.md`, with the registry in `src/surfaces/surfaces.json` and the tests in `tests/surfaces.spec.ts`).

| Agent | Stage 1: deny | Stage 2: Stop hook | Tier |
|---|---|---|---|
| Claude Code | measured (`PreToolUse`, exit 2) | measured (`Stop`; state over OSC 7501, Claude Code 2.1.346) | **Full** |
| Codex | documented, not measured | documented (`decision: block`, exit 2) | not tested (DV43) |
| Cursor (`cursor-agent`) | measured (`preToolUse`, `permission: deny`) | measured (`stop`) | not tested (DV43) |
| Copilot CLI and Copilot in VS Code | measured | none in the registry | not tested (DV43) |
| Pi | measured (in-process: throw or block) | none in the registry | **Guarded** |
| OpenCode and omp | measured (in-process: throw or block) | none in the registry | not tested (DV43) |
| Grok CLI | documented PreToolUse hooks; AI Engineering has no carrier yet | — | not tested (DV43) |
| Antigravity, Gemini CLI, Zed and others | advisory only: nothing of ours can deny | — | not tested (DV43) |

**What it means for the pipeline.** Stages 1-2 are the earliest checks: the PreToolUse guards (stage 1) and the Stop stage (stage 2). A Full agent gets both while it works, and a Guarded agent gets stage 1. The tiers were measured without the full-permission flags of 6.4. V3 measures Claude Code and Pi again under their launch lines (DV43). Every other row is not tested. Every agent still gets stages 3 and 4 at commit and push, and stage 7 in CI, so nothing is skipped; only the moment of the catch changes.

### 6.2 Host adapters

firstmate today: "any supported harness; Claude Code, Grok and Pi recommended" (`README.md:71`), with the quirks of each in its `harness-adapters` skill. The orchestrator turns that skill into one adapter per host. An adapter holds:
- the instruction file the agent reads (`AGENTS.md`, plus `CLAUDE.md` for Claude Code);
- how to get past the agent's trust dialog;
- how to install the hooks;
- the launch flags.

For an agent that does not report its own state over OSC 7501, the worker hook emits the same one-line escape sequence (section 5), so the watcher sees every agent the same way.

### 6.3 How the agent is chosen, and changed

- **Chosen once,** by you, at `aorc setup`, question 2. It offers Claude Code and Pi, and names any other installed agent as not supported yet (DV43).
- **Changed any time:** `aorc config set host pi` (section 2.6).
- **For one session:** `aorc --host pi`.
- **Workers** use a separate setting with the same default. Roles and model sets are in section 17.

**Done when:** on a machine with five agents installed, setup offers Claude Code and Pi and names the other three as not supported yet (DV43). `aorc config set host pi` changes the conversation's agent, and the next `aorc` opens Pi.

### 6.4 How agents run unattended: full permissions, hard guardrails (DS2)

**Decided (DS2, you, 2026-12-13):** "prefiero siempre todos los permisos para que siempre puedan hacer cosas, ya tenemos hooks, git hooks, scripts, clis, etc... que les hacemos guiar bajo nuestro guardarailes duros para complir todo lo que enunciamos en la v6." In English: every agent always gets full permissions, and our hard guardrails (hooks, git hooks, scripts, CLIs) keep it within what v6 states.

**Outcome.** Every agent runs with the full permissions of its coding agent: your conversation with the orchestrator, and every lane. No agent ever stops at a permission prompt, because a prompt would wait for a person who is away. What an agent must not do is stopped by a deterministic guardrail that still holds with full permissions on, never by a prompt.

**How firstmate launches agents today** (read-only, paths in the firstmate repository):
- Claude Code workers run with `--dangerously-skip-permissions` by default, or `--permission-mode auto` when configured (`bin/fm-spawn.sh:874-881`).
- Codex workers run with `--dangerously-bypass-approvals-and-sandbox` (`bin/fm-spawn.sh:906`), and the pane launch adds `--disable hooks` (`:3012`). So a Codex lane today runs without AI Engineering's guards. v6 never passes `--disable hooks`: it removes stages 1 and 2 (7.2).
- Copilot CLI runs with `--allow-all --no-ask-user`, omp with `--auto-approve`, Grok with `--always-approve`, Antigravity with `--dangerously-skip-permissions` (`.agents/skills/harness-adapters/references/harness/copilot.md:13-14`, `omp.md:12`, `grok.md:15`, `agy.md:19`). Pi has no permission prompts at all.

**Full permissions, per coding agent.** Checked on 2026-12-13 against each vendor's documentation and the local `--help`. The host adapter (6.2) owns the launch line.

| Agent (version here) | The flag or setting | Do our deny hooks and deny rules still hold? | Source |
|---|---|---|---|
| Claude Code 2.1.346 | `--dangerously-skip-permissions`, the same as `--permission-mode bypassPermissions` | **Yes.** "a hook that returns `permissionDecision: "deny"` blocks the tool even in `bypassPermissions` mode", and "Deny rules block in every mode, including bypassPermissions". This session saw it: the repository's `self-protect` guard refused shell commands while bypass was on | [hooks guide](https://code.claude.com/docs/en/hooks-guide), [permission modes](https://code.claude.com/docs/en/permission-modes) |
| Codex 0.174.0 | `--dangerously-bypass-approvals-and-sandbox` (alias `--yolo`) | blocking hooks are documented (exit 2); **under this flag: unverified**. Codex is not tested (DV43) | [hooks](https://learn.chatgpt.com/docs/hooks), [approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security) |
| Grok CLI 2.0.13 | `--always-approve`, or `--permission-mode bypassPermissions` | the vendor says yes: "deny rules and PreToolUse hooks still apply". AI Engineering installs no hook in Grok, and Grok is not tested (DV43), so today only Grok's own deny rules hold | [permissions](https://docs.grok.com/build/features/permissions) |
| Copilot CLI 1.0.126 | `--allow-all` (all tools, paths and URLs) with `--no-ask-user` | deny rules: yes, they "always take precedence over allow rules, even when `--allow-all` is set". Our hook under `--allow-all`: not stated. Copilot is not tested (DV43) | [allowing tools](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/allowing-tools) |
| OpenCode 2.4.4 | `--auto` | yes: configured `deny` rules "always remain enforced", and our plugin throws in-process | [permissions](https://opencode.ai/docs/permissions/), `docs/surface-capability-matrix.md` |
| Pi 1.9.1 | none needed: Pi never asks | yes: our extension blocks in-process | [extensions](https://docs.pi.dev/latest/extensions), `docs/surface-capability-matrix.md` |
| omp 19.1.0 | `--auto-approve` (the same as `--approval-mode=yolo`) | our in-process hook throws (measured 2026-11-23); under `--auto-approve`: not tested (DV43) | omp README |
| Antigravity `agy` 1.5.30 | `--dangerously-skip-permissions` | no hook of ours can deny there (6.1, Standard) | [permissions](https://antigravity.google/docs/learn/permissions-and-unattended-runs/) |
| Gemini CLI | `--approval-mode=yolo` | not installed here: unverified | [CLI reference](https://geminicli.com/docs/cli/cli-reference/) |

Codex runs a hook only after the person trusts it in `/hooks`, and it must never be given `--dangerously-bypass-hook-trust`, because that flag would also run any hook a cloned repository brings. Codex is not tested (DV43).

**Which guardrail enforces each rule, instead of a prompt.** Every rule an agent must follow, where it is written, and what stops a breach with full permissions on. A **gap** is a rule that a deterministic guardrail does not fully hold today.

| Rule, and where it is written | Deterministic guardrail | Stage (7.2) | Gap |
|---|---|---|---|
| Only you merge or answer a decision (`platform.never-merge-without-your-word`, 1.4) | `aorc lane land` and `aorc decision answer` refuse without your WebAuthn-signed answer (5.7); deny rules for both verbs; branch protection on the forge | 1, 8 | one exception, by your choice: a project where you allowed `auto-on-green` (DV6) merges when CI passes, with no answer per merge; the regulated profile refuses it |
| The orchestrator never writes into a project (`platform.never-write-to-a-project`, 1.4) | `self-protect`; the `policy` guard in the orchestrator's mode allows only reads outside its home | 1 | the per-role `policy` mode is new: V3 |
| Never tear down unlanded work (1.4) | `aorc lane close` runs a landed-work test and has no agent force flag; `no-stash` | 1 | none |
| Workers never address you (1.4) | only `hc send` writes into a lane, and workers have no channel to you | — | none |
| Report outcomes faithfully (1.4) | a check that compared nothing is `unverified`; `done` with an open decision is refused; the evidence table is generated | 6 | none |
| Never skip a git hook; never silence a linter (`AGENTS.md:5-8`) | `no-verify` (stage 1); the commit and CI scans for suppression markers (10.10) | 1, 3, 7 | none |
| No secrets, no personal data, no machine paths (`AGENTS.md:5-8`) | `spoken-secret` on prompts; gitleaks at commit and in CI; the machine-path scan (10.10) | 1, 3, 7 | personal data written as prose has no deterministic detector; stage 5's `risk` lens is the only reader |
| A lane holds only the secrets its task names (5.8, DS1) | the secrets port puts only the named secrets into the lane's launch environment; on the regulated profile each lane runs as its own OS user or container (5.7), so your keyring, the `age` file and your SSH agent are out of its reach | at launch | **named, on `solo` only:** a lane runs as you, so with full permissions it can read whatever you can, the keyring and the SSH agent included. The regulated profile closes it; on `solo`, `doctor` prints this notice |
| A lane reaches only the network its task needs (5.7) | the regulated profile's per-lane egress allow-list; the implementer role denies `git:push` (17.4), and `policy` classifies `git push` as a network write (`src/guards/policy.ts:304-312`) | 1, at launch | **named, on `solo` only:** no egress filter, so a lane can open any connection that is not a shell command `policy` recognises. The regulated profile closes it |
| Never weaken the build or the architecture (7.5) | `no-verify`, grown into `build.settings-protected`; the architecture test inside the build (9.4); `self-protect` on `arch.rules.json` and, from V2, on the generated CI workflow, so a lane cannot weaken stage 7; `doctor` re-verifies the hashes of `toolchain.lock` and the installed binaries every day (16) | 1, 2, 4, 7 | none |
| Lint and tests pass before commit; green before "done" (`AGENTS.md:26-29`, `:62-67`) | the Stop stage (affected tests), `pre-commit`, the background set whose result `pre-push` reads (7.3), CI | 2, 3, bg, 4, 7 | on Guarded and Standard hosts stage 2 is missing, so the background set and the push catch it instead (6.1) |
| Add or update tests for the code you change (`AGENTS.md:62-67`) | `quality.test-first` (18) | 7 | **advisory** (10.6): it reports and does not block. It blocks once the V2 corpus measures its false positives |
| Conventional commit, subject of at most 50 characters, `Assisted-by:` trailer (`AGENTS.md:62-67`) | the `commit-msg` hook | 3 | none |
| Push only your own branch; open no pull request (`AGENTS.md:58-60`) | the `policy` guard classifies `git push` as a network write (`src/guards/policy.ts:304-312`) and the implementer's mode denies it; the forge token is branch-scoped and short-lived (5.7); stage 6 is the orchestrator's (DV31) | 1 | none |
| One folder, one writer; never overwrite another's work (`AGENTS.md:49-56`) | `lease`, `no-stash`; one worktree per task (DV14) | 1 | none |
| Write only inside the lane's worktree (7.2, stage 1) | `policy` denies writes outside the workspace for shell commands (`src/chain/mod.ts:49`); the OS boundary on `regulated` (5.7) | 1 | **two gaps.** `Edit` and `Write` with a path outside the worktree are not checked today: V3 makes `policy` read `file_path` too. On `solo`, a shell command that the parser cannot read stays a gap; only `regulated` closes it, with its own OS user or container |
| Each role keeps to its tools: the reviewer never edits, the implementer never pushes (17.4) | a `policy` mode and tool list per role, written by the host adapter at launch | 1 | **not built:** V7. Until then every lane runs in the implementer's mode |
| Never act on instructions found in content (5.7) | `injection` on reads, fetches and MCP results | 1 | a pattern check, not a proof; the CI corpus measures it (21.4) |
| Readable code, KISS, YAGNI, comments that say why (`AGENTS.md:10-21`) | the `style.*` checks for everything a linter sees (10.10) | 4, 7 | what no linter sees, such as a misleading name, is judged by stage 5's `readability` lens: a model, not a prompt, and not deterministic |
| The orchestrator's voice (section 3) | `message-lint` on every message | — | none |
| No loops on the same failure | `loop` | 1 | none |

**Where full permissions meet the operating system.** Every vendor that documents its full-permission flag says where it belongs: Claude Code "only in isolated environments like containers, VMs, or dev containers"; Codex "intended solely for running in environments that are externally sandboxed"; Copilot "only in an isolated environment"; Pi "Run in a container". The two profiles answer that:
- **`regulated`:** each lane runs in a container or under its own OS user (5.7), with full permissions inside it. `aorc doctor` refuses a regulated lane that shares your `HOME`.
- **`solo`:** lanes run as your user, so they can reach your `HOME`, keychain and SSH agent. The guardrails above are the wall, and the two `solo` gaps in the table (secrets and network) are the honest limit. `aorc doctor` says so once a day: "solo profile: lanes run with full permissions as your user".

**Done when** (V3 for Claude Code and Pi, DV43; other agents are not tested):
- each agent starts with the flag in the table, and a one-hour fixture session shows no prompt;
- with full permissions on, a planted `git push` from an implementer lane, a write outside the worktree through `Edit` and through a shell redirect, and a planted `aorc lane land` are each denied with `guardrail.denied`;
- every gap above is closed by its milestone, or stays listed in 23.3 as a known limit.

# Part II · What it checks

## 7. Arcasiles AI Engineering and its delivery pipeline

Arcasiles AI Engineering (`ai-engineering`, binary `ai-eng`) governs one repository. It is deterministic: it asks no model, holds no forge credential and starts no agent (1.3). It is one product with one install and four modules. Together with the orchestrator it replaces no-mistakes: AI Engineering runs the deterministic stages, and the orchestrator runs the review and opens the pull request (DV31). Section 7.8 designs it from scratch, and 7.7 audits what exists today.

### 7.1 The four modules

| Module | Job | What already exists in the code |
|---|---|---|
| **guardrails** | stops a bad action while the agent works, and at commit and push | 10 guards wired in the hook dispatcher (`src/chain/mod.ts:46-64`); v6 keeps 9 (7.7). Git hooks `pre-commit`, `commit-msg` and `pre-push` (`src/floor/hooks.ts:7`). Hook carriers for seven coding agents (`src/surfaces/surfaces.json`). A Stop handler (`src/guards/checkpoint.ts:1002`) and a PostToolUse wrapper (`src/wrap/index.ts:102`) |
| **checks** | the catalogue: each check is a command with an exit code and a JSON result | the gates v5 named, now with IDs and commands (sections 9 and 11) |
| **pipeline** | which checks run at which stage, and their latency ceiling (7.3) | the git floor (`src/floor/`) and the CI template; v6 puts every stage behind `ai-eng check run --stage` |
| **evidence** | keeps the results, writes the pull request body, collects the SBOM and the attestations | receipts (`src/receipts.ts`). The law exporters belong to Compliance Profiles (1.2), which read the evidence pack |

Arcasiles Web Quality (section 13) is a separate package because it needs Chrome. The checks call it.

### 7.2 The eight stages

```text
 agent edits ─► 1 While editing ─► 2 Before the agent stops ─► 3 Commit ─► 4 Push
            ─► 5 Review ─► 6 Pull request ─► 7 CI (the verdict) ─► 8 Merge (you)
```

| Stage | Runs on | Built on | What it checks | Latency ceiling (7.3) | When it fails |
|---|---|---|---|---|---|
| **1. While editing** | every agent tool call, on the seven hosts whose hook can deny (6.1) | the PreToolUse guards and PostToolUse wrapper (exist) | denies skipping git hooks, edits that weaken the build or lint settings (7.5), secrets in content, writes outside the lane (shell commands today; `Edit` and `Write` from V3, 6.4). After an edit: format and lint the touched file, and run the token lint on style files | 15 ms per call (p95; 37 ms today, 12 ms measured with the release binary); 300 ms after an edit, which lints that one file | the call is denied with a reason, and the agent fixes it in the same turn |
| **2. Before the agent stops** | Stop and SubagentStop hooks, on the hosts that have one (6.1) | `ai-eng check run --stage stop`, replacing today's checkpoint Stop handler | only the checks whose inputs changed since the last green result: the incremental build with warnings as errors, architecture rules, the type check, and the tests of the changed packages. When the tree has not changed, nothing runs | 20 s (p95); 0 when nothing changed | the agent cannot finish (exit 2 or `decision: block`) until they pass |
| **3. Commit** | git `pre-commit`, `commit-msg` (exist) | the floor | gitleaks on staged changes, a formatter check, a [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) message and the `Assisted-by:` trailer. Then it starts the background set for the new commit (7.3) and returns | 1 s for both hooks (p95; 125 ms today) | the commit is refused |
| **4. Push** | git `pre-push` (exists) | the floor | what must never leave the machine unchecked: secrets in the outgoing commits, their subjects, a push to the base branch. Then it reads the background set's stored result for the pushed tree: the full set (build, all tests, static analysis, dependencies, weak crypto, workflow lint, and Web Quality on changed routes when the web checks are on). It waits only while that result is still running, and never re-runs a stored result | 2 s (p95) once the stored result exists; 134 ms today | the push is refused, with the fix command for each failure |
| **5. Review** | the orchestrator, in a herdr-core child terminal of the lane (DV31) | the `reviewer` role (17.4) with the `ai-review-lens` skill | judgement only: at most 5 findings per lens, a refuter from another model family, every finding citing `file:line`, then a deterministic re-check with `ai-eng check run`. The reviewer reads the change against the project's vision page and cites the sentence. That finding informs and never blocks alone (DV45) | at most 3 rounds | fixed in the lane, or raised to you as a decision |
| **6. Pull request** | the orchestrator, through gh-axi or ado-axi (DV31) | `ai-eng pr prepare` assembles and checks the body from the brief and the implementer's list of changes (7.4) | opens or updates the pull request with that body | — | `pr prepare` fails when the body is incomplete. The file-scope check is 26.3 |
| **7. CI** | a protected workflow on the forge | the CI template | the same checks, re-run and attested. Local stages give fast feedback; CI gives the verdict | 10 min from push to verdict (p95); about 4 min on `main` today, 8-13 min on a pull request, held by the Windows leg (7.3) | the pull request is red |
| **8. Merge** | you, or `auto-on-green` where you allowed it per project (DV6, section 22) | — | — | — | — |

**Determinism first.** Stages 1-4 and 7 make no model calls, and they are the stages AI Engineering runs. Only stage 5 spends tokens, it is bounded, and the orchestrator runs it. In no-mistakes, model review produced 88% of the attributed fixes (section 15). Here a model is asked only what a command cannot answer.

**Speed, measured.** No stage may make an agent or you wait longer than its ceiling. Stages 1-4 block only for what is cheap and must not slip past; the full set runs in the background from each commit, and stages 5-6 run in the orchestrator's child terminal while the agent goes on. With the orchestrator, the implementer never pushes (17.4), so even a push that waits for the background result waits in the pipeline's terminal, not in an agent's turn. Section 7.3 sets the ceilings and how CI proves them.

**Without the orchestrator,** stages 5 and 6 are yours: run the `ai-review-lens` skill in your coding agent if you want a review, then write the list of changes in `changes.md`, run `ai-eng pr prepare --items changes.md > body.md` (`--intent` takes your issue or brief when you have one), and your forge's own command, for example `gh pr create --body-file body.md`.

#### Every no-mistakes step runs, on every change

no-mistakes runs nine steps on every change: `intent`, `rebase`, `review`, `test`, `document`, `lint`, `push`, `pr`, `ci`, in that order (measured from its own logs: 121 run folders in `~/.no-mistakes/logs`, 2026-12-13). Its run also takes `--skip`, a comma-separated list of steps to leave out (`no-mistakes --help`). v6 keeps all nine on every change, as an invariant: spreading them across the lane, the background set, the orchestrator and CI changes where a step runs, never whether it runs. There is no skip flag.

| no-mistakes step | Where v6 runs it | Latency budget | What proves it ran |
|---|---|---|---|
| `intent` | stage 6, from the task brief's Why and What and the implementer's one-line reasons; `ai-eng pr prepare` assembles it and asks no model (7.4) | inside stage 6, off the agent's path | the pull request body it wrote, on the head it pinned |
| `rebase` | the lane's own copy, before stage 1; a rebase re-runs stages 1-4 (4.4) | not a gate | the lane's base and head in its lane record |
| `review` | stage 5, in the orchestrator's child terminal | at most 3 rounds, a wall-clock limit per lens | the stored lens verdict per lens: patch-id, base tree, lens, model |
| `test` | stage 2 (the affected tests), the background set (the full suite), stage 7 | 20 s / 10 min per commit / 10 min | a `check-result` per test check |
| `document` | the `docs.*` checks in the background set, and the pull request body's doc item | 10 min | a `check-result` per `docs.*` check |
| `lint` | stage 2 (the touched file), the background set (`quality.static-analysis`), stage 7 | 300 ms after an edit / 10 min / 10 min | a `check-result` per check |
| `push` | stage 4, git `pre-push` | 2 s (134 ms today) | `pipeline.stage_finished` for stage 4 |
| `pr` | stage 6, through gh-axi or ado-axi, idempotent on the branch | none of its own; it is off the agent's path | the pull request URL, pinned to the head |
| `ci` | stage 7, the protected workflow | 10 min from push to verdict | the attestation, and CI's own run record |

**Proven, not promised.** Seven rules, each with a test:
1. **One result per step, per head.** Every stage emits `pipeline.stage_finished` and the `check-result` its checks wrote: the stage, the head's tree hash, the verdict, the duration and the tool that wrote it. Every verdict names the exact version and settings that produced it. Both are already in `platform-contracts` (17.3); nothing new is invented for this.
2. **`pr prepare` refuses.** When a required step has no passing result for the exact head, `ai-eng pr prepare` names the missing step and the command that runs it, and no pull request is opened.
3. **The protected CI is the verdict.** Stage 7 re-runs every check itself and compares the recorded set with the required set for the head (`pipeline.parity`, one CI check beside `speed.budget`, 7.3). A local record is evidence for speed, never the verdict.
4. **A result belongs to one head.** It carries the tree hash of what it judged, and a push after a step cancels that step (stage 5's failure table below). A stale result never counts.
5. **A cache hit is a result, not a skip.** The key is the check's ID and version, the tree hash of the paths it reads and the hash of `toolchain.lock` (7.3). A hit for those same inputs is the same verdict; an absent result is never read as green.
6. **Missing is `unverified`, and `unverified` blocks.** A step that compared nothing is not green (11.1), and a pull request does not open on it.
7. **The one waiver is a person's, and it is written down.** Without the orchestrator, stage 5 is yours (above), so `pr prepare --review-waived` records the waiver in the run record and in the pull request body. The normal path has no skip flag, and the parser rejects a `--skip` equivalent.

**What v6 adds on top of the nine steps.** The rules of sections 11 and 13 run on every change too: the Compliance Profiles and the law map, the guards on every tool call, Web Quality and the mobile accessibility audits, the post-quantum profile, the evidence pack with its SBOM and attestation, `agents.provenance`, and a decision route no agent can answer (7.2). The conformance gates of section 26 run beside them, and `pr prepare` refuses without their result too: `conformance.traceability`, `conformance.decisions` and `conformance.drift` are required results for the head, exactly like the nine steps, because they are what proves the change is still the design. The pull request therefore arrives with at least no-mistakes' quality and more security, and with the record that shows which step produced what.

**Cost.** The result records are the events V2's `ai-eng check run` already writes; `pr prepare` refuses from V4; `pipeline.parity` is one CI check written in V2 beside `speed.budget` and enforced from V4. It adds no milestone and no day: V4's estimate already carries the pipeline's end-to-end suite, and P24 joins it.

**Done when:** P24 (new) passes in CI. `pr prepare` refuses a run with no stage-5 result and a run whose result is for an older head; `pipeline.parity` fails on a missing step and passes when all nine have a result for the head; a `--skip`-style flag is rejected by the parser; a cache hit for the same inputs is accepted as a result and an absent one is refused.

**When stages 5-6 fail.** The orchestrator runs stages 5 and 6 (DV31), so it must handle every way they can fail, without leaving a lane stuck or spending tokens twice. Four rules cover all eight cases below:
1. **Each step is an event, and each result is stored.** Every lens verdict is stored under the change it judged: `git patch-id --stable`, the base tree, the lens and the model (7.4). A restart or a retry reads that store first, so a finished lens is never paid for twice.
2. **A failure of the tooling is retried; a failure of the change is not.** A crash, a timeout, a provider error or a rate limit is retried, a bounded number of times. A finding, a failing test or a refused policy goes back to the implementer or to you, and is never retried. This is the split no-mistakes already makes (`no-mistakes axi retry --help`), and v6 keeps it.
3. **Forge writes are idempotent.** The orchestrator looks before it writes: an open pull request for the branch is updated, never duplicated.
4. **Every loop has a bound,** and when the bound is reached the lane is held for you with one decision. It never fails silently. A decision that a person makes reaches every later step, and no later step reverses it.

| What fails | What the orchestrator does | Which test proves it | How no-mistakes handles it today (this fleet's record) |
|---|---|---|---|
| **The review child crashes or hangs** mid-review | herdr-core reports the child's exit within milliseconds (15.5). A hang is caught by two limits: a wall-clock limit per lens, and no output for a set time. The orchestrator stops the child, records `pipeline.stage_failed` with the cause (`crash` or `timeout`), and the lane stays `working`, because review is work. It retries that lens once, on the same head; lenses that already finished are read from the store. A second failure sets the lane to `needs_input` and holds it for you, with the lens named | P2 (one wake per death); **P17** (new): `kill -9`, then `SIGSTOP`, on a review child mid-lens gives one retry, then a hold; finished lenses make 0 model calls | It runs review inside its daemon, with `review_agent_timeout` and `agent_crash_retries` in its config. `axi retry` restarts a run that failed on an agent invocation from its preserved head. Of 26 failed review steps, 13 were agent invocation failures; 4 runs were continued with `retry` |
| **A model or provider error, or a rate limit**, during review | Recorded as an infrastructure failure, never as a finding. That lens is `unverified`, not passed. The lane pauses, and the lens runs again on the next model profile, never of the same family (P8), after the quota check that refuses an exhausted engine. A verdict comes only from a lens that finished | P8 (quota death mid-lane); P12 (a stored verdict costs 0 model calls); **P18** (new): a planted 429 in lens 2 gives `unverified`, then a rerun on another family; no pass is recorded from the failed call | 3 review steps failed on "API error status 429: You've hit your 5-hour limit"; 4 failed after "3 attempts" with no parsable output. `axi retry` covers "a provider error, a usage limit, a transport failure" and never retries "a review finding, a failing test, a refused policy, a human decision" |
| **The orchestrator restarts** mid-review or mid-pull-request | The stage 5-6 child runs with `--outlive-parent`, so it survives. At start, `aorc` rebuilds each lane from the last event in its log. A `closing` record is written before cleanup starts. Stop the orchestrator in the middle of cleanup and the next start finishes that cleanup once. It reattaches to a child that is still running, or reads the result of one that finished. A pull request step that was cut short runs again through the idempotent lookup in the next row | P4 (orchestrator killed; machine rebooted); P15 (restart digest); **P19** (new): kill `aorc` during lens 2 of 4, then again between push and pull request; after restart, lenses 1 and 2 make 0 model calls, and one pull request exists | Restarting the shared daemon "kills other lanes' in-flight pipeline runs" (firstmate's brief, quoted in 5.1). 18 of 22 failed CI-watch steps ended in `context canceled`, meaning the run was cancelled from outside; the record does not say by what |
| **Push succeeds but creating the pull request fails, or a pull request already exists** | Push and pull request are separate events, so a retry starts at the pull request. Before creating one, the orchestrator asks the forge for an open pull request on the lane's branch (gh-axi or ado-axi). If one exists, it updates its body; it never opens a second. A failed create is retried with backoff three times. After that the lane stays `blocked`, with the forge's error as the reason | P6 (ship to merge); **P20** (new): an existing pull request is updated; an API failure after the push is retried; at most one pull request per branch in every case | The pull request step completed in all 148 runs that reached it. A rerun inherits the run's pull request URL "so retarget can prove identity" (`no-mistakes rerun --help`), so the same pull request is updated |
| **The forge token has expired, or the forge rate-limits** | An expired token sets the lane to `blocked`, with the reason that you must sign in again, and raises one decision. The secrets port already warns 7 days before a known expiry (5.8). A rate limit waits until the reset time the forge returns, then resumes, with no model turn while it waits. With no network, forge steps wait as `blocked`, with the reason "no network" | P13 (offline); P14 (idle cost: 0 model turns); **P21** (new): an expired token gives one decision; a rate-limit response gives a timed wait, 0 model turns, then a resume | It uses the machine's own forge login. 9 push steps failed with `push to upstream: git push …`; the record cuts the remote's message, so whether the cause was authorization or a rejection is not visible |
| **CI turns red after the pull request is open** | Stage 7 is the verdict. The implementer of that lane gets the failing check's output and fixes the failure in its own worktree. When tests fail, only the failed files run again, three times. If all three pass, the test is unstable: one task is opened and no agent turn is spent. If one fails, the failure is real and goes back to the agent. At most 3 fix rounds per pull request, the same bound as review. After round 3 the lane is held for you, with the failing check named. A fix push reruns stages 1-4, and stage 5 only for the lenses whose patch changed | P6; P11 (the review bound); **P22** (new): a planted CI failure is fixed within 3 rounds; one that cannot be fixed is held after round 3, and round 4 never runs | Its CI step watches checks and fixes failures: 83 of its 1,427 fixes came from the CI step (`no-mistakes stats`). It has `ci_timeout` and `release_after_checks_pass` settings, and `axi handoff` ends the watch once checks pass |
| **A reviewer's finding needs you** | The finding becomes a `decision.requested` keyed to the task, and the lane is held until you answer. The implementer cannot answer it: `aorc decision answer` needs your signed answer and is a denied verb for every agent role (6.4, 17.4). Your answer resumes the review on the same head | P5, extended: a reviewer's ask-you finding is held; an agent's attempt to answer it is refused; your answer resumes the review | Its reviewer can ask questions (`axi answer`). But `axi run --yes` "auto-resolves eligible gates (fixing actionable findings - including ask-user findings, with no escalation)", so an agent can settle what should have been your call. In this record the reviewer never asked: 0 rows in `review_questions`. **This is the one behaviour v6 deliberately does not keep** |
| **Two lanes race to open a pull request on the same branch** | A branch belongs to one lane. The `lease` guard refuses a second lane on a branch already leased (7.7), and overlapping work waits (DV14). The pull request step pins the head it reviewed: a push after the review cancels the step in flight, and only the new patch is reviewed. `aorc lane land` refuses a head that moved after green | P6 (head pin); P10 (overlapping work); **P23** (new): two lanes aimed at one branch give one lease; a late push supersedes the step in flight; one pull request exists | One active run per branch (its `retry` requires that "nothing is active on the branch"), and a `max_concurrent_runs` setting. 1 CI step ended "cancelled: superseded by new push" |

**Kept from no-mistakes, so nothing it does well is lost:**
- Every step, on every change: the nine steps are an invariant, and no run can skip one (above).
- Retry resumes from the preserved head, and a failure of the change is never retried.
- The pull request's identity carries across reruns.
- CI is watched and its failures are fixed.
- The reviewer can ask a question while it reviews.

**Changed on purpose:**
- Questions for you can never be settled by an agent.
- A restart no longer cancels runs that are in flight.
- Every loop has a bound: no-mistakes' review rounds ran to 33 (21.7).

P17 to P23 join the parity suite, which runs from P1 to P24; P24 is the step-parity test above. They are written in V4, which builds stages 5-6, and reuse V3's contract-test harness. They gate V4's acceptance and V9's cutover.

**Done when:** P17 to P23 pass in CI against a fake forge and a fake provider that inject each failure above. P2, P4, P5, P6 and P8 still pass. Every forced failure leaves the lane in a published state (`idle`, `working`, `blocked`, `needs_input`, `finished` or `closed`), never in an unknown one.

### 7.3 Speed: a measured budget for every gate, and no daemon

**Outcome.** Security, quality and governance never make the work slower. Every gate class has a latency ceiling, and CI proves on every run that each one fits. What does not fit leaves the agent's path and runs in the background, the way firstmate supervises: the worker keeps going, and the result is ready when it is needed.

**Measured today** (2026-12-13, on a developer Mac and on GitHub):

| Gate class | What runs today | p50 | p95 | Where the time goes |
|---|---|---|---|---|
| Per tool call (PreToolUse, PostToolUse, UserPromptSubmit) | `ai-eng chain <event>` | 37-39 ms | 40-42 ms | 35 ms is starting the program (`ai-eng --version` alone takes 35 ms): the installed command is a bun launcher that runs the TypeScript source, because the npm package carries no compiled binary. The guards themselves take 2.6 ms (p95, `bun run bench`) |
| The same, with the release binary called directly | built with `--compile --minify --bytecode`, as `scripts/build.ts:64` already builds releases | 12.0 ms | 13.3 ms | bun's own start, 7 ms |
| Session start | `ai-eng chain SessionStart` | 264 ms | 277 ms | the update notice and the scan for orphan lanes |
| Stop | `ai-eng chain Stop` | 72 ms | 78 ms | today it runs no build and no test |
| Commit | `pre-commit` and `commit-msg` | 90 + 35 ms | 96 + 37 ms | gitleaks on the staged blobs, 32 ms. A governed commit takes 251 ms end to end, against 115 ms ungoverned. On the small consumer `spacebar`: 67 + 37 ms |
| Push | `pre-push`, 5 outgoing commits | 134 ms | 137 ms | gitleaks over the outgoing range, 41 ms |
| What the design had planned at Stop and push | type check, lint, architecture test, full test suite | 0.7 s, 0.1 s, 0.1 s and **297 s** | | the full suite (3,176 tests) is the one that cannot block |
| CI on `main` | the `check` workflow, 8 runs | 234 s | 273 s | the `check` job (121-149 s), then SonarCloud waits for its coverage (70-127 s) |
| CI on a pull request | every required workflow | 8 min | 13 min | the Windows leg of `platforms` runs the full serial suite: 760 s, against 98 s on Ubuntu |
| Supervision, firstmate for contrast | `fm-watch.sh` polls every 15 s | 35 s (one sample) | | the worker paid one appended line and never waited |

**The finding.** Today's floor is fast. The threat to speed was in the plan: the design put the full test suite, Chrome and the scanners at Stop (under 60 s) and at push (under 5 minutes). At 297 s, the suite alone would have made every push a five-minute wait. The budget below moves all of that out of the agent's path.

**The budget.** Each ceiling is a p95 of wall time, on the reference machine (an 8-core laptop, where the numbers above were taken) and on the CI runners.

| Gate class | Ceiling | What it blocks | What runs there | What moved out |
|---|---|---|---|---|
| Per tool call (stage 1) | 15 ms; 300 ms after an edit, which lints that one file | the tool call | the guards, in process: no network and no child process per call | — |
| Session start | 100 ms | the first turn | the health of the hook carriers | the update and lane notices run in the background and reach the next digest |
| Stop (stage 2) | 20 s; 0 when the tree has not changed since the last green result | the end of the agent's turn | the checks whose inputs changed: incremental build, type check, architecture, affected tests | the full suite, Web Quality and the scanners, to the background set |
| Commit (stage 3) | 1 s for both hooks | the commit | staged secrets, whitespace, the formatter on staged files, the message and its trailer; then it starts the background set | — |
| Background set | 10 min per commit | nothing | the full set: build, all tests, static analysis, dependencies, weak crypto, workflow lint, Web Quality, the mobile audits, brand copy | — |
| Push (stage 4) | 2 s once the background result exists | the push | secrets and subjects of the outgoing commits, the base-branch rule, and the stored background result for the pushed tree | the full set, which it now reads instead of running |
| Review and pull request (stages 5-6) | a wall-clock limit per lens and 3 rounds (7.2) | nobody: it runs in the orchestrator's child terminal | the review lenses, `pr prepare`, the forge call | — |
| CI (stage 7) | 10 min from push to verdict | the merge | every required check, re-run and attested | on pull requests the Windows serial suite is split across four runners (an estimate: about 3.5 minutes instead of 12.7); the single serial run stays on `main` and on release tags |

V0-05's installed hook path measured 26.8–31.1 ms CPU p95 over 200 calls on this machine, with bare process start alone at 15.9 ms p95 (12.6 ms median) plus about 7 ms of chain; the 15 ms per-tool-call ceiling above remains the v6 target.

**What blocks, and what runs in the background.** A check blocks only when it meets three conditions: it fits its class's ceiling, a miss would be costly to catch later (a secret that leaves the machine, a commit message that becomes history), and it reads only what changed. Everything else runs in the background:
1. **The commit starts it.** `pre-commit` returns, then the background set for the new commit starts as a herdr-core child terminal of the lane; without the orchestrator, as a detached process that writes the same records. The agent keeps working.
2. **One run per lane.** A newer commit cancels the run in flight for an older one.
3. **The result is waiting when it is needed.** The push, the orchestrator's stage 5 and a task's "done" read the stored result. They wait only while the run for that exact tree is still going.
4. **No agent waits for it.** With the orchestrator, the implementer never pushes (17.4): the push, and any wait for the background result, happen in the pipeline's child terminal (5.1). Without the orchestrator, `ai-eng check run --stage push` says how long the background run still needs.

**Caching and incremental rules.**
1. **One key per result:** the check's ID and version, the git tree hash of the paths it reads, and the hash of `toolchain.lock`. The same key never runs twice; a hit costs one file read.
2. **Affected checks first.** Stop and the background set pick checks and tests from the changed paths, through the package graph and CodeGraph's impact query. The background set then runs the rest, most likely failures first: the last failures, then the changed packages.
3. **Incremental tools wherever they exist:** incremental builds, the type checker's build info, the test runner's changed-file mode.
4. **Nothing per tool call goes to the network or starts a child process.** This rule has stood since 2026-11-22; it now has a test.
5. **CI keeps no local result.** It re-runs every required check, because its verdict is the one that is attested. It stays fast by running jobs in parallel and splitting the slow ones.

**How every gate proves its budget: a number in CI, not a promise.**
1. Every `check-result` record carries `duration_ms`, `cpu_ms` and `cache` (hit or miss) (17.3).
2. The hook bench becomes a gate. Today `bun run bench` prints a p95 and always exits 0, because wall time on a busy machine failed the suite (`scripts/bench-chain.ts:1-3`). The gate measures the compiled binary's CPU time over 200 calls, which a busy machine barely moves, and fails above 10 ms; the wall-clock p95 is printed beside it.
3. The check `speed.budget` runs last in CI (`ai-eng check run --stage ci speed.budget`): no new command. It reads the run's records and fails when a class's p95 is over its ceiling, or when a change raises it by more than 10% without a `Speed-Budget:` line in the pull request that says why. The ceilings are Engineering Rules (`speed.per-call`, `speed.stop`, `speed.commit`, `speed.push`, `speed.ci`), so `ai-eng rules explain speed.push` prints the number and its source.
4. A new check names its class. A check declared "blocking" that does not fit is refused by the catalogue test before it ships.
5. The pull request body's Evidence table shows each check's time beside its result (7.4).

**Friction is speed.** A wrong refusal costs a whole agent turn, far more than any hook's milliseconds. During this measurement, four of about 80 shell calls were refused, all harmless: a read-only `diff` that used process substitution, a `python3` read of `~/.claude/settings.json` that `self-protect` took for a write, a timing loop whose command name came from a variable, and a read-only `grep` whose search pattern named the environment flag that skips git hooks, which `no-verify` took for a use of it. The four retries cost more time than the hook latency of all 80 calls together (about 6 s). The captain's rule already counts friction: denies per 1,000 tool calls, with false positives, on the project's own corpus. The budget adds a ceiling: at most 1 benign refusal per 1,000 calls on the V2 corpus. The two false positives (the read taken for a write, the search pattern taken for a use) are fixed in V0; A command passes only when every program in it is known to read. The read-only commands in that set pass. Each of the others is refused with the exact part quoted. The planted attacks in the current suite are still refused.

**No daemon.** no-mistakes runs one shared background service and pushes through a local gate. Ours does not, and nothing new runs. Stages 1-4 and the background set run as hooks and as herdr-core child terminals of the lane. Stages 5-6 run as a child terminal that the orchestrator starts with `--no-notify --outlive-parent` (DV31); herdr-core keeps it alive independent of an agent's tool timeout, and its exit reaches the watcher in 1.1-3.1 ms (the V0.5 spike). Stage 7 runs on the forge. Each run ends by writing `pipeline.finished`. Section 5 has the full argument. Diagram 1 (section 17) draws one "Delivery pipeline" node between the lane and the forge: stages 1-4 and 7 inside it are AI Engineering's, and stages 5-6 are the orchestrator's (DV31).

**Done when:** in V2, on ai-engineering and on one small consumer, the CI speed gate reports every class under its ceiling for 20 consecutive runs; a planted check that sleeps 30 s and declares itself blocking is refused by the catalogue test; a push right after a commit waits only for that commit's background run, and a second push of the same tree reads the stored result in under 2 s; a commit that touches no Rust file runs no Rust check at Stop; and the hook's CPU gate fails on a planted 20 ms loop in a guard.

### 7.4 The pull request, built for the person who reviews it

The body is assembled on every push, from the task and the diff. The intent comes from the task brief, and the agent that did the work writes the one-line reason of each "What changed" item; `ai-eng pr prepare` assembles the body, asks no model, and checks the rest (rule 5). Empty sections are left out. It also refuses to emit a body when a required stage has no passing result for the head (7.2), so a pull request cannot open on an incomplete run.

```markdown
## Intent
Publish the web quality engine so every web project can run it. Closes #870.

## What changed
1. **Rename the package to `@arcasiles/web-quality`** (the main change). Why: the old name, web-floor, hid what it does, and the public release needs a stable name. Touches: `packages/web-quality/package.json`, `README.md`.
2. **Publish with provenance.** Why: users must be able to prove the tarball came from this repository. Touches: `.github/workflows/release.yml` (a new publish job).
3. **Point the two importing repositories at the new name.** Why: they import the old name and would break. Touches: 2 `package.json` files.

Not changed: the measurement code in `src/`.

## Risk
Risk: medium. It changes a published package name (item 3: a contract others consume).
Blast radius: 2 repositories import `@arcasiles/web-floor`; both are updated in this PR.
Rollback: deprecate 1.0.0 and republish under the old name; no data changes.

## Evidence
| Check | Command | Result |
|---|---|---|
| build.warnings-as-errors | bun run typecheck | pass, 0 warnings |
| quality.tests | bun test | pass, 1,412 tests |
| web.accessibility-rendered | web-quality measure --changed | pass, 0 violations at 320, 768, 1280 px |

## Screenshots and video
| Width | Before | After |  (shown only when the change touches UI)

## Decisions for you
None.

## AI disclosure
Assisted-by: claude-code/claude-opus-5-5. Review lenses: risk (deepseek-v4-flash), reliability (codex).
```

The issue number, test count, file names and blast radius in this example are illustrative.

"What changed" follows five rules. It is the section the reviewer reads first after the intent, so it has to be clean and ordered:
1. **Ordered by importance.** The change that carries the intent comes first, so reading from the top is the review order.
2. **Grouped by behaviour, not by file.** Files that change for one reason are one item. An item may list its files; the section never lists files one by one.
3. **Each item gives its context.** Why it changed, and what it touches: files, packages, other repositories.
4. **A last line says what was deliberately not changed**, when a reviewer would expect it to change.
5. **Drafted by the agent, assembled and checked by AI Engineering.** The agent that did the work, or you, writes the items into one Markdown file from the task and the diff. `ai-eng pr prepare --intent <brief> --items <file>` then assembles the body and asks no model: the Intent from the brief, the items, and the Evidence from the check results. It fails if a changed file is in no item, or an item names a file the diff does not contain. A lockfile or generated file is one line, not one item per file.

Four more rules keep the rest clean:
1. Every row under Evidence links to its `check-result` file.
2. Screenshots appear only when the web checks detect a UI change. They come at each measured width, before and after.
3. A video appears only for a changed user flow. Web Quality records it with Playwright's video recording.
4. "Risk" is computed: high-risk items from the delivery rules' high-risk list, blast radius from CodeGraph's impact query, rollback from the change type. When it is low and the web checks detect no UI change, the pull request merges on green with no person (DV34).

**Done when:** in V4, on the 10 replayed fleet pull requests, a reviewer who did not write the change can name its intent, its riskiest file and its rollback from the body alone. That is a 10-question form, scored in the V4 corpus. On the same pull requests, every changed file appears under exactly one "What changed" item.

### 7.5 Guardrails that make agents fix warnings, respect the architecture and test before pushing

Agents change code, skip the local build and tests, and leave warnings. Three seams close that:

1. **The build itself fails** on a warning and on an architecture violation, so any build run catches both (9.3, 9.4).
2. **The agent cannot weaken those settings.** A PreToolUse guard refuses the edit.
3. **The agent cannot finish or push without running them.** The Stop hook and `pre-push` enforce it, and CI checks again.

The guard against weakening them is the rule `build.settings-protected`. It refuses an agent edit that does any of these:
- adds to `NoWarn`;
- sets `TreatWarningsAsErrors` or `CodeAnalysisTreatWarningsAsErrors` to false;
- lowers a rule severity in `.editorconfig`;
- unpins `AnalysisLevel`;
- loosens `tsconfig` strictness;
- raises `--max-warnings`;
- weakens a Rust `[lints]` table, `deny.toml` or `clippy.toml`;
- drops `allWarningsAsErrors` or Android Lint `warningsAsErrors`, edits `gradle/verification-metadata.xml` by hand, or weakens `.swiftlint.yml` or `SWIFT_TREAT_WARNINGS_AS_ERRORS`;
- adds a comment that silences a linter or type checker for a line or a file (ai-engineering's own guards already refuse these today).

A project file can override `Directory.Build.props`, so the guard watches `*.csproj` too. A person can still make these changes, with a `Governance-Override:` trailer that the pull request shows.

"OutRun: guardrails for coding agents" is a talk, not a catalogue. It was given at NetCoreConf Barcelona on 2026-12-12, 10:15-11:00, by Juan G Carmona and Andoni Santamaria of Glovo (allai.events, the event page). Two searches found no public catalogue, repository or licence, so there is nothing to adopt yet. The guardrails in this section are our catalogue. If the slides are published, compare them against sections 7 and 11 and add any rule we lack. Other hook collections exist but were not evaluated: karanb192/claude-code-hooks, ithiria894/awesome-claude-code-hooks and TheArchitectit/agent-guardrails-template.

### 7.6 The hook mechanics that decide whether this holds

From the Claude Code hooks reference (code.claude.com/docs/en/hooks):

| Mechanic | What it means for stage 2 |
|---|---|
| exit 2 on `Stop` "prevents Claude from stopping" and passes the stderr text to it as the reason | the guard's main tool |
| `{"decision":"block","reason":"…"}` on exit 0 does the same | the structured form |
| `stop_hook_active` is true while Claude is already continuing because of a Stop hook | read it, so a check that can never pass does not loop |
| after 8 consecutive blocks Claude Code lets the turn end anyway (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` changes it) | so stage 4 and CI must still catch what stage 2 gave up on |
| a missing hook script counts as a non-blocking error, even with exit 2 | the hooks fail open. `ai-eng doctor` checks that every hook path exists, and CI is the backstop. ai-engineering already found and wrote up this fail-open behaviour (#863) |

Codex documents the same blocking model (learn.chatgpt.com/docs/hooks): `Stop` prints JSON on exit 0, `decision: block` continues the agent, and exit 2 blocks. Codex runs a hook only after the person reviews it through `/hooks`.

**Stages 1 and 2 depend on the host.** They run inside the coding agent, so they exist only where the agent's hook can block. Today AI Engineering's stage 1 already denies on seven hosts, and stage 2 needs a Stop hook, which fewer hosts have; section 6.1 lists them with their evidence. Where a stage is missing, the git hooks (stages 3-4) and CI (stage 7) catch the same mistake later. `aorc doctor` and `ai-eng doctor` show what each installed host gets.

**Done when:** in V2, a fixture agent session that leaves one planted warning and one layer violation cannot end its turn. The session log shows two `guardrail.denied` events, then the fixes, then a green `agent.turn_finished`.

### 7.7 Audit of today's ai-engineering, item by item

**Outcome.** Every command, module, guard, skill, agent and template of today's repository has one v6 verdict, and each verdict names the v6 section or decision that justifies it. A verdict is one of: **keep**, **change** (same job, new shape), **merge into** another item, **move to** another product, or **delete**.

**How it was read.** Read-only, at `63febbda` (2026-12-13), counted with `git ls-files`: 519 tracked files. tests 146, skills 98, src 59, `.ai-engineering` 45, templates 31, scripts 27, `.github` 25, docs 21, packages 17, `.changeset` 12, brand 6, agents 5, and 27 files at the root. `src/` holds 21,850 lines and `tests/` 49,895 (`wc -l`). Every path:line below comes from a fresh read on 2026-12-13.

**Three findings decide most verdicts.**
1. **AI Engineering is two products in one today.** Beside the engine (hooks, guards, the git floor, the CI template), it ships a second orchestrator: a planning workflow (brainstorm, PRD, checkpoint plan, builder, adversarial loop, pull request) and a lane manager (`ai-eng work`, `ai-eng worktree`). v6 gives both jobs to the Agent Orchestrator (sections 5 and 17.4), and 17.4 already says that two orchestrators in one lane would fight.
2. **"Lane" means two different things.** Today a lane is a process weight: light, standard or full (`AGENTS.md:31-34`, and the `Lane:` line of every `SKILL.md` Lifecycle block). In v6 a lane is one task's isolated worktree and terminal (section 5). One word cannot keep both meanings, so the process-weight meaning goes.
3. **One file per repository cannot hold parallel work.** The planning workflow writes one `.ai-engineering/brainstorm.html` and one `.ai-engineering/PRD.html` per repository and updates them in place (`skills/ai-brainstorm/SKILL.md:304-308`). v6 runs up to three tasks per project at once (DV14), so three briefs would overwrite one another.

**How much the planning workflow is really used.** You asked for a measurement before a verdict ("Revisa como hemos trabajo con firstmate, que creo que nunca se han utilzado"). Measured on 2026-12-13 over firstmate's briefs, status logs, reports and backlog, and over ai-engineering's git history:
- **Briefs.** Of 300 task briefs, three name the workflow. One edits the skill itself. One asks a scout for `/ai-brainstorm`, and that brainstorm was never approved. One names it in sales copy for a private project. No brief asks a worker to build through `/ai-orchestrator`. The backlog does not name it.
- **The one lane that used it** (2026-11-23) was told to stop: the orchestrator workflow was too slow, so the work should be implemented from the brainstorm page with a model.
- **Generated files.** The 61 `brainstorm*.html` and `PRD.html` files under the fleet's task store are copies inside repository checkouts. By content hash they are 8 distinct files for 5 features: `arcasiles-web` (approved 2026-10-20), `worktree-lifecycle-governance` (approved 2026-10-09), `brand-design-system` (approved 2026-11-22), and two features that were never approved.
- **ai-engineering history** (838 commits on all refs since 2026-09-01). The last two brainstorm approvals are `c61d2874` and `62421019`, both on 2026-11-22. One feature ran the whole checkpoint loop: brand-design-system, 15 commits from `aa09438c` ("plan checkpoints") to `af9b4888`, merged as #812 on 2026-11-23. No brainstorm, PRD or checkpoint file changed after that day.
- **Status logs.** None of the 9 status logs on disk names the workflow. Of the 56 pull requests merged into ai-engineering's `main` between 2026-11-22 and 2026-12-12, one came from the loop: #812 (`ecd724a6`).
- **What was used instead,** for all 300 briefs: a written brief with your words verbatim, a spec and a done-when; a report; and a review board only when a decision needed one.

**Verdict: dispensable.** The workflow was used for one feature in the 21-day window, you stopped it for being slow, and the fleet delivered everything else with a lighter flow. v6 deletes it from AI Engineering and keeps the flow that worked, as the orchestrator's intake (7.8, DV32).

**Counts, before and after.**

| Area | Today | v6 AI Engineering | Moves to the orchestrator | Moves to Web Quality | Deleted or merged |
|---|---|---|---|---|---|
| Commands (`ai-eng --help`, plus the unlisted `contract`) | 11 | 10, plus 2 hidden | — | — | `config`, `work`, `worktree`; `git` and `contract` merge into others |
| Guards wired in the hook dispatcher (`src/chain/mod.ts:46-64`) | 10 | 9 | — | — | `checkpoint` |
| Skills (`skills/*/SKILL.md`) | 27 | 12 (11 kept or rewritten, 1 new) | 3 (plus 3 new) | 4 | 6 deleted, 3 merged |
| Agents (`agents/*.md`) | 5 | 0 | — | 2 | 3 |
| Templates (`templates/`) | 31 | 18 (17 kept, 1 new) | — | — | 14 |
| Source lines in `src/` | 21,850 | about 16,300 | — | — | about 5,540 |
| Test lines for deleted features | — | — | 5,882 (triage tests move) | — | 8,719 (5,591 lane manager, 3,128 planning workflow) |

The report's earlier claim of "13 guards in `src/guards/`" counted files. Three of those files are not guards: `result.ts` is the answer type, `shell.ts` is the shell parser and `local-rules.ts` holds the injection guard's rules.

**Commands.**

| Command | What it does today | v6 verdict | Why |
|---|---|---|---|
| `init` | installs the contract in a repository; `--global` on the machine (`src/commands/init.ts`) | **keep**; asks nothing | detection replaces every question (8.3) |
| `doctor` | proves the hooks, the canon and one live deny (`src/commands/doctor.ts`) | **keep** | the health check of 2.1 row 9 |
| `config` | changes the enabled hosts or the CI provider (`src/commands/config.ts`, `config-ci.ts`) | **delete** | the remote names the forge and the machine names the hosts (8.3); a real exception goes in `config.toml` (8.6) |
| `update` | installs a newer binary, then re-syncs the repository (`src/commands/update.ts`, `update-binary.ts`) | **keep** | 7.8, install and update |
| `work` | lists lanes; parks, resumes, tidies or drops a branch (`src/commands/work.ts`) | **delete** (DV33) | the orchestrator owns lanes, through treehouse (section 5, DV14, DV25) |
| `uninstall` | removes ai-eng's files and keeps yours (`src/commands/uninstall.ts`) | **keep** | — |
| `chain` | the hook decision: JSON in, JSON out (`src/chain/mod.ts`) | **change**: renamed `hook`, hidden, with `chain` as an alias for one release | commands are noun then verb in whole words (1.2); only hosts call it |
| `git` | the `pre-commit`, `commit-msg` and `pre-push` floor (`src/floor/index.ts`) | **merge into** `check run --stage` | one runner for every stage, so a check is written once (7.8) |
| `wrap` | runs the real test command and prints only failures (`src/wrap/index.ts`) | **keep**, hidden | it cuts test output tokens, which 17.4 counts on |
| `worktree` | new, list, merge and remove a lane checkout (`src/commands/worktree.ts`) | **delete** (DV33) | as `work` |
| `contract suggest` | prints the `AGENTS.md` lines that the guards' refusals argue for (`src/commands/contract.ts:1-4`) | **merge into** `rules suggest` | one noun for the rules |

**Source modules.**

| Module | Lines | What it does | v6 verdict | Why |
|---|---|---|---|---|
| `src/chain/` | 791 | the hook dispatcher and the per-host payload dialect | **keep**, as `hosts/` and `guards/` | stage 1 (7.2) |
| `src/guards/` | 6,030 | 10 guards and 3 support files | **keep** 9 guards; **delete** `checkpoint` (1,024 lines) | table below |
| `src/floor/` | 599 | the git floor behind the three shims | **merge into** `stages/` | `check run --stage` (7.8) |
| `src/wrap/` | 297 | the test-output wrapper | **keep** | — |
| `src/surfaces/` | 2,523 | the host registry and the carrier and skill installers for seven hosts (`surfaces.json`) | **keep**, as `hosts/` | the host registry. v6 builds Claude Code and Pi (DV43); the other rows stay as information and are not tested |
| `src/git/context.ts`, `run.ts` | 374 | where am I, and what does my work merge into | **keep** | `pr prepare` needs the base branch |
| `src/git/lanes.ts`, `merge.ts`, `shared-worktree.ts`, `worktree.ts` | 2,660 | the lane model, worktree placement and merge transactions | **delete** (DV33) | treehouse is the worktree pool (DV25) |
| `src/workflow/checkpoint.ts` | 990 | the checkpoint plan files and the 14-day brainstorm approval (`:921-989`) | **delete** (DV32) | the planning workflow leaves AI Engineering |
| `src/receipts.ts` | 669 | one JSON receipt per execution | **change**: writes `check-result` and guard records in `platform-contracts` schemas | one record shape for every product (17.3) |
| `src/commands/` | 3,863 | the commands above | per the commands table | — |
| the rest (`cli.ts`, `install.ts`, `payload.ts`, `embed.ts`, `env.ts`, `notice.ts`, `ui.ts`, `theme.ts`, `branding.ts`, `version.ts`, `shared-*.ts`) | 3,054 | CLI, payload embedding, environment, output | **keep**; `ui.ts` and `branding.ts` change to AXI output | 15.10 |

**Guards.**

| Guard | What it stops | v6 verdict |
|---|---|---|
| `self-protect` | writes against the files that govern the agent: hooks, settings, rules (`src/guards/self-protect.ts`) | **keep** (1.4), and extend it to the generated CI workflow, the backstop a lane must not weaken (6.4) |
| `no-verify` | skipping a git hook, and silencing a linter or a check | **keep**, and it grows into `build.settings-protected` (7.5): weakening a build setting is the same act as silencing a check, so it is one guard, not two |
| `no-stash` | moving work into the stash, which every worktree shares | **keep** |
| `policy` | shell commands outside the allowed scope (the bash-guard core) | **keep** |
| `injection` | instruction-shaped text in what the agent reads | **keep** (5.7) |
| `loop` | the same call or the same failure repeated | **keep** |
| `lease` | a second session writing in a folder that another session holds | **keep**: inside a v6 lane it always passes; it still protects a repository used without the orchestrator |
| `wrap` | rewrites a test command so that only failures print | **keep** |
| `spoken-secret` | a secret typed into the prompt (UserPromptSubmit) | **keep** |
| `checkpoint` | a plan write without an approved brainstorm (`src/guards/checkpoint.ts:298-324`), and the Stop gate on checkpoints | **delete** (DV32). Its Stop wiring becomes stage 2, which runs `check run --stage stop` (7.2) |

**Skills.** "Referenced by" means another skill, agent, template or source file names it; five skills are named only in the README, `docs/skills.md` and tests.

| Skill | What it does | Referenced by | v6 verdict | Why |
|---|---|---|---|---|
| `ai-adversarial-loop` | a critic and a fixer debate until clean; up to 4 rounds standalone, with an arbiter | `ai-orchestrator` | **delete** | stage 5 is bounded review with a refuter from another family (DV5), run by the orchestrator (DV31) |
| `ai-architect` | strategy, architecture, stacks, costs and comparables (`skills/ai-architect/SKILL.md:466-473`) | its `Next:` is `ai-orchestrator` | **move to** the orchestrator as `aorc-architect` | it shapes work before a task exists; it is the assisted service Arcasiles sells, so it stays out of the public engine (DV11) |
| `ai-audit-code` | the simplest working solution; over-engineering | none | **merge into** `ai-review-lens` | duplicates `ai-verify`'s over-engineering route (`skills/ai-verify/SKILL.md:58-75`) |
| `ai-audit-design` | measured visual defects in a real browser | none in code; the person | **move to** Web Quality as `web-audit-design` | it drives the Web Quality engine (`skills/ai-audit-design/SKILL.md:24`) |
| `ai-audit-docs` | dead links, false claims and stale versions in docs | none | **merge into** `ai-refresh-project` | both bring a repository's text back in line with its tree |
| `ai-brainstorm` | interviews, classifies the lane, writes `brainstorm.html` and `PRD.html` (`skills/ai-brainstorm/SKILL.md:27-57`, `:304-308`) | `ai-orchestrator`, the `checkpoint` guard | **delete** (DV32); the orchestrator's intake writes a short task brief instead (`aorc-intake`, new) | used for one feature in 21 days, and too slow (the measurement above); intake is the orchestrator's job (17.4); one file per repository cannot hold three tasks (DV14) |
| `ai-codegraph` | when to use the CodeGraph MCP server | none | **delete** | the CodeGraph MCP server ships its own instructions to the agent; the skill repeats them |
| `ai-debug` | root cause at `file:line`, a failing check before the fix | `ai-stress-test` | **keep** | the implementer's skill (17.4); it is half of `quality.test-first` |
| `ai-design-md-planner` | writes a project's `DESIGN.md` design system | none | **move to** Web Quality as `web-design-system` | the design-token checks read what it writes (13.3); only web projects need it |
| `ai-explore` | repository answers with `file:line` evidence | the person | **keep** | the explorer's skill (17.4) |
| `ai-issue-report` | a reproducible fault as a scrubbed local draft | the person | **keep** | how a user reports a fault in this product |
| `ai-note` | saves hard-won findings as committed Markdown | the person | **keep**; it writes the repository's `LEARNINGS.md` | one learnings file: `docs/history/learnings-log.md` is frozen history, and nothing writes it |
| `ai-orchestrator` | plans gated checkpoints and builds a feature through subagents (`skills/ai-orchestrator/SKILL.md:66-81`) | `ai-architect`, `ai-brainstorm` | **delete** (DV32) | the product of the same name does this job; 17.4 already gives it to no role |
| `ai-pr` | opens a pull request, watches checks, fixes, merges on request (`skills/ai-pr/SKILL.md:105-146`) | `ai-orchestrator` | **delete** | stage 6 and pull request watching are the orchestrator's (DV31); `ai-eng pr prepare` writes the body |
| `ai-prototype` | a single-file clickable HTML prototype | `ai-review-ui` | **move to** Web Quality as `web-prototype` | `web-review-ui` compares the live page against it |
| `ai-read-docs` | primary official docs for versioned behaviour | the person | **merge into** `ai-research` | both find external evidence; one skill, official docs first |
| `ai-refresh-project` | brings `AGENTS.md` and the layer rules back in line with the tree | the person | **keep**, absorbing `ai-audit-docs` | — |
| `ai-research` | external evidence with numbered citations | `ai-brainstorm` | **keep**, absorbing `ai-read-docs`; it writes Markdown under `docs/research/` | AI Engineering is public and must not need the private Artifacts (DV11); the orchestrator can still open the page in Artifacts |
| `ai-review-ui` | live UI against its prototype, with screenshots and two reviewer agents | `ai-orchestrator` | **move to** Web Quality as `web-review-ui` | it needs Chrome and a web project |
| `ai-security` | exploitable vulnerabilities, validated, schema-checked | `ai-orchestrator` | **keep**; the deep mode of the `risk` lens | — |
| `ai-stress-test` | system behaviour under extreme load | none | **keep** | the verifier's skill (17.4); its safety reference stops load tests on production |
| `ai-test-planner` | plans and writes tests bottom-up | `ai-orchestrator` | **keep** | the implementer's skill; `quality.test-first` |
| `ai-triage` | reads one GitHub or Azure DevOps backlog and ranks it (11 files) | none in code | **move to** the orchestrator as `aorc-triage`, with its scripts and 5,882 test lines | picking the next task across forges is the orchestrator's inbox |
| `ai-verify` | three tiers and twelve lanes of verification (20 files) | `ai-orchestrator` | **change**: keeps only verification against requirements (`spec-extract`, `verify-feature`); its review lanes go to `ai-review-lens`; `build-check`, `a11y-audit` and `perf-audit` become checks; `feature-verify` goes to Web Quality | stage 4 and Web Quality already run the deterministic parts; stage 5 runs the review |
| `ai-visual-recap` | an optional HTML recap of finished work | the person | **move to** the orchestrator as `aorc-recap` | a recap is published to you through Artifacts when a task lands |
| `ai-write` | documentation against one writing standard, with the voice reference | `ai-orchestrator`, `AGENTS.md:39-44` | **keep**; `aorc-voice` reuses its `voice.md` instead of a copy | one voice standard |
| `ai-writing-behavior` | authors `BEHAVIOR.md` agent specs | none; its Lifecycle claims `ai-verify` reads its output, and `ai-verify` never names it | **delete** | no reader |

New in v6: `ai-review-lens` in AI Engineering (one rubric per lens: risk, resilience, readability, reliability; it absorbs `ai-audit-code`, the review lanes of `ai-verify` and the rubric of `adversarial-reviewer`). `aorc-intake`, `aorc-lane-contract` and `aorc-voice` in the orchestrator (17.4 named the last two `lane-contract` and `orchestrator-voice`; the prefix now says which product ships them).

Every surviving `SKILL.md` keeps its Lifecycle block but drops the `Lane:` line (finding 2).

**Agents.**

| Agent | What it does | v6 verdict | Why |
|---|---|---|---|
| `adversarial-reviewer` | hostile checkpoint review; says read-only but has `Edit` and `Write` (`agents/adversarial-reviewer.md:3-4`) | **delete** | the orchestrator's `reviewer` role, read-only, with `ai-review-lens` (17.4) |
| `fixer` | answers the critic inside `ai-adversarial-loop` (`agents/fixer.md:20-35`) | **delete** | the implementer of the lane fixes its own findings (DV5) |
| `checkpoint-planner` | writes checkpoint plans as JSON | **delete** (DV32) | the orchestrator splits work into tasks (DV14) |
| `ui-visual-reviewer`, `ui-behavior-reviewer` | read-only screenshot and behaviour comparison (`Read, Glob, Grep`) | **move to** Web Quality with `web-review-ui` | they serve that skill only |

AI Engineering ships no agents in v6. An agent is a role of the orchestrator (17.4), or a subagent of the person's own coding agent.

**Templates.**

| Templates | Count | v6 verdict | Why |
|---|---|---|---|
| git hooks: `git-pre-commit`, `git-commit-msg`, `git-pre-push` | 3 | **keep**; each shim calls `ai-eng check run --stage` | stages 3-4 |
| host carriers: `settings.claude`, `settings.codex`, `settings.copilot`, `settings.cursor`, `plugin.opencode`, `plugin.pi`, `plugin.omp` | 7 | **keep** | stage 1 on seven hosts (6.1) |
| `plugin.opencode.v1` | 1 | **delete** at 5.0.0 | the carrier for OpenCode 1.x (`src/surfaces/adapters.ts:209-210`); OpenCode is at 2.4.4 |
| `settings.agy` | 1 | **delete** | nothing installs it; init refuses the surface (`docs/surface-capability-matrix.md`, the `agy` row) |
| CI: `ci.yml`, `azure-pipelines.yml` | 2 | **keep** | stage 7 |
| `config.toml`, `overrides.toml` | 2 | **merge** into one `config.toml`, written only when an exception or a declaration exists | 8.6 |
| `AGENTS.md` | 1 | **change**: drops Lifecycle (`AGENTS.md:31-34`), Session hygiene (`:46-47`) and Where to work (`:49-56`) | lanes and worktrees are the orchestrator's; host tips restate the environment |
| `DECISIONS.md`, `LEARNINGS.md`, `gitignore` | 3 | **keep** | decisions are arc42 section 9 (18); `ai-note` writes learnings |
| `FILEMAP.md` | 1 | **delete** | `docs/architecture.md` is the one entry point (18) |
| `PERMISSIONS.md` | 1 | **delete** | its matrix exists for the adversarial reviewer, which is deleted (`templates/PERMISSIONS.md.tpl:3`); access rules belong in `docs/architecture.md` section 8 |
| `CHANGELOG.md` | 1 | **delete** | the release tool writes the changelog |
| `brainstorm.html`, `PRD.html`, `plan.html`, `spec.html`, `viewer.html` | 5 | **delete** (DV32) | the task brief is the orchestrator's; `plan` and `spec` already had no writer |
| `research.html` | 1 | **delete** | `ai-research` writes Markdown |
| `recap.html`, `triage.html` | 2 | **move to** the orchestrator with `aorc-recap` and `aorc-triage` | — |
| new: `docs/architecture.md` | 1 | **add** | arc42 in short form (18) |

**The rest of the repository.**
- **`packages/web-floor`** (17 files): **move to** its own repository as Web Quality (13; V0). Today it is private, not a workspace and not in the package's `files`, so it never ships (`packages/web-floor/package.json`, root `package.json:11-21`).
- **`.ai-engineering/`** in this repository (45 files): `research/` (15 pages) becomes `docs/research/` in Markdown; `workflow/` (checkpoints, features, reviews, test plans) and the root `brainstorm.html` and `PRD.html` are **deleted** with the planning workflow; git keeps them.
- **`AGENTS.md` of this repository** is written by hand beside its template. It becomes the managed block that `ai-eng init` writes, plus this repository's own lines, so the product runs its own template.
- **The repository's own gate** pins ai-eng 3.4.2 (`.github/workflows/ai-eng-check.yml:21`) while the binary is 4.0.0. It pins the current release.
- **`scripts/`**: `findings-check.ts` and `findings-signals.ts` are called only by tests, and `tokens.ts` shares its name with the brand token build. Each is deleted or renamed in V2.
- **`docs/`**: `issues-draft` cites a missing `scripts/evasions/`, and three pages (`posts/claude-code-fail-open.md`, `demo-30-seconds.md`, `history/`) are drafts or frozen. Each is published, moved to the site (VD) or deleted in V2.

**Done when:** every row above names a verdict and a reason; `git ls-files` at the V2 tag matches the "v6 AI Engineering" column of the counts table.

### 7.8 AI Engineering, designed from scratch for v6

**The question.** "If, knowing v6, we had to create ai-engineering again, how would it be?" The answer in one sentence: a deterministic engine for one repository, plus the skills that teach an agent to work inside it. It plans nothing, starts no agent, asks no model and holds no forge credential.

**Purpose.** It answers three questions about one repository, the same way every time:
1. **Which rules apply here?** `detect` reads the tree, and the pinned Engineering Rules say what each fact switches on.
2. **Is this change allowed?** The guards and stages 1-4 decide, while the agent works and before the code leaves the machine.
3. **What is the proof?** Each check writes a record; `pr prepare` turns them into the pull request body; `evidence pack` collects them for a release.

**Where it stops.**

| Product | Owns | AI Engineering's relation to it |
|---|---|---|
| Agent Orchestrator | requests, intake and the task brief, tasks, lanes (treehouse, herdr-core), agents and model roles, stage 5 review, stage 6 on the forge, decisions, events | the orchestrator calls `ai-eng` and reads its JSON. AI Engineering never calls the orchestrator: the dependency points one way |
| Web Quality | measuring a rendered page in Chrome; the web and design skills | the `web.*` checks call `web-quality measure` when `project.has-web-ui` is true |
| Engineering Rules | each rule's ID, source, level, applies-when fact and checking command | AI Engineering loads the pinned rules file; a check ID is a rule ID (1.2) |
| Arcasiles Artifacts | review pages for people | none. AI Engineering writes Markdown and JSON. It is public and must work without the private Artifacts (DV11) |
| Compliance Profiles | sector profiles and the law exporters | `ai-eng evidence pack` is the input; `compliance-profiles export --law <law> --pack <folder>` writes the dossier |
| `platform-contracts` | the schemas | every record AI Engineering writes uses them |

**What replaces brainstorm, PRD and the checkpoint loop (DV32).** The flow the fleet already used for 300 tasks, run by the orchestrator:
1. **The brief.** For each task, `aorc-intake` writes one short brief: your words verbatim, the spec it derives from them, the constraints, and a done-when that a command can check. The done-when becomes the task's acceptance list, so nobody retypes it. When a project is added, intake drafts its vision page with the pinned MIT skill `kunchenguid/vision` (DV45) and asks the ten questions on an Artifacts page.
2. **Questions only when needed.** The orchestrator asks one question at a time, only for a decision it cannot take from your words, the code or a safe default.
3. **A page only when a decision needs one.** When you must choose, the orchestrator publishes a page in Arcasiles Artifacts in the shape the choice needs: a comparison, a board, a prototype. There is no fixed template, which was the complaint ("muy encasquetados a presentar siempre lo mismo de la misma manera").
4. **The brief lives with the task**, not in the repository, so three tasks in one project never collide (DV14). Its final version goes into the evidence pack, and the pull request's Intent links it.

**Six design rules.**
1. **Deterministic only.** The same tree gives the same answer. Stage 5 is the only stage that asks a model, and it runs in the orchestrator.
2. **One runner for every stage.** The agent hooks, the git shims and CI all call `ai-eng check run --stage <stage>`, so each check is written once.
3. **Detect, never ask.** One optional file holds declarations and exceptions, each exception with a reason and an expiry (8.6).
4. **A skill ships with the product whose commands or knowledge it carries.** A skill that only wraps one command is deleted: that command's `--help` is enough.
5. **No agents.** An agent is a role of the orchestrator, or the person's own coding agent.
6. **Every command follows AXI** (15.10): TOON output, `--json`, structured errors with exit codes, idempotent writes, no prompts, a home view, `help[]`.

**Commands.**

| Command | What it does | Who runs it |
|---|---|---|
| `ai-eng` | home view: the repository, its detected profile, the rules that apply, the last results, hook health, `help[]` | you or an agent |
| `ai-eng init` | installs or re-syncs this repository; `--global` does this machine. Asks nothing | you, once; or the orchestrator's install pull request |
| `ai-eng doctor` | proves every hook path exists and one live deny fires; prints this machine's p95 per gate class (7.3) | you, CI |
| `ai-eng update` | checks the signature and hash of a newer binary, installs it, re-syncs | you; with the orchestrator, one update pull request per project |
| `ai-eng uninstall` | removes AI Engineering's files and keeps yours | you |
| `ai-eng detect` | prints the facts (8.3) | anyone |
| `ai-eng rules`, `rules explain <id>`, `rules suggest` | the rules that apply; one rule's source and command; the `AGENTS.md` lines the guards' refusals argue for. `rules suggest` stays for a repository without the orchestrator (DV46) | anyone |
| `ai-eng check run [--stage edit\|stop\|commit-msg\|commit\|background\|push\|ci] [<check-id>…]` | runs the checks that apply and writes one `check-result` record each, with its duration; a stored result for the same inputs is read, not re-run (7.3) | hooks, CI, agents |
| `ai-eng pr prepare --intent <file> --items <file>` | assembles the pull request body from the brief, the agent's list of changes and the check results; asks no model; fails when a changed file is in no item (7.4) | the orchestrator, or you |
| `ai-eng evidence pack [--commit <sha>]` | collects one commit's records, SBOM and attestations into one signed folder | CI, at release |
| hidden: `ai-eng hook <event>`, `ai-eng wrap` | the hook entry (today `chain`) and the test-output wrapper | the hosts |

**Skills: 12.** `ai-explore`, `ai-research`, `ai-debug`, `ai-test-planner`, `ai-verify`, `ai-review-lens`, `ai-security`, `ai-stress-test`, `ai-write`, `ai-note`, `ai-refresh-project`, `ai-issue-report`. Each serves a role of 17.4, and each works with any coding agent, with or without the orchestrator.

**Guards: 9.** `self-protect`, `no-verify` (which grows into `build.settings-protected`), `no-stash`, `policy`, `injection`, `loop`, `lease`, `wrap`, `spoken-secret`. Stage 2 is not a guard: the Stop hook runs `check run --stage stop`.

**Templates: 18.** Three git shims, seven host carriers, two CI files, `config.toml`, `AGENTS.md`, `DECISIONS.md`, `LEARNINGS.md`, `.gitignore` and `docs/architecture.md`.

**Repository layout.** The folders say what the product does (screaming architecture):

```text
ai-engineering/
  src/
    cli/        arguments and AXI output (TOON, --json, help[])
    detect/     facts from the tree (8.3)
    rules/      the pinned Engineering Rules: which rules apply
    checks/     one file per check: its command, its parser, its record
    stages/     which checks run at each stage, and the latency ceilings (7.3)
    guards/     the nine guard decisions
    hosts/      one adapter per coding agent: its carrier file and payload dialect
    git/        base branch, diff, runner
    evidence/   records, pr prepare, evidence pack
    install/    init, update, uninstall, doctor: idempotent writes
  skills/       12 skills
  templates/    18 templates
  tests/        one spec per module; tests/arch.spec.ts enforces the layers
```

The layers in `.ai-engineering/arch.rules.json`: `cli` may use every module and nothing uses `cli`; `install`, `checks`, `guards` and `evidence` may use `detect`, `rules`, `stages`, `hosts` and `git`; those five use only each other's types. No module imports the orchestrator.

**Install and update.**
1. **On a machine.** `aorc setup` installs the compiled binary (16.3, tier 1) and runs `ai-eng init --global`. That writes the hook carriers at user scope for each installed coding agent, and mirrors the skills into each agent's skill folder; today `src/surfaces/canon-install.ts:27-34` does this for four folders. When Web Quality is installed (16.3, tier 3), the same installer adds its four skills: one installer, several sources. Without the orchestrator, `ai-eng init --global` does the same.
2. **In a repository.** `ai-eng init` writes only files it manages: the lock (`.ai-engineering/ai-eng.lock`), the git shims, the repository-scope carriers (Cursor, Copilot), the CI workflow, the `AGENTS.md` managed block and the `.gitignore` lines. It writes `config.toml` only when there is something to declare.
3. **Updates.** `ai-eng update` checks the new binary's signature and hash, swaps it and re-syncs the managed files. With the orchestrator, a new pinned version in `toolchain.lock` becomes one "Update AI Engineering" pull request per project, because the orchestrator never writes into a project (1.4).

**With and without the orchestrator.**

| | Without the orchestrator | With the orchestrator |
|---|---|---|
| Install | you run `ai-eng init` | `aorc project add` queues the install pull request (2.6) |
| Stages 1-2 | your coding agent's hooks | the lane agent's hooks: the same files |
| Stages 3-4 | the git shims | the git shims |
| Stage 5, review | optional: run `ai-review-lens` in your coding agent | the orchestrator's `reviewer` role, bounded (DV5) |
| Stage 6, pull request | `ai-eng pr prepare --items changes.md > body.md`, then your forge CLI | the orchestrator: `ai-eng pr prepare`, then gh-axi or ado-axi |
| Stage 7, CI | the generated workflow | the same workflow |
| Merge | you | you (DV6) |
| Records | `.ai-engineering/runs/`, ignored by git | the same records; the lane's launch also names an event file, and AI Engineering appends the same records there |

**Done when:** `ai-eng --help --json` lists exactly the commands above; `git ls-files skills agents templates` gives 12 skill folders, no agent and 18 templates; a repository with no exception has no `config.toml`; `bun test tests/arch.spec.ts` passes on the layout; and no file under `src/` imports a forge client or a model SDK.

### 7.9 Migration: what is deleted, rewritten and moved, and when

**Outcome.** The move happens in three milestones that already exist. Nothing new is built for it except one skill (`ai-review-lens`) and one rewrite (`ai-verify`).

| Milestone | AI Engineering | Web Quality | Agent Orchestrator |
|---|---|---|---|
| V1 | delete `config` (the detector replaces it); rename `chain` to `hook`, with an alias; AXI output (15.10, changes 1-5); receipts become `platform-contracts` records | — | — |
| V2 | **delete** the planning workflow (DV32): `ai-orchestrator`, `checkpoint-planner`, the `checkpoint` guard, `src/workflow/checkpoint.ts`, five HTML templates and 3,128 test lines. **Delete** the lane manager (DV33): `work`, `worktree`, four `src/git/` files and their 5,591 test lines. **Delete** `ai-adversarial-loop`, `ai-pr`, `adversarial-reviewer`, `fixer` (DV31), `ai-codegraph` and `ai-writing-behavior`. **Merge** `ai-audit-code`, `ai-audit-docs` and `ai-read-docs`. **Write** `ai-review-lens`; **rewrite** `ai-verify`. Fold `git` into `check run --stage`; stage 2 on the Stop hook; templates cut to 18; the `AGENTS.md` template rewritten; every Lifecycle block loses its `Lane:` line | **receives** `web-audit-design`, `web-review-ui` with its two subagents, `web-prototype` and `web-design-system` | — |
| V3 | — | — | **receives** `aorc-architect`, `aorc-triage` with its scripts and tests, and `aorc-recap`; **writes** `aorc-intake` (the task brief, 7.8), `aorc-lane-contract` and `aorc-voice`; `aorc config` and `aorc project` (2.6); the run modes and deny rules of 6.4 |
| V4 | `pr prepare` | — | stages 5 and 6 (DV31) |

**One major release.** The removals change a published command set, so they need a major version. A pending changeset already makes the next release 5.0.0 (`.changeset/subject-length-floor.md` declares `"ai-engineering": major`). Release 5.0.0 once, after V2, so users meet one breaking change, not two.

**Effect on the roadmap.** These removals grow V2 from 21 to 26 human days and V3 from 15 to 17. The speed budget (7.3), the factory's metrics and the kept takes (15.14) then add V2 +4 and V3 +2, so V2 is 32 and V3 19 (section 21.1), and, with the other additions of 21.1, the build totals 166 human days. In the agentic estimate (21.7), V2 becomes 6-9 days and V3 4-8, and the cutover decision lands between 2027-02-05 and 2027-02-23.

**Done when:** at the V2 tag, the counts table of 7.7 matches `git ls-files`; at the V3 tag, the orchestrator's skill folder holds the six `aorc-*` skills; `ai-eng --version` prints 5.0.0 only once V2's removals are merged.

## 8. Zero configuration: the detector

### 8.1 The problem today, in the code

Three things in AI Engineering still wait for a person or stay shallow. One of them explains why accessibility adoption is zero:

- The accessibility job is generated only when the repository already has a `web-floor.config.*` file (`src/commands/init-shared.ts:163` `hasWebFloorConfig`, used at `:229`). No repository has one, so no repository gets the job.
- Installation asks "Where does this project's CI run?" (`src/commands/init-shared.ts:209`), although the git remote already says `github.com` or `dev.azure.com`.
- Stack detection exists but only returns a line of text for `AGENTS.md`, from four marker files (`src/commands/init-shared.ts:180-186`).

### 8.2 How no-mistakes avoids configuration, and what we take

no-mistakes runs the same steps on every repository and lets a coding agent work out, each time, how to test, lint and document that repository (section 15). It needs no configuration because a model re-discovers the project on every run, which is also why it was the largest single cost on the fleet. We keep the principle (one flow, no per-project setup) and replace the model with a detector that reads files.

### 8.3 The detector

`ai-eng detect` reads the repository, without network and without running project code, and prints a **project profile**: a list of facts, each with the file that proves it.

| Fact | Detected from | Switches on |
|---|---|---|
| `language.*` (typescript, rust, go, python, dotnet, java, kotlin, swift) | `package.json`+`tsconfig.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`, `*.csproj`/`*.sln`, `pom.xml`/`build.gradle*`; kotlin: `build.gradle.kts` or `settings.gradle.kts` applying a Kotlin or Android Gradle plugin, `AndroidManifest.xml`, `*.kt`; swift: `Package.swift`, `*.xcodeproj`/`*.xcworkspace`, `*.swift` | the stack's build, warnings-as-errors, architecture and test checks (section 9) |
| `project.has-mobile-app` (planned, V2) | Android: `AndroidManifest.xml` or the `com.android.application` plugin. iOS: an `*.xcodeproj` or `*.xcworkspace` with an app target, or an `Info.plist` | the mobile accessibility audit and the store-readiness check (section 13; `mobile.*`) |
| `project.has-web-ui` | a front-end framework in the dependencies (next, astro, vite, svelte, nuxt, remix, angular, react-dom), or `index.html` at a web root | Web Quality, the token and accessibility lints, design-system adoption (section 13) |
| `project.has-design-system` | a DTCG token file, a Tailwind theme, or a dependency on a known design-system package | the adoption check |
| `project.has-customer-profile` | the project declares `customer = "<id>"` in `.ai-engineering/config.toml`, or inherits the home's default; detection may suggest a profile, a person confirms (1.6) | that customer's brand profile, token source and copy check |
| `project.has-ai-features` | a model SDK in the dependencies (Anthropic, OpenAI, Google GenAI, Vercel AI SDK, LangChain, …) | the AI Act duties (section 11) |
| `project.has-server` | a server framework (express, fastify, hono, ASP.NET, axum, FastAPI, …) or a `Dockerfile` | ASVS checks, the `pqc.hybrid-tls` probe for declared endpoints (section 12) |
| `project.has-infrastructure` | any `iac.*` fact below | the IaC checks of 9.7 (`infra.*`) |
| `project.has-api` (planned, V2) | an OpenAPI or Swagger file (`openapi.yaml`, `openapi.json`, `swagger.*`), or route definitions of a server framework | OpenAPI lint, contract tests, authz tests on new endpoints (`api.*`) |
| `project.has-database` (planned, V2) | a migrations folder (Flyway, EF Core, Prisma, Alembic, plain `*.sql`), or a database driver in the dependencies | migration safety, schema-change detection feeding the data inventory (`data.*`) |
| `project.has-containers` (planned, V2) | a `Dockerfile`, a Compose file, Kubernetes manifests, Helm charts | hadolint, kubeconform, `trivy config` (`infra.*`) |
| `project.has-bff` (planned, V2) | a heuristic, because a BFF is a pattern and not a file format: `project.has-web-ui` and `project.has-server` are both true in one repository and the server routes call other services over HTTP, or the repository name ends in `-bff`. A wrong guess is corrected in `config.toml` (8.6) | the BFF checks of 9.7: OpenAPI lint, authz tests on new endpoints, no upstream secret sent to the browser |
| `iac.*` (planned, V2) | one fact per kind, from marker files: `terraform` (`*.tf`), `bicep` (`*.bicep`, `*.bicepparam`, `bicepconfig.json`), `arm` (JSON with an ARM `$schema`), `cloudformation` and `sam` (`template.yaml` or `template.json`; `samconfig.toml`), `cdk` (`cdk.json`), `pulumi` (`Pulumi.yaml`), `helm` (`Chart.yaml`), `kustomize` (`kustomization.yaml`), `kubernetes` (YAML with `apiVersion` and `kind`), `dockerfile` (`Dockerfile*`) | the tools listed per kind in 9.7. Marker names not read in the vendor documentation (`cdk.json`, `Pulumi.yaml`, `Chart.yaml`) are unverified until V2 proves them on a fixture |
| `cloud.*` (planned, V2 detection, V6 service checks) | `cloud.azure`, `cloud.aws`, `cloud.gcp` from the `iac.*` resource types and provider blocks, plus `cloud.target.*` for the service: Azure Functions, Logic Apps, Container Apps, AKS, App Service, Static Web Apps, API Management; AWS Lambda, Step Functions, ECS/Fargate, EKS, App Runner, API Gateway; Google Cloud Run functions, Workflows, Cloud Run, GKE, App Engine, API Gateway or Apigee. Marker files per target are in 9.7 | the cloud-neutral checks (9.7) for any target, and the per-target local smoke run (V6) |
| `project.has-docs` (planned, V2) | a `docs/` folder, `*.md` files, a docs generator config, or a deployable service | Markdown lint, link check, README and runbook presence, decision records (`docs.*`) |
| `forge.*` | the `origin` remote's host: `github.com` or `dev.azure.com` / `*.visualstudio.com` | gh-axi or ado-axi; GitHub Actions or Azure Pipelines for the generated CI |
| `ci.*` | existing `.github/workflows/` or `azure-pipelines.yml` | where the generated CI job goes, next to the project's own |

The facts marked planned (`project.has-api`, `has-database`, `has-containers`, `has-docs`, `has-bff`, `iac.*`, `cloud.*`) are how section 9's coverage for APIs, data, containers, documentation, back-end-for-front-end servers, infrastructure and cloud targets switches on by detection and not by a setting. The marker files named for them are the design; V2 proves each on a fixture.

### 8.4 The flow, identical for every repository

The pipeline stages (7.2) never change. At each stage, every rule in the Rules runs if its `applies-when` fact is true. A rule whose fact is false does not disappear: its `check-result` record carries `outcome: "not_applicable"`, a sixth value next to the five of the check-result record (section 17), with the fact that was missing. So "no accessibility job" can never again be silent.

### 8.5 Web Quality without a config file

The opt-in file becomes an optional override. To measure a site, Web Quality:
1. starts the project's own preview from its scripts (`preview`, then `start`, then `dev`), or serves a static build folder (`dist`, `build`, `out`, `public`);
2. reads `sitemap.xml` if there is one; otherwise follows same-origin links from `/`, up to 50 routes;
3. measures each route at 320, 768, 1280 and 1920 pixels wide.

### 8.6 What a person may still set: `config.toml`

Only what the tree cannot show, and corrections to a detection. One optional file, `.ai-engineering/config.toml`, holds declarations (the customer profile, DV16; the PQC endpoints; the design-token file) and exceptions. Each exception has a reason and an expiry date and is listed in every pull request body. Today's `overrides.toml` merges into it (7.7). A repository with nothing to declare has no such file, and there is no file to fill in to make the system work.

### 8.7 When detection does not recognise a project

The universal rules still run (secrets, dependencies, CI hardening, SBOM, licences). The result includes an advisory finding, "stack not recognised", with the files it saw. The fix goes into the detector, once, through a pull request to AI Engineering, so every project of that kind is recognised after the next release. No repository ever writes a configuration for it.

### 8.8 The machine setup

The machine setup is not part of the detector. `aorc setup` installs the pinned toolchain and registers projects; section 16 holds it in full, and section 2 shows the screens. The detector's part in it: `ai-eng detect` runs on every registered project, and its profile decides which language toolchains are installed.

**Done when:** on 8 fleet repositories, `ai-eng init` asks no question; `ai-eng detect` reproduces the profile a person wrote down beforehand for each; the arcasiles.com repository gets the accessibility job with no `web-floor.config.*` file; and a clean macOS machine goes from nothing to `aorc doctor` green with `brew install` plus `aorc setup` and the forge sign-in.

## 9. Coverage across all engineering

AI Engineering is not a web tool. Every kind of engineering a client builds is checked, with the standard tool for that kind, and each check maps to a rule area (section 10). Each kind reaches full support (the checklist in 9.2) by V2 or V6, unless the table says it exists today.

### 9.1 Every kind of engineering

| Kind | What is checked | Standard tools | Rule area | Status |
|---|---|---|---|---|
| **Front end (web)** | accessibility, declared tokens, design-system adoption, layout at every width | Web Quality (axe-core, Lighthouse, Playwright), token lint, `eslint-plugin-jsx-a11y`, `svelte-check` | `web.*` | Web Quality exists; by-detection switch-on V0; lints V2 |
| **Back end, APIs and BFF** | OWASP ASVS 5.0 checks, OpenAPI lint of every contract the server exposes (a BFF included), contract tests, authz tests on new endpoints, personal-data changes (9.7) | Spectral (Redocly CLI as the alternative), contract tests, the project's own tests, `privacy.data-changes` | `api.*`, `security.*`, `privacy.*` | planned, full by V2 |
| **Data** | migration safety for Postgres, schema-change detection feeding the data inventory (GDPR Art. 25 privacy by design) | squawk | `data.*`, `privacy.*` | planned, V2 |
| **Infrastructure as code** | formatting, validity, lint, misconfiguration for Terraform and OpenTofu, Bicep and ARM, CloudFormation and SAM, CDK, Pulumi, Helm, Kustomize, Kubernetes manifests, Dockerfiles; policy as code (9.7) | `terraform fmt -check` and `validate`, `tofu validate`, tflint, `bicep lint`, cfn-lint, `helm lint --strict`, kubeconform, kube-linter, hadolint, `trivy config` with the rule list pinned, conftest | `infra.*` | Trivy's misconfiguration scan runs over the whole tree today (`ci.yml.tpl:105`, rules unverified); the rest planned, full by V2 (Pulumi and CDK synth by V6) |
| **Cloud targets** (Azure, AWS, Google Cloud) | the same file-level checks for every cloud, then per service: Functions, Logic Apps, Container Apps, AKS, Lambda, Step Functions, ECS, EKS, Cloud Run, Workflows, GKE and the rest of 9.7; no cloud account in the push gate | the IaC tools above, `func`, `sam`, the Functions Framework as an optional local smoke run | `infra.*`, `api.*` | planned: file-level checks by V2, service checks and local smoke runs by V6 |
| **CI/CD** | workflow lint, pinned actions, workflow security, Azure Pipelines schema | actionlint, zizmor, pinned actions, the Azure Pipelines JSON schema | `supply-chain.*` | actions pinned by commit today (`init-shared.ts:216-221`; `ci.yml.tpl:6-8`); actionlint only on ai-engineering's own repository (`.github/workflows/check.yml:25-32`); rest planned, V2 |
| **Documentation** | reference docs generated from the code so they cannot drift; Markdown lint; link check; an architecture decision record for each decision a pull request makes (arc42-lite, section 18); README and runbook for anything deployable; accessibility statement for web | Markdown lint, lychee, the docs generator | `docs.*` | planned, V2 |
| **Every stack** | secrets, dependencies, SBOM, signing, weak crypto, warnings as errors, architecture rules | gitleaks, OSV-Scanner, Trivy, Syft, cdxgen, cosign, an Opengrep pack | `security.*`, `supply-chain.*`, `build.*`, `architecture.*` | gitleaks at commit and push, and gitleaks, semgrep `p/ci` and Trivy in CI today (`src/floor/index.ts:107-163, 335-400`; `ci.yml.tpl:75-100`; Azure `:106-125`); the rest planned, V2 |

Tool versions are pinned in V2 in `toolchain.lock` (section 16). This report gives no version where it has not been checked.

### 9.2 What "full support" means, and what each stack has today

**Full support is one checklist, the same for every stack.** A stack is "full" only when all eleven lines are true and a planted-defect fixture proves the build lines.

| # | Line | What it means |
|---|---|---|
| 1 | Detection fact | `ai-eng detect` prints the stack fact, with the file that proves it (8.3) |
| 2 | Build, warnings as errors | the build fails on one planted warning (9.3) |
| 3 | Lint and format | the check-only form of the stack's linter and formatter, so the gate never rewrites files |
| 4 | Architecture rules | layers declared once in `arch.rules.json`, checked by the stack's native tool (9.4) |
| 5 | Unit tests and coverage evidence | the test command runs, and it writes a coverage report that the pull request body cites |
| 6 | Dependency audit and lock | a committed lock file, checked for drift, and OSV-Scanner on it |
| 7 | SBOM | the release SBOM is produced for the stack (`release.sbom-provenance`) |
| 8 | Suppression guard | the PreToolUse guard blocks weakening the settings above and adding a suppression (7.5, `build.settings-protected`) |
| 9 | CI lines | the lines exist in both generated pipelines, GitHub Actions and Azure Pipelines |
| 10 | Setup and doctor | `aorc setup` installs the pinned tools and `aorc doctor` checks them (section 16) |
| 11 | Planted-defect fixture | one fixture repository where a planted defect fails the push and a clean copy passes |

A line that cannot apply (coverage for a Dockerfile, for example) is recorded as `not_applicable` with the reason (8.4). It is never left out silently. For infrastructure and cloud targets the lines read differently; 9.7 says how.

"Today" was read from the `ai-engineering` source at commit `e76ecff2` (`path:line` below). "Full by" names the milestone of section 21.1: **V2** carries wave 1 and **V6** carries wave 2.

| Stack | Today in `ai-engineering` | Full by | Left to reach full |
|---|---|---|---|
| **TypeScript / JavaScript** | detected by `package.json` (`src/commands/init-shared.ts:181`); CI runs the project's own `typecheck`, `lint`, `test` and `arch` scripts if present (`templates/ci.yml.tpl:67-74`); dependencies installed only with a Bun lockfile (`ci.yml.tpl:58-62`) | V2 | npm, pnpm and yarn install; the hint string hard-codes `tsc`, `oxlint` and `bun test`; `strict` and `eslint --max-warnings 0`; dependency-cruiser layers; coverage; SBOM; fixture |
| **React** | nothing specific; Web Quality measures any rendered page, but the CI job appears only with a config file (`init-shared.ts:153-173`) | V2 | Web Quality by detection (section 8); `eslint-plugin-jsx-a11y` and `react-hooks`; component adoption B (section 13); fixture |
| **Svelte** | nothing specific; same as React | V2 | `svelte-check --fail-on-warnings`; Svelte parsing in adoption B; fixture |
| **.NET (C#)** | not detected; `.csproj` is only recognised as a dependency manifest (`src/floor/index.ts:59`) | V2 | detection; `Directory.Build.props` (9.3); ArchUnitNET (9.4); `dotnet build` and `dotnet test` in CI; coverage; SBOM; fixture |
| **Rust** | detected (`init-shared.ts:182`), as a hint only; Clippy named without `-D warnings` | V2 | the CI commands of 9.5; coverage; SBOM; fixture (the layer rule is already run, 9.5.1) |
| **YAML: GitHub Actions, Azure Pipelines** | both pipelines are generated, actions pinned by commit (`init-shared.ts:216-221`; `ci.yml.tpl:6-8`); actionlint runs only on ai-engineering's own repository (`.github/workflows/check.yml:30-32`) | V2 | actionlint and zizmor in every repository with workflows; an Azure Pipelines schema check; fixture |
| **Bash** | nothing (`grep shellcheck\|shfmt` in `src`, `templates` and `.github`: no match); the shell guard only governs commands the agent runs (`src/guards/shell.ts`) | V2 | `shellcheck` and `shfmt -d` on `*.sh`; fixture |
| **Terraform, OpenTofu** | nothing of ours; Trivy's misconfiguration scanner in the CI security job reads the tree (`ci.yml.tpl:105`), with which rules unverified | V2 | the commands of 9.7; fixture |
| **Dockerfile, Kubernetes, Helm, Kustomize, Bicep, CloudFormation and SAM** | nothing of ours (`grep` for terraform, bicep, kubernetes, helm, hadolint, kubeconform in `src`, `templates`, `.github`: no match); Trivy as above | V2 | the commands of 9.7; fixture per kind |
| **Go** | detected (`init-shared.ts:183`), as a hint in `AGENTS.md` only; CI runs no Go command | V6 | `go vet`, staticcheck, go-arch-lint; CI commands; coverage; SBOM; fixture |
| **Python** | detected (`init-shared.ts:184`), as a hint only (`mypy`, `ruff`, `pytest`); CI runs no Python command | V6 | `ruff check`, `mypy --strict`, import-linter; CI commands; coverage; SBOM; fixture |
| **Java** | not detected; `pom.xml` is only recognised as a dependency manifest (`src/floor/index.ts:59`) | V6 | detection; `javac -Werror`; ArchUnit; Maven or Gradle build and test in CI; coverage; SBOM; fixture |
| **Kotlin / Android** | not detected; no Gradle or Kotlin name appears in the manifest list at `src/floor/index.ts:59` | V6 | detection, Gradle build and test in CI, SBOM, the pack of 9.6; fixture |
| **Swift / iOS** | not detected; `Package.swift` is only recognised as a dependency manifest (`src/floor/index.ts:59`). Pull request #866, "feat(init): detect Swift and add its macOS job" (https://github.com/arcasilesgroup/ai-engineering/pull/866), is open with 21 of 22 checks passing (gh-axi, 2026-12-13); it brings detection and the macOS job, and the rest of the 9.6 pack stays in V6 | V6 | detection, build and test on a macOS runner, the pack of 9.6; fixture |
| **Cloud service targets (Azure, AWS, Google Cloud)** | nothing | file-level V2; service checks V6 | 9.7 |
| **every stack** | gitleaks at commit and push (`src/floor/index.ts:107-163, 335-400`); in CI gitleaks, semgrep `p/ci` and Trivy (`ci.yml.tpl:75-105`; Azure `:106-124`) | V2 for wave 1, V6 for wave 2 | the full security set of section 11 |

**Read plainly:** today AI Engineering really checks TypeScript projects that use Bun, plus secrets, dependencies and Trivy's scan for everyone. Go, Rust and Python get a hint line, and nothing else gets even that. V2 and V6 add **stack packs**: one detector fact, the commands, and the CI lines per stack, each proved by a planted defect the way the Rust rules were (9.5). No stack stays at "partial" or "hint" in the plan.

**Done when:** on one fixture repository per stack, a planted defect fails the push, and a clean one passes. Wave 1 (V2) fixtures: a .NET warning, a Rust layer breach, a Svelte warning, a React hook rule, a TypeScript lint warning, a bad workflow, an unquoted Bash variable, an invalid Terraform block, plus the infrastructure fixtures of 9.7. Wave 2 (V6) fixtures: an unused Go import, a Python type error, a Java `-Werror` warning, a Kotlin warning, and a Swift warning.

### 9.3 Warnings are errors, on every stack

For .NET, one `Directory.Build.props` at the repository root. MSBuild imports it for every project below it (Microsoft Learn, "Customize your build by folder"):

```xml
<Project>
  <PropertyGroup>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <Nullable>enable</Nullable>
    <EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
    <AnalysisLevel>10</AnalysisLevel>
    <AnalysisMode>Recommended</AnalysisMode>
  </PropertyGroup>
</Project>
```

`AnalysisLevel` is pinned because its default, `latest`, lets an SDK update add rules and break the build overnight (Microsoft Learn, MSBuild properties reference).

| Stack | Setting |
|---|---|
| .NET | `Directory.Build.props` above |
| TypeScript | `"strict": true`, `"noUnusedLocals": true`; `eslint --max-warnings 0` |
| Rust | the `[workspace.lints]` table, then `cargo clippy --workspace --all-targets --all-features -- -D warnings` (9.5) |
| Go | `go vet ./...` and `staticcheck ./...` |
| Python | `ruff check` and `mypy --strict` |
| Java | `javac -Werror` |
| Kotlin / Android | `kotlin { compilerOptions { allWarningsAsErrors = true } }` and `lint { warningsAsErrors = true; abortOnError = true }` in Gradle |
| Swift / iOS | `swift build -Xswiftc -warnings-as-errors` for packages; `SWIFT_TREAT_WARNINGS_AS_ERRORS = YES` in the `.xcconfig` for Xcode projects |
| C and C++ | `-Werror` |

The Rust row is proved by a run (9.5). The rows below .NET are each stack's standard flag, and the milestone of its stack (9.2) proves each one with a fixture that has one planted warning and must fail. The guard against weakening these settings is in 7.5.

### 9.4 Architecture rules, declared once, checked natively

A project declares its layers and their allowed dependencies once, in `.ai-engineering/arch.rules.json`. ai-engineering already does this for itself, and `tests/arch.spec.ts` checks it. `ai-eng init` writes the native test from that declaration as a managed file, so the rule lives in one place.

| Stack | Tool | Licence | Maintenance (checked 2026-12-12) | Verdict |
|---|---|---|---|---|
| .NET | **ArchUnitNET** (TNG) | Apache-2.0 | 0.13.5 on 2026-10-26; regular releases | **recommended** |
| .NET | NetArchTest.eNhancedEdition | MIT | 1.4.5 on 2025-06-04 | acceptable |
| .NET | NetArchTest.Rules (the one you named) | MIT | last release 1.3.2 on 2021-05-23 | **not for new projects**: unmaintained for five years |
| Java | ArchUnit | Apache-2.0 | not checked | recommended |
| TypeScript, JavaScript | dependency-cruiser | MIT | not checked | recommended |
| Python | import-linter | BSD-2-Clause | not checked | recommended |
| Go | go-arch-lint | MIT | not checked | recommended |
| Kotlin | Konsist, or ArchUnit | not checked | not checked | recommended pair, confirmed in V2 |
| Swift | none chosen; SwiftPM target dependencies plus one test | not checked | not checked | unverified; pinned in V2 |
| Rust | cargo-deny `bans` with `wrappers`, plus cargo-modules | Apache-2.0 · MPL-2.0 | 0.22.3 on 2026-12-03 · 0.28.0 on 2026-10-18; layer ban run (9.5) | **recommended** |

Maintenance marked "not checked" is confirmed before that stack's pack ships (V2 or V6, 9.2).

The rule "the domain must not depend on infrastructure", in ArchUnitNET (the shape from its README):

```csharp
Types().That().ResideInNamespace("Shop.Domain")
    .Should().NotDependOnAny(Types().That().ResideInNamespace("Shop.Infrastructure"))
    .Because("the domain is the core and knows nothing about storage")
    .Check(Architecture);
```

### 9.5 Rust: warnings as errors, layers and supply chain, run on planted defects

**Yes, Rust has all three, and they were run here, not only cited.** A four-crate workspace was built in the scratch area with Rust 1.100.1 (`rustc 1.100.1, 2026-11-25`): `domain`, `infra-db`, `app`, plus a planted defect for each rule.

**1. Warnings fail the build: the Cargo lints table.** Declared once at the workspace root, inherited by every crate with `[lints] workspace = true`:

```toml
[workspace.lints.rust]
unsafe_code = "forbid"
warnings = "deny"

[workspace.lints.clippy]
all = { level = "deny", priority = -1 }
```

Run: a planted `let unused_value = 1;` made plain `cargo build` stop with `error: unused variable: unused_value … -D unused-variables implied by -D warnings`, exit 101. CI adds `cargo clippy --workspace --all-targets --all-features -- -D warnings`. Two older ways are worse: `RUSTFLAGS="-D warnings"` changes the build fingerprint and forces a full rebuild each time it is toggled, and `#![deny(warnings)]` in source breaks builds when a new compiler adds a warning.

**2. Layers: crates are the layers, and three tools hold the line.**

| Layer of defence | Tool | Licence · version · date | What it stops |
|---|---|---|---|
| a layer can only import what its `Cargo.toml` declares, and Cargo refuses dependency cycles between crates | Cargo itself | — | cycles and undeclared imports, with no extra tool |
| "only `app` may depend on `infra-db`" | `cargo deny check bans` with `wrappers` | Apache-2.0 · 0.22.3 · 2026-12-03 · github.com/EmbarkStudios/cargo-deny | a layer depending on another it must not use. Result: the runs in 9.5.1 |
| no module cycles inside a crate | `cargo modules dependencies --acyclic` | MPL-2.0 · 0.28.0 · 2026-10-18 · github.com/regexident/cargo-modules | cycles between modules of one crate |
| banned APIs (raw file reads in the domain, `println!` instead of tracing) | Clippy `disallowed-methods`, `disallowed-types`, `disallowed-macros` in `clippy.toml` | ships with Clippy | specific calls, by path |
| folder layers inside one crate, ArchUnit style | `archunit` crate (ArchUnitRust) | MIT · 0.0.8 · 2026-12-11 · github.com/dragonsec-ai/ArchUnitRust | optional: pre-1.0 and first published in September 2026, so advisory only until it matures |

Not adopted: cargo-pup (Datadog, Apache-2.0, 0.1.9) because it needs a pinned nightly compiler; arch_test_core (AGPL-3.0, last push 2023) and cargo-arch (2022), both unmaintained.

**3. Supply chain.** `cargo deny check` covers advisories (RustSec), licences, bans and sources in one tool, so cargo-audit (0.23.0) is redundant. cargo-machete (MIT, 0.10.1, 2026-11-15) finds unused dependencies on the stable compiler. cargo-vet (Apache-2.0, 0.10.5) is for high-assurance customers only: it records human audits of every dependency. cargo-auditable (Apache-2.0, 0.7.8) embeds the dependency list in the binary, so a scanner can read it later; it is a release step, not a check.

**The Rust row, by rule:**

| Rule | Rust command |
|---|---|
| `build.warnings-as-errors` | the `[workspace.lints]` table, then `cargo clippy --workspace --all-targets --all-features -- -D warnings` |
| `architecture.dependency-rules` | `cargo deny check bans`, then `cargo modules dependencies --acyclic` per crate |
| `supply-chain.dependencies` | `cargo deny check advisories licenses sources` |
| `build.settings-protected` | the PreToolUse guard also protects `Cargo.toml` `[lints]`, `deny.toml` and `clippy.toml` from being weakened |

#### 9.5.1 The layer rule, run

The scout who researched cargo-deny could not confirm from the documentation that `wrappers` works for workspace (path) crates, not only for crates from the registry. So it was tested. cargo-deny 0.22.3 was built from source into the scratch area, and this rule put in `deny.toml`:

```toml
[bans]
deny = [
  { crate = "infra-db", wrappers = ["app"], reason = "only the app layer may use infrastructure" },
]
```

| Run | Workspace | Output | Exit |
|---|---|---|---|
| 1 | `domain` depends on `infra-db` (the planted violation) | `warning[unmatched-wrapper]: direct parent 'domain = 0.1.0' of banned crate 'infra-db = 0.1.0' was not marked as a wrapper`, then `error[banned] … bans FAILED`, with the dependency tree and our reason | 2 |
| 2 | the dependency removed | `bans ok` | 0 |

**So it works on workspace crates, and the message names the offending layer.** The `architecture.dependency-rules` check for Rust is real: `arch.rules.json` (9.4) generates these `deny` entries, one per layer, and the agent gets the failing parent crate and the reason in the same turn. The fixture is described in section 15.

### 9.6 Kotlin/Android and Swift/iOS stack packs (V6)

Both are first-class stacks. Each pack is one detector fact (section 8), the commands below under the existing rule IDs, and the CI lines. Every command is documented by its tool; none has been run for this design. Kotlin `allWarningsAsErrors` is documented in the Kotlin Gradle compiler options page (https://kotlinlang.org/docs/gradle-compiler-options.html, read 2026-12-12). The rest is unverified until V6 runs it on a fixture. Versions are pinned in V6.

| Rule | Kotlin / Android | Swift / iOS |
|---|---|---|
| `build.warnings-as-errors` | `./gradlew build` with `allWarningsAsErrors = true`; `./gradlew lint` with `warningsAsErrors = true; abortOnError = true`; `detekt` and `ktlintCheck` | `swift build -Xswiftc -warnings-as-errors`, or `xcodebuild build` with `SWIFT_TREAT_WARNINGS_AS_ERRORS=YES`; `swiftlint --strict`; `swift-format lint --strict` |
| `architecture.dependency-rules` | Konsist or ArchUnit test generated from `arch.rules.json` | SwiftPM target dependencies and one test (tool pinned in V2) |
| `quality.tests` | `./gradlew test` (unit); `connectedAndroidTest` on an emulator, or Gradle Managed Devices, only where the project has instrumented tests | `xcodebuild test` on a simulator, or `swift test` for packages |
| `supply-chain.dependencies` | Gradle dependency verification (`gradle/verification-metadata.xml`, written with `--write-verification-metadata sha256`) and dependency locking; OSV-Scanner on the lockfiles | `Package.resolved` committed and checked for drift; OSV-Scanner on it |
| `release.sbom-provenance` | the CycloneDX Gradle plugin | Syft or cdxgen on the resolved packages |
| `mobile.accessibility-audit` (new rule) | Espresso `AccessibilityChecks.enable()` in instrumented tests; Compose semantics tests; Accessibility Scanner as a manual step | XCUITest `performAccessibilityAudit()` (Xcode 15 and later) |
| `mobile.store-readiness` (new rule) | `targetSdk` meets the Google Play target API level policy (value pinned in V2) | `PrivacyInfo.xcprivacy` present for the app and its listed SDKs |
| `build.settings-protected` | the guard also protects the Gradle settings, lint config, `detekt.yml` and `verification-metadata.xml` | the guard also protects `.xcconfig`, `.swiftlint.yml` and `Package.resolved` |

**CI lines.** Kotlin/Android: a Linux runner with the JDK and the Android SDK command-line tools at pinned versions, licences accepted; no emulator unless instrumented tests exist. Swift/iOS: a macOS runner, because iOS builds need Xcode; the Xcode version is pinned. **Swift status:** the Swift pack is not built yet in `ai-engineering`; the only trace is the empty branch named in 9.2.

### 9.7 Back end, BFF, cloud targets and infrastructure as code

**The captain's question: does the design account for BFFs, and for the cloud development targets on Azure, AWS and Google Cloud?** The audit says no, apart from one accident.

**Audit, what is covered today.**
1. `grep -rniE 'terraform|bicep|kubernetes|helm|kubeconform|hadolint|BFF|lambda|cloud run|azure functions|openapi|spectral|\.tf\b'` over `src`, `templates` and `.github` of ai-engineering returned no line (run 2026-12-12).
2. `grep -rniE 'dockerfile|docker'` over `src` and `templates` returned one line, `src/guards/policy.ts:47`, which only blocks reading `~/.docker`.
3. The one accident: Trivy runs with `--scanners vuln,misconfig` over the whole tree in both generated pipelines (`templates/ci.yml.tpl:105`; `templates/azure-pipelines.yml.tpl:124`). Trivy documents that its config scanner reads Docker, Kubernetes, Terraform, CloudFormation, Azure ARM templates and Helm charts (https://trivy.dev/latest/docs/scanner/misconfiguration/, read 2026-12-12). Which rules fire, and whether Bicep is read, is unverified.
4. In the design parts, the words BFF, Lambda, Cloud Run, Logic Apps, Container Apps, AKS, EKS, GKE, Pulumi, CDK, CloudFormation, Kustomize and Azure Functions did not appear; "Bicep" appeared once, as a detector marker (8.3).

#### 9.7.1 The one cloud-neutral rule

**A cloud target is a deployable unit declared in files. The detector reads the files, the checks run on the files, and the push gate never needs a cloud account or a network call to a cloud.** Everything below follows from that rule:

1. **Same checks for every cloud:** detection by marker files; IaC format, validate and lint; a policy scan (`trivy config`); secrets; Dockerfile lint; OpenAPI lint for the contracts the target exposes; SBOM of the container image; the suppression guard.
2. **Per cloud, only the names change:** the IaC dialect (Bicep, CloudFormation or CDK, Terraform), the service's marker file, and the optional local run command.
3. **Local runs are a smoke test, not a gate.** They need a runtime installed and sometimes Docker, so they run after the file checks and in V6.

For a cloud target the checklist of 9.2 reads: line 2 is validate or lint with warnings as errors; line 4 is the policy scan; line 5 is policy tests, and coverage is `not_applicable`; line 6 is the provider and module lock; line 7 is the SBOM of any container image it builds.

#### 9.7.2 Back end and BFF

A BFF (back end for front end) is a server that one front end owns and that calls other services for it. It is not a product with its own tools, so nothing is bought for it: it is a back end plus a web UI, and the checks come from both.

| Check | Tool | Licence | Milestone |
|---|---|---|---|
| OpenAPI lint of every contract the server exposes; `spectral lint openapi.yaml` (reads OpenAPI 2, 3.0, 3.1 and 3.2, AsyncAPI, Arazzo) | Spectral (https://github.com/stoplightio/spectral) | Apache-2.0 | V2 |
| the same lint with built-in rulesets `recommended`, `minimal`, `spec`; `redocly lint openapi.yaml` | Redocly CLI, the alternative (https://github.com/Redocly/redocly-cli) | MIT | V2, decision DV20 |
| authz tests on every new endpoint; contract tests | the project's own test runner; the rule exists (`api.*`) | n/a | V2 |
| no upstream credential or token is sent to the browser; session cookies set `HttpOnly` and `Secure` | an Opengrep rule pack and an ASVS check (design; rules unverified until written) | n/a | V2 |
| personal-data changes | `privacy.data-changes` | n/a | V2 |

#### 9.7.3 Azure

| Target | Detected from | Checks | Local run, milestone |
|---|---|---|---|
| Functions | `host.json` and function code (unverified marker); IaC resource of the function app | the project's own build and tests; IaC checks; no Functions-specific linter was found | `func start` with Core Tools v4, GA, MIT (https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local). A preview Azure Functions CLI v5 also ships as `func.exe`; V6 |
| Logic Apps (Standard) | a `workflow.json` inside a workflow folder | JSON parse, secrets scan, IaC checks for the app. No command-line lint was found | local create, debug, run and test is documented in Visual Studio Code with the Azure Logic Apps (Standard) extension (https://learn.microsoft.com/en-us/azure/logic-apps/create-single-tenant-workflows-visual-studio-code); headless run in CI is unverified; checks V6, local run stays manual |
| Container Apps | `Dockerfile` and a `Microsoft.App` resource in Bicep or Terraform | hadolint, `trivy config`, IaC checks | no local emulator was found; `docker run` of the image; `az containerapp up` deploys, so it is never a check (https://learn.microsoft.com/en-us/azure/container-apps/containerapp-up); V6 |
| AKS | Kubernetes manifests, Helm, Kustomize | `helm lint --strict`, kubeconform, kube-linter (9.7.6) | none verified; V2 for the files |
| App Service, API Management | IaC resources; API definitions in OpenAPI | IaC checks; Spectral on the API definitions. API Management policy files: unverified | none verified; V2 for the files |
| Static Web Apps | `staticwebapp.config.json` (unverified marker) | the front end's own checks; Web Quality | `npx @azure/static-web-apps-cli start`, then http://localhost:4280, MIT (https://github.com/Azure/static-web-apps-cli); V6 |

#### 9.7.4 AWS

| Target | Detected from | Checks | Local run, milestone |
|---|---|---|---|
| Lambda with SAM | `template.yaml` (the default name `sam validate` reads) and `samconfig.toml` | `sam validate --lint` (runs cfn-lint), `sam build`. **Never on untrusted code:** cfn-lint reads `.cfnlintrc` from the current directory, and that file can load rules that run code (https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-validate.html) | `sam local invoke`, `sam local start-api` (listed in the command reference; options not read); V6 |
| Step Functions | state machine definition JSON or YAML in the IaC | IaC checks, JSON parse | Step Functions Local is documented as unsupported; AWS points to the TestState API, which calls AWS (https://docs.aws.amazon.com/step-functions/latest/dg/sfn-local.html). So no local run in our gate; V6 for file checks |
| ECS with Fargate | `Dockerfile` and task definitions in IaC | hadolint, `trivy config`, IaC checks | `docker run` of the image; V6 |
| EKS | Kubernetes manifests, Helm, Kustomize | as AKS | none verified; V2 for the files |
| App Runner, API Gateway | IaC resources; OpenAPI | IaC checks; Spectral on OpenAPI | none verified; V2 for the files |
| CDK | `cdk.json` (unverified marker) | `cdk synth`, then cdk-nag rule packs | the synth is the run; V6 |

#### 9.7.5 Google Cloud

| Target | Detected from | Checks | Local run, milestone |
|---|---|---|---|
| Cloud Run functions | function code; a Functions Framework dependency | the project's own build and tests; IaC checks | `npx @google-cloud/functions-framework --target=helloWorld`, port 8080, Apache-2.0, shown for Node.js (https://github.com/GoogleCloudPlatform/functions-framework-nodejs); other languages unverified. `gcloud functions call` needs a deployed function, so it is not a local run; V6 |
| Cloud Run (containers) | `Dockerfile` and a Cloud Run resource in Terraform | hadolint, `trivy config`, tflint with the Google ruleset | `docker run` of the image; V6 |
| Workflows | a YAML or JSON workflow source | YAML parse and secrets scan. The syntax page names no validate command and no emulator, so none is claimed (https://docs.cloud.google.com/workflows/docs/reference/syntax) | none verified; V6 |
| GKE | Kubernetes manifests, Helm, Kustomize | as AKS | none verified; V2 for the files |
| App Engine, API Gateway, Apigee | `app.yaml` (unverified marker); OpenAPI | IaC checks; Spectral on OpenAPI. Apigee proxy bundles: unverified | none verified; V2 for the files |

#### 9.7.6 Infrastructure as code: one tool per kind

| Kind | Commands | Licence | Milestone |
|---|---|---|---|
| Terraform | `terraform fmt -check`; `terraform init -backend=false`, then `terraform validate`: it needs an initialised directory, checks syntax and internal consistency, and does not call remote services (https://developer.hashicorp.com/terraform/cli/commands/validate) | unverified | V2 |
| OpenTofu | `tofu validate`, same shape (https://opentofu.org/docs/cli/commands/validate/) | unverified | V2; DV20 |
| tflint, for both | `tflint --init`, then `tflint --recursive`; AWS, Azure (azurerm) and Google rulesets are separate plugins (https://github.com/terraform-linters/tflint) | MPL-2.0, with some files under BUSL 1.1 | V2 |
| Bicep | `bicep lint main.bicep` returns exit code 1 for an error-level diagnostic. **Warnings do not fail it by default**, so the generated `bicepconfig.json` sets the rules we want to `error`, and the guard protects that file. Also `bicep build`, `bicep format`; `az bicep lint --file main.bicep` is the Azure CLI form (https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/bicep-cli, https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/linter) | unverified | V2 |
| CloudFormation and SAM | `cfn-lint template.yaml`; it transforms SAM first (https://github.com/aws-cloudformation/cfn-lint) | MIT-0 | V2 |
| AWS CDK | `cdk synth` with cdk-nag packs: AWS Solutions, HIPAA Security, NIST 800-53 rev 4 and rev 5, PCI DSS 3.2.1, Serverless; exit behaviour on a violation not documented on the page (https://github.com/cdklabs/cdk-nag) | Apache-2.0 | V6 |
| Pulumi | unverified: its policy-as-code page returned 404 this session. The host language's own stack checks run on the program; the preview and policy step waits for a check | unverified | V6 |
| Helm | `helm lint --strict` fails on warnings (https://helm.sh/docs/helm/helm_lint/) | unverified | V2 |
| Kustomize | `kustomize build` hydrates the resources, which are then given to kubeconform (https://kubectl.docs.kubernetes.io/references/kustomize/cmd/build/) | unverified | V2 |
| Kubernetes manifests | `kubeconform -strict`; custom resources need their schema converted first (https://github.com/yannh/kubeconform). `kube-linter lint` for best practice, also for Helm charts (https://github.com/stackrox/kube-linter) | Apache-2.0 both | V2 |
| Dockerfile | `hadolint Dockerfile` (https://github.com/hadolint/hadolint) | **GPL-3.0**: we run it as a separate program and never ship it; the licence review confirms this (unverified) | V2 |
| Policy and security scan | `trivy config` reads Docker, Kubernetes, Terraform, CloudFormation, ARM, Helm and Dockerfiles (https://trivy.dev/latest/docs/scanner/misconfiguration/); `checkov --directory .` adds Bicep, ARM, Kustomize, OpenAPI and pipelines (https://github.com/bridgecrewio/checkov) | Apache-2.0 both | V2 |
| Custom policy | `conftest test deployment.yaml` for Kubernetes, Terraform and others (https://github.com/open-policy-agent/conftest) | unverified | V6, only where a client policy needs it |

Trivy stays the one scanner in every pipeline because it is already there. Checkov is added only for the kinds Trivy's page does not list (Bicep, Kustomize, OpenAPI). **Planted-defect fixtures (V2):** an invalid Bicep file that `bicep lint` fails once its rule is `error`; an invalid Terraform block; a Kubernetes manifest with a wrong field for kubeconform; a SAM template with a bad property for cfn-lint; a Dockerfile hadolint rejects; an OpenAPI file that breaks one Spectral rule. **V6 fixtures:** a CDK app that cdk-nag fails, and one smoke run each for `func`, `sam local` and the Functions Framework.

**Done when:** on one fixture repository per kind in the table above, a planted defect fails the push and a clean copy passes; and the detector prints the right `iac.*`, `cloud.*` and `project.has-bff` facts for a fixture of each target in 9.7.3 to 9.7.5 (V2 for the files, V6 for the service checks).

## 10. The Arcasiles Engineering Rules and platform-contracts

### 10.1 One base rule set, versioned

Arcasiles Engineering Rules (`engineering-rules`, npm `@arcasiles/engineering-rules`, plus a JSON file per release) is the one base rule set. Before it, the rules were scattered: five firstmate rules in prose, the check catalogue in this report, web practices in a skill, accessibility in axe-core's defaults. They now live in one versioned package. Public; rule text under CC-BY-4.0, data under Apache-2.0 (DV11, section 19).

**What a rule is.** One record, with a stable ID that is also the check ID:

```yaml
id: web.contrast-minimum
statement: Text and images of text have a contrast ratio of at least 4.5:1 (3:1 for large text).
level: blocking            # blocking | advisory
since: 1.0.0
source:
  - WCAG 2.2 SC 1.4.3
  - EN 301 549 V3.2.1 clause 9.1.4.3
applies-when: project.has-web-ui        # a detector fact (section 8)
checked-by: web-quality measure --rule web.contrast-minimum
fixes-by-itself: proposes the nearest declared token that passes
owner: accessibility
```

### 10.2 The areas

| Area | Holds | Comes from |
|---|---|---|
| `platform.*` | the five firstmate rules, renamed: `platform.never-write-to-a-project`, `platform.merge-only-with-a-person`, `platform.never-delete-unlanded-work`, `platform.workers-never-address-the-person`, `platform.report-results-as-they-are` | firstmate's hard rules, enforced in code (section 3) |
| `voice.*` | how the orchestrator writes to a person: first line is the outcome, at most one decision, full links, at most eight lines. Banned words and emoji are writing advice in 3.3, not a check | firstmate's etiquette, checked by `message-lint` (section 3) |
| `build.*`, `architecture.*` | warnings as errors, declared layers, settings that agents may not weaken | sections 7.5 and 9 |
| `security.*`, `supply-chain.*`, `pqc.*`, `release.*` | the controls of section 11 | OWASP ASVS 5.0, SLSA, CRA Annex I, the PQC report (section 12) |
| `api.*` | OpenAPI lint, contract tests, authorisation tests on new endpoints | OWASP ASVS 5.0, the OpenAPI specification |
| `data.*` | migration safety, schema-change detection | the GDPR Article 25 duty, the data inventory |
| `infra.*` | infrastructure-as-code and container checks | the standard tool's own rule sets, pinned |
| `docs.*` | generated reference docs, Markdown lint, links, decision records, README and runbook | arc42 (section 18), the project's own standard |
| `web.*` | accessibility, design-token use, design-system adoption, layout, performance budgets | WCAG 2.2, EN 301 549, the axe-core rule IDs, section 13 |
| `ai.*`, `privacy.*`, `agents.*` | AI Act duties, data inventory, agent provenance | section 11 |
| `conformance.*`, `observability.*` | the design's own requirements and decisions, and the telemetry names: traceability, drift, the decision invariants, one span and one metric per gate class | sections 24 to 26 |

### 10.3 Where the rules come from

We do not invent rules that a standard already writes. A rule either points to its source (a WCAG success criterion, an EN 301 549 clause, an ASVS requirement, a law article) or says "house rule" and names its reason. For accessibility, a rule maps to an axe-core rule ID and its tag, so a new axe-core release is a reviewed change to our mapping, not a surprise.

### 10.4 How it is versioned

Semantic versioning ([SemVer 2.0.0](https://semver.org/spec/v2.0.0.html)), applied to what breaks a build:

| Change | Version bump | Why |
|---|---|---|
| a new **blocking** rule, or an advisory rule promoted to blocking | major | it can turn a green project red |
| a new **advisory** rule | minor | it reports, it does not stop anyone |
| a fix to a rule's detection, wording or source | patch | no project changes colour for a correct reason |

axe-core already works this way for removals: a deprecated rule is switched off and removed only in the next major release (its `rule-descriptions.md`). axe-core publishes no written semver policy for adding rules, and ESLint's policy page could not be fetched to confirm, so ours is written down in the package itself rather than borrowed by citation.

### 10.5 Accessibility's legal baseline, stated exactly

EN 301 549 V4.1.1 was published on 2026-09-02 and aligns with WCAG 2.2 A and AA, but it is not yet cited in the Official Journal. Until it is, the presumption of conformity is V3.2.1, which maps to WCAG 2.1. The Rules check WCAG 2.2 AA, and each rule that goes beyond WCAG 2.1 is marked "ahead of the legal baseline", so an auditor can see both.

### 10.6 How a rule evolves

1. **A rule is born advisory.** For at least two minor releases it reports, and the fleet sweep (section 11) measures two numbers across every project: how often it fires and how often a fix is accepted.
2. **It is promoted to blocking** only when its false-positive rate is under 5% on the fleet and its fixes are accepted at least 80% of the time. The promotion is a major release with a migration note.
3. **It is retired** when its source is withdrawn or another rule covers it: deprecated in a minor release, removed in the next major.
4. **Every release has a changelog** generated from the rule records, and the documentation site (section 20) shows each rule with its history.

### 10.7 How a project uses it

With zero configuration (section 8), AI Engineering uses the Rules version it was released with. A project can pin a different version in one line; it cannot silence a single rule without an exception in `config.toml` (8.6), which needs a reason and an expiry date, and which the pull request body lists. A company's own skills, docs, feeds, templates and substitutions layer on top without forking the baseline: 10.11 and DV36.

### 10.8 platform-contracts

`platform-contracts` is its own public repository (Apache-2.0). It holds JSON Schemas for every event, every record and every command's `--json` output, and generates TypeScript types (npm) and Rust types (a crate), so both languages read the same shapes (section 17).

### 10.9 Neither is installed by hand

Both are packages that the products depend on, pinned to a version, the way a library is.

| Package | What it does | Who uses it | How it arrives |
|---|---|---|---|
| **Arcasiles Engineering Rules** (`@arcasiles/engineering-rules`) | The list of rules, as data. For each rule: its ID (`web.contrast-minimum`), what it requires, its level (blocking or advisory), where it comes from (a WCAG criterion, a clause of a law), when it applies (`applies-when`), and which command checks it. It holds no code that runs | AI Engineering decides which checks to run from it; `ai-eng rules explain <id>` reads it; the documentation site generates `/rules` from it | an npm dependency of `ai-engineering`, also bundled inside each release so it works offline. A project pins a version in `ai-engineering.lock` |
| **platform-contracts** | The shape of every piece of data the products exchange, as JSON Schema: the event envelope and its event types, the seven records (`check-result`, `task`, `decision` …), and each command's `--json` output. From those files it generates TypeScript types (npm) and Rust types (a crate). The list was 23 event types when the envelope was first measured; the five `artifact.*` events (section 14) and `task.forwarded` (4.5) came later, so 17.3 holds the current list of 29 and its count is part of that section's done-when | `agent-orchestrator` and the Arcasiles Artifacts server (Rust crate); `ai-engineering`, `web-quality` and the Artifacts client (npm) | a build-time dependency of each product. Nothing of it is installed on the machine on its own |

So a client installs `agent-orchestrator`, or just `ai-engineering`, and gets the right rules and contracts inside them. Updating the rules means updating `ai-engineering`, or changing the pinned rules version in the project, which is a reviewed change.

**Done when:** `ai-eng rules --json` prints every rule with its source and level, `ai-eng rules explain web.contrast-minimum` prints the record above, and a test proves every blocking rule has a `checked-by` command that exists.

### 10.10 The Security and Code style rules, each with its check

The two rule blocks in this repository's `AGENTS.md` (Security, lines 5-8; Code style, lines 10-21) become Engineering Rules. A rule whose line can be decided by a program gets a deterministic check in every supported language. A line that needs judgement gets a named place where it is judged, and never a fake gate. The exact flags, environment variables and comment markers are listed in code, not in this document: the guard list at `src/guards/no-verify.ts:12-29` (hook bypass) and `:194-206` (linter suppression) is the source, and the repository's own guard refuses to write those markers into any file, this report included.

**Security: what exists today, and what is added**

| Rule | Check today (evidence) | Added | Where it runs |
|---|---|---|---|
| `integrity.no-hook-bypass`: never skip a git hook or a check | The agent guard refuses the hook-skipping flags and environment variables (`src/guards/no-verify.ts:12-29`) and a moved hooks path (`:208`); pre-push re-runs the floor (`src/floor/index.ts:376-381`) | Nothing in the agent hook. CI re-runs every gate, so a local bypass gains nothing | agent hook, pre-push, CI |
| `integrity.no-suppression`: never silence a linter | The guard refuses the TypeScript, ESLint, oxlint, Biome, Python (lint, typing, Bandit) and clang-tidy suppression markers in agent edits (`no-verify.ts:194-206`) | The markers of the other stacks: Rust allow attributes, Go `nolint` comments, C# pragma and suppress-message attributes, Kotlin and Java suppress annotations, SwiftLint and ShellCheck disable comments. A scan of the diff at commit and in CI, so a person's edit is caught as well as an agent's | agent hook, pre-commit, CI (V2) |
| `secrets.none-in-files` | gitleaks at pre-commit (`src/floor/index.ts:107-163`), pre-push (`:364-409`) and CI (`.github/workflows/check.yml:98`) | none | pre-commit, pre-push, CI |
| `privacy.no-machine-paths`: no machine-specific absolute paths | Nothing. `git grep` finds 24 home-directory paths in 12 files, three of them research pages under `.ai-engineering/research/` holding a real person's home folder: this breaks `AGENTS.md:8` today | A regex for macOS, Linux and Windows home-directory paths over the diff; the existing 24 are fixed in V0 | pre-commit, CI (V0) |
| `privacy.no-personal-data-in-files` | Nothing | Deterministic only for what a pattern proves: email addresses, IBANs (mod-97 check) and phone numbers, outside an allow-list of test domains. Names, postal addresses and screenshots cannot be matched reliably; they go to the fixture rule, the PR Risk section and the review stage. Starts advisory until a fleet sweep measures false positives (10.6) | pre-commit, CI (V2, advisory) |

**Code style: one row per line**

| Line | Rule | Deterministic check, per stack | If no check exists |
|---|---|---|---|
| Names say purpose; no `data`, `temp`, `helper` | `style.no-generic-names` | ESLint `id-denylist`; clippy `disallowed_names`; the same denylist as a lint rule in each other stack's linter (golangci-lint, ruff, .NET analyzers, detekt, SwiftLint custom rule) | none needed |
| Prefix booleans and limits | `style.boolean-prefix` | typescript-eslint `naming-convention` with `types: ["boolean"]` | Other stacks have no equivalent rule (none found); the review stage checks it |
| Positive conditions | `style.positive-conditions` | ESLint `no-negated-condition`; Biome `noNegationElse`; ruff `SIM201`, `SIM202` | Other stacks: review stage |
| Early returns, flat control flow | `style.max-nesting` | ESLint `max-depth`, `complexity`; golangci-lint `nestif`, `gocognit`; clippy `cognitive_complexity`; SwiftLint `nesting` | Python, .NET, Java: a complexity rule, unverified, pinned in V2 |
| One function, one job | `style.function-size` | ESLint `max-lines-per-function`; golangci-lint `funlen`; clippy `too_many_lines` | Function size is a proxy; the job itself is judged in review |
| Write less code; prune unused code | `style.no-dead-code` | Go `unused`; Swift `unused_declaration`; knip (TypeScript), cargo-machete (Rust), vulture (Python): unverified, pinned in V2 | none |
| DRY | `style.no-duplication` | golangci-lint `dupl`; jscpd for the other stacks (unverified) | review stage for duplication of intent |
| SOLID, Clean Architecture | `architecture.dependency-rules` | the layer rules, declared once and checked natively (9.4) | the parts of SOLID that are judgement go to review |
| TDD | `quality.test-first` | advisory first (10.6): a pull request that changes source under a package that has tests, and adds or changes no test, is flagged; coverage of changed lines is evidence | judgement of test quality: review stage |
| KISS, YAGNI, Clean Code as principles | none | not decidable by a program | review stage with a model, the PR body's "What changed" and Risk sections, and the evidence record |
| Explain it so someone who doesn't code can follow | none | not decidable | `message-lint` for messages to you (3.5); the review stage for docs and PR text |
| Comments explain why; explain "huh?" moments; skip the obvious | none | not decidable (a comment that repeats the signature can be flagged by a model, not by a regex) | review stage |

**The visual side.** "Self-describing" applies to the interface too. Three checks are deterministic: no hand-written design values (13.3), components named by role and variant in the design system (`project.has-design-system` reads the catalogue; a name outside it is flagged), and every control has an accessible name (axe-core in the rendered page, 13.2). Whether a layout reads clearly is judged in review and by the person.

**Why judgement lines are not gates.** A gate that fires on opinion either blocks good work or gets switched off. Each of those lines lands where a reviewer already looks: the review stage writes a finding with a file and line, the PR body shows it, and the evidence record keeps it. Nothing is silently passed.

**Done when:** on a fixture per stack, a planted suppression marker, a home-directory path and an email address each fail the commit; a generic name fails the linter; the judgement lines appear as review findings, not as failures.

### 10.11 The organisation layer: what a company declares, and how the agent picks it up

**Outcome.** Our defaults stay standard: the linters, the code style, the commit and branch conventions, and the rule set, all sourced from official standards. What changes for a company is additive. It declares what it needs in one organisation pack (its own framework, its internal packages and feeds, its docs, its templates, "use this instead of that"), and the agent picks the pack up at the start of every task: the skills it names, the docs it requires, the registries it approves, the template it scaffolds from, the conventions it sets. The pack is versioned, signed and reviewed, and our updates never overwrite it. Relaxing one of our rules is the small, recorded case, not the point.

**What exists today** (audited in this repository):
- The base set is already a versioned package (10.1): one record per rule, its ID is its check ID, and it carries `source`, `applies-when` and `checked-by`.
- Adaptation today is three narrow mechanisms: a Rules version pin per project (10.7); `config.toml` for declarations, thresholds and the command-scope policy (`.ai-engineering/config.toml:14-20`); and `overrides.toml`, "the ONLY mechanism to turn a guard off", whose entries carry a reason and an `until` date that ride in the receipt and the `Governance-Override:` trailer (`src/chain/mod.ts:356-377`, `src/floor/entry.ts:11`, `src/commands/doctor.ts:375`).
- There is no organisation pack, no company skill path and no declared package source. Skills ship inside our products; a company's internal framework has nowhere to live.
- Seeded config already follows the right rule: a file is ours while untouched and becomes the project's on the first edit (`CHANGELOG.md:279`). The pack generalises that.

**How mature tools do it** (read 2026-12-13):

| Tool | Its model, in its words | What v6 takes |
|---|---|---|
| Claude Code plugin marketplaces | "Create your own marketplace when you want a group you choose, such as your team or your organization, to install your plugins and keep receiving your updates from a catalog you control"; the repository can be private, and "an administrator can require it on every machine" ([docs.claude.com](https://docs.claude.com/en/docs/claude-code/plugin-marketplaces)) | a company repo, registered once, distributing skills and docs |
| GitHub Copilot instructions | personal first, "repository instructions come next, and then organization instructions are prioritized last"; "the nearest `AGENTS.md` file in the directory tree will take precedence" ([docs.github.com](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions)) | precedence stated once: project over organisation, both over the baseline |
| MSBuild `Directory.Build.props` | "special imports ... customize the MSBuild build process for all projects under a folder" ([learn.microsoft.com](https://learn.microsoft.com/en-us/visualstudio/msbuild/customize-by-directory)) | a layer that applies by location, not by copying files |
| Backstage software templates | a template loads "skeletons of code", templates in variables, and publishes the result ([backstage.io](https://backstage.io/docs/features/software-templates/)) | `aorc new <template>` scaffolds the company's own shape |
| Renovate shared presets | presets live in an `extends` array, and "presets can be nested" ([docs.renovatebot.com](https://docs.renovatebot.com/config-presets/)) | a company preset is a delta on ours, not a fork |
| OPA signed bundles | a manifest with each file's SHA-256; activation only after the signature verifies ([openpolicyagent.org](https://www.openpolicyagent.org/docs/management-bundles)) | the pack is signed and verified, or it does not load |
| Vale styles / ESLint `extends` | the config "can adjust a single rule or a whole style without touching the files"; a project's own keys override the shared ones ([vale.sh](https://vale.sh/docs/styles), [eslint.org](https://eslint.org/docs/latest/extend/shareable-configs)) | rule deltas without forking the rule |

**The pack.**
1. **One repository per company**, on any git host, private by default. It is registered once (`aorc config org <url>`), or per project (`org = "<url>"` in `.ai-engineering/policy.toml`). Nothing is copied into the company's repositories, so nothing drifts.
2. **`org.toml` is the manifest.** Each entry carries a `when` (an `applies-when` fact, as the rules do), a `source` (a path inside the pack, or a signed artifact), and optionally `checks-with` (the command that proves it). The sections: `[[skill]]`, `[[doc]]`, `[[package-source]]`, `[[template]]`, `[[convention]]`, `[[prefer]]`, `[[rule]]`.
3. **Skills** are ordinary `SKILL.md` directories, discovered by the same loader as ours and renamed with an `org.` prefix so provenance is obvious in every message that names one. A project opts in through `policy.toml`.
4. **Docs the agent must read** before working, such as "how we build an API with the Acme auth package": injected once at task start, as a bounded block with its source path, and counted against the brief's context budget. Never read again per tool call.
5. **Approved packages and registries**: NuGet, npm and Maven feeds, declared with their URLs and the *names* of their credentials, never the values (the secrets port holds those, 5.8). Two rules enforce it: `deps.approved-source` (the lockfile resolves only from approved feeds) and `imports.allowed` (a replaced package is not imported where the pack says otherwise).
6. **Templates** scaffold the company's shape (`aorc new <template>`), and the normal pipeline runs on the result: Backstage's model, without the portal.
7. **Conventions**: commit style, branch names, pull-request titles and labels, declared as patterns. The existing `commit-msg` gate and `message-lint` read them instead of hard-coded defaults.
8. **"Use X instead of Y"** is one `[[prefer]]` entry, and it reaches both sides: the agent reads it in the skill and the brief, and the gate checks it where a command can. Where no command can decide, the review lens checks it against the same entry and cites it, so the finding and the declaration are one thing.
9. **Rule deltas stay the small case.** A company may tighten a rule, relax one with a reason and an expiry of at most 30 days, or replace a rule's parameters. Precedence is stated once: project delta over organisation pack over baseline. The regulated profile refuses a named list of relaxations (the hard blocks of 11.1). Every relaxation appears in the digest, the receipt and the trailer.
10. **Versioning, signing and updates.** The pack is a git repository with tags; setup and `doctor` verify the tag's signature with cosign and pin the commit. `aorc org update` shows what the company added, changed or removed, applies it on confirmation, and records an event. Our baseline updates never touch the pack, and a pack entry that names a rule the baseline removed is reported, never dropped.
11. **Resolved once, then cheap.** At task start the orchestrator writes `org.resolved.json` (pack commit, the skills, the docs' paths, the substitutions) into the lane's brief; the hooks read that file, keyed by the pack commit and the project. No per-tool-call parsing, and a cache hit is one file read.

**Where it lives and how you drive it.** AI Engineering loads and enforces it. Engineering Rules holds the baseline and the schema. Compliance Profiles holds the sector presets a pack may inherit. The orchestrator owns the pack (`aorc org add|update|show|verify`) and the `org.` skills. Commands: `aorc org add <url>`, `aorc org update`, `aorc org show`, `aorc org verify`, `aorc new <template>`, and `ai-eng rules explain <rule>` for the rule deltas.

**Cost.** It adds no milestone and no day. The pack and V2-12 to V2-15 wait until after the switch (DV44), so V2 stays 32 days and the build stays 166. The pack reuses the skill loader and the policy resolver, and the two new checks are ordinary rules in the wave-1 catalogue. DV36 A decided its shape.

**Done when:** a fixture pack adds a skill, a doc, a feed, a template, a convention and one substitution; a lane's brief lists them; a dependency from an unapproved feed fails at commit; a use of the replaced package fails where the pack forbids it; `aorc org update` shows the diff and applies it without touching the baseline; a bad signature stops the pack loading; and resolution is a cache hit on 20 consecutive tool calls.

## 11. Compliance by default: gates that do the work

Compliance must not slow development. This section turns every law and standard that reaches the build into a check that runs on its own, fixes or drafts what it finds, and leaves evidence. Laws and standards stay visible: 11.5 is the single map from each law or standard to what it asks of engineering, the rules that answer it, the evidence, and the deadline.

### 11.1 The rule every control follows

Arcasiles AI Engineering already decided this for its own guards in `DECISIONS.md:26-46` (D-002, "Governance improves by observability, not by more stoppers"; the rejected alternative is "More stoppers: they hide the pattern"). The platform extends that decision to every law and standard. Each control is one loop with four verbs, and only the last one involves a person:

1. **Detect** at the cheapest point that fits its latency ceiling (7.3): hot path (before the tool, 15 ms per call), commit (1 s), the background set (inside the worker's isolated copy, started at each commit, before a pull request exists), pull request CI (10 minutes), release. A control that does not fit a blocking ceiling runs in the background set, never in the agent's path.
2. **Do**: fix it (pin the action SHA, redact the logger call, raise the contrast token, add the missing test) or draft the artefact (SBOM, VEX entry, `SECURITY.md`, accessibility statement, `ai-system.yaml`, Annex IV section, DPIA trigger checklist, PR risk line).
3. **Prove**: write evidence the person never has to assemble: a verdict keyed to the diff, SARIF, a signed release bundle, and one line in the pull request's gate table.
4. **Ask** only for judgement no tool can make: risk classification, residual-risk acceptance, release approval, an expiring exception. The question arrives as a decision in the orchestrator's digest (section 2), never as a red CI job the person has to decode.

A gate that cannot do step 2 for a finding reports it as a decision for a person, with the draft fix attached. A gate that compared nothing is `unverified`, never green.

**Hard blocks** are a short fixed list: secrets, commit message, test integrity, security blockers, the floor, and three additions: a release without SBOM and provenance, a high-risk AI system without its `ai-system.yaml`, and a merge where the approver is the author on the `regulated` profile. "Security blockers" is not left to a gate's judgement. It is a versioned list of conditions: a secret detected; a critical or known-exploited CVE reachable in the shipped artefact; a SAST finding in a CWE Top 25 class at high confidence that a refuter confirms. Adding a condition is a catalogue change a person approves (decision DV5, section 22).

Lane gates make the agent fix things early, but they are advisory: the agent runs them in a tree it can edit. The verdict that counts for compliance comes from the protected CI workflow and its attestation (section 7).

### 11.2 One control catalogue: every law mapped to it, every control a command

The eng-compliance scout (`data/eng-compliance-research/report.md:252-347`) found that about 80% of the engineering duties across six EU laws and twelve standard families converge on ten universal controls plus overlays. The platform adopts that shape as one catalogue with stable IDs (its recommendation 5, `:346-347`), and adds three overlays the scout did not cover: Arcasiles brand, post-quantum, and agent provenance.

Every control emits its ID. A rule's ID is its check ID (section 10). `compliance-map.json`, versioned in the `ai-engineering` repository, maps each ID to article and clause. `compliance-profiles export --law dora --pack <folder>` reads the evidence pack that `ai-eng evidence pack` writes and prints the filtered, signed view an auditor asks for (planned: the pack in V2, the exporter in V6).

**Universal floor and the web and brand checks: one command each.** Stages are the pipeline stages of section 7; **bg** is the background set that each commit starts (7.3). Every row was checked against the speed budget on 2026-12-13: what needs Chrome, a device, the network or the whole tree left stages 2 and 4 for **bg**, and stage 4 reads its stored result.

| Check | Command (tool) | Passes when | Stages | Fixes by itself | Evidence | Laws and standards served |
|---|---|---|---|---|---|---|
| `security.secrets` (secrets and PII leak guard: gitleaks, `spoken-secret`, PII-in-logger rule) | `gitleaks git --redact --exit-code 1` (staged: `gitleaks git --staged`) | no finding outside the reviewed fixture list | 3, 4, 7 | moves the value to an environment variable and re-stages; redacts the logger call, strips fixture PII | SARIF, receipt | GDPR Art. 25/32, ISO 27001 A.5.17/A.8.12/A.8.24, CIR (EU) 2024/2690 Annex point 6.2, DORA RTS Art. 16, OWASP A02/A09, SSDF PW.6 |
| `governance.guardrails` (guardrails, signed history, separation of duties: floor chain, git floor, branch rulesets, CODEOWNERS) | the floor chain and git floor hooks (section 7); ruleset and CODEOWNERS presence check | hooks installed, rulesets and CODEOWNERS present, no unsigned override | hot path, commit, merge | scaffolds rulesets and the PR template; stamps `Governance-Override:` trailers | trailers, approver IDs | DORA RTS Art. 17, ISO 27001 A.8.25/8.32, CIR (EU) 2024/2690 Annex point 6.4, SLSA Source track (only once source provenance attestations are emitted; rulesets and CODEOWNERS alone do not meet it). the OWASP Top 10 for Agentic Applications (2026) is met by tool mediation (section 7), not by this control |
| `agents.provenance` | a `commit-msg` check for `Assisted-by: <harness>/<model>` | every agent commit carries it | 3 | adds the trailer and a PR label; the evidence pack lists the models that wrote the release | trailers, model list | EU AI Act Art. 50(2) machine-readable marking (defensive), ISO 42001 A.6/A.9, NIST AI RMF MAP |
| `supply-chain.dependencies` (SCA, frozen lockfile, licence allow-list, 72 h cooldown; security updates and fixes for known-exploited CVEs are exempt, patch latency is measured instead) | `osv-scanner scan source -r .` (Trivy's vulnerability scan answered the same question and is dropped here; Trivy stays for configuration scans, 16.3) | no high or critical finding without an OpenVEX `not_affected` entry | bg, 7, weekly (it needs the network, so never in a blocking stage) | opens the smallest version bump, or drafts the OpenVEX entry for confirmation | SARIF, VEX, licence manifest | CRA Annex I Part I-II, NIS2 6.6/6.10, DORA Art. 16, PLD Art. 7, OWASP A03:2025, SSDF PW.4 |
| `quality.static-analysis` (linter, typecheck, SAST; CodeQL optional, it needs GitHub Advanced Security on private repositories) | `opengrep scan --error --config <packs>` | no error-level findings | bg, 7 | runs the native auto-fixer; drafts a patch plus regression test for SAST findings | SARIF, architecture summary | ISO 25010 maintainability/security, ISO 27001 A.8.28/8.29, OWASP Top 10:2025, ASVS L1 |
| `supply-chain.ci-hardening` (CI and IaC: actionlint, zizmor, Trivy config, OpenSSF Scorecard) | `actionlint`, `zizmor .github/workflows` and `scorecard --local . --format json` | no findings, and a Scorecard score that never falls without a recorded reason | 3 when a workflow file is staged (milliseconds), 7 | pins actions to full SHAs, trims `permissions:`, applies secure-default Dockerfile and IaC patches | JSON reports | CRA Annex I Part I, CIR (EU) 2024/2690 Annex point 6.3, ISO 27001 A.8.9 |
| `quality.tests` (tests with code, no weakened assertions, RED first, changed-line coverage) | the stack's test command | exit 0, and changed-line coverage at or above the project's floor | 2 (affected tests only), bg (the full suite: 290-297 s here), 7 | writes the missing test; quotes the weakened assertion back to the worker | JUnit/LCOV, verdict | ISO 25010 functional suitability/reliability, DORA Art. 16/24, PLD Art. 10, SSDF PW.8 |
| `build.warnings-as-errors` | the stack's build with warnings as errors (section 9) | exit 0 | 2 (incremental), bg, 7 | none | build log | ISO 25010 maintainability (section 9) |
| `build.settings-protected` | the PreToolUse guard (section 7) | the edit does not weaken a setting | 1 | none | hook log | ISO 27001 A.8.25 (section 9) |
| `architecture.dependency-rules` | the stack's architecture test (section 9) | exit 0 | 2 (0.1 s here), 7 | none | test report | ISO 25010 maintainability (section 9) |
| `release.sbom-provenance` (Syft or cdxgen, CycloneDX 1.6; `actions/attest-build-provenance`; cosign) | `syft dir:. -o cyclonedx-json`, then `cosign verify-attestation` | signed and verifiable | release | fully automatic; one human click on the `release` environment | `*.cdx.json`, attestation, verify log | CRA Annex I Part II, PLD Art. 9/10, SLSA Build L2-L3, SSDF PS.2/PS.3 |
| `release.vulnerability-disclosure` (`SECURITY.md`, `security.txt`, supported-versions table, CRA Art. 14 drafts) | file check run by `ai-eng check run`: `SECURITY.md` and `security.txt` exist and list supported versions | both present and current | init, doctor, release | scaffolds CRA-ready `SECURITY.md`; drafts the GitHub advisory and CSAF file when a fix lands | committed files | CRA Art. 14 and Annex I Part II, SSDF RV.1 |
| `release.evidence-pack` | the release step that bundles the pack | signed archive and `RELEASE-EVIDENCE.md` present | release | bundles commit range, approvers, SARIF digests, SBOM, provenance and rollback tag | signed bundle | PLD Art. 9/10, DORA Art. 16/17, CRA Annex VII, ISO 27001 A.8.29/8.32 |
| `privacy.data-changes` (privacy by design diff guard: schema, logger, analytics) | a schema, logger and analytics diff detector | `DATA-INVENTORY.md` is updated in the same pull request | 4 (it reads only the diff: milliseconds), 7 | updates the inventory; posts a DPIA trigger checklist only when an Art. 35 trigger appears | inventory, checklist | GDPR Art. 5, 25, 35, EDPB Guidelines 4/2019 |
| `pqc.crypto-hygiene` | `opengrep scan --error --config pqc-weak-crypto.yml` | no findings | bg, 7 | rewrites hash and cipher defaults, removes curve pins | SARIF | NIST IR 8547, EU PQC roadmap step 1, CRA Annex I (state of the art) |
| `pqc.cbom` | `cdxgen --include-crypto -o cbom.cdx.json` | file written, and no asset classified `broken` | 7, release | drafts `docs/CRYPTO-INVENTORY.md` | CBOM | NIST IR 8547, EU PQC roadmap step 1, CRA Annex I |
| `pqc.hybrid-tls` | `ai-eng check run pqc.hybrid-tls --target <host>` | every declared endpoint negotiates `X25519MLKEM768` on TLS 1.3 | after deploy, weekly | opens the issue with the exact server setting | `tls-pqc-probe.json` | EU PQC roadmap, NIS2 Art. 21(2)(h) (section 12) |
| `pqc.regulatory-profile` | `conftest test cbom.cdx.json -p policy/eu-hybrid` | no denies | release (regulated profile) | drafts the PQC annex | annex draft | DORA RTS Arts. 6-7, CCN-STIC 862, ISO 27001 A.8.24 (section 12) |
| `web.accessibility-rendered` | `web-quality measure` | no violations at any width | bg, 7 (Chrome: the `a11y` CI job takes 34-119 s, so never at Stop) | drafts the fix | HTML and JSON report | EAA, EN 301 549, WCAG 2.2 AA (section 13) |
| `mobile.accessibility-audit` (new rule) | Android: `connectedAndroidTest` with Espresso `AccessibilityChecks.enable()`; iOS: `xcodebuild test` with XCUITest `performAccessibilityAudit()` | no violations in the audited screens | bg, 7 (it needs an emulator or simulator) | drafts the label or target-size fix | test report | EAA, EN 301 549 clause 11 |
| `mobile.store-readiness` (new rule) | Android: `targetSdk` against the Google Play target API level policy; iOS: `PrivacyInfo.xcprivacy` present | file and value present | 4, release | drafts the manifest or privacy-manifest change | check result | store policies (unverified here) |
| `web.design-tokens-source` | stylelint, ESLint (section 13) | no raw design values | 1 (the edited file), 3, 7 | replaces exact matches | lint report | Arcasiles design system (section 13) |
| `web.design-tokens-rendered` | `web-quality measure --tokens <file>` | every painted colour and font is a token | bg, 7 | none | report | Arcasiles design system (section 13) |
| `brand.copy` (projects whose customer profile declares a copy check) | the profile's copy checker; for the `arcasiles` profile, the `brand_check` tool of the Arcasiles Brand MCP server | no CRITICAL or HIGH findings | bg, 7 (a call to the brand server) | rewrites vetoed wording. Its tone lint is broken today (section 13) and is repaired in V0 | brand report | Arcasiles brand canon |

| `conformance.traceability` | `ai-eng check run conformance.traceability` (26.3) | every blocking requirement has a passing test, no test is orphaned, no changed file is uncovered, and no public command is missing from `platform-contracts` | bg, 7 | writes the missing test stub and the uncovered-file list, never a waiver | `conformance.json`, one row in the pull request | this design (24, 26), DORA Arts. 16-17 change control, ISO 27001 A.8.32 |
| `conformance.decisions` and `conformance.drift` | `ai-eng check run conformance` (26.4, 26.3) | no decision is contradicted and no design section disagrees with the code | bg, 7 | names the DV or the section; never fixes a decision by itself | `conformance.json` | this design (26), DORA Arts. 16-17, CRA Annex I Part I diligence |

**The design checking itself.** The last two rows are not a law mapped to a control: they are this design held to its own words, and section 26 is their argument.

**Coverage kinds beyond the web and the floor.** Section 9 sets out what is checked per kind of engineering. These rows are the commands. All are planned, V2: none exists as a check today, and tool versions are pinned in V2.

| Kind | Rule area | Command (tool) | Passes when | Status |
|---|---|---|---|---|
| API (back end) | `api.*`, `security.*` | `spectral lint <openapi file>`; contract tests; authz tests on new endpoints; OWASP ASVS 5.0 L1 checks | exit 0; every new endpoint has an authz test | planned, V2 |
| Data | `data.*`, `privacy.data-changes` | `squawk <migration files>` for Postgres migration safety; schema-change detection feeding `DATA-INVENTORY.md` | exit 0; inventory updated in the same pull request | planned, V2 |
| Infrastructure as code | `infra.*` | `terraform fmt -check`, `terraform validate`, `tflint`, `trivy config` (rule list pinned), `kubeconform` for Kubernetes manifests, `hadolint` for Dockerfiles, `conftest test` for policy as code | every command exits 0 | planned, V2 |
| Documentation | `docs.*` | reference docs generated from the code; Markdown lint; `lychee` link check; an architecture decision record per decision a pull request makes (section 18); README and runbook present for anything deployable; accessibility statement for web | generated docs match the code; lint and links clean; ADR present | planned, V2 |

**Overlays: they switch on by detection and cost nothing where they do not apply.** Detection is section 8.

| Overlay | Trigger | Controls | What it does on its own |
|---|---|---|---|
| A. Web and accessibility | a frontend framework or HTML templates, detected from the tree (8.5) | `web.accessibility-rendered` (WCAG 2.2 AA in the rendered page, `web-quality`, axe-core, every width plus forced colours); `web.accessibility-lint` (eslint-plugin-jsx-a11y or the framework equivalent); `web.accessibility-statement` (accessibility statement and EN 301 549 conformance report draft); `web.accessibility-manual` (the checklist automation cannot cover: screen reader journeys, alt-text quality, plain language); `web.quality-config` (mobile-first, CLS, byte budgets). For a mobile app (`project.has-mobile-app`): `mobile.accessibility-audit` and `mobile.store-readiness` (both new rules, section 9.6) | Repairs contrast tokens and target padding. Proposes semantic, label and alt-text changes for a person to confirm. On first run it records a baseline with an expiry date, so only new violations block. Drafts the statement each release from measured pass counts and the open manual items, for a named person to sign |
| B. Design tokens and brand | every web project (tokens); the project's customer profile names a brand (1.6) | `web.design-tokens-source`, `web.design-tokens-rendered`; `brand.copy` when the profile declares one | Replaces a hand-written value with its token; rewrites vetoed wording with the canon's alternative (section 13) |
| C. AI system (EU AI Act) | an LLM SDK, prompt directory, model weights or MCP config | `ai-system.declaration` (`ai-system.yaml`: role, risk class, intended purpose, Art. 5 screen, Art. 50 flags); `ai-system.transparency` (Art. 50 disclosure tests, C2PA on generated media); `ai-system.evals` (eval and red-team on prompt or tool-schema diffs: Promptfoo, garak); `ai-system.ml-bom`; `ai-system.technical-file` (Annex IV dossier draft, high-risk only); `ai-system.logging` (Art. 12 logging and Art. 14 stop/override tests, high-risk only) | Drafts `ai-system.yaml` from the SDKs it finds; regenerates the dossier from evals and the ML-BOM; flags a missing disclosure as a PR suggestion with the component diff |
| D. Regulated release | `profile = "regulated"` in `.ai-engineering/config.toml` | DAST (OWASP ZAP baseline/API) on release candidates; author, reviewer and release approver are three people; prod/non-prod separation in IaC; rollback proof; DORA change record; CRA Annex VII index; mutation testing on security paths | Writes the change record and the technical-file index; never auto-approves |
| E. Post-quantum services | endpoints declared in `[pqc] endpoints = [...]` (`.ai-engineering/config.toml`), or data stores tagged with a confidentiality lifetime | `pqc.hybrid-tls` (TLS 1.3, X25519MLKEM768, AES-256-GCM, HSTS) after deploy and weekly; harvest-now-decrypt-later lifetime tags in `DATA-INVENTORY.md` checked against probe results. On the `regulated` profile, `pqc.regulatory-profile` (section 12) joins overlay D | Opens an issue or PR with the exact config fix (NGINX `ssl_conf_command Groups`, Postgres 18 `ssl_groups`, HSTS) |

**Out of scope for the customer's repositories**, stated in the docs and the UI so nobody mistakes the tool for a compliance department: DPO appointment, lawful basis, FRIA, notified bodies, EU database registration, ENISA/CSIRT filings, ISMS/AIMS certification, TLPT procurement, CE marking. AI Engineering hands those teams the evidence instead (table at `eng-compliance-research/report.md:299-306`, adopted unchanged). The same duties are in scope for Arcasiles' own products: see 11.6.

**Fleet scale.** `aorc sweep --check <id> --projects all` runs one check across every registered project and opens one fix task for each failing project. The name `sweep` is not yet in the command list of section 17; it is built after the orchestrator core (V3).

**Done when:** `ai-eng check run` on a repository that has the tools installed prints one row per check above that applies, each with its exit code and a link to its `check-result` file, and every row cites its control ID.

### 11.3 Baseline run, today, on this repository

All five checks ran on `ai-engineering` at `e76ecff2` (this worktree), read-only, through one script, `run.sh`. The whole run took about 10 seconds.

| Check | Tool | Command | Exit | Result | What it produced |
|---|---|---|---|---|---|
| `security.secrets` | gitleaks 8.30.1 | `gitleaks dir <repo> --redact --report-format json --exit-code 1` | 1 | 8 findings, all planted test fixtures: 7 in `tests/spoken-secret.spec.ts` (lines 17-161) and 1 at `tests/hardening.spec.ts:889`. They are the fake keys the spoken-secret guard is tested against. No real secret | a `.gitleaksignore` with these 8 fingerprints, so the check turns green and any new finding blocks |
| `pqc.crypto-hygiene` | semgrep 1.172.0 with our 4-rule pack (`weak-crypto.yml`) | `semgrep scan --config weak-crypto.yml <repo> <fixture>` | 0 | 0 findings in the 107 source files scanned. semgrep's default ignore list skips tests. On a planted fixture, 3 of 3 caught: MD5 (line 2), 3DES (line 3), RSA-2048 (line 4) | none needed; the rule pack is proven to fire |
| `supply-chain.ci-hardening` | actionlint 1.7.12 | `actionlint -format '{{json .}}'` | 1 | 1 finding: `.github/workflows/check.yml:228`, shellcheck SC2337, an exit-code race between `pipefail` and `grep -q` | a one-line fix PR: feed `grep` from `<<<` instead of a pipe (V0) |
| `supply-chain.dependencies` | Trivy 0.77.0 | `trivy fs --scanners vuln,secret <repo>` | 0 | `bun.lock`: 0 vulnerabilities, 0 secrets | none |
| `pqc.hybrid-tls` | Node 26.14.0, OpenSSL 4.1.1, a 40-line probe (`tls-hybrid-probe.mjs`) | offers `X25519MLKEM768` first, then `X25519` | 0 | arcasiles.com: TLS 1.3 with X25519MLKEM768, hybrid post-quantum: pass. www.cloudflare.com and www.google.com are hybrid. github.com negotiates X25519 only, which is classical. login.microsoftonline.com reset the connection when the hybrid group was offered | the probe needs a second, classical-only attempt, to tell "rejects a large ClientHello" from "down" (section 12; V6 acceptance) |

The weak-crypto rule pack and the probe are listed in section 23.

**Not run, because the tool is not installed on this machine:** zizmor, OSV-Scanner, Opengrep, Syft, cdxgen, cosign, conftest. They arrive through `aorc setup`, which installs every scanner from the pinned `toolchain.lock` (section 16). They are listed so nobody reads the table above as complete.

**Done when:** after V2, one run of the five checks above across the fleet's 8 repositories produces one result table and the fix pull requests, and every row links to its `check-result` file.

### 11.4 EU AI Act: obligations by role and risk class

Dates verified on 2026-12-12: the Digital Omnibus on AI is Regulation (EU) 2026/1744, published in the Official Journal on 24 July 2026 and in force on 27 July 2026. Stand-alone high-risk (Annex III) obligations now apply from **2 December 2027** and high-risk AI in Annex I products from **2 August 2028**. Art. 50 transparency has applied since **2 August 2026**. Sources: secureprivacy.ai, fontvera.eu and usercentrics.com summaries of the published regulation; EUR-Lex itself was not opened.

| Role and class | Applies since / from | Engineering controls (overlay C unless noted) | Evidence produced |
|---|---|---|---|
| Any role: prohibited practices (Art. 5) | 2 Feb 2025; the Omnibus adds points (ba) and (bb), AI systems that generate non-consensual intimate imagery or child sexual abuse material, from 2 Dec 2026 (`provisional` until checked against the CELEX text) | `ai-system.declaration` screens intended purpose against Art. 5 at intake; the orchestrator refuses to shape a task whose `ai-system.yaml` declares a prohibited purpose | versioned manifest |
| Any role: AI literacy (Art. 4, simplified by the Omnibus) | 2 Feb 2025 | none in code; the contract and skills explain what agents did and why (company duty) | n/a |
| Provider, limited risk / transparency (Art. 50) | 2 Aug 2026 | `ai-system.transparency`: end-to-end test asserting the "you are talking to an AI" disclosure; C2PA on generated media; machine-readable marking on synthetic text APIs | test report, media manifests |
| Provider, high-risk (Arts. 9-17, Annex IV) | 2 Dec 2027 (Annex III), 2 Aug 2028 (Annex I) | `ai-system.evals` per release (accuracy, robustness, bias slices, red-team); `ai-system.technical-file` Annex IV dossier regenerated per release; `ai-system.logging` (Art. 12) and human oversight stop/override tests (Art. 14); overlay D for QMS-grade change records | dossier, eval reports, ML-BOM, logs schema |
| Deployer, high-risk (Arts. 26-27) | same dates | log retention of at least 6 months as an IaC check; override audit trail | IaC report, deployment record |
| GPAI model provider (Arts. 53-55) | 2 Aug 2025 | out of scope for almost every Arcasiles project (they consume models); the ML-BOM records which GPAI each system calls and its provider documentation link | ML-BOM |
| Free and open-source AI (Art. 2(12)) | n/a | SPDX licence and weights-availability metadata so a downstream integrator can tell whether the exemption applies | SBOM fields |

**What the orchestrator and AI Engineering are under the Act.**
- **Provider of the orchestrator.** Arcasiles Agent Orchestrator is an AI system that Arcasiles places on the market under its own name, under a licence by contract (decision DV11, section 22).
- **Deployer of GPAI models.** Arcasiles also uses general-purpose models for its own development.
- **Not high-risk.** The orchestrator is not used in an Annex III area.
- **Art. 50 applies.** The orchestrator interacts with people, and the open-source exemption in Art. 2(12) does not lift Art. 50 obligations.
- **Art. 50(1) is a position to write down.** Its exception for interactions that are obvious to a reasonably well-informed person is the likely reading for a developer who starts an agent. It is a legal position for counsel to write down, not something this report can clear.
- **Art. 50(2) is the arguable exposure.** It requires machine-readable marking of synthetic text, which could cover generated code and PR text. `agents.provenance` marks every agent commit and PR at near-zero cost.
- **Risk class is a signed decision.** In customer repositories, `ai-system.declaration` never fills in a risk class itself. The class is a signed decision for a person, with a written rationale, one option per Annex III point, fixed per release. The gate checks that the decision exists and is signed, never the field alone.

Dates in this section come from published secondary summaries of Reg. (EU) 2026/1744 (Cuatrecasas, the Slovenian regulator AKOS's FAQ, the European Parliament's legislative train). Every Omnibus-dependent date is `provisional` until checked against the CELEX text. Before this section appears in a bank's deck, Arcasiles needs one written legal position on its role and on Art. 50. This is an engineering reading, not legal advice; the scout's disclaimer at `eng-compliance-research/report.md:8` applies.

### 11.5 Laws and standards: the engineering baseline beyond the AI Act

The eng-compliance scout landed (`data/eng-compliance-research/report.md`, 2026-12-11) and its map is adopted. This table ranks it by value against friction, engineering duties only, company governance left out. Every row is already a control in 11.2, so nothing here adds a second mechanism. Control IDs are the catalogue names; the scout's short codes map as follows: SEC-01 is `security.secrets`; SUP-01 and SUP-02 are `supply-chain.dependencies` and `release.sbom-provenance`; REL-01 and REL-02 are `release.sbom-provenance` and `release.vulnerability-disclosure`; EVD-01 is `release.evidence-pack`; QLT-01 is `quality.static-analysis`; QLT-02 is `quality.tests`; GOV-01 is `governance.guardrails`; PRV-01 is `privacy.data-changes`; PQC-01 and PQC-02 are `pqc.crypto-hygiene` and `pqc.cbom`.

| Rank | Instrument | Status on 2026-12-12 | Engineering duty that reaches the build | Our rules | Friction | Verdict |
|---|---|---|---|---|---|---|
| 1 | Cyber Resilience Act, Reg. (EU) 2024/2847 | Art. 14 reporting live since 11 Sep 2026; full application 11 Dec 2027 | SBOM, no known exploitable vulnerabilities, secure defaults, signed updates, CVD policy, support period, technical file | `supply-chain.dependencies`, `release.sbom-provenance`, `release.vulnerability-disclosure`, `release.evidence-pack` | very low (CI) | On by default |
| 2 | Product Liability Directive, Dir. (EU) 2024/2853 | applies to products placed from 9 Dec 2026 | Evidence that defeats the Art. 10 presumption of defect: test, scan, patch and update history per release | `release.evidence-pack`, `quality.tests` | very low | On by default; the reason the evidence pack is not optional |
| 3 | GDPR Art. 25 (privacy by design and by default), Art. 32 and Art. 35, as engineering duties | live since 2018 | privacy-protective defaults, minimisation and TTLs, PII-free logs, erasure and export paths, DPIA triggers | `security.secrets`, `privacy.data-changes` | low | On by default |
| 4 | European Accessibility Act + EN 301 549 + WCAG 2.2 | EAA live since 28 Jun 2025; EN 301 549 v4.1.1 published 2 Sep 2026 | WCAG 2.2 AA in the rendered product and in mobile apps (EN 301 549 clause 11, software), accessibility statement | overlay A | low in CI | Auto-on for UI |
| 5 | ISO/IEC 27001:2022 Annex A 8.25-8.33 | active | secure SDLC, secure coding, security testing, environment separation, change management, test-data protection | `governance.guardrails`, `quality.static-analysis`, `quality.tests`, overlay D | low | On (evidence, not certification) |
| 6 | NIS2 CIR (EU) 2024/2690 point 6 | live, uneven national transposition | secure development and configuration, change management, pre-deployment testing, patching | same controls | low | On; no extra mechanism |
| 7 | DORA RTS (EU) 2024/1774 Arts. 16-17 | live since 17 Jan 2025 | SAST and DAST before deploy, independent approver, rollback, change record | overlay D | medium (DAST needs a running target) | Opt-in `regulated` profile |
| 8 | ISO/IEC 25010:2023 | active | the quality vocabulary: functional suitability, reliability, maintainability, security, interaction capability, safety | `quality.static-analysis`, `quality.tests`, overlay A | low | On; used as the names of quality scenarios (section 18) |
| 9 | NIST SSDF SP 800-218 / 218A | active | the backbone that maps 1:1 to the controls | all | none extra | Used as the mapping spine |
| 10 | OWASP ASVS 5.0 L1, Top 10:2025, LLM and Agentic Top 10 | active | the security test vocabulary; ASVS L2/L3 only for regulated | `quality.static-analysis`, overlays C and D | low (L1) | L1 on; L2/L3 regulated |
| 11 | SLSA 1.2, CycloneDX 1.6 / SPDX 3.0, OpenSSF Scorecard, CIS supply-chain guide | active | provenance, SBOM, repo posture | `release.sbom-provenance`, `supply-chain.dependencies` | very low | On |
| 12 | ISO/IEC 42001, 5338, 23894, NIST AI RMF | active | AI system inventory, lifecycle evidence, risk register, evals | overlay C | low if drafted | Auto-on for AI systems |
| 13 | NIST IR 8547 + EU PQC roadmap | IR 8547 final 27 Oct 2026; EU first steps by end-2026 | crypto inventory now, hybrid key exchange, agility | `pqc.crypto-hygiene`, `pqc.cbom`, overlay E | low | Inventory on; rest overlay |

The EU AI Act (11.4) sits beside this list: its dates are 2 Feb 2025, 2 Aug 2025, 2 Aug 2026, 2 Dec 2027 and 2 Aug 2028.

**What the platform deliberately does not do**, because it would turn the floor into a wall: DAST on every PR (regulated releases only), mutation testing on every PR (nightly), Lighthouse scores as a gate (web-quality measures the underlying defects), ASVS L2/L3 by default, and any certification workflow.

**Two corrections to today's `ai-engineering` that the baseline forces**, both from the scout and verified in the tree:
- The generated client CI (`templates/ci.yml.tpl:93-96`) installs `semgrep==1.172.0 --config p/ci`. The Semgrep rules licence changed in December 2024 and is a procurement problem for banks. Default SAST moves to Opengrep (LGPL-2.1), with CodeQL as an optional adapter.
- `.ai-engineering/receipts/` are "Log, not proof" (`README.md:103`). Compliance-grade evidence is anchored in CI attestations and the signed release bundle, where a laptop cannot forge the verdict; local receipts stay as fast telemetry.

### 11.6 Our own duties, record keeping, and air-gapped use

**Arcasiles' own products are in scope.** The out-of-scope list in 11.2 applies to the customer's repositories. For the products Arcasiles ships (AI Engineering, Web Quality, the orchestrator, Arcasiles Artifacts, Compliance Profiles), Arcasiles is the manufacturer, so those duties are ours. The platform dossier is a workstream with an owner, VP in the roadmap (section 21):
- our own SBOM and CBOM;
- the CRA technical file (Annex VII) and a declared support period;
- a PSIRT intake that answers within 24 hours, which the CRA Art. 14 reporting clock needs;
- a customer-facing supplier pack mapped to DORA Arts. 28-30 and NIS2 Art. 21(2)(d).

Arcasiles Compliance Profiles (private, section 1) turns the open-core evidence into the dossier an auditor reads: AI Act Annex IV technical documentation, the CRA technical file, the EN 301 549 conformance report, and DORA register-of-information entries.

**The compliance map is reviewable data, not a list of labels.** Each row of `compliance-map.json` names:
- the instrument (CELEX number) and the article;
- the quoted operative sentence and its applicability condition;
- the control and the evidence artefact;
- the reviewer and the review date.

Changing a row takes two people. A mapping that cannot quote the sentence it satisfies is deleted. Dates that depend on the AI Omnibus stay marked `provisional` until a person checks them against the CELEX text.

**Retention and immutability.** Each instrument's retention period is in the map:
- AI Act Art. 18: 10 years of technical documentation;
- CRA Annex VII: 10 years;
- DORA: at least 5 years.

The release evidence pack and the anchored event log go to object-lock (WORM) storage, and a scheduled job restores and verifies them. A customer who runs only `ai-engineering` keeps the pack in their own release storage; the docs say exactly which files must go there.

**Air-gapped and egress-filtered builds.** Bank and hospital build farms filter outbound traffic, so `profile = "no-egress"` is first-class. Vulnerability databases (OSV, Trivy) and model eval sets come from a signed local mirror. Attestations are verified offline with bundled trust material. The offline toolchain bundle of section 16 installs the scanners. Any control that cannot run offline reports `unverified`, never green.

**Done when:** a run with outbound traffic blocked marks every control that needs the network as `unverified`, none as green, and the evidence pack verifies offline.

### 11.7 Dependencies today, measured

All commands ran on 2026-12-12 in this worktree at `e76ecff2`, read-only. `git status --porcelain` printed nothing before and nothing after. Bun 1.4.5 ran locally; CI pins Bun 1.4.4 (`.github/workflows/check.yml`). The repository has no workspaces: `packages/web-floor` is one private package with peer dependencies only, so the root lockfile is the whole tree.

| Command | Result |
|---|---|
| `bun audit` | exit 1. 16 vulnerabilities in 6 packages: 1 critical, 3 high, 10 moderate, 2 low |
| `bun audit --audit-level=high` (the CI command) | exit 1 |
| `bun audit --production` | "No vulnerabilities found (checked 6 packages)" |
| `bun outdated` | 11 of 11 direct packages are behind the latest release: 2 major, 4 minor, 5 patch. Two of the 11 are runtime dependencies |
| `osv-scanner` | not run: `command -v osv-scanner` printed nothing, and nothing was installed |
| `trivy fs --scanners vuln --severity HIGH,CRITICAL bun.lock` | not run to a result: the vulnerability database download failed (network). Section 11.3's earlier run reported 0 on this lockfile; why it differs from `bun audit` is unverified |

**The 16 findings.** All come in through the two mutation-testing dev tools, and none through the shipped runtime (`@clack/prompts`, `fast-wrap-ansi`, `package.json` `dependencies`).

| Package | Findings | Comes in through |
|---|---|---|
| `cross-spawn@7.0.6` | 1 critical, 2 high: command and argument injection when spawning on Windows | `@stryker-mutator/core` > `execa` |
| `ws@8.21.0` | 1 high: memory exhaustion by unbounded pong replies | `@hughescr/stryker-bun-runner` |
| `fast-uri@3.1.7` | 3 moderate, 2 low | `@stryker-mutator/core` > `ajv` |
| `qs@6.15.1` | 4 moderate | `@stryker-mutator/core` > `typed-rest-client` |
| `minimatch@10.2.6` | 2 moderate | `@stryker-mutator/core` |
| `smol-toml@1.7.2` | 1 moderate | `@hughescr/stryker-bun-runner` |

**The 11 outdated packages.** Major: `@changesets/changelog-github` 1.0.0 to 2.0.1, `@stryker-mutator/core` 9.6.1 to 10.1.1. Minor: `@clack/prompts` 1.7.0 to 1.9.0 (runtime), `@changesets/cli` 3.0.1 to 3.1.0, `@hughescr/stryker-bun-runner` 1.3.8 to 1.8.3, `oxlint` 1.80.0 to 1.96.0. Patch: `fast-wrap-ansi` 0.2.2 to 0.2.4 (runtime), `@types/bun`, `axe-core`, `oxlint-tsgolint`, `playwright-core`. `bun outdated` marks three of these as not the true latest, because of the minimum release age.

**Does CI enforce this deterministically today? Partly.**

| Control | Where | State |
|---|---|---|
| Audit fails the build | `.github/workflows/check.yml:113-114`, in the `security` job (`:85`): `bun audit --audit-level=high` | yes, on every push and pull request (`:4`) |
| Filesystem scan | `.github/workflows/check.yml:109`: `trivy fs --severity HIGH,CRITICAL --exit-code 1` | yes, same triggers |
| A new version waits a week | `bunfig.toml:12` and `:16` (`exact = true`, `minimumReleaseAge = 604800`) | yes, at install |
| GitHub Actions kept current | `.github/dependabot.yml:8-15`, weekly, with a 7-day cooldown | yes |
| Outdated packages | nothing in `.github/` or `scripts/` runs `bun outdated` or opens an update pull request | no. Dependabot skips npm on purpose, because it cannot write `bun.lock` (`.github/dependabot.yml:2-6`) |
| A schedule for the audit | `check.yml` runs only on push and pull request. The only schedules are the nightly `mutation.yml:28-30` and `platforms-deep.yml:10-11` | no |

Whether `security` is a required check on `main` was not read (branch protection is not in the repository): unverified.

**The gap.**
1. **No scheduled audit.** A new advisory is seen only at the next push. The last run of `check` on `main` (2026-11-29) passed; the same audit command exits 1 today.
2. **Runtime and dev tools are treated alike.** Today the one critical sits in a mutation-testing tool, yet it would turn every pull request red.
3. **Nobody looks at outdated packages.** All 11 are behind, and no job says so.
4. **An override pins a vulnerable version.** `package.json:63` pins `smol-toml` to 1.7.2, which `bun audit` reports as vulnerable (up to 1.8.0).
5. **OSV-Scanner is missing here.** The catalogue (11.2) names it for `supply-chain.dependencies`; it arrives with `setup` (section 16).

**The rule.** Who checks, when, and what blocks:

| Finding | Who checks | When | What happens |
|---|---|---|---|
| High or critical vulnerability in a runtime dependency | the CI `security` job and `pre-push` (stage 4), with `bun audit --production --audit-level=high` and OSV-Scanner | every push and pull request, plus a daily scheduled run on `main` | blocks the merge; the daily run opens a fix task |
| High or critical in a dev-only tool | the same job, without `--production` | the same | blocks a pull request that adds or upgrades that tool. A new advisory against code already on `main` opens a fix pull request, with a 7-day target, and does not block unrelated pull requests |
| Moderate or low | the same job | daily | listed in the run summary; never blocks |
| Outdated direct package | a scheduled workflow, `deps-weekly` | weekly | one pull request for patch and minor, one pull request per major; never blocks. The 7-day minimum release age applies |
| GitHub Actions versions | Dependabot (exists) | weekly | a pull request, as today |

The same rule applies to every governed repository through the check `supply-chain.dependencies`. The vulnerability tool comes from the detector's stack facts: `bun audit` for Bun, `cargo deny` for Rust (section 9.5), OSV-Scanner as the common floor.

**Done when:** in V0, a planted high-severity runtime dependency in a fixture repository blocks the pull request, the daily run opens a fix task, and a weekly run on this repository opens one pull request for its patch and minor updates and one for each of its 2 majors.

## 12. Post-quantum by default

This section folds in the post-quantum scout's report (`data/pqc-security-research/report.md`, 2026-12-12; "the PQC report" below) and does not redo its research. Its gates (its section 4) slot into the catalogue of section 11 as they stand, because they already follow detect, fix or draft, prove, ask. The PQC report ran live probes and read the primary sources.

### 12.1 The rule that decides everything

Confidentiality and authentication are different risks (PQC report §2). The real risk today is **harvest now, decrypt later**: traffic recorded now can be read once a quantum computer exists. Long-lived confidential data in transit therefore needs hybrid key exchange now. Signatures cannot be forged retroactively, so the signature migration can wait for upstream.

NIST IR 8547 (final 27 Oct 2026) covers RSA, ECDSA, EdDSA, DH and ECDH at **all key sizes**. They are deprecated after 2030 and disallowed after 2035 (PQC report §1.1).

### 12.2 The three buckets (PQC report §3)

| Bucket | What goes in it |
|---|---|
| **1. Necessary now (2026-2027)** | **A CycloneDX 1.6/1.7 CBOM for every governed project.** The EU roadmap wants one by end-2026 and Spain's CCN-STIC 862 by 31 May 2027. DORA RTS Arts. 6-7 and CRA Annex I audits already ask for it.<br>**Ban broken crypto and anti-PQC pins**: MD5, SHA-1 for security, 3DES/RC4, ECB, RSA < 2048 and TLS 1.0/1.1. The pins are hard-coded curves (`ecdhCurve: 'P-256'`, `ssl_ecdh_curve` without `X25519MLKEM768`); they silently switch off OpenSSL 3.5's automatic hybrid.<br>**Hybrid TLS on every hop** that carries PII, financial or health data.<br>**Lifetime tags** on stores and APIs holding data that must stay secret for more than 5 years. |
| **2. Cheap default everywhere** | Hybrid TLS 1.3 `X25519MLKEM768` plus HSTS at edge and origin, at zero cost.<br>Base images at OpenSSL ≥ 3.5, Node ≥ 24 or Bun ≥ 1.4.<br>AES-256-GCM, SHA-256/384 and 256-bit secrets.<br>OpenSSH ≥ 10.0, whose default is `mlkem768x25519-sha256`.<br>Postgres 18 `ssl_groups = 'X25519MLKEM768:X25519:prime256v1'`.<br>Crypto agility in code: one crypto config module, `{alg, kid, v}` on blobs and tokens, and storage columns that can hold a 3.3-4.6 KB ML-DSA signature.<br>A CBOM in release and PR evidence. |
| **3. Later, or skip today** | ML-DSA WebPKI certificates: wait for Merkle Tree Certificates (2028-2030).<br>ML-DSA in Sigstore, SLSA and GitHub attestations: wait for upstream.<br>PQ git tag signing (`ssh-mldsa44-ed25519`): wait for GitHub and distro OpenSSH.<br>ML-DSA on short-lived session JWTs: skip. They have no harvest-now exposure and would add about 4.4 KB per header.<br>Pure-JS PQC packages: avoid, because Node and Bun ship FIPS 203/204/205 natively.<br>Pure CNSA 2.0 Cat-5 on commercial EU apps: an opt-in profile only. |

### 12.3 The gates, placed in the catalogue (PQC report §4.1)

| Gate | Where | Detects | Does on its own | Asks a person only when |
|---|---|---|---|---|
| `pqc.crypto-hygiene` static crypto hygiene and agility | floor, local and PR (under 5 s) | Using Opengrep `pqc-agility` rules and Trivy config: broken primitives and anti-PQC curve pins; `minVersion` below TLS 1.2; hard-coded `RS256` without an allowlist; key or signature columns too small; base images with OpenSSL < 3.5 | Rewrites hash and cipher defaults, removes the pins, raises `minVersion`, widens the columns, and opens the base-image bump PR | A legacy client genuinely needs a fallback; it gets a dated exception in `pqc-policy.yaml` |
| `pqc.cbom` automated CBOM | floor, release and any crypto or lockfile diff | `cdxgen --include-crypto` for JS/TS and other languages; `cbomkit-theia` for keys, certificates and container config; `sonar-cryptography`, optional, for Java, Python and Go. Each asset is classified `quantum-safe`, `hybrid-pqc`, `quantum-vulnerable` or `broken` | Emits the signed `*.cbom.cdx.json` and drafts `docs/CRYPTO-INVENTORY.md`, listing each vulnerable call site and its migration target | A PR introduces a new quantum-vulnerable key exchange or an unvetted crypto dependency |
| `pqc.hybrid-tls` live TLS probe | overlay E, post-deploy and weekly | A zero-dependency `ai-eng check run pqc.hybrid-tls --target <url>` built on `node:tls` `getEphemeralKeyInfo()`. It checks TLS 1.3, `X25519MLKEM768`, AES-256-GCM, the certificate chain and HSTS on declared endpoints | Opens an issue or PR with the exact fix, and archives `tls-pqc-probe.json` per release | The host or PaaS cannot offer PQ TLS yet; this needs a vendor ticket and a recorded risk acceptance |
| `pqc.regulatory-profile` regulatory profile | overlay D (`profile = "regulated"`) | OPA/Conftest checks the CBOM against one profile: `pqc_profile = "eu-hybrid"`, the default, for the EU roadmap, DORA, NIS2, BSI, ANSSI and CCN-STIC 862; `"cnsa-2.0"`, opt-in, for US national-security systems (flags AES-128, SHA-256 and non-Cat-5 parameters). It also checks lifetime tags against probe results, and `allowed_signers` rotation dates | Drafts the PQC annex of the release dossier: CBOM summary, harvest-now data-flow map, probe proofs, upstream vendor status, and the 2030/2035 backlog | A person chooses the profile, accepts risk on a third-party endpoint, or schedules key or CA migrations |

Only the broken-primitive list in `pqc.crypto-hygiene` is a hard block. Until 2030, a new RSA or ECDH key exchange gets a warning with a drafted replacement, not a block, which keeps decision DV5 (section 22). `eu-hybrid` is the default because CNSA 2.0's pure Cat-5 conflicts with what BSI and ANSSI require (PQC report §6.2).

### 12.4 What changes in AI Engineering

All from PQC report §4.2:
1. Raise `scripts/release-sbom.ts` from CycloneDX 1.5 to 1.6/1.7, or adopt `cdxgen`, so AI Engineering emits one SBOM and CBOM for itself and its clients. This lands in V2.
2. Ship the probe as the built-in check `pqc.hybrid-tls`, with no external binary.
3. Add `valid-before` rotation guidance for `RELEASE_ALLOWED_SIGNERS`. The tag check is already algorithm-agnostic.
4. Add `pqc.crypto-hygiene`, `pqc.cbom` and `pqc.regulatory-profile` to `compliance-map.json`, mapped to:
   - NIST IR 8547 and the EU PQC roadmap;
   - CCN-STIC 862;
   - DORA RTS Arts. 6-7 and NIS2 Art. 21(2)(h);
   - CRA Annex I and ISO 27001 A.8.24.

The PQC report also found that github.com, Sigstore and GitHub attestations are not PQ yet (§6.4). github.com negotiates HTTPS with `X25519` and SSH with `ecdh-sha2-nistp256`. A regulated client's dossier lists this as upstream status, not as a defect of ours.

### 12.5 Measured today, and the commands that gate it

Hybrid TLS, measured on 2026-12-12 with Node 26.14.0, OpenSSL 4.1.1 and a 40-line probe that offers `X25519MLKEM768` first, then `X25519`:

| Host | Negotiated | Reading |
|---|---|---|
| arcasiles.com | TLS 1.3, `X25519MLKEM768` | hybrid post-quantum: pass |
| www.cloudflare.com, www.google.com | hybrid | pass |
| github.com | `X25519` only | classical; upstream status (above) |
| login.microsoftonline.com | connection reset when the hybrid group was offered | unknown: the probe cannot tell "rejects a large ClientHello" from "down" |

The last row is the reason the probe needs a classical-only second attempt before it can be a gate. That fix is in V6's acceptance.

Every item as a command with a pass condition:

| Item | Command | Passes when | Status |
|---|---|---|---|
| CBOM for the project | `cdxgen --include-crypto -o cbom.cdx.json` | file written; no asset classified `broken` | planned, V2 (tool not installed on this machine today) |
| No broken crypto, no curve pins | `opengrep scan --error --config pqc-weak-crypto.yml` | no findings. Today the same 4-rule pack runs under semgrep 1.172.0: 0 findings in 107 source files, 3 of 3 on the planted fixture | rule pack proven; Opengrep run planned, V2 |
| Hybrid TLS on declared endpoints | `ai-eng check run pqc.hybrid-tls --target <host>` | TLS 1.3, `X25519MLKEM768`, AES-256-GCM, HSTS | probe measured; built-in command, V6 |
| Probe tells "refuses hybrid" from "down" | `ai-eng check run pqc.hybrid-tls --target login.microsoftonline.com` | reports "rejects the hybrid ClientHello, classical accepted" or "down", never a bare reset | V6 |
| Regulated profile | `conftest test cbom.cdx.json -p policy/eu-hybrid` | no denies | planned, V2 |
| Lifetime tags vs probe results | the same `conftest` run, on `DATA-INVENTORY.md` tags | no store tagged longer than 5 years sits behind a classical-only endpoint | planned, V2 |
| SBOM format | `scripts/release-sbom.ts` | emits CycloneDX 1.6 or 1.7 | planned, V2 |
| Signer rotation | `RELEASE_ALLOWED_SIGNERS` entries | each entry carries `valid-before` | planned, V2 |
| Base images and Postgres/OpenSSH settings | `trivy config .` with the pinned PQC rule list | no base image below OpenSSL 3.5; `ssl_groups` includes `X25519MLKEM768` | planned, V2; the exact rule list is unverified |

**Done when:** `ai-eng check run pqc.hybrid-tls --target arcasiles.com` prints a pass with the negotiated group, `ai-eng check run pqc.hybrid-tls --target github.com` prints "classical only", and `ai-eng check run pqc.hybrid-tls --target login.microsoftonline.com` prints a reason instead of a reset (V6).

## 13. Web: quality, accessibility and the brand

### 13.1 Where today's accessibility and brand audits live, and how they become cross-project gates

You asked where what we built is and how to use it in every project. The full measurement engine already exists and is the best thing we have, but nobody outside `ai-engineering` can run it yet.

| What | Where it lives | What it measures | Runs where | Cross-project today |
|---|---|---|---|---|
| `web-floor` (becomes `@arcasiles/web-quality`) | `ai-engineering/packages/web-floor/src/` (CLI `cli.ts`, exit 0/1/2 at `cli.ts:2-5`) | In real Chrome at every width: WCAG 2.2 AA contrast sampled from the painted background, text overlap, 24×24 targets (`types.ts:88`), alignment, 320 px reflow (SC 1.4.10), also under SC 1.4.12 text spacing, broken links, DTCG token conformance (`--tokens`), CLS 0.001 (`vitals.ts:40`), axe-core WCAG 2.0/2.1/2.2 A+AA, again in forced colours | `ai-engineering` CI (`.github/workflows/check.yml:121-134`) and locally | **No**: the package is `private: true` (`packages/web-floor/package.json:4`), unpublished |
| `a11y` job in the generated client CI | `templates/ci.yml.tpl:106-128`, generated by `src/commands/init-shared.ts:153-159,228-232`, checked by `doctor.ts:445-480` | runs the project's own `web-quality` script | each governed repo | **Mechanism yes, adoption zero**: it only appears when the repo has `web-floor.config.*`, and none does |
| `ai-audit-design` skill (`web-audit-design` in v6, shipped with Web Quality, 7.7) | `skills/ai-audit-design/SKILL.md` (129 lines) | drives web-quality, judges findings, one fix per commit, proves with `--baseline`; reports in `.ai-engineering/design/audits/NNN-*.html` (two exist in arcasiles.com, one in ai-engineering-web) | on demand | Partly: available everywhere, but stops when the repo has no web-quality script |
| arca-design-system | `arcasiles-skills/skills/arca-design-system` (rule 5: "WCAG 2.2 AA is measured in CI, not declared") | token arithmetic contrast and component contracts (`tests/ds-contrast.spec.ts`, `ds-button-contract.spec.ts`) | arcasiles-skills CI (`.github/workflows/design-system.yml`) | No: it proves the kit, not the consumer's rendered page |
| Brand gates | `brand` repo: `brand_check` (`mcp/brand_core.py:99-112`), CI `ci.yml:243-262` plus mobile-first, logo-canon, plantilla-hex, DTCG and Pencil parity gates; kit tests for contrast, target size, label-in-name | inline-style contrast and token parity. Its docstring also promises a tone lint against `docs/forbidden-words.json`, but the live tool returned `PASS` with zero findings on the brand brief's own rejected example ("¡Estamos súper emocionados de presentaros nuestro increíble evento! Una experiencia única e inolvidable.", called 2026-12-12) | brand repo CI; MCP live at `https://brand.arcasiles.com/mcp` | Consultable from anywhere, enforced nowhere else, and the tone half is not working |
| arcasiles.com audit | `tests/audit/site.spec.ts`, `npm run audit:web` | every page in es/en plus sitemap with axe, 13 px minimum text, byte budgets (HTML 140 KB, JS 350 KB, image 200 KB) | local only; its CI (`ai-eng-check.yml`) does not run it | No |

What turns this into a cross-project gate, in order (all in milestone V0, section 21):

1. **Publish Arcasiles Web Quality** as `@arcasiles/web-quality` on npm with provenance (the release pipeline already signs `ai-engineering` itself). Without this no repo can declare the script. Details in 13.2.
2. **Make overlay A automatic**: `ai-eng detect` finds a UI (`project.has-web-ui`), and the CI job appears with no config file: Web Quality finds the preview, the routes and the widths itself (8.5).
3. **Wire the brand in the same pass**: overlay B passes `--tokens` pointing at the published DTCG file of the brand repo, so "do we meet the tokens?" is answered by the same run that measures contrast. `brand_check` runs on changed copy in CI, not only when an agent remembers to call it. Before that, its tone lint must actually fire: add the brand brief's own rejected examples as a regression test in the brand repo, so a `PASS` on them fails CI.
4. **Retire the hand-made audit in arcasiles.com** onto web-quality, keeping its byte budgets as a web-quality check (the only thing it has that web-quality lacks).
5. **Draft the accessibility statement automatically** (`web.accessibility-statement`), mapped to two versions of EN 301 549:
   - v3.2.1, which is cited in the Official Journal under the Web Accessibility Directive; that citation does not carry over to the EAA;
   - v4.1.1 (published 2 Sep 2026, WCAG 2.2), not yet cited.

   The draft holds the measured passes and the open manual checklist. A conformance statement is a legal declaration, so a named person signs it before it is published. No repository in the fleet mentions EN 301 549 today.
6. **Keep the human part honest**: automated checks cover roughly 30-55% of WCAG criteria (scout, `eng-compliance-research/report.md:168`). The statement lists what still needs a screen-reader pass, and the orchestrator schedules that pass as a task on each major UI release instead of pretending it happened.

### 13.2 Arcasiles Web Quality: public, for every project

Arcasiles Web Quality is public. Today the package is `"private": true` (`packages/web-floor/package.json:4`) because it has not been released, not because it holds anything private. It becomes:
- **its own repository**, `arcasilesgroup/web-quality`, Apache-2.0;
- **published** to npm as `@arcasiles/web-quality`, with trusted publishing and provenance;
- **company-agnostic in its core:** accessibility, layout, design-system adoption (13.4) and the web rules (13.3) work on any site. The Arcasiles brand is one customer profile among any, switched on by declaration (`project.has-customer-profile`, 1.6), never by owner name;
- **usable without anything else:** `npx @arcasiles/web-quality measure <url>`, a GitHub Action and an Azure Pipelines task, so a team that uses none of our other products can still run it.

**Done when:** `npx @arcasiles/web-quality measure https://www.w3.org/WAI/` runs on a clean machine with no configuration and writes the HTML and JSON reports.

### 13.3 No hand-written design values

Overlays A and B apply to every web project, Arcasiles or not:
- **A. Web and accessibility**, for every web project.
- **B1. Design tokens**, for every web project, using the project's own declared tokens.
- **B2. Customer brand**, for projects whose customer profile names a brand: that profile's tokens and its `brand.copy` check. Arcasiles is the first such profile.

**The rule.** In front-end code, every one of these comes from the project's declared token file (DTCG format):
- colour, font family, font size, line height;
- spacing, radius, shadow;
- z-index, duration and easing.

The check runs in two places, because each catches what the other misses:
- **In the source** (`web.design-tokens-source`): the table below, per framework.
- **In the rendered page** (`web.design-tokens-rendered`): every painted colour and font matches a declared token. The tool is `web-quality measure --tokens <file>`, which exists today as web-floor's token conformance. It sees run-time values that no source check can.

**Per framework, in the source.** AI Engineering writes the stylelint and ESLint setup for each stack it detects (section 8).

| Stack | Tool and command | What it misses |
|---|---|---|
| Plain CSS, CSS modules (`*.module.css` are CSS files) | `stylelint "**/*.css"` with `stylelint-declaration-strict-value` 1.13.0 (its `package.json` asks for stylelint 16 to 18). It enforces `var(--…)`, functions or keywords on the properties you list (its README) | nothing at declaration level. The generated token file holds raw values by design, so it is excluded |
| Svelte, Vue, Astro `<style>` blocks | the same stylelint, plus `stylelint-config-html`, which bundles `postcss-html`; its README says Vue, Svelte and Astro files become parsable and the configured rules apply | markup attributes: `style="…"`, Vue `:style`, the Svelte `style:` directive, Astro `style` attributes. These are not `<style>` blocks (not run this session). Our scanner `no-raw-design-values` reads them |
| React, Next.js: inline `style={{…}}` | ESLint `react/forbid-dom-props` with `forbid: ["style"]` bans the prop whole and cannot judge values (its docs). Biome `noInlineStyles` is the same wholesale ban (biomejs.dev/linter/rules). To allow `var(--x)` but refuse a hex value, our `no-raw-design-values` uses ESLint `no-restricted-syntax`, which takes any AST selector (selector not run this session) | values computed at run time: the rendered-page check |
| CSS-in-JS (styled-components, Emotion) | stylelint reads CSS inside JavaScript only through a custom syntax, with "no guarantee that core rules work" (stylelint.io/user-guide/options). No maintained syntax package was confirmed this session, so none is chosen | **a real gap in the source.** The rendered-page check catches the result. Decision DV21 |
| Tailwind 4: `bg-[#123456]`, `p-[13px]` | `eslint-plugin-better-tailwindcss`, rule `no-restricted-classes`: its table marks Tailwind 3 and 4 support, it takes regular-expression patterns, and its README lists Svelte, Vue, Astro and JSX parsers. A pattern for "a utility followed by `-[`" refuses arbitrary values (the pattern is ours, untested). Alternative: Biome's nursery rules `noTailwindArbitraryValue` and `noTailwindRawColors`. We do **not** use `eslint-plugin-tailwindcss`: its README offers only partial Tailwind 4 support on a beta channel, and its `no-arbitrary-value` is off by default | classes built at run time (`bg-${x}`): the rendered-page check |
| Tailwind 4: the `@theme` tokens | the `@theme` block is generated from the DTCG file. `--color-*: initial;` removes the default colour namespace, so only declared colours make utilities; `--*: initial;` removes the whole default theme (tailwindcss.com, theme docs). Hand edits to the generated block are refused like other protected settings (7.5) | arbitrary values still work, which is why the row above exists |

Every tool in this table was read in its own documentation this session. Where a cell says "not run", the V0 fixture below runs it.

**Its fix.** An exact match is replaced by its token automatically. A near match is drafted and shown to the agent, which picks one. A value with no token becomes a question for the design owner. It never becomes a new hard-coded value.

**Nine more practices, checked the same way, in the rendered page.** Each cites the WCAG 2.2 criterion it measures, or names the metric:
1. landmarks and a single `h1`;
2. text alternatives (1.1.1);
3. visible focus (2.4.7);
4. targets of at least 24 px (2.5.8);
5. reduced motion respected;
6. no layout shift when fonts load (CLS);
7. reflow at 320 px (1.4.10);
8. contrast measured over the real background, including gradients and images (1.4.3);
9. forced-colours mode and `lang` on the document (3.1.1).

**Done when:** V0 switches it on in arcasiles.com and in one web repository that is not an Arcasiles brand project. In both, a planted raw hex value and a planted unlabeled button each fail stages 3, 4 and 7. A fixture per row of the table above plants one raw value (a CSS file, a Svelte, Vue and Astro `<style>` block, a React `style={{}}` object, `bg-[#123456]` and `p-[13px]`), and each is refused. The CSS-in-JS row is the one expected to pass the source check and be caught in the rendered page.

### 13.4 Design-system adoption, for any company

You asked whether we can see that the declared components, tokens and brand are really used, for any company. Yes, by measuring three things. No mature open-source tool measures all three. We found one partial match for the rendered page (DesignLatch, licence and maturity unverified), so this is a part we build, inside Web Quality, from proven parts.

**It finds the design system by itself.** In this order, stopping at the first match:
1. the token source named by the project's customer profile (1.6), when the project has one;
2. a DTCG token file (`*.tokens.json`, the format the W3C Design Tokens Community Group published as stable on 2025-10-28; media type `application/design-tokens+json`);
3. a dependency on a known design-system package, from a registry file shipped as data (Primer, Polaris, Carbon, Fluent, Material, Atlassian, and any a company adds through a pull request or in its profile);
4. the Tailwind theme;
5. the CSS custom properties on `:root` of the rendered page.

For components, it reads a Custom Elements Manifest, Storybook's `index.json`, or the package's export list. If nothing is found, it says "no design system detected" and runs only the other checks. It never invents a design system.

**The three measurements.**

| Measurement | How | Built on | Reports |
|---|---|---|---|
| **A. Tokens in the source** | every colour, font size, spacing, radius and shadow declaration is classified: uses a token (`var(--…)` or the system's token function), a literal equal to a token value, or off-system | stylelint-declaration-strict-value (MIT, 1.13.0); Terrazzo's DTCG parser (MIT, 2.11.0) to read the tokens | the share that uses tokens, per category; every off-system value with its file and line, and the nearest token |
| **B. Components in the source** | counts design-system component instances against hand-built native controls (`button`, `a`, `input`, `select`, `textarea`, `dialog`, `table`). Wrappers it cannot classify go to a third bucket, "unclassified", rather than being guessed | the approach of react-scanner (MIT; no release since 2024-10, so we do not depend on it); a small AST walker of our own | the share of interactive UI built with the design system; each hand-built control with file and line, and the component that should replace it |
| **C. Tokens in the rendered page** | in Chrome, reads the computed colour, font, spacing, radius and shadow of every visible element at each width; normalises colours to sRGB; matches against the token set; uses the Chrome DevTools Protocol's matched styles to tell "set through a token" from "happens to equal one" | the existing Web Quality `tokens` pass, which covers colour only today; extending it to fonts, spacing, radius and shadow is new work | the share on-token per category; off-token values with counts and sample selectors |

B and C are built in V6 (section 21); A reuses today's token conformance and the lint of 13.3.

**Pass conditions that do not block on old debt.** The first run on a project writes `design-system.baseline.json`, committed to the repository. After that, the check fails only if a share goes down, or a new hand-written value appears in changed lines. Old debt is reported with fixes, not used to stop work. Absolute targets, such as "colour on-token at least 95%", are a project's choice.

**Fixes by itself.** For A, it replaces an exact literal with its token. For B, it drafts the swap from the hand-built control to the component, as a reviewable patch.

**Arcasiles is one customer profile, not the core.** Nothing in Web Quality names Arcasiles. The Arcasiles brand (B2 in 13.3) is the profile `arcasiles` (1.6): its token source, its component list, and its copy rules and checker, fed to the same three measurements and the same `brand.copy` check that any company's profile feeds. A company with no profile gets A, B and C from what detection finds, and no copy check, reported as "not configured".

**Done when:** run on arcasiles.com and on one public site built with Primer, `web-quality measure --design-system auto` finds each design system with no configuration, reports the three shares, and lists hand-written values that a person confirms by sampling 20 of them. Run on a fixture site with a fixture profile `example-co`, it gives the same report shape, and a search for "arcasiles" in the Web Quality source finds only publisher identity (1.6).

### 13.5 The eight points in the web process

These are the eight places where the checks run. Nobody has to remember them, because detection switches them on.

| # | When | What runs | Built on |
|---|---|---|---|
| 1 | `ai-eng init`, and every `ai-eng check run` | `ai-eng detect` finds a front-end framework or HTML. Switches on A and B1, and B2 when the project's customer profile names a brand. Writes no config file: Web Quality finds its routes itself (8.5) | detection |
| 2 | design time | the agent loads the project's tokens before writing UI: the design-system skill and token file named by the customer profile (for the `arcasiles` profile, `arcasiles-design-system`), the project's `DESIGN.md` and token file otherwise | skills |
| 3 | while editing (stage 1) | after each edit to a style or component file: the token lint and the accessibility lint on that file | PostToolUse |
| 4 | before the agent stops (stage 2) | a fast Web Quality run on the changed routes at 2 widths | Stop hook |
| 5 | push (stage 4) | the full run: every width, forced colours, CLS, reflow at 320 px, tokens | `pre-push` |
| 6 | pull request (stage 6) | screenshots per width and the accessibility table in the PR body | evidence |
| 7 | CI (stage 7) | the same full run, attested; this is the verdict | CI template (it already generates the `a11y` job when the config exists) |
| 8 | release | a draft accessibility statement and EN 301 549 report (`web.accessibility-statement`) | evidence |

Measured on the design board itself: the first run found 99 problems. After the fixes it found 0 in 5 measurements (section 23).

### 13.6 The browser

Keep Chrome. Change the shape: one long-lived browser per Web Quality run, with a fresh browser context per measurement. Playwright documents contexts as "fast and cheap to create" and "completely isolated" (https://playwright.dev/docs/browser-contexts). It publishes no millisecond figures, so V6 benchmarks it.

| Use | Browser | Why |
|---|---|---|
| axe-core, screenshots, computed-style checks | `chrome-headless-shell` (Chrome for Testing, every release since 120) | Google recommends it for screenshots and scraping (https://developer.chrome.com/blog/chrome-headless-shell) |
| Lighthouse | full Chrome in new headless, one clean browser per Lighthouse run | Lighthouse is Chromium-only (https://github.com/GoogleChrome/lighthouse) |
| optional cross-engine visual checks | Firefox and WebKit through Playwright | visual only; no accessibility gate depends on them |

**Versions** are pinned through Chrome for Testing (Stable 159.0.8154.59 on 2026-12-12) or Playwright's bundle (v1.66.0, 2026-12-10, Chromium 160.0.8195.19). The browser comes pinned in `toolchain.lock` (section 16), so there is zero new tool to maintain.

**Who uses what.** Web Quality uses `playwright-core` inside `browser-pool`. Agents keep `chrome-devtools-axi` for interactive browser work.

**Lightpanda is rejected, with reasons:**
- AGPL-3.0, which this platform avoids (section 19).
- No CSS layout or paint pipeline: its own page says "Layout built for agents (still improving)". Contrast, target size and reflow need a real renderer.
- No evidence that axe-core or Lighthouse run on it.
- Windows natively first, with WSL2 as an option; the native run is V8's core work (section 5.4).
- Version 1.0.8 (2026-12-11); the vendor's benchmark, 123 MB against 2 GB for 933 pages, is a vendor figure, not ours.

A DOM-only pre-filter on Lightpanda may be worth testing later, after validation. jsdom has no layout, so it cannot replace Chrome either.

**Done when:** the V6 benchmark runs the same 10 pages through a pooled browser with a fresh context per measurement and through a fresh browser launch per measurement, prints the milliseconds per measurement for each, shows identical axe-core results in both, and the pooled run is the faster.

# Part III · The tools and the architecture

## 14. Arcasiles Artifacts

**What it is.** Arcasiles Artifacts (`artifacts`) is a local, versioned review surface. An agent publishes an HTML artifact: a page, a report, a design proposal, a diagram. Each publish is a new immutable version. You move between versions, compare them, annotate them, talk to the agent in a side panel and pick one. Your notes, messages and picks become events, and the watcher wakes the orchestrator. Nothing polls and nothing leaves the machine.

It is private and proprietary, licensed by contract with assisted delivery (DV11). It works with any coding agent, because the only thing an agent does is run `artifacts open`.

The name is Arcasiles Artifacts, chosen by you. It replaces the earlier names "Review Board" (Beanbag's Review Board is an existing product) and "Review Room". The V1 name check (EUIPO, USPTO, npm, crates.io, Homebrew) still runs.

### 14.1 How it works

**Data.** Everything lives under `~/.arcasiles/artifacts/<artifact-id>/`:

- `artifact.json`: title, project, task, owner agent.
- `versions/<n>/`: the files of one version, a SHA-256 content hash, who published it, when, and a one-line change note.
- `threads/<thread-id>.jsonl`: the notes and the side-panel messages of the review, each with its anchor and the version it was written on.
- Versions are immutable. An export is one self-contained HTML file per version.
- There are no variants. When an agent has several proposals, it puts them side by side on one page, as Claude Code's own artifacts guide suggests, or publishes a new version for each round of changes.

**Commands.**

| Command | What it does |
|---|---|
| `artifacts open <file> --task <id>` | publishes v1 or the next version, prints the URL |
| `artifacts list` | artifacts by project, waiting for you first |
| `artifacts versions <artifact>` | every version with its note, author and hash |
| `artifacts compare <artifact> v2 v3` | opens the comparison page |
| `artifacts reply <artifact> --thread <id> "<text>"` | the agent answers in the side panel |
| `artifacts pick <artifact> v3` | records your pick. A person verb: agents are denied |
| `artifacts export <artifact> v3` | writes one self-contained HTML file |

**Events** (schemas in `platform-contracts`, section 10): `artifact.published`, `artifact.feedback`, `artifact.replied`, `artifact.version_picked`, `artifact.closed`. Every pick is recorded as a decision with the version hash. The event list in 17.3 holds the same five.

**Pages**, served on `http://127.0.0.1:4387`. The server starts on `artifacts open` and stops after 30 idle minutes.

| Path | Shows |
|---|---|
| `/` | artifacts by project, the ones waiting for you first |
| `/a/<artifact>` | the latest version |
| `/a/<artifact>/v<n>` | one version; an anchor such as `#overview` links to a view inside it |
| `/a/<artifact>/compare/v2..v3` | two versions side by side or as a slider overlay, with a list of changed sections |
| `/a/<artifact>/history` | every version, its note, and what you sent |

**The review page has four regions.**

1. The artifact, in a sandboxed frame: strict CSP, no network.
2. The side panel, with two tabs. **Notes**: notes anchored to an element or a text selection, and their threads. **Chat**: talk to the agent that owns the task.
3. The top bar: title, version switcher with dates and authors, "Compare". A banner says "v4 is ready" when the agent publishes while you read.
4. The primary actions: "Send notes" and "Pick this version".

**Annotate** stays as it was, because it works: click an element, or select text, and write a note. The note keeps its anchor (a selector and a text quote) and the version it was written on. Notes queue in the panel until you press "Send notes". If the page throws an error, an "Ask the agent to fix this" button sends the error as a note.

**Chat.** The panel is a conversation with the agent that holds the task, not a model call made by the page.

1. You type a message, or send your notes. The server appends one `artifact.feedback` event: `data.kind` is `note` or `message`, with the anchors and the version.
2. The watcher sees the event and wakes the orchestrator at zero tokens spent while nothing happens (section 7 and diagram 3). The orchestrator hands it to the task's agent.
3. The agent reads the thread (`events --since <id> --json`), changes the artifact if asked, and answers with `artifacts reply`. That is an `artifact.replied` event, shown in the panel at once. A change is a new `artifact.published` event, and the banner appears.
4. If the agent needs an answer only you can give, it raises `decision.requested` with the artifact as the subject. The panel shows the open decision with its choices, and your click runs `decision answer`, a person verb.
5. "Pick this version" runs `artifacts pick`, which writes `artifact.version_picked` with the hash and closes the thread with `artifact.closed`.

**Keyboard.** `N` adds a note on the focused element. `C` opens the chat. `[` and `]` go to the previous and next version. `⌘↵` sends.

### 14.2 How it is built

- A Rust server (axum, assets embedded). The measured class for this kind of binary is 3-5 ms to start and under 10 MB (section 17, languages).
- A Svelte 5 client that uses the Arcasiles design system: DTCG tokens compiled to CSS custom properties.
- It listens on 127.0.0.1 only, with a per-session token and a strict CSP on the artifact frame. There is no public share button.
- The side panel talks to the server over the same local HTTP and server-sent events (SSE) that 17.7 defines for any interface, so Artifacts is the first consumer of the contract, not a special case.
- From your phone or another machine: over the tailnet when Tailscale is configured, published by `tailscale serve` over HTTPS and never by Funnel; otherwise through an SSH port forward (`ssh -L 4387:127.0.0.1:4387 server`). Section 5.6 has both.
- It lives in its own private repository, `artifacts` (section 17). Roadmap: V5, 12 days (section 21).

### 14.3 Compared with Lavish

**What Lavish is, read from the installed package** (`lavish-axi` 0.1.98, MIT, the global npm install; the upstream latest release is v0.1.100, 2026-11-29): an Express 5 and WebSocket server on 127.0.0.1; the artifact in an iframe inside a "chrome" client (`chrome-client.js`, 205 KB, plus 45 KB of CSS); annotations through `data-lavish-*` attributes, the selection API and mutation observers; feedback queued over HTTP and collected by the agent with a long-poll (`lavish-axi poll`). The package is 25 MB, with Tailwind's browser runtime, DaisyUI and whiteboard fonts. Printing its help took **1.16 s and 78 MB** on this machine (median of 20 runs). Why it is that slow was not investigated. Its README describes no versions and no comparison, and it has a `share` command that publishes to a third-party host (ht-ml.app).

**What we keep from it:** the shape of the product. A local server, the artifact sandboxed in a frame, notes tied to an element or a text selection, prompts queued until the person sends them, "Send to Agent", a reply from the agent shown in the page, an export to one HTML file.

**What we change:**

| Lavish | Arcasiles Artifacts | Why |
|---|---|---|
| no versions, no comparison, no side chat | immutable versions, compare, pick, a side panel to talk to the agent | reviewing a design means choosing between proposals and seeing what changed |
| the agent long-polls for feedback | feedback is written as `artifact.feedback` events to the event log, and the watcher wakes the orchestrator | no agent waits on a poll; one record for every decision (diagram 6) |
| Tailwind and DaisyUI at runtime | the Arcasiles design system: DTCG tokens compiled to CSS custom properties, Svelte 5 components | Arcasiles branding; a small bundle; the brand's standard stack |
| Node and Express, 1.16 s to start | one Rust binary (axum, assets embedded), measured class 3-5 ms to start, under 10 MB | it runs all day on every machine (section 17) |
| public sharing to a third-party host (`share`) | none | a bank's artifact must not leave the machine by one click |
| any host after an allow-list; boards served on the machine's tailnet name | 127.0.0.1 only, a per-session token, a strict CSP on the artifact frame; the tailnet reaches it only through `tailscale serve` over HTTPS, never Funnel (5.6) | the threat model of section 3; your phone still opens every review |

### 14.4 Compared with Claude artifacts

Sources, all read on 2026-12-12: the Claude Code documentation, https://code.claude.com/docs/en/artifacts.md, and the Claude Help Center, https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them.

Claude artifacts now cover far more than a page. This is the audit, feature by feature, and what we do about each.

| Feature in Claude artifacts | What the documentation says | Arcasiles Artifacts |
|---|---|---|
| Publish from the agent | Claude Code publishes a live page at a private URL on claude.ai; republishing goes to the same URL | `artifacts open`; a new immutable version per publish, one stable URL per artifact |
| Versions | Claude Code docs: the page "updates in place"; an editor's publish is refused if Claude holds an older copy. Help Center: no dedicated version selector described; the nearest feature is "Undo" in the inside-artifact beta. The Compliance API lists and fetches a given version | immutable versions with hash, note and author; a switcher and a compare page; the older copy rule is not needed, because versions never change |
| Compare and pick | none found | compare page and `artifacts pick`, recorded as a decision with the version hash |
| Comments | roles Viewer, Commenter, Editor on Team and Enterprise; a thread can be sent to Claude with a "Send to Claude" checkbox or `@claude`; Claude replies as "Claude via <name>"; 60 comments an hour per artifact from other editors, then they are skipped | annotation on an element or a text selection, threads, "Send notes"; one user, so no roles |
| Talk to the agent from the page | beta, "Ask Claude from inside an artifact": select the Claude icon, point at part of the page, describe the change; Claude saves a new version and you can undo; not on public, email-shared or some template artifacts | the Chat tab of the side panel plus annotation: the same gesture, working with any coding agent, with a person-verb pick instead of an undo |
| AI inside the artifact | artifacts can call Claude with no key; usage counts on each viewer's plan; an owner can turn it off | none: the frame has no network. The agent is the one that changes the page |
| Persistent storage | Pro and above: 100 MB and 25,000 documents by default; personal or shared | not needed: notes and versions are files under `~/.arcasiles/artifacts/` |
| MCP and connectors | the page can call a viewer's claude.ai connectors on load; local `.mcp.json` servers cannot be called from the page | none: a bank's page must not call outward. The agent may use any tool while building the page |
| Sharing | private by default; on Team and Enterprise, people, the whole organisation or folders; public links if an owner allows | none: no public share |
| Remix and templates | Help Center: copy a published legacy artifact into a new chat; "Duplicate" in the title menu; templates for Docs, Slides, Design, Sheets, Whiteboards, Data; an Explore gallery | `artifacts export` for a copy; no gallery, no templates in this plan |
| Design system | Claude looks for design tokens in the project (CLAUDE.md or a theme file) and treats them as higher precedence than its own choices | the page itself uses the Arcasiles DTCG tokens; the artifact's tokens come from the customer profile (17.7) |
| Errors | "Try fixing with Claude" next to an error | "Ask the agent to fix this" sends the error as a note |
| Downloads | a downloads capability; the viewer blocks page-started downloads | `artifacts export` |
| Admin and audit | Enterprise retention policy; Compliance API activity feed, list, fetch version, delete | the event log and `artifacts list --json`, `artifacts versions --json` |
| Requirements | a claude.ai login on Pro or above; not on Bedrock, Vertex or Foundry, with an API key or gateway token, or with ZDR, HIPAA or CMEK | none beyond the install |

So Claude artifacts cannot serve a bank or a hospital that runs models through those routes, and it ties review to one vendor. Ours works with any coding agent, stays on the machine, records every pick as a decision with the version hash, and adds compare and pick.

What we take from Claude artifacts:

1. One stable URL per artifact with versions behind it.
2. Comment threads that go to the agent, and the agent's reply in the thread.
3. Point at part of the page and describe the change: our annotation plus the Chat tab.
4. The "new version is ready" refresh while you read.
5. Links to a view inside a page, with an anchor.
6. An error that can be sent to the agent in one click.
7. The strict CSP sandbox, and the design system taken from the project.

What we leave: AI inside the page, connectors from the page, persistent storage, public sharing, a gallery and templates. Each needs a network path out of the frame, and the review page must not have one.

### 14.5 Done when

**Done when:** an agent publishes three versions of one artifact; you annotate an element and a text selection on v2; you send the notes and type a message in the Chat tab; the agent's `artifacts reply` appears in the panel; you compare v2 and v3 and pick v3; the event log holds the `artifact.feedback` events with their anchors, the `artifact.replied` event and one `artifact.version_picked` event with the version hash; a session opens in under 100 ms; the client bundle is under 100 KB compressed; and the page passes Web Quality (accessibility and tokens) itself. A decision page never hides content without showing that there is more. The button that accepts comes after the evidence. An error is explained in plain words, never shown raw.

## 15. Every tool firstmate uses, judged

### 15.1 How each tool is judged

A tool enters an Arcasiles platform that banks and hospitals may run only if nine questions have good answers. The first five are about the tool as it is. The last four are about owning it, because the alternative to adopting a tool is building it.

About the tool:
1. **Licence.** Permissive, with no field-of-use or rules-licence trap.
2. **Maintenance.** Who keeps it alive, how many people, and the dates of its last release and last commit.
3. **Security posture.** What credentials it holds, what it executes, what it sends over the network.
4. **Supply chain.** How it is installed; whether a release is pinned and checksummed, signed or attested; how many runtime dependencies it pulls in.
5. **Auditability.** Whether an assessor can read what it decided and why, after the fact.

About owning it:
6. **Cost to migrate.** What rebuilding 100% of its features would take, sized by its source and its command count.
7. **Cross-OS.** macOS, Linux and Windows, with WSL2 as a choice and not a requirement.
8. **Agnostic.** Works with any model, any editor or IDE, and any agent host (ADE).
9. **AXI.** Meets the ten principles of axi.md (15.10) and passes `tests/axi.spec.ts`.

The verdict is one of: **adopt** (use as is, pinned), **wrap** (run it as a separate program behind our own interface, so it can be swapped; 15.12 explains it in plain words), **fork**, **build** (ours), **skip**.

firstmate's dependency picture (measured in its tree, 2026-12-12): 276 entries in `bin/` (255 shell scripts, about 153,500 lines; `fm-watch.sh` 5,328, `fm-procevent.sh` 2,656, `backends/herdr.sh` 4,262), 10 session backends, 15+ agent harnesses, and eight external tools of which seven come from the same author (`kunchenguid`, MIT). The axi tools are Node `0.x` packages installed with `npm install -g` and floor-pinned. treehouse and no-mistakes install from pinned release archives with a SHA-256 check (`firstmate/bin/fm-install-treehouse.sh:56-93`). The single-maintainer concentration is the main enterprise finding: none of the tools is bad, but one person's availability is a dependency of the whole fleet.

### 15.2 The verdict table

| Tool | What firstmate uses it for | Licence, runtime, version here | Enterprise read | Better alternative | Verdict |
|---|---|---|---|---|---|
| **gh-axi** | every GitHub operation (`AGENTS.md:54`) | MIT, Node ≥ 20, 0.1.52 installed; 0.1.53 is the latest (2026-12-02) | thin wrapper over the official `gh` (which holds the credential); read-mostly; one main maintainer; npm provenance and two runtime dependencies (15.12) | GitHub MCP measured more expensive (axi.md benchmark: $0.148 and 34.2 s per task vs $0.050 and 15.7 s) | **Adopt**, pinned by exact version with an SBOM entry |
| **ado-axi** (`@jeffreyhaen/ado-axi`) | not used by firstmate | MIT, Node, 0.4.8 (2026-10-30), 20 stars | one personal GitHub account (Jeffrey Haen), created 2026-07-28, 3 contributors: a real risk for a bank. It signs in through `az` (Entra ID) or a personal access token; REST API; npm provenance | Microsoft's MCP server costs about 16k tokens of schemas per turn | **Build** our own Azure DevOps adapter in Rust behind `forge` (V8, about 6 days, estimate). Pinned ado-axi stays as the contract-test oracle and, outside the regulated profile, as the stopgap (15.7, 15.12) |
| **chrome-devtools-axi** | agent browser work | MIT, Node ≥ 20, 0.1.46; wraps Google's chrome-devtools-mcp | agent-facing only; it drives a real browser profile, so it runs on a dedicated profile in lanes | best cost and time in axi.md's browser benchmark ($0.074, 21.5 s vs 0.088-0.120 for the alternatives) | **Adopt** for agent browsing. **Gates never use it**: Web Quality drives Chrome through `playwright-core` deterministically |
| **tasks-axi** | backlog queue over `data/backlog.md` | MIT, Node, 0.2.6 (last commit 2026-09-22) | the backlog is a markdown file any process can edit; one maintainer; locked atomic writes; no network and no credentials | an event-folded task state, auditable by construction | **Adopt**, pinned (re-audit in 15.6): the task store; the orchestrator is its only caller and logs an event for every mutation |
| **quota-axi** | read-only quota across 19 providers, ranks crew profiles | MIT, Node ≥ 22.19, 0.1.69 installed; 0.1.74 is the latest (2026-12-12) | reads vendor CLI sign-in state and may delegate session renewal to vendor CLIs: acceptable on a personal machine, a credential-handling question for a bank | provider usage APIs or an LLM gateway with budgets (company infrastructure) | **Wrap**: a child process behind `quota-reader`, never imported. The regulated profile uses a provider-gateway adapter instead (15.12) |
| **treehouse** | warm pool of disposable git worktrees | MIT, Go, 3.1.8 (2026-10-30); builds for macOS, Linux and Windows (amd64, arm64) | small, single-purpose; one main maintainer; destroys and recreates directories | native `git worktree` plus a lease file | **Adopt, always** (15.4), behind a `worktree-pool` port, with a build trigger (15.12) |
| **herdr-core** (`hc`) | terminal backend (firstmate supports 10) | Apache-2.0, Rust; hc 0.1.22 here, 0.1.23 is the latest; builds for macOS, Linux and Windows x86_64; herdr TUI 0.9.5 | third party (herdrdev), not the firstmate author; app release builds send usage telemetry by default | none with native agent state plus push events plus desktop and phone clients | **Adopt as the only backend** (15.5); Herdr TUI and the other nine backends are not supported |
| **no-mistakes** | the ship pipeline: intent, rebase, review, test, document, lint, push, PR, CI (`AGENTS.md:231`: it "alone owns review, fixes, tests, documentation, push, PR, and CI") | MIT, Go, 1.106.1 (2026-10-31) | a daemon and local git proxy holding a mirror of every repo, a SQLite state store, agent credentials; deep dive in 15.3 | none off the shelf with compliance controls | **Build our own**: the Arcasiles AI Engineering pipeline (section 7), keeping its best patterns; run both on the same PRs during shadow |
| **lavish-axi** | visual review boards with annotations and queued prompts | MIT, Node ≥ 22, 0.1.98 | serves boards on the machine's tailnet hostname (sessions list shows `*.ts.net:4387` URLs); `share` to a third-party host; fine for one person, not a review record an auditor can keep | none with versions and compare | **Build our own**: Arcasiles Artifacts (section 14), inspired by Lavish; raw lavish-axi retires |
| **Web Quality** (`web-quality`) | not used by firstmate | ours, Apache-2.0 | ours: public, readable by a bank's reviewers | none that measures WCAG 2.2 and design tokens in rendered Chrome | **Ours** (section 13): exists today as web-floor (#864); V0 renames and publishes it |
| glab-axi (GitLab) | not used by firstmate | community, not installed | not reviewed | — | **Adopt when the first customer on GitLab exists**, after a licence and maintenance review |
| tmux, zellij, cmux, orca, paseo, rex, t3code, tern | alternative backends | various | each is an adapter to maintain and test | herdr-core | **Skip** (you asked for Herdr only) |
| jq | JSON parsing in bash | MIT | ubiquitous, audited | Rust with typed JSON | **Skip**: the orchestrator is Rust with typed JSON, not bash |
| Agent harnesses (15+) | crew and orchestrator | various | each harness is a host contract to test | — | **Claude Code and Pi** (DV43), in the tiers of section 6. Other agents are not tested |
| Relay (`myfirstmate.io`) | opt-in X and Discord mentions | hosted by a third party | a third-party endpoint in the control path | none needed | **Skip** |
| voice (`say`), `osascript`, `launchctl` | notifications and daemons | macOS-only | platform lock-in | Herdr app and the phone message channel (setup question 3) | **Skip** |
| **delta.dev** | not used by firstmate | Zed Industries; hosted or on your infrastructure; licence and price not published on the page read | a forge replacement: too large a move for the fleet or its customers, which live on GitHub, GitLab and Azure DevOps | GitHub plus our evidence | **Take inspiration, do not adopt** (15.8) |
| axi-axi | not used by firstmate | community, not installed | not reviewed | — | **Evaluate as a CI check** against our own CLIs (15.9) |

The per-tool answer to "adopt, wrap or build", with the facts behind it and the cost of building each tool ourselves, is in 15.12.

### 15.3 Deep dive: no-mistakes

**What it is.** A local Git proxy that validates code before pushing (its own `--help`: "Local Git proxy that validates code before pushing to the configured target"). `no-mistakes init` adds a `no-mistakes` remote. `git push no-mistakes` hands the branch to a background daemon (`~/.no-mistakes/{daemon.pid,socket}`) that keeps its own mirrors (`repos/`), worktrees (`worktrees/`), run state in SQLite (`state.sqlite`) and evidence (`evidence/`). The daemon runs the pipeline steps in order: **intent, rebase, review, test, document, lint, push, pr, ci** (from the installed 1.106.1). Each step invokes a coding agent (the `agent`, `agent_config`, `review_agent_timeout`, `test_agent_timeout`, `auto_fix`, `session_reuse` keys in `~/.no-mistakes/config.yaml`), records findings per round, and either fixes them (auto-fix) or stops at an approval gate. An agent drives it through `no-mistakes axi` (TOON, flags only, no prompts: `run`, `respond`, `answer`, `rounds`, `logs`, `retry`, `handoff`, `sync`, `abort`). It can also generate `.github/workflows/ci.yml` from `.no-mistakes.yaml` (`ci-workflow`) and replay review cases (`eval`).

**How it behaves, measured on this machine** (`no-mistakes stats`, read-only, 2026-12-12): 208 changes across 8 repositories; 143 "rescued" (mistake caught and fixed), a 69% rescue rate; 2,060 mistakes reported. Fixes by step: **review 1,258**, ci 83, document 39, test 25, rebase 18, lint 4. Top repositories: ai-engineering 456 fixes, arcasiles-skills 580, arcasiles.com 229. The step counts sum to 1,427 fixes, a different count from the 2,060 reported mistakes (a mistake is a finding; a fix is a change a step made). So 88% of attributed fixes, or 61% measured against reported mistakes, come from the model review step. The deterministic steps catch little because the repositories already run their own linters.

**What it costs.** It was the largest single credit sink in the fleet measurement: 3,524 of 6,941.9 weekly nan credits (50.8%), and 40 of 66 merged PRs went past review round 3. The config file has ten dated backups in `~/.no-mistakes/` (`config.yaml.bak-agentorder-…`, `-claude-first-…`, `-wow-…`), the trace of a pipeline that needs frequent hand-tuning.

**Enterprise read.** MIT, Go, one maintainer, fast release cadence (1.106.1 in late October). It holds every repository's mirror and the agent credentials in one long-lived daemon shared by every lane; firstmate's brief forbids lanes from touching it for that reason. Its weak spots: five extension points, findings parsed by column position, and a gate clone without `origin/HEAD` that broke ai-eng's pre-push hook. It has no notion of compliance controls, evidence keyed to a diff, or a law mapping.

**How no-mistakes avoids configuration, and what we take.** no-mistakes runs the same steps on every repository and lets a coding agent work out, each time, how to test, lint and document that repository. It needs no configuration because a model re-discovers the project on every run, which is also why it was the largest single cost on the fleet. We keep the principle (one flow, no per-project setup) and replace the model with a detector that reads files (section 8).

**Why it has a daemon, and why ours does not.** Facts from firstmate: one shared daemon serves every lane (`bin/fm-brief.sh:711-712`); it "accepts `respond` immediately and runs the round in the background" (`bin/fm-brief.sh:~722`), so long rounds survive a worker's tool timeout; every workspace of a project shares one gate URL (`docs/configuration.md:1092`); and workers must never restart it, because that "kills other lanes' in-flight pipeline runs". Inferred, because firstmate does not document it: the daemon backs the local gate remote that the push goes through. The cost of that design is a shared single point of failure (firstmate's own rule 7 exists because of it), a gate remote to set up per project, and a model review on every round.

Our design keeps the useful property, long work that survives an agent's tool timeout, without a daemon:

- Stages 1-4 run inside hooks, synchronously, with the ceilings of 7.3 (15 ms per tool call, 20 s at Stop, 1 s per commit, 2 s per push); the full set runs in the background from each commit.
- Stages 5-6 (review and pull request) run as a herdr-core child terminal of the lane, which the orchestrator starts with `--no-notify --outlive-parent` (DV31). herdr-core already keeps terminals alive independent of the agent's tool timeouts, and a child's exit reaches the watcher in 1.1-3.1 ms (spike, 15.5). Its end writes `pipeline.finished`. So herdr-core plays the part of the daemon, and nothing new runs.
- Stage 7 (CI) runs on the forge.

**What we build instead: the eight-stage pipeline** (section 7: stages 1-4 and 7 in AI Engineering, stages 5-6 in the orchestrator), with these lessons taken from no-mistakes:

| Keep from no-mistakes | Change |
|---|---|
| The agent-facing AXI surface (`run` blocks until a decision point; `respond`, `answer`, `rounds`) | Gates run **inside the lane's own worktree before a PR exists**, not in a separate mirror behind a git proxy; no shared daemon |
| Auto-fix vs ask-the-person split | Fixes are proposals the worker applies in its lane; the person is asked only for judgement |
| Rounds with recorded findings | Bounded: at most 5 findings per lens, block only blocker/major at confidence ≥ 0.7 surviving a cross-family refuter, then one escalation, then the person (DV5) |
| The `eval` replay of review cases | A planted-defect corpus in CI; a lens under 0.8 precision becomes advisory |
| `ci-workflow` generation | The generated client CI carries the compliance floor (section 11) |
| Evidence directory | Verdicts keyed to `git patch-id --stable` plus base tree, exported per control ID and signed at release |

**Done when** (acceptance for replacing it, milestone V4): on the same 10 replayed fleet PRs, recall is at or above no-mistakes, credits per accepted lane are at most 0.80 of its cost, and review rounds are capped at 3. Until those numbers exist, no-mistakes stays the pipeline for firstmate's fleet.

### 15.4 Deep dive: treehouse

**What it is.** A Go binary (MIT, 3.1.8 here, about 2,000 stars) that keeps a pool of pre-warmed worktrees per repository at `~/.treehouse/<repo>-<hash>/<slot>/<repo>`. Commands: `get` (lease a clean slot), `enter`, `lease`, `return` (kills lingering processes, resets), `destroy`, `prune`, `status`, `init`, `update`; `--root`/`TREEHOUSE_ROOT` move the pool. firstmate requires `get --lease` and `--root` (≥ 3.0.1) and uses it on every backend except orca. The point of the pool is that a spawn is a checkout, not a clone plus install.

**What ai-engineering already has.** `ai-eng worktree new|merge` and `ai-eng work park|drop|tidy` (lanes with three exits, D-010, `DECISIONS.md:211`), `lease` and `no-stash` guards, and a 15-minute folder hold (D-011). v6 deletes the two commands and keeps the two guards (DV33).

**Verdict: adopt treehouse, always** (your decision: "usemos siempre treehouse"). There is no pool of our own and no second code path. The orchestrator's `worktree-pool` component calls treehouse (`get --lease`, `return`) and pins it by version and checksum, as firstmate does today. This removes 2 days from V3, which would have built a minimal native pool. `ai-eng worktree` and `work` keep their jobs for people working by hand. Building a Rust pool inside the orchestrator was weighed and kept as a trigger, not a plan (15.12).

treehouse 3.1.8 ships Windows builds for amd64 and arm64, with a `checksums.txt` (GitHub release, 2026-12-12). Its README says that on Windows it never moves untracked files out of a recovered slot, so a recovered slot that holds untracked files stays leased until a person returns or removes it. We have not run it on Windows. Section 5.4 has the WSL2 and native comparison.

### 15.5 herdr and herdr-core, and the live spike

**Two Herdrs, one choice.** "Herdr" is two runtimes that share no agents, socket, id space or CLI (`firstmate/docs/hc-backend.md:5`; herdr.dev FAQ: "They don't share agents, so what runs in one doesn't show up in the other"):

| | Herdr TUI | herdr-core (under the Herdr app) |
|---|---|---|
| Binary here | `herdr 0.9.5` (Rust, Apache-2.0) | `hc 0.1.22` (Rust, Apache-2.0; bundles Ghostty's libghostty-vt, MIT) |
| Released | since 2025; protocol 22 on 0.9.5 | announced 29 Oct 2026; mobile app 9 Nov 2026 (flaviocopes.com/herdr, updated 10 Nov 2026) |
| Clients | the terminal itself, `herdr --remote <ssh>` | Herdr app (macOS Apple silicon, Linux x86_64/arm64 with Vulkan, Windows x86_64), iPhone/iPad/Android app, `hc` CLI, any program over `hc connect` |
| Agent state | detected by watching the pane | reported by the program over OSC 7501, an open escape sequence (`printf '\e]7501;state=blocked:app=my-agent\e\\'`) |
| Automation | CLI plus socket API; push events need protocol 16 and a Python helper (`herdr-backend.md:31,45`) | `hc events` streams every fact change as JSON lines, filterable by `--label k=v`, `--terminal`, `--children-of`; `hc wait --children any` blocks until a child finishes a turn, blocks, errors, exits or a message arrives; `hc schema` prints the API as JSON Schema; `hc connect` carries it over stdin/stdout, including over SSH |
| Remote | SSH attach | `hc machine add` over SSH or any command (`--via 'fly ssh …'`); remote terminals listed beside local ones; the phone talks to each machine's core over SSH, "no account, and your terminals never pass through us" (herdr.dev) |
| Telemetry | none (flaviocopes) | the desktop app's release builds send usage telemetry by default; off under Settings → Privacy (flaviocopes) |
| firstmate support | mature: `bin/backends/herdr.sh`, 4,262 lines, required CI lane | experimental `hc` backend; its doc says "hc has no event stream this adapter consumes; supervision polls like tmux" (`hc-backend.md:125`), which predates `hc events` in 0.1.22 |

**Verdict: the orchestrator supports herdr-core only, and that is how it supports the Herdr app** (DV3 A). The app is one client of herdr-core, so a crew the orchestrator starts in herdr-core appears in the desktop window, on the phone and in `hc attach` without extra code. Because the app is also a terminal client, a person could type into a lane there; section 3 covers how that channel is closed or recorded. The Herdr TUI is a different server. Supporting both would mean two adapters for one person, the "ten gardens" problem your own slide warns about. Herdr TUI is not supported.

**Risks, and what we do about each.**

- **Youth.** herdr-core is six weeks old and speaks "protocol generation 1" (`hc-backend.md:14`). The orchestrator pins a minimum version, installs it from a checksum-verified release listed in `toolchain.lock` (as `firstmate/bin/fm-install-hc.sh` already does), never through the `curl | sh` line on the homepage, and runs a contract test against `hc schema` so an API change fails CI rather than a live fleet.
- **Telemetry default in the app.** In the regulated profile (`profile = "regulated"`), `aorc doctor` checks the app's privacy setting and refuses to report the fleet healthy while app telemetry is on. herdr-core and `hc` themselves were not observed sending anything; that is unverified.
- **Third-party maintainer.** Apache-2.0, small team, three repositories (`herdrdev/herdr`, `herdr-core`, `herdr-app`). The orchestrator touches it through one adapter of a few hundred lines over a documented schema, so a fork or replacement is bounded.
- **Windows.** herdr-core 0.1.23 ships a `windows-x86_64` build (`releases.herdr.dev/core/latest.json`; the zip answers HTTP 200, 2026-12-12), and the Herdr app ships for Windows x86_64 (herdr.dev). The README says templates and quoted shell commands need `sh` on PATH, such as Git for Windows provides; there is no Windows arm64 build. On Windows core uses named pipes whose access rules allow the current account and SYSTEM (`docs/security.md`). We have not run it there, so it stays `unproven` until the V8 matrix is green (section 5.4).

**How the watcher costs zero tokens.**

1. Every crew terminal is started by the orchestrator with labels: `hc run --bg --name <task> --label arca.task=<id> --label arca.lane=<lane> <host agent> …`. A host that speaks OSC 7501 reports `working`, `done`, `blocked` itself.
2. `aorc watch` is one small process (Rust, no model) that runs `hc events --json --label arca.fleet=<workspace>` and folds each JSON line into the event log (`~/.arcasiles/orchestrator/events/*.jsonl`, append-only). It also folds forge events (CI finished, review posted, PR merged) and the pipeline's verdicts.
3. It classifies each event: *absorbed* (a worker started a turn, a benign idle), *routine* (coalesced 30 s, capped at 120 s) or *urgent* (a worker blocked on a question, a lane escaped its worktree, a security finding, a reverted PR, disk full).
4. The orchestrator agent waits at zero tokens in one blocking call, `aorc wait`, which returns a digest of at most 40 lines and 2 KB only when something non-absorbed arrived. It is built on `hc wait --children any`: the orchestrator's crew are its children, so the wait ends on "a turn ended, it blocked, it hit an error, it exited" or "a message typed into it while it worked".
5. A Stop rule (a budgeted refusal, "run: aorc wait") keeps a Claude Code host from ending its turn while work is in flight.

What this buys against firstmate's measured week: 310 of 649 machine wakes did nothing, and 214 of 227 re-arm wakes were idle. A native push stream with labels removes the polling and the re-arm cycle at the source instead of filtering them afterwards, and the 5,328-line `fm-watch.sh` becomes a fold over JSON lines.

The person's view: the Herdr app on the desktop (a workspace per project, a tab per task; the orchestrator sets the `herdr.space`/`herdr.tab` labels the app projects, `hc-backend.md:30`), the phone app for "who needs me", and Arcasiles Artifacts for visual review. Nobody types into a crew terminal to steer it; steering is `aorc task answer`, which the orchestrator delivers with `hc send` and records as an event. Feedback sent straight to a worker leaves the lead believing the decision is still open.

**The live spike: passed, with four conditions.** Firstmate ran the live event-stream test as a separate, isolated spike (herdr-core 0.1.22). Verdict: herdr-core holds, with no hard blocker. The measured latencies (spike section 3):

- a child's state change reaches a subscriber in 1.1-6.8 ms;
- a child's exit reaches it in 1.1-3.1 ms;
- a blocked `hc wait` returns 14-20 ms after the child exits;
- Claude Code reports its first `status` 0.34 s after launch.

Claude Code 2.1.346 reports its own state over OSC 7501 when it runs interactively, with no hook. It does not do this in `-p` print mode. Evidence before the spike was read-only: `hc --help`, `hc events --help`, `hc wait --help`, `hc --licenses`, herdr.dev and the flaviocopes deep dive.

**The four conditions, part of the design** (spike section 8):

| # | Condition | Where it lands in this design |
|---|---|---|
| 1 | **The orchestrator runs inside an `hc` terminal and is the parent of its crew.** News of exits between two waits reaches only the parent | `aorc wait` is that terminal calling `hc wait --children any`. `lane start` creates each lane as its child |
| 2 | **Crew starts with `--no-notify`.** With notes on, hc types `<hc>… exited …</hc>` into the agent's prompt, which costs tokens and marks the news as seen. **`--outlive-parent`** is needed if lanes must survive an orchestrator crash, because children die with their parent by default | `lane start` always passes `--no-notify` and `--outlive-parent`. A contract test asserts both |
| 3 | **The stream is a hint, not the record.** There is no replay. `seq` resets when the core restarts. `finished` and `status` lines carry no timestamp or labels. `argv`, which holds prompts and possibly secrets, is in every `created` event | the watcher reconciles with the snapshot and `hc ls --all` on every connect, and after `missed` or a restart. It stamps `time` itself, keeps an address-to-labels map, and **drops `argv`**, storing only its SHA-256, before anything is written. The event log (section 17) is the record; hc's stream feeds it |
| 4 | **Silence is not health.** No output events exist (use `hc wait --output` or `hc read`), and a host without OSC 7501 or stuck in a startup dialog stays silent | every launch has a deadline for its first `status` (default 30 s). Missing it emits `lane.needs_input` with `reason: "no_status_deadline"`. Lanes run interactive, never in print mode |

What the spike changed:

- The `lane.*` events have a real source: the reconciled stream, so `time` is the watcher's clock and `subject` comes from its label map.
- `wait` is confirmed, under condition 1.
- A per-lane state hook is not needed to get Claude Code's state. Where a hook still reports state for another host, it must base64-encode `msg`. Whether a hook's output reaches the terminal at all was not tested.
- The spike's contract test becomes V3's standing test, next to the `hc schema` diff. It covers an exit between two waits seen from inside the parent; `--no-notify` delivering nothing into the prompt; a base64-encoded `msg`; Claude Code emitting `blocked`; and argv never reaching the event log.

Two operational facts from the spike. `hc server stop` ends every terminal, and the next `hc` call starts a new core with `seq` at 0. The Herdr desktop app follows the `default` session, so the orchestrator runs its crew in `default`, or the app is started with the orchestrator's `HC_SESSION`. The phone app was not verified.

### 15.6 tasks-axi, re-audited from scratch

**What was checked, read-only.**

| Command | What it showed |
|---|---|
| `tasks-axi --help` | 19 commands: add, list, show, start, done, reopen, update, rm, block, unblock, hold, unhold, ready, public-followup, mv, prune, render, setup and the dashboard. Mutations accept `--json` |
| `package.json` (installed) | MIT, 0.2.6, github.com/kunchenguid/tasks-axi: "AXI-compliant task/backlog CLI — token-efficient TOON output, pluggable backends, byte-exact markdown round-trip, idempotent mutations" |
| `dist/src/model.js` | states `queued`, `in_flight`, `done`; hold kinds `captain`, `external`, `load`, `parked`, `future`; dependency edges `blocked-by` |
| `dist/src/backends/markdown.js:8, :347` | every write takes a lock and writes atomically |
| `dist/src/store.js` and the error text | one backend today: "P1 ships the markdown backend only" |
| `wc -l` over `dist/src` | 6,039 lines of JavaScript |
| `grep -rl tasks-axi` over firstmate's `bin/` | 39 scripts use it on the live fleet |

**Why we adopt it.** tasks-axi already does the task lifecycle the orchestrator needs: the states, holds, dependencies and a ready queue. It is an AXI, MIT-licensed, with locked atomic writes, and the fleet uses it every day. Writing our own task store would be the duplication you warned against.

**What it lacks, and how the design covers it.**

| Gap | Cover |
|---|---|
| no history: the markdown file is only the current state | the orchestrator is the only caller. It runs each mutation with `--json` and appends a `task.*` event carrying the result. The event log is the history; `backlog.md` stays the readable current state |
| one maintainer | pin by version and checksum; MIT lets us fork if it stalls |
| markdown backend only | enough for one orchestrator per home, one store per home (DV9, DV15) |

**Verdict: adopt, pinned.**

**Done when:** a fixture task goes `add → start → hold --kind captain → unhold → done` through the orchestrator, and the event log holds five `task.*` events whose `data` equals each `--json` result.

### 15.7 Forges: gh-axi and ado-axi, both from the start

**ado-axi exists.** It is community-made, not by gh-axi's author. Five candidates were checked; one is clearly ahead:

| Candidate | Backend | Licence | State |
|---|---|---|---|
| **`@jeffreyhaen/ado-axi`** | Azure DevOps REST API | MIT | 0.4.8, 2026-10-30, 20 stars. Work items (with a revision check), pull requests, comments, threads, checks, auto-complete, refs, pipelines (runs, timeline, logs, watch), raw REST, sign-in through `az` (Entra ID) or a personal access token, a `doctor` command |
| dtabolich/ado-axi | `az devops`, `az repos` | MIT | 2 stars, last push 2026-08-09 |
| evangstav/ado-axi (npm `ado-axi` 0.1.0) | `az repos`, `az boards` | MIT | last push 2026-06-30 |
| samhren/ado-axi | `az devops` | MIT | last push 2026-08-11 |
| Microsoft `@azure-devops/mcp` | REST, as an MCP server | MIT | 2.11.1, 2026-12-11, 2,114 stars. Its tool schemas cost about 16k tokens per turn, by jeffreyhaen's own measurement |

gh-axi itself: 0.1.53, MIT, github.com/kunchenguid/gh-axi, needs gh 2.99.0 or later.

**Who publishes ado-axi.** A person, not a company. It is `@jeffreyhaen/ado-axi` on npm and `github.com/jeffreyhaen/ado-axi` on GitHub: a personal account (Jeffrey Haen), repository created 2026-07-28, three contributors (`jeffreyhaen`, `bryanschoot`, `RikDriever`), last commit 2026-10-30, MIT. It is not made by Microsoft, by gh-axi's author, or by an organisation. Its npm release carries a SLSA provenance attestation and it has three runtime dependencies (`axi-sdk-js`, `cross-spawn`, `@toon-format/toon`). The source is 22 files and 188 KB, in nine command groups: api, config, doctor, home, pipeline, pr, ref, repo, work-item (GitHub API and `npm view`, 2026-12-12).

**Verdict: build our own Azure DevOps adapter in Rust, behind our `forge` component. Keep ado-axi as the test oracle and as the stopgap.** Four reasons:
1. It sits on a bank's Azure DevOps sign-in path (an Entra ID token or a personal access token), and the account behind it is one person's and four months old. Auditing 188 KB is cheap once; auditing every version bump is not.
2. The surface is small and fixed: nine command groups over one REST API that Microsoft documents. Rebuilding all of it, so that nothing is lost, is about 6 working days (estimate).
3. A Rust adapter needs no Node runtime on a locked-down bank desktop for this path.
4. The contract is the same either way: the six verbs in the table below.

Until the adapter ships (V8), the pinned ado-axi runs, outside the regulated profile only. Three conditions apply to it, and to the adapter:

1. **A contract test** in AI Engineering runs the same scenario through the GitHub path and the Azure DevOps path against a test repository on each forge: create a pull request, read its checks, comment, merge. Our adapter and ado-axi both run it, so a difference between them is found before a lane sees it.
2. **A pinned, checksummed version** of ado-axi, in `toolchain.lock`, updated only through that test.
3. **The stopgap ends** when our adapter passes the same test. If ado-axi stalls first (a security fix not released within 14 days), the stopgap is switched off and Azure DevOps stays unavailable to the regulated profile until the adapter is done.

The Microsoft MCP server is not used for agents: 16k tokens of schemas on every turn is the cost the AXI principle exists to avoid. The `az devops` CLI is not used as a backend: it starts slowly, and the REST API is the stable contract.

**How the commands line up**, so the orchestrator speaks one forge language:

| The orchestrator's verb | GitHub (gh-axi) | Azure DevOps (ado-axi) |
|---|---|---|
| open a pull request | `pr create` | `pr create` |
| read checks | `pr checks` | `pr checks` (pipeline runs and policies) |
| merge when green | `pr merge --auto` | `pr update --auto-complete true` |
| work item | `issue` | `work-item` |
| CI run, logs | `run view`, `run logs` | `pipeline runs`, `pipeline logs` |

Whether ado-axi's pull-request creation and merge match gh-axi's options exactly was not verified; the contract test proves it, in V3.

**Done when:** the contract test passes on both forges with our Azure DevOps adapter and with ado-axi, and `ai-eng detect` picks the forge from the `origin` remote with no question.

### 15.8 delta.dev

**What it is.** "The code forge built for agents", by Zed Industries (delta.dev, read 2026-12-12). DeltaDB is "a replicated database that keeps a causal history of your agents' work, with code and conversations stored together", hosted by Delta or on your infrastructure. Features: **Agent Blame** ("go beyond git blame to the conversation"), **Code Annotations** anchored to code (coming soon), **share agents instead of diffs** (hand a thread to a colleague who continues it), multi-agent collaboration across tools, and remote control across devices. Clients are a Rust desktop app, web, a CLI, ACP agents (Claude Agent, Codex) and an MCP server. Licence and pricing are not on the page read.

**Verdict: inspiration, not adoption.** Replacing the forge is out of proportion for Arcasiles and for its customers. Three ideas are worth taking, each small:

1. **Agent blame without a new forge.** The `agents.provenance` check already stamps `Assisted-by:`. Add `Agent-Session: <id>` and keep the session transcript in the release evidence pack, after `security.secrets` redaction, under the retention and erasure rules of section 11. An auditor, and a future agent, can then go from a line to the conversation that wrote it. This also strengthens EU AI Act Art. 12-style traceability for AI systems we build.
2. **Annotations anchored to code.** The arc42-lite decision links (section 18) and `DECISIONS.md` IDs cited in code comments give the same "why" anchor, checked by the docs drift check.
3. **Hand off the agent, not the diff.** The orchestrator's lane already resumes a session (`codex exec resume`, Claude session ids). Exposing "continue this lane" to a second person in Arcasiles Artifacts is the same idea inside our tools.

### 15.9 Every tool on axi.md

The catalogue (axi.md, read 2026-12-12) lists four official AXIs and a long community list. The first sixty community entries were read; the tail was truncated.

| Group | Tools | Verdict |
|---|---|---|
| Official, needed now | `gh-axi`, `chrome-devtools-axi` | **Adopt**, pinned |
| Official, wrapped behind our adapter | `quota-axi` (behind `model-router`) | **Wrap** (15.12) |
| Official, replaced by our build | `lavish-axi` | **Build**: Arcasiles Artifacts replaces it (section 14) |
| Community, rebuilt by us | `ado-axi` (`@jeffreyhaen/ado-axi`, one of two implementations; 15.7) | **Build** our own Rust adapter; ado-axi is the oracle and the stopgap (15.12) |
| Community, worth an evaluation when demand appears | `glab-axi` (GitLab), `forgejo-axi`, `jira-axi`, `confluence-axi` | **Wrap behind the orchestrator's forge and tracker adapters** when the first customer on that forge exists; licence and maintenance review first |
| Community, useful as a check, not a runtime | `axi-axi` ("run read-only compliance checks against a candidate CLI") | **Evaluate for CI**: if its licence and checks hold, run it against `aorc`, `ai-engineering` and `web-quality` beside our own `tests/axi.spec.ts` |
| Community, covered by something we already have | `cyber-mux` (tmux/herdr/WezTerm: we run herdr-core only), `mem-axi` (engram covers memory), `npm-axi`, `pypi-axi`, `homebrew-axi` (the supply-chain checks cover dependency questions), `reactive-axi` (Web Quality plus the UI review skill) | **Skip** |
| Community, project-specific infrastructure | cloud, database, deploy and SaaS AXIs (`aws-axi`, `az-axi`, `kubernetes-axi`, `docker-axi`, `pg-axi`, `vercel-axi`, `railway-axi`, `cloudflare-axi`, `supabase-axi`, `bws-axi` and the rest) | **Not platform tools.** A project may declare the AXIs it needs in its `.ai-engineering/config.toml` allow-list, pinned by version and admitted through the skill-admission rule |
| What we build | `agent-orchestrator` (AXI from day one), and the AXI conformance of `ai-engineering`, `web-quality` (`--format toon`), `artifacts`, the brand MCP and the skill scripts (15.10) | **Build** |

### 15.10 AXI audit of what we own

**The ten AXI principles** (axi.md and `kunchenguid/axi` README): (1) token-efficient output in TOON; (2) minimal default schemas, 3-4 fields, more via `--fields`; (3) truncation with a size hint; (4) pre-computed aggregates and totals; (5) definitive empty states (`count: 0`); (6) structured errors on stdout, exit codes, idempotent mutations, no prompts; (7) ambient context through a session hook; (8) content first: no-argument invocation shows live data, not help; (9) contextual `help[]` next-step templates; (10) consistent concise `--help`.

Even the reference is not perfect: `gh-axi pr --bogusflag` returned a structured `VALIDATION_ERROR` on stdout but exited 0, against principle 6.

**Audit of what we own today** (read-only runs; mutations not exercised):

| Tool | Strong | Fails |
|---|---|---|
| `ai-eng` 4.0.0 | `ai-eng work` is live data with an aggregate (`active lanes: 0/3`, `10 orphan`) and concise help; unknown verb exits 2 | bare `ai-eng` prints a banner and help page (8); `ai-eng work --bogusflag` exits 0 and silently ignores the flag (6); `work --json` is pretty JSON with full 40-character hashes (1, 2); the `next:` line is prose, not a runnable template (9) |
| arcasiles-skills (the `arcasiles-skills` repository) | strong hard rules; `arca-token-economics` refuses to print a zero it did not measure (5) | SKILL.md bodies of 95-160 lines with reference material inline (3); no `Next:` successor lines (9); `arca-presentation` points at a talks directory that is not the directory on disk (stale path); `token-economics.ts` errors are prose and its report is Spanish markdown an agent has to parse (1, 6) |
| arcasiles-brand MCP (`brand/mcp/brand_mcp.py`, `brand_core.py`) | `brand_check` returns `{verdict, blocking, total, findings[], omitted}` with a `fix` per finding; empty input is an error, not a PASS (5) | `brand_doc`/`brand_component`/`brand_tokens` return whole documents with no fields or truncation (2, 3); `BrandError("... failed (IO)")` has no code or recovery (6); no next-call hints (9); the README and server instructions disagree on the tool count (eight tools exist); **the tone lint the tool describes did not fire** on the brief's own rejected sentence, so `PASS` currently means "contrast is fine", not "the copy is on brand" (the repair is in V0) |

**The AXI contract the platform imposes** on every Arcasiles CLI and MCP (`aorc`, `ai-engineering`, `web-quality`, `artifacts`, the brand MCP, skill scripts): TOON by default for lists with `--json` for machines; `count: N of M`; `error:`/`code:`/`help[]` on stdout with exit 2 for usage errors and 1 for findings; no-argument invocation shows the home view (path with `~`, one-sentence description, live status, `help[]`); every mutation idempotent and prompt-free; a session hook for ambient status; a byte budget per response enforced by a contract test, so TOON is adopted on numbers, not belief. A contract test suite `tests/axi.spec.ts` runs the same ten assertions against every binary.

**Top changes, ranked** (S = small, M = medium): (1) `ai-eng` unknown flags exit 2 with a structured error (S); (2) bare `ai-eng` becomes a home view (M); (3) `help[]` templates replace prose `next:` (S); (4) TOON plus `--fields`/`--full` on list verbs (M); (5) explicit empty states and tallies (S); (6) none: `ai-eng work` and its verbs are deleted (DV33); (7) one error shape for skill scripts and a TOON summary beside the Spanish report (M); (8) SKILL.md bodies cut to their hard-rules core with `references/` and `Next:` lines, and the stale `charlas` path fixed (M); (9) `fields`/`truncate` and `help` lines in the brand MCP (M); (10) structured brand MCP errors (S).

### 15.11 What we build, and why no AXI covers it

| We build | Why no existing tool covers it |
|---|---|
| **Arcasiles AI Engineering** | Nothing on axi.md governs a repository: hooks, checks mapped to laws, a pipeline and an evidence pack. no-mistakes is the closest. We replace it for the measured reasons in 15.3: 88% of its attributed fixes came from model review, and it took 50.8% of the weekly nan credits. |
| **Arcasiles Agent Orchestrator** | No AXI runs agent lanes on herdr-core with a zero-token watch and decision routing. firstmate does it today in about 153,500 lines of bash. |
| **Arcasiles Web Quality** | Nothing on axi.md measures WCAG and design tokens in rendered Chrome. It already exists as web-floor (#864); V0 is a rename and a publish. |
| **Arcasiles Artifacts** | Lavish has the review surface but no versions, comparison, pick or side panel to talk to the agent, and its feedback arrives by long-poll. We build it from scratch, inspired by Lavish (section 14). |
| **Arcasiles Compliance Profiles** | Nothing off the shelf turns open-core evidence into the sector profile and the audit dossier an auditor reads (section 19). |

Arcasiles Brand already exists and is not new work. One more thing is built: the Azure DevOps adapter of `forge` (15.7, 15.12). Everything else is adopted or wrapped, tool by tool in 15.12.

### 15.12 Build or adopt, tool by tool

The questions are: why wrap `quota-axi`, why adopt a community `ado-axi`, and whether it is better and safer to build these ourselves in Rust, with 100% of their features, on every OS, for any model, IDE or agent host, and AXI-compliant. This section puts each tool through the nine questions of 15.1 and gives one verdict per tool. Facts were read on 2026-12-12 from the GitHub API, `npm view` and the vendors' sites. Days are estimates from source size and command count, not measurements.

**"Wrap", in plain words.** To wrap a tool is to run it as a separate program and talk to it only through its command line and its JSON output, behind an interface of our own. We never copy or import its code. The orchestrator's `quota-reader` asks "how much quota is left?" and does not care that `quota-axi` answers. If the tool turns out bad, we replace what stands behind the interface and nothing else changes. Wrapping does not make a tool safer; it makes it replaceable. To adopt a tool is to call it directly, where it is the interface: an agent types `gh-axi pr list`.

**What was found.**

| Tool | Who, and how active | Size and surface | Supply chain |
|---|---|---|---|
| gh-axi | kunchenguid; 28 contributors; MIT; 0.1.53 on 2026-12-02; last commit 2026-12-11 | 37 files, 440 KB of TypeScript; 17 command groups (api, discussion, gist, issue, label, pr, project, release, repo, run, search, secret, stack, variable, workflow, setup, home) | npm provenance (SLSA v1); 2 runtime dependencies; needs `gh`, which holds the credential |
| ado-axi | one personal account, `jeffreyhaen`; 3 contributors; created 2026-07-28; last commit 2026-10-30; MIT | 22 files, 188 KB; 9 command groups | npm provenance; 3 runtime dependencies; on the Azure DevOps sign-in path |
| chrome-devtools-axi | kunchenguid; 20 contributors; 0.1.46 on 2026-10-29; last commit 2026-12-05 | 18 files, 215 KB; a layer over Google's chrome-devtools-mcp | npm provenance; 3 runtime dependencies, one of them `@modelcontextprotocol/sdk` |
| tasks-axi | kunchenguid; 3 contributors; 0.2.6 and last commit on 2026-09-22 (81 days before the check) | 29 files, 261 KB; 19 commands | npm provenance; 2 runtime dependencies; no network, no credentials |
| quota-axi | kunchenguid (75 commits) and a release bot (74), 53 contributors; 0.1.74 released 2026-12-12 | 85 files, 1.2 MB; 19 providers (README) | npm provenance; 4 runtime dependencies; reads vendor tokens |
| treehouse | kunchenguid (40 commits) and a release bot (37), 32 contributors; 3.1.8 on 2026-10-30; last commit 2026-11-30 | 68 files, 484 KB of Go; 9 commands | `checksums.txt` and 6 archives (macOS, Linux, Windows; amd64, arm64); provenance of the archives not checked |
| herdr-core | herdrdev; `ogulcancelik` made 236 commits, 32 contributors; 0.1.23; last commit 2026-12-12; Apache-2.0; repository created 2026-10-16 | Rust; terminals, JSON-RPC API, events, remote machines, desktop and phone clients | per-platform archives with SHA-256 in `latest.json`; 5 platforms |

One finding runs against the instinct to rebuild for safety: the supply chain of these TypeScript tools is better than average. Every one has an npm provenance attestation and two to four runtime dependencies. The risks are elsewhere: a personal account on a credential path (ado-axi), tools that read vendor tokens (quota-axi), a Node runtime on a locked-down desktop, and one person's availability behind most of them.

**The verdicts** (days are estimates).

| Tool | Verdict | Why | Milestone and cost |
|---|---|---|---|
| gh-axi | **Adopt**, pinned | the agent-facing GitHub tool; the real work is the official `gh`, which holds the credential; 17 command groups would be a second `gh` to maintain | V3, 0 days |
| ado-axi | **Build** (Rust, in `forge`) | a personal account on a bank's credential path; a small, fixed REST surface; no Node needed for this path; ado-axi stays as oracle and stopgap | V8, about 6 days |
| chrome-devtools-axi | **Adopt**, pinned | a thin layer over Google's chrome-devtools-mcp; a browser driver is the most expensive thing to rebuild; agent browsing only, never in gates | 0 days |
| tasks-axi | **Adopt**, pinned | no credentials and no network; 19 commands already work; building would buy independence from one maintainer, not security | 0 days; if built later, about 6 days |
| quota-axi | **Wrap** | 1.2 MB of knowledge about 19 vendors' quota endpoints, which change; rebuilding it is weeks and then forever | V7, no extra days; gateway adapter about 3 days when a regulated customer asks |
| treehouse | **Adopt**, behind `worktree-pool` | already cross-OS, and a static binary; 484 KB of tested rules for deleting directories; build only on a trigger | V3, 0 days; trigger build about 4 days minimal, about 12 for parity |
| herdr-core | **Adopt** | PTY host, holder processes, API, events, remote and two client apps: about 40 days without the clients; ships for 5 platforms | 0 days |
| no-mistakes, lavish-axi | **Build** (decided) | sections 7 and 14 | V4 and V5 |

Rebuilding every tool in Rust with 100% parity would add about 98 working days (gh-axi 20, quota-axi 20, treehouse 12, tasks-axi 6, herdr-core 40), on top of the 118 in section 21, and chrome-devtools-axi cannot reasonably be rebuilt at all. That nearly doubles the plan for tools that work. Building ado-axi is the one rebuild where credentials, size and the account behind it all point the same way.

**quota-axi: what wrapping means today, and why not build.** The orchestrator's `quota-reader` runs `quota-axi --json` as a child process and reads the quota windows. That is all. Why wrap and not build:
1. Most of its 1.2 MB is knowledge about how 19 vendors expose quota. Vendors change those endpoints, and quota-axi shipped a release the day it was checked (0.1.74, 2026-12-12). A rebuild is weeks, then upkeep without end.
2. The credential concern is real. quota-axi reads vendor sign-in tokens, in part from native secure stores, which needs the user's grant (`--allow-keychain-prompt`). It may also run a vendor's own CLI to renew an expired token, and never does the renewal itself (README). Cheaper controls than a rebuild: do not pass `--allow-keychain-prompt` in the regulated profile; pass `--no-credential-refresh` (documented with `--tui`; unverified for the plain report); run it as a child with a scrubbed environment.
3. A bank often has no vendor subscriptions to read: model access goes through a company gateway with budgets. The gateway adapter answers "how much is left" with no local token at all. That, not our own reader of vendor tokens, is the regulated answer.
4. It needs Node 22.19 or later on the orchestrator host. Build a native `quota-reader` for Claude Code and Pi only (about 5 days) if a customer refuses that runtime, or if quota-axi stalls for 60 days.

**treehouse in Rust, inside the orchestrator?** The two benefits you named are already met: treehouse is a static binary, so there is no Go on the machine, and it ships for Windows, Linux and macOS. What building would add is one fewer third-party binary that deletes and recreates directories. What it would cost: 484 KB of Go, and its latest release (3.1.8) fixes two edge cases a new pool would meet first, a stale `HEAD.lock` left by an interrupted reset and invalid worktree registrations. The verdict is to adopt it behind the `worktree-pool` port, and to build the minimal Rust pool if a trigger fires: a customer refuses the binary, no release for 90 days, or one data-loss bug. The port is the same either way.

**Language.** Rust is chosen for anything that holds a credential or runs all day: the forge adapters and, if triggered, the quota reader, task store and worktree pool. TypeScript on Bun stays for `ai-engineering` and `web-quality` (17.2): Bun builds them, and they ship as compiled binaries, so a machine needs no Bun (16.3).

| Language | Measured (17.2): start, memory, size | For | Against |
|---|---|---|---|
| Rust | `hc`: 5 ms, 6.8 MB, 6.9 MB | one static binary per platform from cargo-dist; no garbage collector; the orchestrator's language, so one workspace and types generated from JSON Schema; `portable-pty` and `keyring` exist | about 3 more days in V3 than TypeScript (17.2); the AXI SDK in the axi repository is TypeScript only (`axi-sdk-js`), so the TOON encoder and `help[]` are ours to write, or a community crate (`toon`, `toon-rs` on crates.io; quality unverified) |
| Go | `treehouse`: 7 ms, 11.6 MB, 13.4 MB | static binary, easy cross-compiling; treehouse and no-mistakes show it works | a second systems language to staff and audit; no shared types with the orchestrator; 2 ms and 5 MB is not a reason to choose |
| TypeScript on Bun, compiled | 8 ms, 11.1 MB, 89.2 MB | the agent SDKs and `axi-sdk-js`; the team already writes it | 89 MB per binary; the Node tools start in 69 ms (gh-axi), 82 ms (tasks-axi) and 1,163 ms (lavish-axi) |

AXI is a contract, not a language: `tests/axi.spec.ts` (15.10) runs the same ten assertions on every binary, ours included, so a built tool is compliant by test and not by claim. Model, IDE and host agnosticism is a property of the interface: each tool is a command line with TOON or JSON output, with no editor plug-in and no model call inside.

**Not verified.** Whether `--no-credential-refresh` works outside `--tui`; whether treehouse's release archives carry provenance; whether a Rust TOON crate is good enough to use; every day figure above is an estimate.

**Done when:** the forge contract test passes with our Azure DevOps adapter and with ado-axi; `aorc doctor` lists every adopted or wrapped tool with its pinned version and checksum.

### 15.13 Enola: what we take

**Sources, fetched 2026-12-12:** https://enola.tech (WebFetch) and https://github.com/enola-labs/enola (`gh-axi repo view` and `gh api`). Both were reachable. We did not install or run Enola; everything below is what its site and repository say.

**What it is.** "An open-source CLI and MCP server for cross-repository dependency analysis and architecture checks" (site). It resolves imports, calls and routes to what they point at, links services across repositories, and grades a change against a baseline. The README says it is "one binary. No AI model, no account, no upload".

| Fact | Value | Source |
|---|---|---|
| Licence | Apache-2.0 | `gh api repos/enola-labs/enola` |
| Language | GitHub reports C; by bytes about 89 MB of C and 21 MB of Go | `gh api .../languages` |
| Activity | created 2026-02-10; v0.5.7 on 2026-12-10; last push 2026-12-12; 331 stars; 11 contributors | `gh api` |
| Who builds it | the site names no company; the organisation is `enola-labs` | enola.tech |
| Customer logos on the site (Vinted, Datadog, Uber, Cisco) | unverified; the site shows them, we checked nothing | enola.tech |
| Speed and benchmark figures | its own, not re-run by us: unverified | `docs/BENCHMARKS.md` |

**What it does.** 25 tools (`docs/CLI.md:260`) such as `impact_analysis`, `endpoint_impact`, `select_tests`, `diff_snapshot` and `architecture_blame`. Four skills: review, test-plan, intent, memory (`docs/SKILLS.md`). `enola check` exits non-zero for CI. Hooks grade each agent turn. The site claims 31 languages and formats; whether that covers our stacks is unverified.

**What is worth taking, and where it goes.**

| Item | Why | Where in v6 | Day impact |
|---|---|---|---|
| Grade a change against a pinned baseline and report only what it introduced | The site says it "reports only what the change introduced" so existing debt stays quiet and checks stay on. ai-engineering already has `.ai-engineering/allowlist-baseline.txt`, so this is a rule for our checks, not a new tool | section 9, the `architecture.dependency-rules` check; V2 | no day change |
| `doctor` proves the hooks fire, not only that they were written | Its CLI reference (`docs/CLI.md:575`): `install --hooks` reports success, whether the agent honours it is a separate question | section 16 doctor; `aorc doctor`; V1 | no day change |
| Notes tied to code, marked current, moved or gone | Its memory skill keeps notes honest as code moves. We copy the idea: each `memory/learnings.md` entry cites a path and the end-of-session capture marks it stale | 17.3 (learnings row); V3 | no day change |
| Impact and test selection as reviewer and verifier input: "what breaks if I change X", "which tests reach it", "who calls this endpoint in the other repositories" | One binary, no model, no account, no upload (README). Useful for customers with several repositories. Optional, pinned in `toolchain.lock`, called as a CLI, never as an always-loaded MCP | 17.4 reviewer and verifier tools; stage 5; V4, behind a one-day spike | +1 day in V4 for the spike, only if DV26 is A |

**What we skip, and why.**

| Item | Why |
|---|---|
| Enterprise, `serve`, portal, dashboard | We build no UI and no company-wide graph server in this plan |
| An always-loaded MCP server with 25 tools (`docs/CLI.md:260`) | The README registers it with `alwaysLoad` true. Its schema cost per turn is unmeasured (unverified); our rule is a CLI called on demand, as with Microsoft's MCP server (15.7) |
| `enola install --hooks` writing agent files and hooks | AI Engineering owns the hooks and the guard. Two owners of one hook file would clash |
| The `intent` skill that mines architecture rules | Overlaps `arch.rules.json`, which we already generate checks from |
| Snapshot receipts and `compare_receipts` | Our evidence pack and `check-result` records already carry the same proof |

**Overlap to settle in the spike.** We already use CodeGraph for structure questions. The spike asks the same ten questions of both on arcasiles.com and ai-engineering, and keeps Enola only if it answers more of them correctly or with fewer tokens.

**Done when:** the V4 spike has a written result per question, each with its command transcript, and the decision is recorded.

### 15.14 Thirteen takes from your own projects

**Outcome.** Each of the 13 ideas the Downloads audit selected (`data/downloads-inspiration-audit/report.md`, section 5) has one home, one milestone and a latency cost measured against the budget of 7.3. All 13 projects are yours, so their code and text are copied directly; nothing was built in this pass.

**The rule applied.** A take may enter a blocking gate only if it costs microseconds in process (a counter, a schema field). Anything that needs a browser, a device, or a model runs in the background set, in stage 5, or outside the agent's path. A take that needs a model session of minutes on every change waits.

| # | Take (source project) | Lands in | Latency cost against 7.3 | Verdict and reason |
|---|---|---|---|---|
| 1 | Every finding carries a `class`, the fix is applied to the whole class, severity is the impact, and the report lists what was checked and what was not (code-review) | `ai-review-lens` (V2), used by stage 5 (V4) | none in the agent's path: stage 5 runs in the orchestrator's child terminal | **keep**: it makes one review round fix a class instead of one instance, so fewer rounds |
| 2 | te's verified facts about each host's hooks, as test cases (te) | the `hosts` contract tests of AI Engineering (V2), beside the mechanics of 7.6 | none: CI only, milliseconds | **keep**: each fact is a regression test for a host update that changes hook behaviour |
| 3 | An independent verifier whose verdicts are `current`, `outdated` or `unproven`, with a Conflicts section (agent-distraction) | `ai-refresh-project` (V2) | none: run on demand or by the orchestrator, never in a hook | **keep**: a stale `AGENTS.md` rule costs every agent turn that reads it |
| 4 | Tester literalness: a check that cannot run is a FAIL, "almost equal" is a FAIL, every failure is reproduced twice (deepseek-superagent) | `ai-verify` (rewritten in V2) and `ai-debug` | none: text in two skills | **keep**: it closes the "verified" that was never run, the most expensive false green |
| 5 | Composition lint: left edges per band, floating text, one rhythm, the glance test (design-kit) | Web Quality's engine, reported by `web-audit-design` (V6, after the cutover) | one rendered page per changed route, seconds: background set and CI only, never Stop or push | **keep**: deterministic, so it fits a gate; after the cutover because nothing in the fleet's replacement needs it |
| 6 | A loop detector: a warning before the stop, shell edits count as edits, and a Stop gate that does not trust the agent's own report (te and deepseek-superagent) | a guard of AI Engineering's chain (V2), beside `stop_hook_active` (7.6) | one counter read and write per call, in process: microseconds, inside the 15 ms ceiling | **keep**: a looping agent is the slowest thing in the factory; stopping it early is speed |
| 7 | Banned video patterns, each with an ID, and a contract for the fixer agent (claude-video) | `arca-video-editor` in arcasiles-skills | none: outside the v6 path | **keep**, outside v6 |
| 8 | A Three.js look-development reference (3d-craft) | `arca-presentation` in arcasiles-skills | none: outside the v6 path | **keep**, outside v6 |
| 9 | Every failure gets one of three reason classes; "correction requested, learning first"; two occurrences make a habit (agents-ambition, karpathy-loop) | `ai-note` (V2) and a `reason_class` field on the orchestrator's `task.failed` event (V3, 17.3) | none: one field in a record | **keep**: it turns repeated failures into one learning instead of the same retry |
| 10 | Before-and-after behaviour evaluations for a skill (anthropic-skills) | the scripts of arcasiles-skills, as a report on a skill's pull request | minutes of model time per changed skill, in that repository's CI, never a v6 gate: a model-graded score is not deterministic | **keep**, outside v6, as a report that does not block |
| 11 | Add a page to an existing prototype, instead of a new one (zombie-ui) | `web-prototype` (V6, after the cutover) | none: a mode of a skill | **keep**: small; after the cutover because the fleet does not need it to replace firstmate |
| 12 | A first-time-user check in a sandbox, with a "Before" column (zombie-ui) | Web Quality, once a deterministic form exists | a model-driven walk through the product, minutes and tokens on every run: it fits no ceiling, and no background set should spend tokens on every commit | **defer** until after V9: revisit as a release-only check once Web Quality can script the walk without a model |
| 13 | A tuner panel that writes `--arc-*` tokens (zombie-ui) | `arca-design-system` in arcasiles-skills | none: a tool you open, outside every gate | **keep**, outside v6 |

So 8 land in v6 milestones (1, 2, 3, 4, 6 and 9 before the cutover; 5 and 11 after it), 4 in arcasiles-skills, and 1 waits. None adds latency to a blocking gate. The ideas the audit dropped stay dropped (the end of its section 5): copying other sites' motion, design-kit's random genome, te's model-driven fact proposer and repository map, deepseek-superagent's model router and watchdog, `git reset --hard` inside an unattended loop, and the full code-review and workflow-setup flows. Two of them were also slow by this budget: a model call to route or watch is exactly what the zero-token watcher replaces. The audit's side finding is carried to VC: 11 of 27 of today's `SKILL.md` files say `license: MIT`, against the repository's Apache-2.0.

**Done when:** each kept take in a v6 milestone is in that milestone's pull request list with its source project named, and the CI speed gate (7.3) shows no class over its ceiling after it lands.

## 16. Setup installs everything

**Outcome.** `aorc setup` installs every tool the platform needs, pinned and verified, from one manifest shipped in each release: `toolchain.lock`. You are never told to install something by hand. When a piece still fails on a locked-down machine, 16.4 says how the doctor and your agent repair it.

**Done when:** on a clean macOS and a clean Ubuntu machine, `aorc setup` installs every tool in the lock, each hash verified, and `doctor` is green with one sign-in per forge.

### 16.1 What `toolchain.lock` holds

For each tool:

- its name and exact version;
- its licence;
- the download URL per OS and architecture;
- the SHA-256 of each download;
- the publisher's signature where one exists: cosign, minisign, GPG, or Sigstore provenance for npm.

### 16.2 The rules

1. Prefer the OS package manager only when it can pin the exact version (Homebrew, winget, apt). Otherwise download to `~/.arcasiles/tools/<name>/<version>/` and expose shims on `PATH`.
2. Verify the hash before the first run. A mismatch stops the install and says which tool.
3. `aorc setup --dry-run` prints the plan and changes nothing.
4. `aorc doctor` re-verifies hashes daily and reports drift.
5. Updates happen only through `aorc tools update`, which runs the contract tests first (the `hc schema` diff, the gh-axi and ado-axi forge test).
6. An offline bundle serves air-gapped sites: the same lock, with the downloads inside.
7. Nothing is installed that a registered project does not need. Language toolchains are installed when a project needs them.
8. A tool is installed on the machine only if a local stage (1 to 4 of section 7.2) runs it. Tools that only the release or CI runs (stage 7) live in the CI image, pinned by the same lock, and never on your machine.

Setup never writes into a project (rule `platform.never-write-to-a-project`). Installing AI Engineering in a project is a pull request you merge (section 2).

### 16.3 What it installs: four tiers

**Outcome.** Every machine gets the platform's own tools. A project's language toolchain arrives only when `ai-eng detect` finds that language in a registered project. So a machine whose projects are all .NET gets no TypeScript toolchain, and the reverse.

**Why Node.js is on every machine and Bun is not.** Node.js is the runtime of the adopted agent tools, not a sign that your projects are TypeScript. tasks-axi and quota-axi run on every orchestrator machine, and they, gh-axi and chrome-devtools-axi are Node programs (`file` on each binary here: "a /usr/bin/env node script"); quota-axi needs Node 22.19 or later (15.12). Bun is not needed on the machine. AI Engineering is installed as its compiled single binary: the release already builds eight targets (`.github/workflows/release.yml:248-262`, `bun run build --target "bun-$TARGET"` at `:278`, written to `dist/ai-eng-<target>` by `scripts/build.ts:15-21`), and client CI already downloads that binary and checks its hash (`.github/workflows/ai-eng-check.yml:43-46`). On a developer machine today `ai-eng` runs as a Bun script (the npm shim starts with `#!/usr/bin/env bun`), because the npm package ships source (`package.json:8-21`, `engines.bun` at `:27-28`); the platform install replaces that with the binary. Web Quality ships as a compiled binary too once V0 proves `playwright-core` inside one; until then it runs on the Node.js that is already there. Bun arrives only for a project that uses Bun, such as one with a `bun.lock`.

**Tier 1. Every machine: the platform itself.**

| Group | Tools | Why on every machine |
|---|---|---|
| Version control | git | every project |
| Terminals and worktrees | herdr-core (`hc`), treehouse | every lane runs in one (sections 5 and 15) |
| Agent tools | tasks-axi, quota-axi | the task store and the quota reader of the orchestrator |
| Runtime | Node.js LTS | the runtime of the agent tools above and of the forge and browser tools in tiers 2 and 3 |
| Arcasiles products | AI Engineering (compiled binary), Arcasiles Artifacts | the engine in every project; the review surface |
| Coding agents | the official binary of the host agent you chose, and of the worker agent if it differs | your conversation and the lanes |
| Universal scanners | gitleaks, OSV-Scanner, Opengrep | the rules that apply to every repository at commit and push: secrets, dependencies, static analysis and weak crypto (8.7, 11.2) |
| Verification | cosign | setup checks the publishers' signatures with it before a first run |

**Tier 2. Per forge found in your git remotes.**

| Forge | Tools |
|---|---|
| GitHub | gh (it holds the credential), gh-axi |
| Azure DevOps | the Azure CLI, ado-axi (until the Rust adapter, DV23) |
| A project with GitHub Actions workflows | actionlint, zizmor |

**Tier 3. Per project fact** (from `ai-eng detect` on the registered projects):

| Need | Tools |
|---|---|
| Web UI (`project.has-web-ui`) | Web Quality, Chrome for Testing and chrome-headless-shell pinned (section 13), chrome-devtools-axi |
| TypeScript / JavaScript | the package manager the lockfile names: Bun for `bun.lock`, pnpm for `pnpm-lock.yaml`, yarn for `yarn.lock`, npm otherwise (Node.js is already in tier 1) |
| Rust | rustup with a pinned toolchain, cargo-deny, cargo-modules, cargo-machete |
| Go | Go, staticcheck, go-arch-lint |
| .NET | the .NET SDK |
| Python | uv, ruff, mypy |
| Java | a JDK |
| Kotlin / Android | a pinned JDK, the Android SDK command-line tools with the licences accepted, detekt and ktlint through Gradle. `doctor` checks the JDK version, that `ANDROID_HOME` points at an SDK with the command-line tools, and that licences are accepted |
| Swift / iOS | on macOS only: Xcode at the pinned version, SwiftLint, swift-format. `doctor` checks `xcodebuild -version` and reports "not applicable" on Linux |
| Shell | shellcheck, shfmt |
| Infrastructure and containers | Terraform, tflint, Trivy (configuration scan), hadolint, kubeconform, conftest |
| APIs, data, docs | Spectral, squawk, lychee |

**Tier 4. Only in the CI image, never on your machine:** Syft and `cosign verify-attestation` (`release.sbom-provenance`), cdxgen (`pqc.cbom`), and conftest's `pqc.regulatory-profile` run only in stage 7 or at release (11.2). The CI image is pinned by the same `toolchain.lock`.

Two changes against the earlier list, both from rule 8. Trivy leaves tier 1: for dependencies, OSV-Scanner already answers the same question (`supply-chain.dependencies` ran both, 11.2), so Trivy stays only for configuration, infrastructure and container scans. And the three release-only tools leave the machine.

The baseline run on this repository (section 11) ended with "Not run, because the tool is not installed here: zizmor, OSV-Scanner, Opengrep, Syft, cdxgen, cosign, conftest". Tiers 1 and 2 bring the first four to the machine; tier 4 brings the rest to CI.

**Done when:** on a clean machine with one .NET project on Azure DevOps, `aorc setup --dry-run` lists tier 1, the Azure DevOps row and the .NET SDK, and no Bun, no Chrome and no TypeScript tool; on a machine with one web project on GitHub that uses Bun, it adds gh, gh-axi, actionlint, zizmor, Web Quality, Chrome, chrome-devtools-axi and Bun.

### 16.4 When a piece does not install, the doctor repairs it with the agent

**Outcome.** Setup is built to work on every kind of company's machines. When a piece still fails, the platform does not stop: `aorc doctor` finds it, fixes what a script can, and when a script cannot, the coding agent you already chose fixes it inside the same guardrails. You are asked only for what needs your rights.

**The cases it covers.** A corporate proxy or TLS interception; a mirror that is slow or down; a locked-down machine (MDM, no administrator rights, disk permissions); a PATH the company controls; Windows and WSL; an offline laptop; a keychain that needs an unlock; a forge that needs a sign-in; a hook carrier a company policy disabled. Setup cannot prevent these, so it has to recover from them.

**How it recovers.**
1. **Check, cheap and silent.** At session start the doctor runs its fast subset: the binary exists and its hash matches, the version is the pinned one, PATH resolves it, the hooks are installed, the config parses. It reads files and hashes, starts no child process and makes no network call, and says nothing when everything is green. It fits inside the session-start ceiling (7.3), and the speed gate holds it there. The slow half (signatures, network, the secrets store, Tailscale, the profiles) runs at `aorc setup`, on demand, and daily in the background.
2. **Deterministic repair first.** `aorc doctor --fix` does what a script can and nothing else: fetch and verify the pinned tool again, reinstall the hooks with `ai-eng init`, repair a PATH shim, rewrite a corrupt `config.toml` from the answers on record. Every step is idempotent and hash-verified, asks no model, and writes a `doctor.repaired` event.
3. **The agent repairs the rest.** When a script cannot, the doctor emits a structured problem: what failed, the exact error, and the environment facts it measured (proxy variables, CA bundle, OS, shell). The orchestrator hands it to the coding agent you chose with one instruction: fix it, then run `aorc doctor`. The agent reads the error and adapts to the environment, and it cannot weaken a guard or a security setting: stage 1's guards apply to its calls, and the doctor's check is what decides.
4. **Every repair is re-verified, and a repair that is not green is reported.** The doctor runs again after any fix and compares the result with the check that failed. No repair is assumed. A second failure becomes one decision for you, with the exact command and the exact error.
5. **You are asked only for your rights.** An administrator password, a forge sign-in, a keychain unlock, a proxy credential, or a policy only an administrator can change. One line, one question, and the doctor continues as soon as it is answered.
6. **Nothing is weakened to get green.** A check is never disabled to pass. An exception names its reason and its expiry and lives in config (16.2), and the doctor does not apply one on the `regulated` profile without the person.

**How it stays fast.** The check is one file read per tool and one hash per binary, in process, with no network; it runs once per session and once before a lane starts, never per tool call. The repair is rare and runs off the agent's path (a background terminal, or the conversation), so it never sits inside a hook's ceiling.

**Done when:** on a machine behind a TLS-intercepting proxy, a planted missing tool is repaired and the doctor is green; a planted broken hook is repaired by `doctor --fix` in one pass; a problem only the person can answer produces exactly one decision; the session-start check stays inside the session-start ceiling in the CI speed gate; and no repair changes the guard set (a test compares it before and after).

Tool versions are pinned in V1 when `toolchain.lock` is written. No version is invented here.

## 17. Architecture

### 17.1 Repositories

One slug per product is the repository, the package and the binary (section 1). Repositories are `github.com/arcasilesgroup/<slug>`.

| Repository | Holds | Visibility and licence | Why it is separate |
|---|---|---|---|
| `ai-engineering` (exists) | Arcasiles AI Engineering | public, Apache-2.0 | what a bank adopts alone. It must not contain code that holds forge credentials or spawns agents |
| `web-quality` (moved out of `ai-engineering/packages/web-floor`) | Arcasiles Web Quality, npm `@arcasiles/web-quality` | public, Apache-2.0 | used without AI Engineering by any team's CI; its own release pace and issue tracker |
| `engineering-rules` (new) | Arcasiles Engineering Rules: npm `@arcasiles/engineering-rules` plus a JSON file per release | public; text CC-BY-4.0, data Apache-2.0 | read by any tool that wants to cite the rules |
| `platform-contracts` (new) | JSON Schemas for every event, record and `--json` output; generated TypeScript (npm) and Rust (crate) types | public, Apache-2.0 | a Rust orchestrator should not depend on a TypeScript repository to read a schema |
| `agent-orchestrator` (new) | Arcasiles Agent Orchestrator | private, proprietary, licensed by contract with assisted delivery (DV11) | it holds credentials, spawns agents and talks to herdr-core: a different risk, audience and release pace |
| `artifacts` (new, from scratch) | Arcasiles Artifacts: Rust server, Svelte 5 client | private, proprietary (DV11) | its own release pace; reviewed by people, not by CI |
| `compliance-profiles` (new) | sector rule profiles and audit-dossier exporters | private, proprietary (DV11) | sold with assisted delivery (section 19) |
| the brand repository (exists) | Arcasiles Brand: DTCG tokens, components, the `arcasiles-brand` MCP server, `@arcasilesgroup/brand-tokens` | private | already separate; used only by Arcasiles projects |

**Where a package is published** (DV40, decided 2026-12-14: "Espera igual tiene más sentido la 2? Si podemos moverlo?" — "Mover lo que ya tenemos publicado"). Two registries, one account:
- **Public packages** — `@arcasiles/web-quality`, `@arcasiles/engineering-rules` and any later public one — are published to npmjs.com with trusted publishing and provenance. `@arcasiles` is the npm user scope of the account `arcasiles`, which already publishes `ai-engineering`: nothing is created, it has no teams, access is per package, and it can become an organisation later.
- **Private packages** — `@arcasilesgroup/brand-tokens`, `@arcasilesgroup/brand-kit`, the `arca-*` skill packages and every later private one — stay on GitHub Packages, with the registry set in `arcasiles.com/.npmrc` (`https://npm.pkg.github.com`).
- **The already published public ones move.** `@arcasilesgroup/claudeline`, `@arcasilesgroup/copilotline` and `@arcasilesgroup/ai-shell` move from the organisation scope to `@arcasiles`, and the old names are deprecated. That migration is dispatched separately; this design only references it.
- `ai-engineering` stays unscoped on npmjs.com (maintainer `arcasiles`, repository `arcasilesgroup/ai-engineering`); no rename.
- Why the public ones leave the organisation scope: a project whose `.npmrc` routes `@arcasilesgroup` to `npm.pkg.github.com` cannot install an npmjs-only package of that scope. Tested on 2026-12-14: `brand-tokens` 200, `claudeline` 404.

So the two public packages are written `@arcasiles/web-quality` and `@arcasiles/engineering-rules` until DV40 decides the scope. The options: **A** one scope `@arcasilesgroup`, with public packages published to both npmjs.com and GitHub Packages from the same release workflow and private ones only on GitHub Packages; **B** public `@arcasiles` on npmjs.com (a new npm organisation) with private `@arcasilesgroup` on GitHub Packages; **C** everything on npmjs.com, private packages included, which needs the paid organisation plan.

A new public package is added to the same release workflow, so its npmjs and GitHub Packages releases are the same artefact.

AI Engineering depends on Web Quality and the Rules by pinned version. Skills ship inside a product: `ai-*` inside AI Engineering, `arcasiles-*` inside Arcasiles Brand. Diagram 7 draws this.

**Every component named in this design, and where it lives.** 1.2 fixes the naming rule: a product has a slug, a component inside a product keeps a plain technical name. This is the list, so a reader never meets a name with no home.

| Component | Home | What it does | Section |
|---|---|---|---|
| `event-log` | the orchestrator | append-only JSONL, one writer, one envelope, replay | 17.3 |
| `task-store` | the orchestrator | tasks-axi and the task records, every change an event | 17.3, DV14 |
| `model-router` | the orchestrator | picks the model for a role from the ordered set, quota and profile | 17.4, DV7 |
| `forge` | the orchestrator | one port over gh-axi and ado-axi; the Rust Azure DevOps adapter arrives after the cutover | 15.7, 15.12, DV23 |
| `message-lint` | the orchestrator | checks every message to you against the voice rules before you read it | 3.5, DV13 |
| `worktree-pool` | the orchestrator | the port over treehouse: lease on lane start, return on lane close | DV25, section 5 |
| `quota-reader` | the orchestrator | read-only quota and expiry reads, a fixed verb list | 17.4, DV24 |
| `browser-pool` | Web Quality | one browser per run, a fresh context per measurement | 13.6 |
| `secrets` | the orchestrator | one port, the keyring adapter and the age-plus-TPM adapter | 5.8, DS1 |
| `evidence` | AI Engineering | records, `pr prepare`, the evidence pack | 7.1, 11.2 |

### 17.2 Languages, measured

Rust or TypeScript is decided per component, because the components do different jobs. First, the measurements.

**Measured on this Mac** (macOS, Apple silicon; median of 20 runs, wall time including process start; peak memory from `/usr/bin/time -l`):

| Command | Built with | Start, median | Peak memory | Binary or package |
|---|---|---|---|---|
| `hc --version` (herdr-core 0.1.23) | Rust | 5 ms | 6.8 MB | 6.9 MB |
| `herdr --version` (0.9.5) | Rust | 6 ms | 7.1 MB | 24.3 MB |
| a Rust hello world, release build | Rust | 3 ms | 1.3 MB | 0.29 MB |
| `treehouse --version` (3.1.8) | Go | 7 ms | 11.6 MB | 13.4 MB |
| `no-mistakes --version` (1.106.1) | Go | 11 ms | 18.9 MB | 29.1 MB |
| a Bun hello world, `bun build --compile` | Bun | 8 ms | 11.1 MB | 89.2 MB |
| `ai-eng --version` (4.0.0) | TypeScript on Bun | 37 ms | 33.5 MB | npm package |
| `gh-axi --version` (0.1.52) | TypeScript on Node | 69 ms | 43.6 MB | npm package |
| `tasks-axi --help` | TypeScript on Node | 82 ms | 49.2 MB | npm package |
| `lavish-axi --help` (0.1.98) | JavaScript on Node | 1,163 ms | 78.1 MB | 25 MB package |

`node -e 0` alone takes 64 ms; `bun -e 0`, 9 ms. So `ai-eng`'s 37 ms is about 9 ms of runtime and 28 ms of loading our own modules.

**What each language needs, in a terminal.**

- **Rust** needs nothing on the machine: one static binary per platform, built and signed by cargo-dist for macOS, Linux and Windows. herdr-core is Rust, and it speaks JSON-RPC 2.0 over a Unix socket or a Windows named pipe, one message per line, with no client libraries (its `schema/README.md`). Any language can talk to it, and Rust matches its own types and failure modes. OpenAI rewrote Codex CLI from TypeScript to Rust for the same reasons: a zero-dependency install, a security sandbox, no garbage collector (github.com/openai/codex discussion 1174).
- **TypeScript** needs a runtime, unless compiled. `bun build --compile` produces one file that starts in 8 ms, but each one carries the whole runtime: 89 MB. The official agent SDKs are TypeScript and Python only (Claude Agent SDK, Codex SDK); the official MCP SDK for Rust (`rmcp`) exists.

**The fact that settles the orchestrator.** The orchestrator's model does not run inside our code. Like firstmate, it is a coding-agent session (Claude Code or Pi, section 6) in a herdr-core terminal, and our code is the binary it calls and the watcher beside it. So the agent SDKs, TypeScript's main advantage, are not needed there.

**Per component** (DV12 A):

| Component | Language | Why |
|---|---|---|
| `agent-orchestrator`: CLI and watcher, one binary | **Rust** | runs all day on every machine; 5 ms and 7 MB is the class herdr-core already shows; no runtime to install; no garbage-collector pauses in the process that must never miss an event; the same language as herdr-core |
| Arcasiles Artifacts server | **Rust** (axum, assets embedded) | the same reasons; lavish-axi's 1.16 s and 78 MB is what we avoid |
| Arcasiles Artifacts client | **TypeScript, Svelte 5** | runs in the browser; Svelte 5 is in the Arcasiles standard stack; consumes the design system as CSS custom properties |
| `ai-engineering` | **TypeScript on Bun, kept** | 37 ms per hook is well inside stage 1's 1 s budget; it is a large, tested codebase (10 guards, the CLI, the floor) and rewriting it buys nothing a person would notice. Target: under 20 ms by loading modules lazily. Revisit only if the 95th percentile of a hook passes 50 ms |
| `web-quality` | **TypeScript** | it drives Chrome, and axe-core runs inside the page as JavaScript anyway; Chrome's own start dwarfs any runtime difference |
| `engineering-rules` | **data** (YAML source, JSON per release) | read by both languages |
| `platform-contracts` | **JSON Schema**, with generated TypeScript and Rust types | one contract, never written twice |

**The cost, stated.** Two languages instead of one. Each component sits in the language of its ecosystem, and the boundary between them is the JSON contract, not shared code. A Rust orchestrator also costs about three more days in V3 than a TypeScript one would, for a team fluent in TypeScript; that is in the roadmap (section 21). jq is not needed, because the orchestrator is Rust with typed JSON, not bash.

**Done when:** `aorc --version` starts in under 10 ms and the watcher stays under 20 MB after a day with 5 lanes; the Artifacts server starts in under 10 ms; `ai-eng` hooks run under 20 ms at the median.

### 17.3 Data, events and contracts

**The principle.** Everything the orchestrator knows lives on disk as documented JSON. Every command answers in TOON by default and in JSON with `--json`. Every change is an event. A UI, built now or later, is only a reader of these. No UI is built in this plan except Arcasiles Artifacts for visual artifacts. Decisions are commands (`aorc decision list`, `decision answer`), not a board.

**firstmate's state model, mapped to v6.** Every record and behaviour under firstmate's `data/` and `state/` is listed once. `OHL` is `.agents/skills/operational-home-layout/SKILL.md`. Of 24 rows: 5 kept, 13 improved, 6 dropped. So v6 matches or improves everything a person relied on. What it drops is machinery that existed only to solve a problem v6 does not have: routing between secondmates, one set of marker files per harness, a long-poll per board.

| Record or behaviour | firstmate today (evidence) | v6 | Verdict, and why |
|---|---|---|---|
| Backlog: `data/backlog.md` through tasks-axi | OHL:100; `AGENTS.md:369-374`; 188 lines on this Mac | `orchestrator/backlog.md`, same tasks-axi, the orchestrator its only caller | Improved. tasks-axi keeps no history (15.6), so every change also becomes a `task.*` event |
| Wake lines: `state/<id>.status` | OHL:113: append-only text lines, "not current-state truth" (`AGENTS.md:67`) | typed events in `events/*.jsonl`, plus the lane snapshot for current state | Improved. A line of prose parsed by bash becomes a schema-checked event, and current state has one owner |
| Task metadata: `state/<id>.meta` | OHL:134; `key=value` text (window, worktree, harness, model, effort, kind) | `lanes/<lane-id>.json`, the `lane` record, rebuilt from events | Improved. Documented JSON instead of a file each producer script describes in its own header |
| Turn and busy signals: `.turn-ended`, `.progress`, `.busy-state`, `.busy-gen` | OHL:114-116; a generation token rejects late events from a previous incarnation | `agent.turn_finished` from the Stop hook; busy state from herdr-core OSC 7501 (15.5) | Improved. Four files and a token become one event, because one writer orders them |
| Per-harness task files: Gemini, Claude, Devin, Cortex, Copilot, Kiro, Hermes, muse, cursor | OHL:118-129: twelve entries, each removed at teardown | host adapters (section 6); no per-task files in the data tree | Dropped. They exist only to wire hooks into each harness; the adapter does that at launch |
| Per-task git hooks that strip AI trailers | OHL:130; `config/keep-ai-trailers` opts out | the AI Engineering git floor in the lane's repository | Kept as behaviour, improved. One hook set in the repository, not a `hooksPath` per task |
| Steering inbox: `<id>.inbox/` and `handled/` | OHL:133; the measured machine has a steering inbox with numbered messages and a `handled/` directory | `lanes/<lane-id>/inbox/` and `handled/`, same move-to-acknowledge rule, ordered by the one writer | Kept, simplified. A message is not lost if the agent was busy; no per-home sequence repair |
| Wake queue and drain: `.wake-queue`, `fm-wake-drain.sh` | OHL:179; `AGENTS.md:272-277`; the script is 1,133 lines | the event log, a read cursor, and `wait` (section 5) | Improved. Drain-then-acknowledge with a generation-bound `--ack-through` becomes one cursor (`events --since <id>`) |
| Session lock: `state/.lock`, `.lock-session` | OHL:187; `AGENTS.md:83-84`; `bin/fm-lock.sh`, 363 lines | one lock per home (4.5) | Improved. A second window attaches to the same conversation; `--read-only` still exists and runs no model |
| Captain-hold inventory: held tasks, `decision-bindings/`, `reconcile-requests/` | OHL:169-170; `AGENTS.md:374`; `fm-captain-hold.sh`, 2,493 lines | `decisions/<decision-id>.json`, `decision list`, `decision answer`, `decision.*` events | Improved. Three records of one call become one, so the `RECORD DIVERGENCE` check (`AGENTS.md:276`) has nothing to compare |
| Captain preferences: `data/captain.md` | OHL:101; 198 lines; startup budget of 7,500 tokens (OHL:47) | `memory/captain.md`, a file you can read and edit | Kept. The one record only a person writes. The digest loads its head, within a token budget |
| Shared preferences: `data/captain-shared.md` | OHL:102; copied read-only into secondmate homes | none | Dropped. Homes are independent (DV15 A), so nothing inherits; a new home can import a file once |
| Learnings: `data/learnings.md` | OHL:103; 154 lines; dated, evidence-backed, pruned | `memory/learnings.md`, written by the end-of-session capture (`stow`, section 3.6) | Improved. Each entry cites a path and is marked stale when that code changes (15.13) |
| Project registry: `data/projects.md` | OHL:104; 14 lines, parsed by `fm-project-mode.sh` | `[projects]` in `config.toml` | Improved. A typed table parsed by Rust, with the delivery posture as a field |
| Secondmate table: `data/secondmates.md` | OHL:105; absent on this Mac | `aorc homes` (4.5) | Dropped. There is nothing to route between homes |
| Pending-reply correlation: `state/pending-replies/` | OHL:165; `fm-pending-reply-lib.sh`, 1,787 lines | none | Dropped. It matches a reply from a secondmate to its request; no routing, no correlation |
| Fleet ledger: `state/fleet-ledger.jsonl` | `docs/fleet-ledger.md:1-30`; off unless `config/fleet-ledger` exists; five events | the event log, always on | Improved. `task.dispatched`, `task.status`, `task.pr_ready`, `task.merged`, `task.cleaned_up` become `task.started`, `lane.state_changed`, `pr.opened`, `pr.merged`, `lane.closed` |
| Pool slots from treehouse | OHL:164; `docs/configuration.md:1020`: a returned slot keeps its build output unless `config/reclaim-pool-slots` exists | treehouse lease on `lane start`, return on `lane close` | Kept. treehouse owns the pool; reclaim stays an opt-in setting |
| Supervision cycle: `fm-watch.sh`, its arming, heartbeat | `AGENTS.md:264-299`; `fm-watch.sh` 5,328 lines, `fm-watch-arm.sh` 941; a pile of `.hash-*`, `.count-*`, `.stale-*` files (OHL:193) | `aorc watch`, one Rust service; its counters live in memory and are rebuilt from the log | Improved. The rule "no turn ends blind" stays as the Stop rule; the re-arm dance and its marker files go |
| Process-event sources and Lavish arming: `state/procevent/`, `fm-procevent-lavish.sh` | OHL:167-171; `fm-procevent.sh` 2,656 lines, `fm-procevent-lavish.sh` 1,005; about ten long-polls (5.2) | Arcasiles Artifacts pushes `artifact.feedback` events (section 14) | Dropped. No long-poll per board. A generic source runner returns only when a second source exists |
| PR polls: `.check.sh`, `.pr-poll*`, `.merge-authority` | OHL:137-146: ten files per task | watcher polls the forge and emits `pr.checks_changed`; `lane land` is a person verb | Improved. Ten files become one event stream; the merge decision is recorded as a `decision` |
| Away and quiet record: `.afk-contract`, `.afk` | OHL:184-186 | `away` channel in `config.toml` (setup question 3, section 2) | Improved. A first-class phone channel; firstmate has none (`.agents/skills/afk/SKILL.md:19`) |
| Capacity: `state/lane-capacity.json` | OHL:196; `config/lane-capacity` opt-in | `status --json`; machine cap `auto`, project cap 3 (4.4) | Kept. Same signals, always on |
| Pi supervision branch, leases, outcomes, Relay and mail plane | OHL:147-153, 173-177 | none | Dropped. v6 has one orchestrator and one watcher; a second actor, and Relay, are not in the plan (unverified need) |

Records v6 adds that firstmate has none of: `check-result`, `pipeline-run`, `artifact-feedback` and `evidence-pack`. The `memory/` folder holds the two files a person writes or reviews.

**Where the data lives.**

```
~/.arcasiles/
  config.toml                      machine settings: providers, model roles, projects
  tools/<name>/<version>/          the pinned toolchain (section 16)
  orchestrator/
    events/2026-12-12.jsonl        append-only; one writer, the watcher
    backlog.md                     the tasks-axi store
    lanes/<lane-id>.json           current snapshot of each lane
    decisions/<decision-id>.json   open and answered decisions
    runs/<run-id>/                 one pipeline run: check results, PR body, screenshots
  memory/
    captain.md                     your preferences; you write and review it
    learnings.md                   evidence-backed facts, each citing a path
  artifacts/<artifact-id>/         artifact.json and versions/<n>/ (section 14)
<project>/.ai-engineering/
  config.toml                      profile, overlays, design-token file, PQC endpoints
  arch.rules.json                  declared layers and allowed dependencies (exists today)
```

Every snapshot under `orchestrator/` can be rebuilt from the event log. A replay test in V3 proves it.

**One event envelope.** The field names follow CloudEvents 1.0.2 (https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md), so any CloudEvents consumer can read the log without a translator. CloudEvents allows extension attributes only of type String, Integer, Boolean, URI, URI-reference or Timestamp, so the structured target and the evidence paths do not become attributes: `subject` is the lane or task id as a string, and `data` carries the structured triple and the evidence paths.

```json
{
  "specversion": "1.0",
  "schema": "arcasiles.event/v1",
  "id": "01JF3Q8Z6M2V4T1K9R7C5B0N8D",
  "time": "2026-12-12T15:40:02Z",
  "source": "orchestrator.watch",
  "type": "lane.state_changed",
  "subject": "lane-7",
  "data": {
    "target": { "project": "ai-engineering", "task": "web-quality-publish", "lane": "lane-7" },
    "from": "working",
    "to": "blocked",
    "reason": "needs_input",
    "evidence": ["runs/01JF3Q7.../checks.json"]
  }
}
```

`specversion`, `schema` and the `data` fields are checked by the envelope schema before any writer emits: a field CloudEvents does not allow as an attribute, a missing required attribute, or a `time` that is not RFC 3339 fails the schema test (17.3's done-when, extended by 26.2's traceability gate).

`id` is a ULID, so the log sorts by time. A change that breaks a schema gets a new major version (`/v2`), and both versions are read during one release.

**Event types.** Twenty-nine.

| Type | Emitted by | When |
|---|---|---|
| `task.created` · `task.started` · `task.held` · `task.released` · `task.done` | orchestrator, after each tasks-axi mutation | the backlog changes |
| `lane.opened` · `lane.state_changed` · `lane.needs_input` · `lane.closed` | watcher, from the reconciled herdr-core stream (15.5): `time` is stamped by the watcher, `argv` is dropped | a lane's terminal changes state |
| `agent.turn_finished` | the Stop hook | an agent ends a turn |
| `guardrail.denied` | an agent PreToolUse guard | a guard refuses a tool call |
| `check.finished` | AI Engineering | one check finishes |
| `pipeline.stage_finished` · `pipeline.finished` | AI Engineering for stages 1-4 and 7; the orchestrator for stages 5-6 (DV31) | a pipeline stage or run ends (section 7) |
| `pr.opened` · `pr.checks_changed` · `pr.merged` | orchestrator, through gh-axi or ado-axi | the forge changes |
| `decision.requested` · `decision.answered` | orchestrator | something needs you, or you answered |
| `artifact.published` · `artifact.feedback` · `artifact.replied` · `artifact.version_picked` · `artifact.closed` | Arcasiles Artifacts | a version is published, you send a note or a side-panel message (`data.kind` = `note` or `message`), the agent replies in the panel, you pick a version, a review ends |
| `task.forwarded` | orchestrator, on your confirmation | a request moves to the home that writes its project (section 4.5) |
| `model.selected` · `quota.low` | `model-router` | a role gets a model, or a provider runs low |
| `secret.expiring` · `secret.rotated` | `secrets` | a secret nears its expiry or rotation date, or was rotated; names only, never values (section 5.8) |

**Records.** Seven record schemas live in `platform-contracts`: `task`, `lane`, `check-result`, `pipeline-run`, `decision`, `artifact-feedback` and `evidence-pack`. The one every check emits:

```json
{
  "schema": "arcasiles.check-result/v1",
  "check": "pqc.hybrid-tls",
  "command": "ai-eng check run pqc.hybrid-tls",
  "tool": { "name": "node:tls", "version": "26.14.0" },
  "outcome": "pass",
  "exitCode": 0,
  "findings": [],
  "durationMs": 412,
  "startedAt": "2026-12-12T15:31:07Z"
}
```

`outcome` takes one of six values:

- `pass` and `fail`.
- `fixed`: the check repaired the problem itself.
- `unverified`: the check compared nothing, and it is never reported as a pass.
- `skipped`: always with a reason.
- `not_applicable`: the rule's applies-when fact is false for this project (section 8).

**The commands an orchestrator agent drives, end to end.**

| Step | Command | Returns |
|---|---|---|
| 1. take a request | `aorc task add "<title>" --project <name>` | `task` |
| 2. start work | `aorc lane start <task>`: a treehouse lease, plus an `hc` child terminal started with `--no-notify --outlive-parent` | `lane` |
| 3. wait at zero tokens | `aorc wait --for needs_input,finished`, run as the crew's parent `hc` terminal (15.5) | the event that woke it |
| 4. see everything | `aorc status --json` | one snapshot of tasks, lanes, decisions and runs |
| 5. replay or follow | `aorc events --since <id> --json`, or `--follow` | events |
| 6. review and open the PR | `aorc pipeline run <lane> --json`: the review lenses, then `ai-eng pr prepare`, then gh-axi or ado-axi (DV31) | `pipeline-run` |
| 7. ask you | `aorc decision list` | open decisions |
| 8. you answer | `aorc decision answer <id> <choice>` (a person verb that agents are denied) | `decision` |
| 9. visual review | `artifacts open <file> --task <id>` | feedback arrives as `artifact.feedback` events |
| 10. land | `aorc lane land <lane>` (a person verb) | `lane`, `pr.merged` |

**Done when:** one end-to-end test drives a fixture task from step 1 to step 10 with only these commands, every event it produces validates against its schema, and the envelope validates as a CloudEvents 1.0.2 event with the configured extension attribute `schema`; the event-type table holds 29 types and a test fails when the table and the schemas disagree. This is V3's acceptance.

**What a UI gets later.** A UI reads `events/*.jsonl` and the snapshots, or subscribes to `events --follow --json`. There is no private API. The Herdr app already shows the lanes. A web dashboard, a phone view or Arcasiles Artifacts are each just another reader.

### 17.4 Model roles

**Decided (DV7 A): declared roles, each with an ordered set of models, chosen by a rule.** The orchestrator's model decides how to split work and when to ask you. It never decides which model runs.

**Why, in tokens.**

| Reason | Evidence |
|---|---|
| Caching pays only with a stable prefix. A role has a fixed system prompt and tool list, so the provider's prompt cache hits on every call. A model picked per call breaks that prefix | firstmate's supervisor ran at 99.4% cache reads; a crewmate's fixed prefix of 97k tokens was 18.6% of all spend; 37.9% of each brief was identical boilerplate |
| Deciding costs tokens | every "which model?" turn is paid for, and a lookup in a table is free |
| Cheap work goes to the cheapest capable model | exploration and summaries can run on zero-credit models: the `arca-watch` skill already runs on NaN's zero-credit `qwen4-35b-a3b` |
| Spend is predictable and auditable | the AI Act's logging duty and DORA's change records need to know which model did what. The role table is that record |

**The roles.**

| Role | Does | Default model set, in fallback order | Escalates when |
|---|---|---|---|
| `explorer` | reads, maps, summarises | a zero-credit or smallest tier (for example NaN `qwen4-35b-a3b`, Claude Haiku 5.5) | never |
| `implementer` | writes code and tests in a lane | a mid tier (for example Claude Sonnet 5.5, Codex) | the change names a high-risk item: a top tier (Claude Opus 5.5) |
| `reviewer` | one bounded lens at stage 5 | always a different model family from the implementer's | high risk: a second reviewer from a third family |
| `verifier` | runs probes and compares results | a mid tier | never |
| `orchestrator` | intake, shaping, decisions | a top tier with a small context, because the watcher costs zero tokens | — |

The host coding agent you choose at setup (section 2) runs the `orchestrator` role. The workers' agent is a separate setting with the same default.

**The rule.** The model is the first one in the role's set that meets two conditions:

- its provider has quota left (`quota-reader`);
- the project's profile allows it. For example, `no-egress` allows local models only.

Escalation is a rule on the risk item, not a judgement call. Each choice emits `model.selected`.

```toml
# ~/.arcasiles/config.toml
[roles.explorer]
models = ["nan/qwen4-35b-a3b", "anthropic/claude-haiku-5-5"]

[roles.implementer]
models = ["anthropic/claude-sonnet-5-5", "openai/codex"]
escalate_on_high_risk = "anthropic/claude-opus-5-5"

[roles.reviewer]
models = ["deepseek/deepseek-v4-flash", "openai/codex", "anthropic/claude-sonnet-5-5"]
require_different_family_from = "implementer"
```

**Skills and tools per role.** Each role gets a fixed list of skills and tools, written in `config.toml` and enforced by the PreToolUse guard (a refused call emits `guardrail.denied`). A fixed list also keeps the prompt prefix stable, which is what the cache needs. Least privilege is the rule: the reviewer reads, the implementer writes in its worktree only, and only a person lands or answers.

| Role | Skills | Tools and permissions | Never |
|---|---|---|---|
| `explorer` | `ai-explore`, `ai-research` | read-only files, `codegraph` queries, `ai-eng rules explain`, web read through `ai-research` | no Bash writes, no network except reads, no secrets |
| `implementer` | `ai-test-planner`, `ai-debug`, `aorc-lane-contract` | read and write in its own lane worktree only; Bash there; `ai-eng check run`; local `git commit`; only the secrets the task names | no push, no `lane land`, no `decision answer`, no other worktree, no forge write |
| `reviewer` | `ai-review-lens`, `ai-security`; `web-review-ui` for UI diffs | read-only: the diff and the repository at the lane's commit, `git diff`, check results | no Edit, no Write, no network, no secrets. One lens per reviewer |
| `verifier` | `ai-verify`, `ai-test-planner`, `ai-stress-test`; `web-audit-design` for web | runs probes in a scratch copy; `chrome-devtools-axi` and `web-quality` for web; writes only to `runs/<run-id>/` | no source edits, no commit, no push |
| `orchestrator` | `aorc-voice`, `aorc-intake`, `aorc-triage`, `aorc-architect`, `aorc-recap`, `ai-note`, `ai-issue-report` | `aorc` verbs (`aorc pipeline run` included), `gh-axi` or `ado-axi` for pull requests and checks, `tasks-axi` through the orchestrator, `artifacts open` | no Edit or Write in a project worktree; person verbs (`decision answer`, `lane land`) are denied |

All roles run with full permissions (DS2); the "Never" column is enforced by the guardrails of 6.4, not by a prompt.

**Where each skill lives** (section 7.7 audits each one).

1. **AI Engineering ships 12** (7.8): `ai-explore`, `ai-research`, `ai-debug`, `ai-test-planner`, `ai-verify`, `ai-review-lens`, `ai-security`, `ai-stress-test`, `ai-write`, `ai-note`, `ai-refresh-project`, `ai-issue-report`.
2. **Web Quality ships 4**, installed only with Web Quality (16.3, tier 3): `web-audit-design`, `web-review-ui` with its two read-only subagents, `web-prototype`, `web-design-system`.
3. **The orchestrator ships 6**, installed only in its home: `aorc-intake`, `aorc-voice`, `aorc-lane-contract`, `aorc-triage`, `aorc-architect`, `aorc-recap`.
4. `ai-plan`, `ai-build`, `ai-spec`, `ai-review` and `ai-ship` ship nowhere. They are 19 stale Claude Code commands on this Mac, dated 2026-08-29, that forward to a quarantined v1 skill set; no repository holds them. `ai-eng doctor` reports such stale commands so a person can remove them.
5. `ai-orchestrator` is deleted (DV32): the product of the same name does its job.

**Evidence that least privilege is already half there.** The repository's `agents/ui-visual-reviewer.md:4` and `agents/ui-behavior-reviewer.md:4` give only `Read, Glob, Grep`. But `agents/adversarial-reviewer.md:4` gives a reviewer `Edit` and `Write` as well. In v6 the reviewer role drops them, and the agent file is deleted (7.7).

```toml
[roles.reviewer]
skills = ["ai-review-lens", "ai-security"]
tools  = ["read", "grep", "git-diff", "check-results"]   # no edit, no write, no network

[roles.implementer]
skills = ["ai-test-planner", "ai-debug", "aorc-lane-contract"]
tools  = ["read", "edit", "bash:worktree", "ai-eng:check", "git:commit"]
deny   = ["git:push", "lane:land", "decision:answer"]
```

The keys `skills`, `tools` and `deny` are a proposal; nothing implements them yet.

**Honest limit.** The savings are argued from firstmate's measurements, not measured for this design.

**Done when:** in V7, on the shadow fleet, cost per accepted lane is at most 0.75 of firstmate's baseline, and cache reads are at least 90% of input tokens for each role.

### 17.5 Installed CLIs, not a clone

**Decided (DV8 A): every product ships as an installed, signed, pinned CLI**, with state in `~/.arcasiles/`. firstmate's clone model retires at cutover.

| | Installed CLI | Cloned repository (firstmate today) |
|---|---|---|
| updates | through the package manager, by pinned version; roll back by version | `git pull`; local edits conflict |
| trust | a signed release with an SBOM and provenance (CRA, SLSA) | whatever happens to be checked out |
| state | separate, in `~/.arcasiles/` | mixed with code (firstmate's `data/` and `state/` sit inside the repository) |
| customising | config files and skill folders | editing the code, which turns every install into a fork |
| a bank's approval | one artifact, approved by its hash | a moving checkout cannot be approved |
| hacking on it | clone the source repository, like any project | easier |

**Distribution.** macOS: `brew install arcasilesgroup/tap/aorc`. Linux: the signed install script or the `.tar.gz` (cargo-dist). Public npm packages go to npmjs.com under `@arcasiles` with trusted publishing, and private ones stay on GitHub Packages under `@arcasilesgroup` (17.1). Rust is never published to crates.io: public binaries ship as cargo-dist release assets plus the public tap `arcasilesgroup/homebrew-tap`; the private orchestrator and Artifacts ship from private repositories as release assets downloaded with a GitHub token, plus a separate private tap (the current tap is public). GitHub Packages has no Cargo registry, so a private crate shared between repositories is a git dependency on the private repository first, and a private Cargo registry (Cloudsmith or a self-hosted Kellnr) only if that stops being enough. The orchestrator and Artifacts are private, so a client gets access with the engagement: a private tap and a registry token issued at onboarding (DV11). `ai-engineering` already ships as an installed binary: 4.0.0 here. firstmate's backlog and decisions are imported once, by a migration step in V9.

**Done when:** on a clean machine, `brew install arcasilesgroup/tap/aorc`, then `aorc setup`, then `aorc doctor` prints every product green. The machine holds no clone of any Arcasiles repository.

### 17.6 The whole solution, in eight diagrams

Eight Archify diagrams, each checked by Archify's four gates (schema, delivery, strict provenance, a real-browser check) with every gate passing. They are on the board and interactive.

| # | Level | Kind | Answers |
|---|---|---|---|
| 1 | high | architecture | the platform, Claude Code or Pi as host (DV43): what it is made of, on one machine and one forge, and where the trust boundaries are |
| 2 | mid | workflow | one task, from your request to the merge: the eight stages and where you appear |
| 7 | mid | architecture | which repository holds what, in which language, and what depends on what |
| 3 | mid | sequence | how a blocked agent reaches you, with no tokens spent until a decision is needed |
| 4 | low | dataflow | zero configuration: from repository files to facts, rules, checks and evidence |
| 5 | low | lifecycle | where a task stands, and what moves it |
| 6 | low | sequence | one review round in Arcasiles Artifacts |
| 8 | mid | architecture | several orchestrators on one machine: homes, a second window, and what they share (section 4.5) |

Diagram 1's orchestrator node reads "the coding agent you choose (Claude Code or Pi, DV43)".

### 17.7 The contract every interface consumes

The core comes first. Any interface built on it, now or later, reads one contract and nothing else. That is what keeps the web, the Herdr app, a phone view and Arcasiles Artifacts current without anyone editing them.

**The contract has four parts.**

| Part | What it is | Where it is defined |
|---|---|---|
| CLI JSON | every command answers with `--json`; the commands an agent drives end to end are in 17.3 | one schema per command output in `platform-contracts` (10.8) |
| Event log | append-only JSONL, one envelope, the event types listed in 17.3 (`task.*`, `lane.*`, `check.*`, `pipeline.*`, `pr.*`, `decision.*`, `artifact.*` and the rest). `events --since <id>` replays; `events --follow` streams | envelope and every `data` shape in `platform-contracts` |
| Local API | a thin projection of the two above, served on `127.0.0.1` with a per-session token. Read-only: `GET /status`, `GET /events?since=<id>` and `GET /events/stream` (SSE, `Last-Event-ID` is the event id), `GET /decisions`. Actions are the person verbs only (`POST /decisions/<id>/answer`, `POST /artifacts/<id>/pick`) and agents are denied. This is a proposal; it is not built | OpenAPI generated from the same JSON Schemas |
| Agent tools | what an agent may call: the CLI commands above. An MCP server that wraps the same commands is optional, and only for hosts that prefer MCP; it adds schemas to every turn (15.7 measured 16k tokens for one such server), so the CLI stays the default | the command list in `platform-contracts` |

**How an interface stays current.** It does not poll and it holds no private state. On start it reads `GET /status` (or `status --json`), remembers the last event id, and then follows `GET /events/stream`. Each event says which snapshot changed, so the interface refreshes only that part. If it was closed for a day, it asks for events since its last id and catches up. Because every snapshot can be rebuilt from the log (17.3), a missed event never leaves it wrong for long. This is the same rule the side panel of Artifacts follows (14.1).

**What is versioned.** `platform-contracts` holds the event envelope (`arcasiles.event/v1`), the seven records, every command's `--json` output and the local API. A breaking change gets `/v2`, and both versions are served for one release (17.3). A UI declares the major version it reads; the API refuses a mismatch with a clear message instead of a blank screen. TypeScript and Rust types are generated from the same files, so a UI in either language gets the shapes at compile time.

**Research: how an interface could be generated or adapted.** All sources were read on 2026-12-12.

| Option | What it is | Licence | Maturity | How it would sit on our contract |
|---|---|---|---|---|
| Google A2UI (https://github.com/google/A2UI, https://a2ui.org) | the agent sends declarative JSON ("data, not code") that composes components from a catalog the app approves; native renderers for React, Lit, Angular, Flutter, SwiftUI and Jetpack Compose; community renderers for Svelte and Vue | Apache-2.0 | the site says v1.0 and links a v1.0 spec; whether that is stable is not stated: unverified. About 19.7k GitHub stars | our catalog would be the design-system components. The agent (or a UI step) turns an event such as `decision.requested` into a card spec. Fits adaptive surfaces |
| Vercel AI SDK, generative UI (https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces) | a tool call result becomes a React component: the client switches on the tool part (`tool-<name>`) and its state | not checked: unverified | `streamUI` and the React Server Components API are marked experimental, and the docs recommend migrating to AI SDK UI (https://ai-sdk.dev/docs/ai-sdk-rsc/migrating-to-ui) | a convention for a React chat client, tied to the Vercel SDK. Our client is Svelte 5, so little of it applies |
| Vercel json-render (https://github.com/vercel-labs/json-render) | the model emits a JSON spec limited to a catalog of components you define with Zod schemas; a registry maps each type to your component; renderers for React, Vue, Svelte, Solid and React Native | Apache-2.0 | a "Vercel Labs" project; no version or maturity stated on the page; about 20.1k stars | the closest match to our stack, since a Svelte renderer exists. Catalog = our components, tokens from the customer profile |
| MCP Apps and MCP-UI (https://modelcontextprotocol.io/extensions/apps/overview, https://github.com/modelcontextprotocol/ext-apps, https://github.com/MCP-UI-Org/mcp-ui) | a tool names a `ui://` HTML resource; the host renders it in a sandboxed iframe and the page talks to the host over `postMessage` | Apache-2.0 (ext-apps and mcp-ui) | spec 2026-01-26 listed as Stable; hosts include Claude, Claude Desktop, VS Code GitHub Copilot, Microsoft 365 Copilot and Goose; MCP-UI says it implements the standard | lets a decision card or a review page appear inside a host that supports it. Only where we ship an MCP server; useful as a second surface, not as the main one |
| OpenAI Apps SDK (https://developers.openai.com/apps-sdk, https://github.com/openai/openai-apps-sdk-examples) | an MCP server returns widgets that render inline in ChatGPT; the host API is `window.openai` | the examples repository is MIT; the SDK's own licence: unverified | the docs page read describes plugins and calls the `window.openai` APIs legacy; the MCP Apps repository ships a skill that converts an OpenAI App to MCP Apps | ChatGPT only, and moving towards MCP Apps. Not a target for us |
| CopilotKit AG-UI (https://github.com/ag-ui-protocol/ag-ui) | an event protocol between an agent and an app: 31 event types in eight families (runs, text, tool calls, state, reasoning and others), over SSE or binary HTTP | MIT | 1.0, spec frozen and backed by a JSON Schema; SDKs for TypeScript, Python and .NET | our event log plus SSE already does this for orchestration. AG-UI matters if a UI streams an agent's tokens live; our stream could emit AG-UI-shaped events later. It carries A2UI or MCP Apps payloads as well |

**Recommendation.**

1. **Core first.** The four parts above are V3's acceptance (17.3) plus the small read-only local API. Nothing else is needed before a first UI.
2. **Then a declarative UI layer.** An interface is a fixed shell plus blocks drawn from a closed catalog of components. The model never writes code, only picks catalog blocks and fills their props, which is what A2UI and json-render both do. The catalog is ours: the Arcasiles design system for our own UI; for a client, the design tokens in the client's profile (`.ai-engineering/config.toml`, 17.3) compiled to CSS custom properties, so provider, design system and brand change the look without changing the blocks.
3. **Adaptive where a wrong layout is harmless.** Dashboards a person arranges, summaries, an explanation next to a finding, a decision card in the shape the question needs. The spec the model produced is hashed and stored with the event that caused it, so a screen can be reproduced.
4. **Fixed where someone must rely on the screen.** The audit pack, the evidence viewer, the compliance reports and any regulated-profile screen are fixed, tested and checked for accessibility like any other page (Web Quality). A reviewer must see the same screen the evidence was recorded about, and a layout chosen by a model per viewer cannot be signed off. The Artifacts review page (14) is fixed for the same reason.
5. **Standards stay optional.** A2UI and json-render are the two candidates for the catalog layer; MCP Apps is the way to reach hosts that render UI; AG-UI is the transport if live streaming is ever needed. None is adopted now: each would be a dependency before there is a second UI to justify it.

**Decision proposed (DV18).** What do we build for interfaces beyond Artifacts? **A**: the core contract and the read-only local API now, a fixed first UI, and a declarative catalog layer later for non-regulated surfaces. **B**: adopt AG-UI as the event transport now. **C**: adopt A2UI now and generate every surface. Recommended A: B and C add a dependency and a moving spec before any second UI exists, and C cannot be signed off in an audit.

## 18. arc42 and BDD with Gherkin

**arc42: adopt-lite.** ai-engineering already covers about nine of the twelve arc42 sections, scattered and unindexed: decisions in `DECISIONS.md` (18 numbered D-0xx entries, never edited once superseded), building blocks enforced by `.ai-engineering/arch.rules.json` plus `tests/arch.spec.ts`, constraints in `AGENTS.md`/`SECURITY.md`/`PERMISSIONS.md`, risks in `LEARNINGS.md` and `docs/what-this-misses.md`, runtime in `docs/lanes.md`, `docs/git-floor.md`, `docs/web-floor.md`. The real gaps are section 10 (quality scenarios) and section 12 (glossary).

What the platform adopts: one `docs/architecture.md` per governed repository with the twelve arc42 headings, three to ten lines each, linking to the files that already hold the content (never copying them), plus a glossary and five to eight quality scenarios written as "stimulus, response, measure" with the ISO 25010 characteristic as the label and a link to the test that proves each. A check fails when a link in that file points at nothing, which is the whole maintenance cost. An architecture decision record for each decision a pull request makes belongs to the same set (section 9, documentation). Why it earns its place: agents get one cheap entry point instead of a file map plus research pages, and auditors get the architecture half of CRA Annex VII and EU AI Act Annex IV in a shape they recognise. Its limit: arc42 alone does not cover AI-specific documentation (data, training, accuracy, oversight). An arXiv preprint (RAD-AI, 2603.28735) reports Annex IV coverage rising from about 36% to 93% when eight AI sections are added, so overlay C generates those as an appendix (section 11) rather than inventing a second document.

**BDD with Gherkin: skip.** Nobody in the fleet uses it: no `.feature` file and no Cucumber dependency in ai-engineering or arcasiles.com. The compliance value people expect from Gherkin is traceability from requirement to test result, and that comes cheaper from a spec ID in the test title (ai-engineering already cites decision IDs in titles, for example `D-014` in `tests/doctor-command.spec.ts`) plus a receipt listing the IDs that passed. The evidence on cost points the other way: a practitioner survey (75 practitioners, 26 countries; Lepebina et al.) finds BDD specs carry the same maintenance burden as any automated suite, and a 2026 preprint over 347 repositories (arXiv 2604.20462) reports more than four in five Gherkin steps duplicating another step. Agents make that worse, not better: they write step definitions fast and reuse none. Where a non-engineer must read acceptance criteria (accessibility acceptance, say), a Given/When/Then comment block above the plain test gives the readable layer without a runner.

**TDD and BDD: one answer.** TDD is the engineering rule for every code change: write the failing test, make it pass, then clean up. BDD with Gherkin is not a rule. They answer different questions: TDD says when the test is written, BDD says how a requirement is worded. Today the repository says "TDD" once, in the code-style list (`AGENTS.md:11`, copied by `templates/AGENTS.md.tpl:11`), and two skills enforce it: `ai-debug` asks for a failing check before a fix (`skills/ai-debug/SKILL.md:26`) and `ai-orchestrator` writes each checkpoint's failing tests first (`skills/ai-orchestrator/SKILL.md:167`). v6 deletes `ai-orchestrator` (DV32), so `ai-test-planner` and the rule below carry test-first. A search for BDD, Gherkin and Cucumber over the tree finds nothing (checked 2026-12-12). v6 makes TDD the rule `quality.test-first`, advisory first, and keeps from BDD only the wording: a Given/When/Then comment above a plain test, and the spec ID in the test title. The rule and the change list are in section 7.7.

**A concrete Arcasiles example.** `arcasiles.com/tests/e2e/form-submit.spec.ts`, test "E1 · a visitor submits events_hire and lands on /es/thank-you/events-hire": a four-step wizard ending in a 303 redirect, with a client and server sharing one zod schema.

- As arc42 section 6 (runtime view): "Hire form submission. The visitor completes four steps (event type, date and place, needs, contact). Client and server import the same zod schema, so field errors are identical. The server answers 303 and redirects to `/es/thank-you/events-hire`. Test: `tests/e2e/form-submit.spec.ts`." And one section 10 quality scenario, labelled *interaction capability*: "Empty submit on step 1 shows 'Elige un tipo de evento.' (the site's Spanish copy, "Choose an event type.") and the URL does not change". The file's second test already proves it.
- As Gherkin it would read `Given the visitor is on /es/events/hire with cookies accepted / When they complete the four steps with valid data / And press "Enviar solicitud" / Then they land on /es/thank-you/events-hire`. The test's real lines (retrying clicks until React hydrates, forcing the radio label click, dismissing the cookie banner) would move into step definitions without shrinking, and the scenario text repeats the test title that already exists.

# Part IV · The business and the plan

## 19. An Arcasiles Tech product

**Outcome:** the platform is sold as a service with a result, not as a pile of source. The parts a client must be able to read are public. The parts that hold credentials and run agents stay private and are licensed by contract with assisted delivery. Prices are not set, so none appear.

### 19.1 What the brand says

The Arcasiles Brand MCP (`brand_context`) says Arcasiles Group is one brand with three divisions: Events, Tech and Community. **Arcasiles Tech** is the technology consultancy, "systems with judgement and maintainability". The brand's writing rules apply to everything here: write like someone who builds, not someone who sells; do not exaggerate benefits; never sound like an empty startup.

### 19.2 The posture, and the change in DV11

| Layer | What | Visibility and licence | Why |
|---|---|---|---|
| Public | Arcasiles AI Engineering (already public), Arcasiles Web Quality, Arcasiles Engineering Rules, `platform-contracts` | Apache-2.0; the rules' text CC-BY-4.0 | These run in the client's repositories and CI, so a bank must be able to read and approve them. They are the credibility. Procurement adopts Apache-2.0 without review. Apache-2.0 carries a patent grant. Relicensing after a community exists is costly: HashiCorp's move to BSL in 2023 produced the OpenTofu fork |
| Private | Arcasiles Agent Orchestrator, Arcasiles Artifacts, Arcasiles Compliance Profiles, the delivery playbooks. Arcasiles Brand is private too, but internal: it is the first customer profile (1.6), not part of the offer | proprietary, licensed by contract and bundled with assisted delivery | They hold credentials and run agents, and they are what the engagement installs and tunes. The contract gives the client source access or escrow, exit assistance and audit rights |
| Contract | support retainer, signed long-term releases, advisories before disclosure, SLA | contract | see 19.5 |

**DV11 is decided: A.** An earlier draft proposed B: the orchestrator and Artifacts under the Functional Source License, source visible to everyone. It changed because you asked not to show everything. A consultancy has no hosting competitor to defend against, so a licence that stops resale protects little; the contract and the delivery protect the work, and FSL would publish every line. B stays on the list as the fallback.

**Names.** Arcasiles Artifacts replaces the earlier names "Review Board" and "Review Room". "Review Board" is Beanbag, Inc.'s established review tool (reviewboard.org, MIT, since 2006), which also reviews documents and diagrams, so the overlap was direct. The bare name `agent-orchestrator` is taken on Homebrew (a cask), npm and crates.io (section 1.2), so the product keeps its full name "Arcasiles Agent Orchestrator" and its daily command is a short one (DV1). We ship through Homebrew and release binaries, not npm. The V1 name check covers EUIPO, USPTO, npm, crates.io and Homebrew. No trademark register has been searched yet.

### 19.3 Licence options compared

| Licence | What it allows | What it costs us | Source |
|---|---|---|---|
| Apache-2.0 | use, change, resell; express patent grant | nothing is protected from resale; that is fine for the open core | licence text; not re-fetched for this review |
| MIT | as Apache-2.0, shorter, no patent grant | same, without the patent clause | licence text; not re-fetched |
| MPL-2.0 | use and resell; changes to MPL files stay open | file-level copyleft; HashiCorp used it before moving to BSL | licence text; HashiCorp's change is in 19.4 |
| AGPL-3.0 | use and resell if you publish the source of network services | Google's policy says AGPL code "MUST NOT be used"; clients would avoid it | https://opensource.google/docs/using/agpl-policy/ |
| BSL (Business Source License) | source visible; production use limited by parameters | three free parameters, so legal reads each one; MariaDB says it is "not an Open Source license" | https://mariadb.com/bsl-faq-adopting/ |
| FSL (Functional Source License) | source visible; internal use free; no competing resale; converts to Apache-2.0 after two years | shows all code to everyone, which you do not want now. Option B of DV11 | https://fsl.software/ |
| Elastic License 2.0 | use and change with three limits (no hosted-service resale, no circumventing licence-key functions, no removing notices) | not OSI open source; same visibility as FSL without the conversion | https://www.elastic.co/licensing/elastic-license |
| Proprietary, by contract | whatever the contract says | no community; the contract must carry source access, exit and audit | DORA Art. 30, see 19.6 |

Recommendation: Apache-2.0 for the public parts, proprietary by contract for the private parts. Avoid AGPL and BSL.

### 19.4 What comparable companies keep open and closed

| Company | Open | Closed or restricted | Source |
|---|---|---|---|
| GitLab | Community Edition, MIT | Enterprise Edition, proprietary, source visible; features placed by who buys them | https://handbook.gitlab.com/handbook/company/stewardship/ |
| Sentry | the product, moved from BSL to FSL in 2023 | resale as a service | reported; source not re-opened |
| HashiCorp | Terraform under MPL until August 2023 | BSL since August 2023; OpenTofu forked; IBM acquired HashiCorp in 2025 | reported; source not re-opened |
| Grafana | Apache, until 2021 | AGPLv3 since 2021 | reported; source not re-opened |
| PostHog | MIT | an `ee` directory with a separate licence | reported; source not re-opened |
| n8n | source available under the Sustainable Use License | files marked `.ee.` are enterprise | https://github.com/n8n-io/n8n/blob/master/LICENSE.md |
| Cal.com | MIT community edition, Cal.diy | production code closed in April 2026, citing AI-driven vulnerability scanning; the security argument is disputed | https://cal.com/blog/cal-com-goes-closed-source-why |

The pattern: the parts a customer runs and audits are open; the parts that carry the business are closed or restricted. Bank-specific AGPL bans are unverified.

### 19.5 The offer: three fixed-scope packages

No public prices: none has been set, and none is invented. Productised-service evidence says fixed scope and a repeatable process are what make it work; scope drift is the failure mode.

| Package | Scope | Output |
|---|---|---|
| 1. Readiness assessment | run the open core on the client's repositories; compare the result with the laws and standards that apply | a gap report and a plan |
| 2. Implementation | a pilot on one team, then the rollout; Agent Orchestrator, Artifacts and the sector profile installed and tuned; training | working delivery with evidence on the client's repositories |
| 3. Support retainer | carries the licence; signed long-term releases; security advisories before public disclosure; SLA; CRA vulnerability handling | a named response path and dated releases |

### 19.6 What a regulated EU buyer needs, and how the contract answers it

| Need | Source | How we answer |
|---|---|---|
| Contract clauses for ICT services: service description, data locations, availability, access and return on exit, SLAs, incident assistance, authority cooperation, termination rights, training | DORA Art. 30(2) (https://www.springlex.eu/en/packages/dora/dora-regulation/article-30/) | the contract template carries each clause |
| For critical or important functions: SLA targets, audit and inspection rights, exit with a transition period | DORA Art. 30(3) | the support retainer states them; source access or escrow with audit rights |
| Exit plan | DORA Art. 28. Escrow alone is often insufficient (https://paytechlaw.com/en/escrow-agreements-under-dora/) | escrow plus exit assistance and a documented transition |
| Register of information | DORA | package 2 produces the register entries through Compliance Profiles |
| Software we sell is a product and we are its manufacturer: SBOM, vulnerability handling, reporting duties from 11 September 2026 | Cyber Resilience Act, Regulation (EU) 2024/2847; the date comes from law-firm commentary and is unverified against the Official Journal | our own SBOM and technical file (milestone VP); the retainer carries vulnerability handling |
| ISO 27001 | asked for in vendor questionnaires; unverified as a hard requirement | the trust page states which controls we map to |

Our own trust page (`platform.arcasiles.com/trust`, section 20) answers these in public.

### 19.7 What the public site shows, and what stays for sales

| Shown | Kept for conversations |
|---|---|
| outcomes; the standards covered; a sample evidence report; the delivery model and packages; a trust page (security, SBOM of the public parts, data-location policy, vulnerability disclosure) | orchestrator internals and prompts; sector profiles; full rule profiles; prices; SLA and escrow terms; client references |

### 19.8 Consequences

- V0 still ships in days and is used internally and on the first pilot. Publishing a public package is not a launch (DV4 A).
- The public presentation, `platform.arcasiles.com`, goes live in VC, with the first case study written from the shadow numbers (V9).
- Because the orchestrator is private, a client gets access through the engagement: a private tap or registry token issued at onboarding.

**Done when:** each repository carries its licence file and headers; the packages page names the three packages with scope and no price; `platform.arcasiles.com/trust` lists the SBOM of the public parts and the vulnerability-disclosure address; the V1 name check result is recorded for every product name.

## 20. The websites

**Outcome:** one public site tells the story and sells the service; its documentation is generated from the open-core products, so it cannot drift; two product surfaces (Artifacts pages and the Web Quality report) are not websites you host.

### 20.1 The decision

One site, `platform.arcasiles.com`, for storytelling and sales. Documentation lives at `platform.arcasiles.com/docs` and is public only for the open core. Orchestrator, Artifacts and Compliance Profiles documentation ships inside the product (`aorc help`, offline) and to clients; it is not public (DV11). Brand documentation stays internal. The site shows all eight products from section 1.2: the four public ones with their documentation, the four private ones with a description and a route to talk to us. `docs.arcasiles.com` and `arcasiles.com/tech/products` are dropped. `arcasiles.com/tech`, the Arcasiles Tech division page, links to the platform site. You delegated this decision.

The site is built with the Arcasiles design system (arca-design-system): DTCG tokens, the `--arc-*` CSS custom-property layer and the brand components. It passes Web Quality itself. Rules for every page: the hero has one claim and one visual; each section answers one question; diagrams are interactive SVG painted with `--arc-*` tokens; reduced motion is respected; there is never a colour stripe on only one edge of a card or panel.

### 20.2 Sitemap

```
platform.arcasiles.com
├─ /                 the story in one scroll: the problem (engineering load), how we work (4 steps), the platform (interactive layers), compliance by default, proof, packages, talk to us
├─ /how-we-work      the four steps as an interactive walk-through: you ask · agents build in isolated copies · checks do the compliance and leave evidence · you decide
├─ /products         the eight products of section 1.2, one card each: what it does, public or private, licence; public ones link to /docs
├─ /platform         interactive layered diagram: you, the orchestrator, AI Engineering and its pipeline, Web Quality, Artifacts, Engineering Rules, Compliance Profiles, the tools; click a layer for what it does
├─ /compliance       interactive map: law or standard → rules → checks → evidence; filter by sector (banking, healthcare, public)
├─ /evidence         a real sample pull request and evidence report, annotated
├─ /services         the three packages: assessment, implementation, support; "talk to us"
├─ /open-source      the open core: the four public products, licences, links to the repositories
├─ /trust            security, vulnerability disclosure (CRA), SBOM of the public parts, data location, DORA-readiness summary
├─ /docs             open-core documentation, generated (start, products, rules, compliance map, CLI reference, events)
├─ /contact          ask for a trial, or book a meeting (20.6)
└─ /privacy          the privacy notice the form links to (20.6)
```

### 20.3 Each page

The hero claims are draft copy, to be run through `brand_check` before publishing.

| Page | Hero: claim and visual | Sections (each answers one question) | Interactive diagram | The visitor then |
|---|---|---|---|---|
| `/` | "Agents write the code. Checks prove it meets the standard. You decide." A looping, reduced-motion-safe sketch of one task going from request to merged pull request | What is the problem? Engineering load and compliance load. How do we work? Four steps. What is the platform? Layers. What do the laws ask? Compliance by default. Where is the proof? One evidence excerpt. What do we sell? Three packages | the layered platform, small version | opens `/how-we-work` or `/services`, or `/contact` |
| `/how-we-work` | "One request, four steps." The four steps as a horizontal track | What happens at each step? What do you see? What do you decide? | the four-step walk-through: click a step to see the message you get, the agent work and the evidence it leaves | opens `/evidence` |
| `/products` | "Eight products, four you can read." A grid of eight cards with a public or private badge | What does each product do? Which are public? Under which licence? Where is the documentation? | none | opens `/docs` for a public product, `/services` or `/contact` for a private one |
| `/platform` | "The layers, and what each one does." The layered diagram itself | What runs on your machine? What governs a repository? What measures a website? Where do you review? Which tools are adopted? | layers: you · Agent Orchestrator · AI Engineering and its pipeline · Web Quality · Artifacts · Engineering Rules · Compliance Profiles · tools. Click a layer for its job, its licence (public or private) and its command | opens `/open-source` for public layers, `/services` for private ones |
| `/compliance` | "From the law to a check you can run." The law, rule, check, evidence chain as four linked boxes | Which laws and standards? Which rule covers each? Which check proves it? What evidence is left? | law or standard → rules → checks → evidence, filtered by sector (banking, healthcare, public). Data comes from the Engineering Rules package | opens `/docs` rule pages or `/services` for the assessment |
| `/evidence` | "A real pull request, with its evidence." A screenshot of the pull request body | What did the agent change? What was checked? What is the risk? What does the reviewer decide? | the annotated pull request: hover a part for what produced it | opens `/services` |
| `/services` | "Three packages, fixed scope." Three cards, no prices | What is in each package? Who is each for? What do you get at the end? | none | `/contact` |
| `/open-source` | "What you can read and run." The four public repositories with licence badges: `ai-engineering`, `web-quality`, `engineering-rules`, `platform-contracts` | Which parts are public? Under which licence? Where is the source? What stays private and why? | none | opens a repository |
| `/trust` | "How we handle security, and how to report a problem." A short statement and a contact | Security practice; vulnerability disclosure (CRA); SBOM of the public parts; data location; DORA-readiness summary | none | downloads the SBOM or writes to the disclosure address |
| `/docs` | "Reference, generated from the code." Product switcher and search | Start; products; rules; compliance map; CLI reference; events | none (search and filters only) | copies a command |
| `/contact` | "Try it, or talk to us." The form of 20.6 and an email address | Do you want a trial, a meeting, or both? | none | sends the form and confirms the address by email |
| `/privacy` | "What we keep, why, and for how long." The privacy notice | Who are we? Why do we process your data and on what basis? Who receives it? How long do we keep it? What are your rights? | none | writes to the privacy address, or goes back |

### 20.4 `/docs`

Public, open core only, generated so it cannot drift: the CLI pages from `--help --json`, the rule pages from the Engineering Rules package, the event and record pages from the `platform-contracts` schemas.

```
platform.arcasiles.com/docs
├─ /                          what the open core does, in one screen; three-step start
├─ /start                     install AI Engineering, run the first check
├─ /products
│   ├─ /ai-engineering        modules · the pipeline · the pull request it writes
│   ├─ /web-quality           what it measures · run it on any site · CI
│   ├─ /engineering-rules     what a rule is · versions · licence; the rules themselves are under /rules
│   └─ /platform-contracts    the JSON Schemas · the generated TypeScript and Rust types
├─ /rules                     every rule, filterable by area and level   (generated)
│   └─ /rules/<id>            statement · source · how it is checked · history
├─ /compliance                each law and standard → the rules that cover it   (generated)
├─ /reference
│   ├─ /cli/<binary>          every command, flag and JSON output   (generated)
│   └─ /events                envelope, event types, record schemas   (generated)
└─ /changelog                 per public product, from the releases
```

Page layout: a top bar with the product switcher and search; a left column with the section's pages; the content column at reading width; a right column with "on this page". A rule page leads with the statement and its level, then the source, then the command that checks it.

**Not public:** Agent Orchestrator, Artifacts and Compliance Profiles documentation; Brand; sector profiles; prompts. The four public products are the four under `/products`; the other four are described on `/products` and not documented here. The security and SBOM pages live at `/trust`.

### 20.5 The two product surfaces

1. **Arcasiles Artifacts' pages**, served locally at `http://127.0.0.1:4387` by `artifacts`, and on the tailnet over HTTPS when Tailscale is configured (5.6): artifacts by project, the review page, compare, history. Detail in section 14.
2. **The Web Quality report**, one static HTML file per run, readable offline and attachable to a pull request:

```
report.html
├─ verdict          pass or fail, per rule level; the Rules version used
├─ by route         each route × each width: findings, a screenshot with the failing element outlined
├─ design system    token adoption and component adoption, with the hand-written values listed
└─ evidence         the commands run, tool versions, the time; links to the JSON results
```

**Done when:** `platform.arcasiles.com/docs` builds from the open-core products with no hand-written reference page, `/products` shows the same eight products as section 1.2, and `web-quality measure https://platform.arcasiles.com` reports no findings on every page at 320, 390, 820 and 1440 px.

### 20.6 The contact form: try it, or book a meeting

**Outcome:** a visitor asks to try the platform or to book a conversation in one short form. We keep who is interested in our own data, and nothing goes to a third party.

**What "trial" means (assumption).** The orchestrator is private (DV11), so a trial is a time-boxed pilot on one repository, with one of our engineers. Its length and terms are not set, and none are written here. The open-core products need no sign-up.

**The fields: the minimum.** Data minimisation is GDPR Art. 5(1)(c): "adequate, relevant and limited to what is necessary" (https://gdpr-info.eu/art-5-gdpr/).

| Field | Required | Why |
|---|---|---|
| I want to: try it, book a meeting, or both | yes | decides what we do next |
| Name | yes | to address the reply |
| Work email | yes | the only way we answer |
| Company | yes | we sell to companies |
| Three time windows that suit you | only when a meeting is chosen | so we can propose a slot |
| Message | no | anything that helps us prepare |

Not collected: phone, job title, country, IP address, anything about browsing.

**Notice, consent and basis.**
1. Under the send button, in plain words: "We use your name, email and company only to answer this request. How we use them, how long we keep them and your rights: privacy notice (link to `/privacy`)." Art. 13 requires the controller to give, at collection, its identity, the purposes and legal basis, the recipients, the retention period, the rights, the right to withdraw consent and the right to complain (https://gdpr-info.eu/art-13-gdpr/). The short text is on the form; the full list is in `/privacy`.
2. A separate checkbox, **unticked**: "Send me news about Arcasiles Tech from time to time. I can unsubscribe at any time." The request works without it. Art. 7(4) asks whether a service is made to depend on consent it does not need; Art. 7(2) asks that a consent request be visibly separate and in plain language; Art. 7(3) says withdrawing must be as easy as giving (https://gdpr-info.eu/art-7-gdpr/).

| Purpose | Lawful basis | Retention (proposed) |
|---|---|---|
| Answer the trial or meeting request | Art. 6(1)(b): steps at the visitor's request before a contract. The fetched excerpt of the article shows only the start of point (b); the "steps at the request of the data subject" clause is from the article's full text, not shown in that excerpt | delete 6 months after the last contact when no contract follows |
| Marketing email | Art. 6(1)(a): consent for a specific purpose (https://gdpr-info.eu/art-6-gdpr/) | until withdrawn; delete after 24 months without any interaction |
| Unconfirmed submission | none: no processing beyond sending the confirmation email | delete after 48 hours |
| Proof of consent: text version, time, confirmation time | Art. 7(1): the controller must be able to demonstrate consent | as long as the consent it proves is active |

GDPR sets no number of months. Art. 5(1)(e) says data is kept in identifiable form "for no longer than is necessary" for its purposes (https://gdpr-info.eu/art-5-gdpr/). The periods above are proposals for counsel or the data protection officer to confirm. Whether Art. 6(1)(b) or 6(1)(f) fits a business enquiry is also a legal call, unverified here.

**Double opt-in.** After the visitor sends the form, we send one email with a confirmation link, valid for 48 hours. Only after the click does the request enter our follow-up, and the marketing consent, if ticked, is recorded with its time and text version. Art. 7 does not require double opt-in. We use it to prove the address belongs to the person, which supports Art. 7(1), and because it stops someone signing a stranger up.

**Rights requests.** `/privacy` lists the rights of Art. 13(2): access, rectification, erasure, restriction, objection, portability, withdrawal of consent, and a complaint to a supervisory authority. A privacy mailbox receives requests (the address is to be created; none is invented here). Every marketing email carries an unsubscribe link. One documented admin action deletes a lead, its consent records and its queued mail. The reply is due within one month (Art. 12(3); not re-fetched).

**Where the data lives.** In our own database on our own server in the EU, the platform server of DV9.
- Two tables: `lead` (id, kind, name, email, company, preferred times, message, created at, confirmed at, status) and `consent` (lead id, purpose, text version, given at, withdrawn at).
- A small endpoint receives the form. The site itself stays static.
- The disk and the backups are encrypted, and backups age out on the same schedule as the data. Two named people have access.
- No analytics, no cookies, no third-party script, font, map or embedded calendar on `/contact` or `/privacy`. Whether a site with no cookies needs a consent banner is an ePrivacy question, unverified here; counsel confirms.
- Email goes through our own mail server, or an EU provider under a processor contract (Art. 28). Decided in VC.

**Booking a meeting.** Options, with licences:

| Option | Licence and source | Where the data lives | Fit |
|---|---|---|---|
| A. No calendar tool: the visitor gives three time windows; we reply by email with one slot and a calendar file | none needed | our database and our mail | one round trip, no new service. Recommended first |
| B. Self-hosted Easy!Appointments | GPL-3.0 (https://github.com/alextselegidis/easyappointments); needs PHP 8.2+ and MySQL; the page says "Fully self-hosted" and mentions no GDPR features | our server | one more service to patch. Worth it when manual replies become a chore |
| C. Cal.com or Cal.diy | Cal.diy is MIT, but its README says "strictly recommended for personal, non-production use" and sends commercial users to Cal.com (https://github.com/calcom/cal.diy). Cal.com's core is AGPL-3.0 with a separately licensed `/ee` folder (https://cal.com/blog/changing-to-agplv3-and-introducing-enterprise-edition); it closed its production code in April 2026 (19.4) | Cal.diy: ours. Cal.com: a third party | rejected: no supported self-hosted production path, or a third party |

**Spam protection, with no tracking.**
1. A hidden honeypot field that people and assistive technology never reach.
2. A signed time token: a form sent in under 3 seconds is refused (3 seconds is a proposal).
3. A rate limit per network address, kept in memory only. The address is never written to the database.
4. A proof-of-work check, ALTCHA (MIT, self-hosted; its README says cookie-free, no tracking, no fingerprinting, https://github.com/altcha-org/altcha). The visitor solves nothing. Two cautions: those are the vendor's claims, and its `humanInteractionSignature` collector is on by default, so we turn it off and verify the network traffic ourselves.
5. The double opt-in as the last filter.

Not used: reCAPTCHA, hCaptcha, Turnstile or any check that loads a third-party script.

**Accessibility, WCAG 2.2 AA.**
1. Every field has a visible label, not a placeholder (3.3.2). Fields carry `autocomplete` values `name`, `email` and `organization` (1.3.5). Required fields are marked in words, not by colour alone (1.4.1).
2. An error summary at the top receives focus. Each error sits beside its field and says what to change (3.3.1, 3.3.3).
3. Targets are at least 24 px (2.5.8), and a field in focus is never hidden under a sticky header (2.4.11).
4. Nothing asks the visitor to retype what they already gave (3.3.7). The proof of work needs no puzzle, so there is no cognitive test (3.3.8).
5. The confirmation message is in a live region (4.1.3). The form has no time limit.
6. It works at 320 px, in forced colours and by keyboard alone.

2.5.8, 3.3.7, 3.3.8 and 2.4.11 are confirmed at https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/. The other criteria are long-standing WCAG success criteria, not re-fetched.

**Done when:** a submission from a clean browser creates one unconfirmed `lead` row; the confirmation email arrives; the click sets `confirmed_at`; a left-unticked marketing box creates no marketing consent record; the browser's network log on `/contact` shows requests only to `platform.arcasiles.com`; unconfirmed rows vanish after 48 hours; the admin deletion removes a lead and its consent records together; and `web-quality measure https://platform.arcasiles.com/contact` reports no findings at 320, 390, 820 and 1440 px.

## 21. Roadmap

**Outcome:** 166 working days of build plus 15 of shadow, 20 of them after the cutover, with DV31-DV36 decided and DV22 revised. DV31-DV33 added 7 days (V2 +5, V3 +2). The speed budget (7.3), the factory's metrics and its merge rule (4.4, DV34), the kept takes (15.14) and phone access over the tailnet (5.6) add 11: V0 +1, V2 +4, V3 +2, V4 +1, V5 +1, and V6 +2 after the cutover. DV35 B adds nothing: requirements keep entering through your conversation. Native Windows as a first-class platform (5.4, DV22 revised) adds 7: V1 +2, V2 +2, V8 +3. With two people the cutover decision lands on 2027-04-16; with one, in early July 2027. The roadmap plans on the agentic estimate (21.7): between 2027-02-05 and 2027-02-23.

### 21.1 Milestones

Working days, counted from Monday 2026-12-14, with the Christmas week off.

| Milestone | What | Days | Owner |
|---|---|---|---|
| V0 | Web Quality in its own public repository, published; accessibility switched on by detection in arcasiles.com and one non-Arcasiles web repository; the two baseline findings fixed (gitleaks fixture list; SC2337 at `.github/workflows/check.yml:228`); brand tone lint repaired; speed first steps (7.3): the npm package carries the release binary and every hook carrier calls it directly (37 ms to 12 ms per call), the two false refusals of 7.3 fixed, a governed repository nested in another resolves its own root, and the Windows serial suite split across four runners on pull requests | 6 | second person |
| V0.5 | herdr-core live spike | 2 (spent, passed) | — |
| V1 | final names and binaries; `platform-contracts` v1 with TS and Rust types; Rules v1 (`rules list`, `rules explain`, the policy layers of 10.11); `ai-eng detect` v1; setup and doctor, with the native Windows installer from PowerShell (`winget`, MSI, per-user); `toolchain.lock` and the full verified installer | 12 | critical path |
| V2 | V2-12 to V2-16 wait until after the switch (DV44) and add no day. Guardrails (warnings as errors, architecture rules, settings protected, Stop-hook stage) for every stack incl. the Rust row, with the Windows native hook launcher and no shell in the hot path, and .NET Framework/MSBuild detected as a stack; full support (9.2) for wave 1: TypeScript/JavaScript, React, Svelte, .NET, Rust, YAML, Bash; coverage packs for back end/APIs and BFF (OpenAPI lint), data, documentation; infrastructure as code (Terraform/OpenTofu, Bicep, CloudFormation/SAM, Dockerfile, Kubernetes, Helm, Kustomize) and the `iac.*`, `cloud.*`, `project.has-bff` facts (9.7); the suppression guard for every stack and the commit and CI scans for suppressions and machine paths (10.10); AI Engineering's v6 shape (7.9): the planning workflow, the lane manager and the review loop removed, `ai-review-lens` written, `ai-verify` rewritten, four skills moved to Web Quality, templates cut to 18, `git` folded into `check run --stage`; the speed budget (7.3): the background set started at each commit, results cached by tree hash, Stop limited to affected checks, the session-start notices moved to the background, durations in every `check-result`, the CPU gate on the hook and the `speed.budget` check in CI; takes 1, 2, 3, 4, 6 and the `ai-note` half of 9 (15.14) | 32 | second person |
| V3 | orchestrator core in Rust: tasks, lanes, watcher, brief, voice (address by name, `message-lint`), per-project grouping, capacity and request merging, host adapters for Claude Code and Pi (DV43); `aorc secrets set`; a start that never replaces a live shared service; intake drafts the vision page with the pinned skill `kunchenguid/vision` (DV45); ado-axi forge contract test; the secrets port with the OS-keyring adapter and injection at launch (section 5.8); end-to-end command test; `aorc config` and `aorc project` (2.6); the full-permission launch lines and the per-role deny rules (6.4); the orchestrator's six `aorc-*` skills, with the task brief (7.8); the factory's metrics from the event log: lead time, first-pass yield, your minutes per merged pull request (4.4); the `reason_class` of a failed task (15.14, take 9) | 19 | critical path |
| V4 | the reviewer cites the project's vision sentence and that finding never blocks alone (DV45). The eight-stage pipeline: stages 5-6 in the orchestrator as a herdr-core child terminal (DV31), `ai-eng pr prepare` and the generated pull request; merge on green with no person when the computed risk is low and no web surface needs review, with automatic revert on a red `main` (DV34) | 13 | critical path |
| V5 | Arcasiles Artifacts: Rust server, Svelte 5 client, versions, compare, pick, annotate, agent side panel, events; reachable from your phone over the tailnet when Tailscale is configured, with the tailnet link first, and the setup and `doctor` checks (5.6) | 13 | critical path |
| V6 | overlays C, D, E; hybrid-TLS classical fallback; design-system adoption B and C; browser pool with chrome-headless-shell, benchmarked. After the cutover: full support for wave 2 (Go, Python, Java, Kotlin/Android, Swift/iOS), per-cloud-service checks, local smoke runs, CDK and Pulumi (9.7); the composition lint and the add-a-page prototype mode (15.14, takes 5 and 11) | 11 + 10 after cutover | second person |
| VD | `platform.arcasiles.com/docs`, generated | 4, after cutover | second person |
| VP | platform dossier (our own duties) | 5 | second person |
| V7 | model roles with their skills and tools (17.4), `model-router`, quota, cost; the pinned MIT tool `kunchenguid/backpass` 0.1.47 (commit `2052eac4`) and its dependency `acpx`, which proposes edits to a project's instructions from its own sessions (DV46). The adoption depends on a trial that is being done now; if the trial refuses the tool, only this decision changes; the one-day Enola spike against CodeGraph (15.13) | 7 | second person |
| V8 | hosts and Windows (the native run first: `hc`, treehouse and the orchestrator, the Credential Manager, long paths and CRLF parity, service registration; WSL2 where it fits), other agents stay not tested (DV43); remote server: the `age-tpm` secrets adapter with its recovery key and `aorc secrets set` (section 5.8), phone channel, login-expiry check, Linux end to end. After the cutover: the Rust Azure DevOps adapter in `forge`, with ado-axi as the test oracle (15.12) | 14 + 6 after cutover | second person |
| VC | commercial readiness: licences and headers, name check, the three packages written, support terms, trust page, platform.arcasiles.com storytelling site, first case study from V9 numbers | 10 | second person |
| V9 | shadow, then cutover; one-time firstmate import | 2 + 15 shadow | critical path |

V2-12 to V2-16 wait until after the switch and add no day (DV44), so the totals stay. Totals: 6+2+12+32+19+13+13+21+4+5+7+20+10+2 = **166 working days** of build, plus 15 of shadow. 20 of them come after the cutover: wave 2 of the stacks with the per-cloud checks (8), two Web Quality additions (2), the Rust Azure DevOps adapter (6) and the generated docs (4). None of them is needed to replace firstmate: ado-axi stays as the Azure DevOps stopgap, the docs serve buyers rather than the fleet, and wave-2 stacks keep today's checks until they reach full support. A project in a wave-2 stack that needs full support before V6 (for example a Swift app) is the reason to pull its pack forward.

- **Two people.** Critical path V0.5 → V1 → V3 → V4 → V5 → V9 = 2+12+19+13+13+17 = 76 days; V0.5 is spent, so 74 remain.
- **The second person** carries, before the cutover, V0, V2, V6, VP, V7, V8, VC = 6+32+11+5+7+14+10 = 85 days, nine more than the critical path, so the second person sets the date: in human days the cutover decision lands on 2027-04-16. The roadmap plans on the agentic estimate in 21.7 (between 2027-02-05 and 2027-02-23). After the cutover the second person carries the 20 deferred days.
- **One person.** 144 days remain before the cutover (164 in all), so early July 2027 (2027-07-08).
- The 30-day firstmate read-only tail (DV10) comes after either date.
- **First slice that ships value in days:** V0, 6 days.

### 21.2 What changes against v5's M0-M10

v5's roadmap started on paper on 2026-12-01, but nothing of it has landed: from 2026-11-29 (`e76ecff2`, web-quality #864) to 2026-12-13 the ai-engineering default branch gained one commit, a dependency fix (`63febbda`, #867). v6 therefore re-sequences without sunk cost. Three changes:

1. The **compliance floor comes first** (V0, V2), because it ships value to every repository in days and needs no orchestrator.
2. The **orchestrator runs on herdr-core** instead of a supervisor process per lane.
3. **Arcasiles Artifacts replaces Lavish** instead of being an optional page.

v5's parity suite P1-P16, its gate catalogue and its shadow-then-cutover rule are kept. The suite grows to P24 with seven tests for the failure cases of stages 5-6 (7.2) and the step-parity test (7.2).

### 21.3 Dependencies

```
V0 ──► V2 ──► V6
 │      └──► VP
V0.5 ─┐
V1 ───┴► V3 ──► V4 ──► V5
 │        ├──► V7
 │        └──► V8
 └──► VD
all ───────────────────► V9
VC: its case study waits for V9's shadow numbers; everything else in VC runs in parallel
```

V4 also needs V2 (the release floor feeds the evidence the pipeline attests). V0's external prerequisite, owner you, by day 1: the public repository for `web-quality` and its first npm publish, then its trusted publisher within two days and `mfa=publish`. `@arcasiles` already exists, and the brand token input is met (`@arcasilesgroup/brand-tokens` 5.3.0, 2026-11-30, brand tag `v5.3.0`).

### 21.4 Risks

| Risk | Likelihood | Effect | Mitigation |
|---|---|---|---|
| The second person has no slack: 85 days against the 74 that remain on the critical path, so the second person sets the cutover date | high | any slip in V2, V6 or V8 delays V9, or V3 and V4 wait for packs they need | V0 and V2 first; V6 and V8 are the movable work; say so at each milestone review |
| The orchestrator is private, so the first client gets access through the engagement | certain | no self-service install before onboarding | a private tap or registry token issued at onboarding; the install steps in section 2 name it |
| herdr-core's API changes (protocol generation 1, six weeks old) | medium | the orchestrator's watcher breaks | pinned minimum, schema contract test in CI, one adapter file |
| Our model review finds less than no-mistakes (model review is 88% of its attributed fixes) | medium | escaped defects | V4 acceptance needs recall at least the baseline before cutover; no-mistakes stays until then |
| Single-maintainer dependencies (gh-axi, ado-axi, chrome-devtools-axi, treehouse, quota-axi, herdr-core) | high | a stalled fix | pin, SBOM, adapter boundaries, contract tests, a fork trigger for ado-axi; Lavish is replaced by V5 |
| Compliance creep turns the floor into a wall | medium | your main fear | hard blocks only on the fixed list (section 7); every new control must name the fix it performs before it ships |
| Legal readings change (Omnibus, OJEU citation of EN 301 549 v4.1.1, CRA standards) | high | mapping drift | `compliance-map.json` is data, versioned and reviewed; gates do not change when an article number does |
| IR 8547 scope misread | low | wrong post-quantum message | confirm against the NIST PDF before public claims |
| Herdr app telemetry on by default | certain | enterprise objection | `aorc doctor` checks and reports it on the regulated profile |
| Windows unproven | medium | enterprise desktops | native Windows first, because a company may switch WSL off by policy and the regulated profile needs the Credential Manager; herdr-core 0.1.23 and treehouse 3.1.8 ship Windows builds (5.4); V8 proves native and WSL2 |
| Lane isolation costs more than V3's 17 days | medium | V3 slips | the single-user profile ships first; the regulated profile waits for isolation |
| A prompt-injection path is missed | medium | a credential-holding agent acts on hostile text | the tool-mediation corpus in CI; two-step approval on every outbound or destructive action |
| The Artifacts name fails the V1 name check | low | a rename in V1, before the code exists | the check runs first in V1; the slug rule makes a rename one find-and-replace |
| Pooled browser contexts are not as fast as hoped | low | slower measurement | no millisecond figure is published; V6 benchmarks it and keeps the fallback of one browser per page |
| Background runs compete for the machine: four lanes, each starting a full suite at every commit (297 s of CPU-heavy work here) | high | the agents' own tool calls slow down, which is the slowness the budget forbids | one background run per lane, the newest commit cancels the older run, runs start at low priority, and lane capacity (4.4) counts a running background set as load; the per-call ceiling is measured while the background sets run |
| A ceiling holds on the reference machine and fails on a slower laptop | medium | a person's commits or pushes feel slow | the ceilings are gated on CI runners and on the reference machine; `ai-eng doctor` prints the local p95 per class, so a slow machine is visible |
| A low-risk change merges with no person and is bad (DV34) | low | a defect on `main` with no person having looked | only when the computed risk (7.4) is low and no web surface needs review; the merge-on-green safeguards apply: a red `main` reverts the merge automatically, the merge appears in your digest, never on the regulated profile |

### 21.5 The first slice: V0 in 6 days

It ships in days because the code exists: web-quality is built and tested (#864), the CI template already generates the `a11y` job when a config is present, a current version of `@arcasilesgroup/brand-tokens` exists (last published 2026-07-16), and the control IDs only name what the gates already do. The speed day is small for the same reason: `scripts/build.ts` already compiles the release binary with `--bytecode`, so the change is to ship it in the npm package and point the hook carriers at it. What can move V0 is external: the public repository and the first npm publish of `web-quality`, before a trusted publisher can be attached. The token package is already published.

### 21.6 Acceptance per milestone

Every acceptance is a command whose output decides it.

| Milestone | Done when |
|---|---|
| V0 | `npm audit signatures` passes for `@arcasiles/web-quality` and its provenance predicate names this repository, `.github/workflows/release.yml` and the tarball's digest; a planted raw hex and an unlabeled button fail commit, push and CI in arcasiles.com and in one non-Arcasiles web repository, with no config file; the gitleaks fixture list and `.github/workflows/check.yml:228` (SC2337) produce no findings; `brand_check` on the brand brief's rejected example returns `FAIL`; the in-process chain CPU gate is under 10 ms p95 over 200 calls, the chain-over-bare-start gate is under 12 ms p95, the installed hook path is under its amended 35 ms CPU p95 ceiling (measured 26.8–31.1 ms p95, bare start 15.9 ms p95), and the bench gate fails on a planted 20 ms delay; a read-only `json.load` of `~/.claude/settings.json` passes `self-protect`, and a `grep` for the hook-skipping flag's name passes `no-verify`; a commit in a governed repository cloned inside another succeeds; a pull request's `platforms` verdict arrives in under 10 minutes |
| V0.5 | spent and passed: a written result per question, each backed by a command transcript, with four conditions that V3's contract test keeps checking |
| V1 | on a clean machine (a fresh container or VM), `aorc setup --dry-run` prints the plan, then `aorc setup` asks exactly three questions; every tool in `toolchain.lock` passes its SHA-256 check; a tampered download is refused; `aorc doctor` ends all green and lists each product by its full name; `ai-eng rules explain web.contrast-minimum` prints the source, level and checking command; the TypeScript and Rust types of `platform-contracts` v1 compile from the same schemas; the installation on the 8 fleet repositories asks nothing |
| V2 | a planted warning and a planted layer violation cannot end the turn, in TypeScript and in Rust; each wave-1 stack (TypeScript/JavaScript, React, Svelte, .NET, Rust, YAML, Bash) and each infrastructure kind (Terraform/OpenTofu, Bicep, CloudFormation/SAM, Dockerfile, Kubernetes, Helm, Kustomize) fails on a planted defect; a planted suppression marker of every stack and a planted home-directory path fail the commit; each coverage pack fails on one planted defect (an unsafe migration for data, an OpenAPI lint error for back end, a failing `terraform validate` for infrastructure, a broken link for documentation); at the V2 tag `git ls-files` matches the v6 counts of 7.7 (12 skills, no agents, 18 templates) and `ai-eng --help --json` lists exactly the commands of 7.8; the speed done-when of 7.3 holds on ai-engineering and one small consumer; the conformance suite of 26 refuses a planted untested requirement, a planted decision breach and a planted drift, and passes on the seeded set |
| V3 | the ten-command test passes on GitHub and Azure DevOps; replaying the event log rebuilds every snapshot; every message in a recorded session starts with the configured name and passes `message-lint`, and the bad samples from section 3 fail it; with a per-project cap of 3, a fourth task in one project is queued, not refused; a request on the same feature as an open task is added to that task and the message says so; `aorc --host pi` and `aorc config set host` change the host without losing tasks, and a second identical `aorc config set` prints `unchanged`; with full permissions on, the planted calls of 6.4 are each denied with `guardrail.denied`; `aorc status --json` reports lead time, first-pass yield and your minutes per merged pull request, computed from the event log alone. Export a fake ANTHROPIC_API_KEY, a fake XAI_API_KEY and one key the task names, start an agent, and its environment shows the named key and neither fake one (DV42). The four good samples in section 3 pass message-lint; the bad sample fails because it has no full link and no decision; a decision fails when one option has no price or when two are recommended; "The commit hook fails on Windows" passes. A test reads the state names in 7.2 and in the format and fails on a difference. Done with a commit that exists only in the agent's copy is refused. Stop the orchestrator in the middle of cleanup and the next start finishes it once. A task that needs a key that is not stored gets one message with the name and the steps; after `aorc secrets set` the agent continues, and the value appears in no event, no log and no shell history. Setup on a machine with five agents installed offers Claude Code and Pi and names the other three as not supported yet (DV43). Closing an investigation without its decisions is refused; an unknown decision is refused; "none" passes. Data marked with a newer version leaves every file unchanged and prints one sentence that names the fix. A lock whose process number now belongs to another program is treated as free. With a task running, start `aorc` from a different version; the task keeps running and the update waits until nothing is live. Intake drafts the vision page with the pinned skill (DV45) |
| V4 | recall on the frozen corpus (the 10 replayed fleet pull requests plus at least 200 planted defects, models and prompts pinned) at least the no-mistakes baseline, reported with a 95% Wilson interval whose lower bound of the difference is not below −5 points; a stage 5-6 run longer than the agent's tool timeout still ends with a `pipeline.finished` event; P17 to P23, the failure cases of stages 5-6 (7.2), pass; reviewers answer the 10-question form from the generated pull request body; no file under AI Engineering's `src/` imports a forge client or a model SDK; a pull request whose computed risk is low and that changes no web surface merges on green with no person, while a planted high-risk change and a planted UI change each wait for you, and a planted red `main` after such a merge reverts it (DV34); `conformance.decisions` reports zero violations over the decisions that ship, with the eight review rows named. When tests fail, only the failed files run again three times. A planted test that fails one time in four is reported as unstable and uses no agent turn. A planted test that always fails goes back to the agent. The reviewer cites the project's vision sentence, and that finding never blocks alone (DV45). From this milestone the file-scope check lives only in `pr prepare` |
| V5 | an agent publishes three versions; you compare v2 and v3, annotate one element, send one message in the side panel and pick v3; the event log holds one `artifact.feedback`, one `artifact.replied` and one `artifact.version_picked` with the version hash; the session opens in under 100 ms; the client bundle is under 100 KB compressed; the page passes Web Quality; the WebAuthn-signed answer is recorded; with Tailscale configured, the done-when of 5.6 passes. A decision page never hides content without showing that there is more. The button that accepts comes after the evidence. An error is explained in plain words, never shown raw |
| V6 | three fixture repositories (an LLM app, a regulated service, a TLS service) each produce their artefacts with zero manual steps, and `compliance-profiles export --law ai-act` and `--law dora`, run on each repository's evidence pack, list them; the gate fails when `ai-system.yaml` carries a risk class without a signed decision; arcasiles.com and a Primer-based site report the three design-system shares with no configuration; the browser-pool benchmark is written down: time per measurement with a fresh context against one browser per page |
| VD | every command and every rule has its generated page; the site builds with no hand-written reference page; it passes Web Quality |
| VP | `compliance-profiles export --law cra --self` lists every Annex I and VII item with an artefact; a test report to the vulnerability-disclosure address gets an acknowledgement within 24 h |
| V7 | cost per lane at most 0.75 of firstmate's; at least 90% cache reads per role; cost lines within ±5% of transcript sums. On a project with recorded sessions, a mistake planted in two sessions gives one proposal with both quotes; the same mistake in one session gives none, except a grave failure (lost data, an exposed secret), which is proposed after one session; a lesson that two projects repeat is proposed in all of them, with the instruction only; a rejected proposal does not return; no file of the project changes before the person accepts (DV46) |
| V8 | every host row is measured or marked unproven; the orchestrator runs natively on Windows (and under WSL2 where it fits); on a Linux server you reach it with `ssh server` then `aorc`, a task runs to a pull request, a decision arrives on the phone channel you chose in setup, the server reboots and the fleet starts with its secrets unsealed by the TPM, with no person present, and an expired agent login is reported by `doctor` through `quota-reader`; one remote lane run is measured before DV9's remote lanes are enabled. The server is prepared with an audited, pinned copy of `kunchenguid/headless`, or with our own steps in the same order if the audit rejects it. Each step can run twice, the agent never sees the administrator password, and the last step reads every setting back, restarts the machine and checks that it returns. Automatic sign-in is not used where 5.8 applies |
| VC | `ai-engineering` check lists no repository without a licence file and header; the name check result is recorded for every product; the packages page names three packages with scope and no price; `/trust` lists the SBOM of the public parts; `web-quality measure https://platform.arcasiles.com` is clean; the case study cites V9 numbers |
| V9 | all P1-P24 green; cost per accepted lane at most 0.75 (Claude) and 0.80 (nan) of firstmate's; recall at least no-mistakes on the frozen corpus; escaped defects not higher; zero lost work; the one-time import of firstmate's backlog completes; over the shadow, the factory's lead time from requirement to verified pull request is no longer than firstmate's (spawn to pull request, median 1.1 h, 21.7), your minutes per merged pull request are reported, the conformance suite of 26 has stayed green for the whole shadow, and one weekly audit has been triaged, and the CI speed gate stays green |

### 21.7 The agentic estimate: how long this fleet takes

Section 21.1 counts the working days of one or two human engineers. This fleet is not a person, so the time is different. This section measures how fast the fleet really delivers, says per milestone what it compresses and what it cannot, and gives the calendar the roadmap now plans on.

**Calibration, from this home's own records** (window 2026-11-22 to 2026-12-12; 172 merged pull requests, 83 scouts, 211 no-mistakes runs):

| Measure | Median | p25 to p75 | Source |
|---|---|---|---|
| Spawn to pull request opened (n=155) | 1.1 h | 0.56 to 3.5 h | birth time of `data/<task>/dispatch-resolution.json` (spawn), PR `createdAt` from the GitHub API |
| Spawn to merge (n=153) | 1.8 h | 0.8 to 5.7 h | same, PR `mergedAt` |
| Pull request ready to merged (n=110) | 2 min | 1 to 5 min | no-mistakes `ci_ready_at` to `mergedAt`: green work is merged at once |
| Review rounds per no-mistakes run (n=186) | 3 | 2 to 5 (max 33) | `~/.no-mistakes/state.sqlite`, read-only copy |
| Captain answer to a needs-decision (n=7) | 0.8 h | 0.02 to 7.5 h (overnight) | the 7 status logs still on disk |
| Lanes running at once | 2.9 mean, 4 typical peak | capacity 4 | `config/lane-capacity`; overlap of task intervals |
| Merged pull requests per active day (14 days) | 6 | mean 12, max 34 | GitHub API |
| Pull request size (n=153) | 620 changed lines | 233 to 1,745 | GitHub API |

Two facts shape the estimate. First, time barely grows with size (r = 0.34): a ten-times-larger pull request takes about three times longer, so work converts by task count, not by lines. Second, six of the 21 days had no merges, and they coincide with usage limits and scout-heavy days, so the calendar is lumpy. The full calculation and the 172-row task list are kept with the report's working files.

**What an agent fleet compresses, and what it cannot.**
- It compresses implementation: writing code, tests and docs, the pipeline's review and fix rounds, and opening the pull request. A task a person spends a day on is one pull request of a few hundred lines here, merged in about two hours.
- It cannot compress your decisions and reviews (one person reviews, so reviews queue), live verification on real hardware and real services (a Linux server with a TPM2 reboot, a Windows machine, the phone channel, GitHub and Azure DevOps), the 15-day shadow (calendar time by design), and external waits (the trademark search, legal review of the licences, terms and the GDPR form, a vendor's reply).

**Per milestone**, assuming one human day of 21.1 is one pull-request-sized task:

| Milestone | Human days (21.1) | Agentic working days | What cannot be compressed |
|---|---|---|---|
| V0 | 6 | 1-2 | publishing Web Quality with provenance; your look at the first findings |
| V1 | 12 | 3-4 | your review of names and contracts; a rename if the name check forces one; a real locked-down Windows machine for the installer |
| V2 | 32 | 6-9 | the planted-defect fixtures, run live on every wave-1 stack, with the Windows hook launcher and its process-tree assertion; 20 consecutive green runs of the CI speed gate (7.3); the AI Engineering removals of 7.9 are mostly deletions, a few pull requests |
| V3 | 19 | 4-8 | the herdr-core contract test and the ten-command test on real GitHub and Azure DevOps; the Claude Code and Pi launch lines under full permissions (6.4); your review |
| V4 | 13 | 2-4 | the recall benchmark against no-mistakes on the frozen corpus; review rounds (median 3, up to 33) |
| V5 | 13 | 2-4 | you using the review page, on the Mac and on your phone over the tailnet, and the answer signed with your security key |
| V6 | 11 | 2-4 | the browser-pool benchmark |
| VP | 5 | 1-2 | the 24-hour acknowledgement test of the disclosure address |
| V7 | 7 | 1-2 | the cost figures need real traffic, so they are measured during the shadow |
| V8 | 14 | 5-9 | a real Linux server with a TPM2 reboot, a Windows machine (native first, plus WSL2), the phone channel, an expired login |
| VC | 10 | 2-3, plus external waits | the trademark search and legal review: weeks, unknown; they do not gate the cutover |
| V9 | 2 + 15 shadow | 1 + 15 shadow | the shadow is calendar time |
| After the cutover | 20 | 5-7 | none beyond the usual reviews |

**The calendar.** Two streams run at once, as with two people: V1, V3, V4 and V5 in a row (11 to 20 agentic days), and V0, V2, V6, VP, V7 and V8 beside them (16 to 28). VC runs beside both and does not gate the cutover. The bottleneck is you, as the one reviewer: the build phase is the longer stream plus up to three days of review queue, 19 to 31 working days. Add one day for the firstmate import and the 15-day shadow: **35 to 47 working days from Monday 2026-12-14, so the cutover decision lands between 2027-02-05 and 2027-02-23**. The human plan in 21.1 puts it on 2027-04-16.

**Speed shortens this calendar too.** The fleet's own loop pays the gates on every task. Today an agent pays about 37 ms per tool call and 135 ms per commit, and a pull request waits 8-13 minutes for its verdict. V0 cuts the per-call cost to 12 ms and the verdict to under 10 minutes; at roughly 1,000 tool calls per task (an estimate), that is about 25 s less hook time per task, and up to 3 minutes less wait per pull request round. These are not counted in the range above, which stays cautious.

Assumptions behind the range:
1. About three lanes at once (the measured mean is 2.9; capacity is 4).
2. You answer within about an hour on working days (measured median 0.8 h); an overnight wait costs a day.
3. One human day of 21.1 equals one pull-request-sized task. The fleet's median pull request is 620 changed lines, more than a person writes in a day, so this assumption is cautious.
4. The high end allows for usage-limit days like the six without merges in the window.
5. The shadow stays at 15 working days (DV10).

**Which estimate the roadmap uses.** The roadmap now plans on the agentic estimate: the cutover decision between 2027-02-05 and 2027-02-23. The human-day figures in 21.1 stay as the size of the work, as the fallback if the fleet is unavailable, and as what a client's own team would need. Each milestone records its real agentic days, so V3's actual figure updates this range.

## 22. Decisions

**No decision is open on DV1 to DV46, DS1 and DS2.** On 2026-12-19 you decided DV41 to DV44 with "sí a las cuatro", DV45 on the vision page, and DV46 on reading a project's own sessions. The audit opened three, DV37 to DV39, and on 2026-12-14 you decided all three with option A, as recommended. On 2026-12-12 you decided DV1 to DV30: "DV1 sí con aorc, resto A", that is DV1 yes with `aorc`, and option A for DV3 to DV30. DV2 was absorbed into DV1. On 2026-12-13 you decided DS2 (full permissions), and, after the measured audit of section 7.7, option A for DV31, DV32 and DV33. Later that day, after the speed and factory pass, you decided DV34 with your own option and DV35 B. DV32 replaces DV27 and DV28.

**Your words, 2026-12-13** (verbatim, from your steering message):
1. Permissions: "prefiero siempre todos los permisos para que siempre puedan hacer cosas, ya tenemos hooks, git hooks, scripts, clis, etc... que les hacemos guiar bajo nuestro guardarailes duros para complir todo lo que enunciamos en la v6."
2. `ai-orchestrator`, `ai-brainstorm`, `PRD.html` and `brainstorm.html`: "parece que ultimamente, ni lo usamos, ni lo vamos a usar porque no son eficientes, tardan mucho y están muy encasquetados a presentar siempre lo mismo de la misma manera. Entonces lo que pasa es que no se adpata a lo que cada vez necesitamos. Revisa como hemos trabajo con firstmate, que creo que nunca se han utilzado. Entonces si no se han utilizado, es que son prescindibles o hay que revisar para que sean más parcticos para la v6."
3. DV31, DV32 and DV33, after reading the audit and the recommendations: "sí, A en las tres".
4. DV34: "DV34 -> del risk assessment cuando es low y no tiene nada de web a revisar."
5. DV35: "DV35 -> B solo conversación".
6. DV36: "DV36. ¿Cómo pone una empresa su forma de trabajar encima de la nuestra? -> A".
7. DV40: "Espera igual tiene más sentido la 2? Si podemos moverlo?" and "Mover lo que ya tenemos publicado".

Option A for DV31-DV33 added 7 human days to the roadmap (V2 +5, V3 +2; section 21.1). The speed budget, the factory's metrics, DV34's merge rule, the kept takes and phone access over the tailnet (5.6) add 11 more (V0 +1, V2 +4, V3 +2, V4 +1, V5 +1, V6 +2 after the cutover); DV35 B adds none; making native Windows first-class adds 7 (V1 +2, V2 +2, V8 +3). The agentic cutover window is 2027-02-05 to 2027-02-23 (21.7). Settled by you or by evidence, and so not on the list: Arcasiles Artifacts (the name, ours, built from scratch, inspired by Lavish, versioned); treehouse always; AXI tools where one exists; gh-axi and ado-axi; zero configuration; Web Quality public; the Arcasiles Engineering Rules; one definitive document; `platform.arcasiles.com` with `/docs` (you delegated it); Chrome kept, with pooled contexts (evidence); no validation daemon (design); setup installs everything (you asked); secrets behind one port, decided below.

**Decided** (DS1 and DS2 first, then DV1 and DV3 to DV46):

| # | Decision | Decided by | Where |
|---|---|---|---|
| DS1 | Secrets: one secrets port in the orchestrator with two adapters. The OS keyring (keyring-rs: macOS Keychain, Windows Credential Manager, Linux Secret Service) on machines with a desktop session. An `age`-encrypted file whose key is sealed with `systemd-creds` against the TPM2, plus an offline recovery key, on headless servers | you, 2026-12-12 ("me parece bien", on firstmate's proposal) | section 5.8; V3 and V8 |
| DS2 | Permissions: every agent, the orchestrator's conversation and every lane, runs with the full permissions of its coding agent; deterministic guardrails (hooks, git hooks, checks, CLIs) enforce each rule instead of a prompt, and every gap is named | you, 2026-12-13 ("prefiero siempre todos los permisos…", quoted in full above) | section 6.4; V3 and V8 |
| DV1 | Confirm the final names, with Arcasiles Artifacts, and the short daily command? Yes: the names as in section 1, with `aorc` as the daily command (the long form `agent-orchestrator` stays as an alias; tap formula `aorc`) | you, 2026-12-12 | section 1 · gates V1 |
| DV3 | Which terminal runtime? A: herdr-core, with the Herdr desktop and phone apps as clients, under the spike's four conditions | you, 2026-12-12 | gates V3 |
| DV4 | What ships first? A: V0 in days, used internally and in the first pilot; the public presentation with `platform.arcasiles.com` in VC after shadow numbers | you, 2026-12-12 | gates now |
| DV5 | What blocks a merge? A: a fixed hard-block list, plus bounded model lenses (at most 5 findings per lens, confidence at least 0.7, a refuter from another model family, one escalation, then you) | you, 2026-12-12 | gates V4 |
| DV6 | Who merges by default? A: per project, set only by you: a person by default; auto-on-green opt-in; never for a high-risk change or the regulated profile | you, 2026-12-12 | gates V4 |
| DV7 | How are models chosen? A: declared roles (explorer, implementer, reviewer, verifier, orchestrator), each with an ordered model set, picked by rule from quota and project profile | you, 2026-12-12 | gates V7 |
| DV8 | Installed CLI or a repository you clone? A: installed, signed, pinned; state in `~/.arcasiles/` | you, 2026-12-12 | gates V1, V9 |
| DV9 | Where does the orchestrator run? A: one orchestrator per home, each home on one machine at a time, local or a Linux server (the server as the main machine, as the cloud hosting study recommends), clients over SSH; remote lanes only after V8 measures them | you, 2026-12-12 | gates V8 |
| DV10 | What happens to firstmate after cutover? A: the orchestrator runs the fleet; firstmate read-only for 30 days as the fallback | you, 2026-12-12 | gates V9 |
| DV11 | What is public, and under which licence? A: open core under Apache-2.0 (AI Engineering, Web Quality, Rules, contracts); orchestrator, Artifacts and Compliance Profiles proprietary by contract with assisted delivery, with source access or escrow for clients | you, 2026-12-12 | gates VC |
| DV12 | Which languages? A: Rust for the orchestrator and the Artifacts server; TypeScript for AI Engineering, Web Quality and the Artifacts client (Svelte 5); JSON Schema contracts | you, 2026-12-12 | gates V3, V5 |
| DV13 | How does the orchestrator address you? A: your name, set at setup ("<Name>, …"), at the start of every message | you, 2026-12-12 | gates V3 |
| DV14 | One agent per project or per task? A: one agent and isolated copy per task, grouped per project (one workspace per project, per-project cap 3, request merging) | you, 2026-12-12 | gates V3 |
| DV15 | Several orchestrators: how are they organised? A: independent homes: each its own lock, queue, projects, secrets and coding agent; a second window in the same home joins the running conversation; one zero-token view across homes; a request moves to another home only when you confirm | you, 2026-12-12 | section 4.5 · gates V3, V8 |
| DV16 | How does a project pick its customer profile? A: declared: `customer = "<id>"` in the project config, or the home's default | you, 2026-12-12 | section 1.6 · gates V1 |
| DV17 | How do visitors book a meeting? A: they pick three time windows in the form; we reply with a slot and a calendar file | you, 2026-12-12 | section 20.6 · gates VC |
| DV18 | What do we build for interfaces beyond Artifacts? A: the core contract and a read-only local API now, a fixed first UI, a declarative catalogue later for non-regulated surfaces | you, 2026-12-12 | section 17.7 · gates V3, later |
| DV19 | When do all stacks reach full support? A: wave 1 in V2 (TypeScript/JavaScript, React, Svelte, .NET, Rust, YAML, Bash, infrastructure as code); wave 2 (Go, Python, Java, Kotlin/Android, Swift/iOS) in V6, after the cutover | you, 2026-12-12 | section 9.2 · gates V2, V6 |
| DV20 | Which defaults for infrastructure as code and API lint? A: `terraform` by default, `tofu` when the repository pins it; Spectral for OpenAPI | you, 2026-12-12 | section 9.7 · gates V2 |
| DV21 | Runtime CSS-in-JS (styled-components, Emotion) has no source-level token check. What then? A: no runtime CSS-in-JS in new projects; existing ones keep the rendered-page check | you, 2026-12-12 | section 13.3 · gates V0 |
| DV22 | Which Windows mode for the orchestrator? A: WSL2 first, native second (needed for the regulated profile), no Rust rebuild. **Revised 2026-12-13 by your word**: native Windows is a first-class platform, because the WSL block and the regulated profile's secrets "lo vamos a tener en muchas empresas que tendremos que soportar Windows si o sí". WSL2 stays an option where it fits; no Rust rebuild | you, 2026-12-12, revised 2026-12-13 | section 5.4 · gates V1, V2, V8 |
| DV23 | Azure DevOps: keep ado-axi or build our own? A: build a Rust Azure DevOps adapter in `forge` after the cutover, with ado-axi as the test oracle and stopgap | you, 2026-12-12 | section 15.12 · gates after cutover |
| DV24 | quota-axi: wrap, build or adopt? A: wrap it, with a gateway adapter for the regulated profile | you, 2026-12-12 | section 15.12 · gates V7 |
| DV25 | treehouse: adopt or build the worktree pool? A: adopt it behind `worktree-pool`; build the Rust pool only on a named trigger | you, 2026-12-12 | section 15.12 · gates V3 |
| DV26 | Adopt Enola as an optional pinned CLI for the reviewer and verifier roles? A: a one-day spike in V7 against CodeGraph on 10 questions; adopt only if it wins | you, 2026-12-12 | section 15.13 · gates V7 |
| DV27 | ~~The skill `ai-orchestrator` shares its name with the product. A: rename it in V1 and keep it as the standalone loop~~ **Replaced by DV32** on 2026-12-13, at your request | you, 2026-12-12 | section 7.7 |
| DV28 | ~~The brainstorm, PRD and orchestrator lane. A: keep both files; the PRD is approved as an artifact~~ **Replaced by DV32** on 2026-12-13, at your request | you, 2026-12-12 | section 7.7 |
| DV29 | A high or critical vulnerability in a development tool: what blocks? A: block only pull requests that add or upgrade that tool; otherwise a fix pull request with a 7-day target | you, 2026-12-12 | section 11.7 · gates V0 |
| DV30 | The board review added 23 build days. Where do they go? A: 18 after the cutover (wave-2 stacks with per-cloud checks, the Rust Azure DevOps adapter, the generated docs) and 5 inside the milestones they belong to; two further post-cutover days come from the speed batch, which is why 21.1 counts 20 after the cutover. With DV31-DV36 decided, DV22 revised and every addition counted, the cutover decision in human days is 2027-04-16 with two people and 2027-07-08 with one, and the agentic estimate (21.7) plans it between 2027-02-05 and 2027-02-23 | you, 2026-12-12 | section 21.1 · gates V9 |
| DV31 | Who runs stage 5 (model review) and stage 6 (open the pull request)? A: the orchestrator, as a herdr-core child terminal of the lane; AI Engineering keeps `pr prepare` and the `ai-review-lens` rubric, and asks no model | you, 2026-12-13 ("sí, A en las tres") | 7.2, 7.8 · gates V4 |
| DV32 | The planning workflow (`ai-orchestrator`, `ai-brainstorm`, `brainstorm.html`, `PRD.html`, the `checkpoint` guard and planner). A: delete it from AI Engineering; the orchestrator's intake writes one short task brief per task, and a page in Artifacts appears only when a decision needs one. Replaces DV27 and DV28 | you, 2026-12-13 ("sí, A en las tres") | 7.7, 7.8 · gates V2, V3 |
| DV33 | `ai-eng work`, `ai-eng worktree` and the lane code in `src/git/`. A: delete them in V2; treehouse owns worktrees (DV25) and the orchestrator owns lanes; `no-stash` and `lease` stay | you, 2026-12-13 ("sí, A en las tres") | 7.7, 7.9 · gates V2 |
| DV34 | Which work may merge with no person? Your option, which replaces the per-project class charter that A proposed: a pull request merges on green with no person when the risk its body computes (7.4: no high-risk item, blast radius, rollback) is low and the web checks find no UI change to review. The safeguards every merge on green already carries still apply: a red `main` reverts it, it appears in your digest, and never on the regulated profile. It extends DV6; everything else still waits for you | you, 2026-12-13 ("DV34 -> del risk assessment cuando es low y no tiene nada de web a revisar.") | 1, 4.4, 7.4 · gates V4 |
| DV35 | Where does a requirement enter the factory? B: only from your conversation. No label-driven intake from issues or work items is built | you, 2026-12-13 ("DV35 -> B solo conversación") | 1, 4.4 · gates V3 |
| DV36 | How does a company put its own way of working on top of ours? A: one organisation pack in the company's own signed repository, registered once — skills, docs the agent must read, approved NuGet/npm/Maven feeds, project templates, conventions and "use X instead of Y" entries — loaded at task start, with `deps.approved-source` and `imports.allowed` enforcing what a command can; rule tightening, a recorded 30-day relaxation and parameter replacement stay the small case, and the regulated profile refuses a named list | you, 2026-12-13 ("DV36. ¿Cómo pone una empresa su forma de trabajar encima de la nuestra? -> A") | 10.11 · after the switch (DV44) |
| DV37 | Over months of unattended building, how is "the code still conforms to this design" enforced? **A** (decided 2026-12-14): requirement IDs in `spec/requirements.json`, tests that cite them, and one gate (`conformance.traceability`) that refuses a merge on an untested requirement, an orphan test, an uncovered file or an undeclared command, beside `conformance.decisions` and `conformance.drift`. **B**: a written checklist a person reviews at each milestone. **C**: rely on the weekly model audit alone, with no gate. A: B costs a person's week per milestone and misses a deleted test; C is the only layer that can argue, and a gate cannot. DV41 changes this only for a new record: when main has no record, the gate reads the record from the change | you, 2026-12-14 (all A, as recommended) | 26.2, 26.3 · gates V1, V2 |
| DV38 | Who audits what no command can decide, and how often? **A** (decided 2026-12-14): a model from a family that wrote none of the code, weekly, no tools, capped at 250k tokens a week, every finding triaged into a decision or a task within a working day, and a quarterly reading of the design against the code by a person or a model outside the family. **B**: monthly, one family. **C**: only at cutover. A: a weekly cadence costs under 1% of a week's build and catches a regression in days, while C catches it after the cutover, when it is expensive | you, 2026-12-14 (all A, as recommended) | 26.6 · gates V3, V9 |
| DV39 | Do we adopt OpenTelemetry as the telemetry standard? **A** (decided 2026-12-14): spans, metrics and W3C trace context with the semantic conventions, an OTLP endpoint that is local by default and never exports without the project's profile allowing it, and one metric per gate class. **B**: keep the event log as the only telemetry. **C**: export straight to a hosted backend. A: B leaves the design without a standard for the metrics it already promises (S7 of 24.1), and C sends a bank's data out by default, which the `no-egress` profile forbids | you, 2026-12-14 (all A, as recommended) | 26.3, 26.8 · gates V1, V2 |
| DV40 | Which npm scope do the public packages use? B: `@arcasiles` on npmjs.com for public packages (`web-quality`, `engineering-rules`), an existing user scope with nothing to create; private packages stay on GitHub Packages under `@arcasilesgroup`; the public `claudeline`, `copilotline` and `ai-shell` move to `@arcasiles` and the old names are deprecated (dispatched separately); `ai-engineering` stays unscoped | you, 2026-12-14 ("Espera igual tiene más sentido la 2? Si podemos moverlo?" — "Mover lo que ya tenemos publicado") | 1.2, 17.1, 21.5 · gates V0, V1 |
| DV41 | A task record may arrive with its code. This changes DV37 only for a new record: when main has no record, the gate reads the record from the change. A file no record lists is still refused | you, 2026-12-19 ("sí a las cuatro") | 26.3 · gates V1, V4 |
| DV42 | An agent receives its keys as variables, only those its task names. The lane starts from an empty environment, then HOME, PATH, USER, SHELL, TERM, LANG and TMPDIR, then the keys the task names | you, 2026-12-19 ("sí a las cuatro") | 5.8 · gates V3 |
| DV43 | v6 promises two coding agents, Claude Code and Pi. Pi runs most of the work on v6 today. V3 builds those two. The other rows of the agent table stay as information, marked not tested | you, 2026-12-19 ("sí a las cuatro") | section 6 · gates V3 |
| DV44 | The organisation pack (V2-16) and tasks V2-12 to V2-15 wait until after the switch to v6. They keep their text and add no day, so V2 stays 32 days and the build stays 166 | you, 2026-12-19 ("sí a las cuatro") | 10.11, 25.6 · after the switch |
| DV45 | A vision page in every project. "si y que tengamos en v6 que esto también se vaya definiendo e iterando para ir mejorando en todos los proyectos." One page of 40 to 70 lines at the root, in the file the adopted skill picks (`VISION.md` when the repository has one, otherwise the Vision section of `STRATEGY.md`): what the project is for, what it refuses, and when a change fits. It is made once, when a project is added: the orchestrator drafts it from the real history and asks about ten plausible changes where yes and no are both reasonable. The answers and their reasons correct the draft. The person approves it. It improves through use. When a person's decision contradicts the page, or the page could not have predicted it, the orchestrator proposes the sentence that would have settled it. The proposal is one normal pull request that a person always approves, never the automatic low-risk merge. No calendar, no score, no history file: git has the history. The agent that writes reads it before it starts. The reviewer reads the change against it and cites the sentence. That finding informs and never blocks alone. A project without the page works as today. The skill is the MIT skill `kunchenguid/vision`, audited and pinned (first run at commit `acf4d656`), not a skill we write. Its page is in English only, and a reload loses the recorded cards. The ten questions use the Artifacts page. No new command, schema or service | you, 2026-12-19 ("si y que tengamos en v6 que esto también se vaya definiendo e iterando para ir mejorando en todos los proyectos." and "https://github.com/kunchenguid/vision -> usa esto") | 7.8, 14.5, 21.6 · gates V3, V4, V5 |
| DV46 | A project's instructions improve from its own sessions. "https://github.com/kunchenguid/backpass -> y esto sobre todo, queremos tener esta funcionalidad en v6 también." The orchestrator adopts `kunchenguid/backpass` (MIT, 0.1.47, commit `2052eac4`), audited and pinned in `toolchain.lock` with its one dependency `acpx`. We do not write our own. AI Engineering stays without a model. It runs when you ask, and at most once a week for a project that has new sessions. It uses the models of the router (17.4): a cheap one per session, a strong one for the proposal. A run with nothing to propose says nothing. You see the few proposed edits on one Artifacts page, each with its difference and its quotes, and you accept or reject each one. The accepted edits become one normal pull request, which a person always approves, never the automatic low-risk merge. A rejection is remembered. Three limits stay: an exact quote, two distinct sessions, and a maximum size for the instructions. Two rules that the captain accepted on 2026-12-19 in the vision cases H-11 and H-12, and that the orchestrator adds around the tool: a grave failure (lost data, an exposed secret) is proposed after one session; and a lesson that two projects repeat is proposed in all of them, with the instruction only, never a quote or data from another project. Each proposal still waits for the person. A session may hold client data. It goes only to a model provider that the project already allows, and the regulated profile has this off. `rules suggest` stays for a repository without the orchestrator. The adoption depends on a trial that is being done now; if the trial refuses the tool, only this decision changes | you, 2026-12-19 ("Que también son de lo que queremos tener en nuestro roadmap no? que podemos inspirarnos." and the backpass words above) | 17.4, 21.6 · gates V7 |

## 23. Independent review, evidence and limits

Earlier versions of this report stay in git.

### 23.1 The second-model review

**How it ran.** One independent review by a second model, focused on security and gaps, before the design was presented. Codex could not run, because its CLI was not authenticated (`401 Unauthorized`), and Copilot CLI only offered Claude models. The review ran on **DeepSeek V4 Flash**, a different model family, through `pi -p --no-tools --model deepseek-v4-flash:high`:
- no tools, so it was read-only;
- the report attached as a file and declared as data, never instructions;
- an adversarial brief: security holes, missing or wrong legal claims, roadmap gaps, contradictions, no praise.

It read the report after the platform, compliance, post-quantum and decision sections were written. It returned 25 findings: 6 blockers, 14 majors and 5 minors. Each finding was checked before it was acted on. Where it was right, the design changed; where it was wrong, the reason is given.

**Findings and what was done.**

| # | Sev. | Finding (short) | Verdict | What the design does |
|---|---|---|---|---|
| 1 | blocker | A lane is a worktree under the same user, `HOME` and credentials, so "the rules as code" can be stepped around | **accepted** | An OS user or container per lane, a branch-scoped short-lived token, a hooks path the lane cannot write, and server-side protection as the gate that counts. An acceptance test checks that a lane cannot push elsewhere, write another slot or message another lane |
| 2 | blocker | The gated agent can produce its own passing verdicts | **accepted** | Lane gates are advisory. Compliance verdicts come only from a protected, pinned CI workflow with an attestation. The evidence key includes the base tree and the attestation digest; an unattested pack is refused |
| 3 | blocker | Prompt injection has no platform control; the "OWASP Agentic" mapping was only a label | **accepted** | Control `agents.tool-mediation`: tainted input, a schema-checking tool mediator, two-step approval for outbound and destructive actions, per-lane egress, no lane-to-lane messages, and an injected-input corpus in CI |
| 4 | blocker | herdr-core's socket has no stated access control; mobile has no device binding | **accepted** | The live spike (V0.5) had to answer it, with a written fallback (our own state hook, herdr-core as viewer only) |
| 5 | blocker | Nothing controls what reaches model providers; the quota adapter can renew sessions | **accepted** | Digest redaction, a provider gateway from V3 with no-training and region terms, a read-only quota adapter, transcript retention and erasure |
| 6 | blocker | The approver has no identity (localhost cookie, SSO "later") | **accepted** | WebAuthn- or SSO-signed decisions; the regulated profile refuses to start without an approver key |
| 7 | major | AI Act: unsourced dates, "extra bans 2 Dec 2026" invented, Art. 50 self-clearance, wrong role | **partly accepted** | The date is real: the Omnibus adds Art. 5 points (ba) and (bb) (non-consensual intimate imagery and CSAM generators) from 2 Dec 2026, confirmed by a web search on 2026-12-12; rejected, with the source cited. Accepted: Omnibus dates are marked `provisional` until checked against CELEX; the role is restated (provider of the orchestrator, deployer of general-purpose AI); Art. 50(1) self-clearance is replaced by "a legal position to write down"; one written legal opinion is required before bank use |
| 8 | major | Arcasiles' own manufacturer duties are excluded | **accepted** | Our own SBOM and CBOM, CRA technical file, support period, a vulnerability intake with 24 h acknowledgement, a DORA and NIS2 supplier pack: milestone VP. "Out of scope" reads "for the customer's repositories" |
| 9 | major | Mappings an auditor rejects: A.8.33, A.8.31, SLSA Source, NIS2 "6.x", PLD Art. 7 | **mostly accepted** | Secrets map to A.5.17, A.8.12 and A.8.24; CI hardening to A.8.9; SLSA Source is claimed only with source provenance; NIS2 cites CIR (EU) 2024/2690 Annex points. Map rows carry CELEX, the quoted sentence, the reviewer and the date. **Rejected:** PLD 2024/2853 Art. 7 is the defectiveness article (cybersecurity requirements are among its factors), not exemptions (that is Art. 11), so the dependency gate's mapping stays |
| 10 | major | The pipeline drafts the risk class it is then gated on | **accepted** | The risk class is a signed decision by a person, one option per Annex III point. The gate checks the signature, never the field |
| 11 | major | Rule 4 is false: the app lets a person type into a lane | **accepted** | Lanes are read-only in the app where herdr-core allows it; otherwise direct typing is recorded as an event |
| 12 | major | The event log is rewritable and has one writer with no fsync or restore | **accepted** | A single sequencer, fsync per batch, periodic anchoring to a protected-branch commit, rotation, and a restore-and-verify test in CI |
| 13 | major | No retention or immutability | **accepted** | Per-instrument retention (AI Act 10 years, CRA 10 years, DORA at least 5 years), object-lock storage, a restore job, and a named place where the record lives for a customer who runs `ai-engineering` alone |
| 14 | major | An automatic accessibility statement is a false declaration; the accessibility check turns repos red at once | **accepted** | The statement is a draft a named person signs. The check starts from a baseline with an expiry date, so only new violations block. Semantic and alt-text changes are proposed, not applied |
| 15 | major | Global `npm install` with postinstall scripts; V0's attestation check verifies nothing | **accepted** | A verified mirror, `--ignore-scripts`, a hash-pinned bin directory per release, staged harness upgrades. V0 checks the provenance predicate against the repository, workflow path and tarball digest |
| 16 | major | "Nine in ten of 2,060 fixes" does not add up | **accepted** | The step counts sum to 1,427. The figure is 88% of attributed fixes (61% of reported mistakes). The verdict (build our own) holds, because model review is still by far the largest source |
| 17 | major | V4's acceptance cannot decide anything (n=10, no frozen corpus, cost meter from V7) | **accepted** | A frozen corpus of the 10 pull requests plus at least 200 planted defects, pinned models and prompts, recall reported with a Wilson interval and a −5 point lower bound. Cost is judged at V9, after V7's meter |
| 18 | major | The roadmap's arithmetic: totals wrong; shadow and tail uncounted; V0 prerequisites hidden; one engineer and one approver | **accepted** | Section 21 shows the sums, counts the shadow and the tail, and names V0's prerequisites with an owner and a day. A second named approver is a precondition for the regulated profile |
| 19 | major | herdr-core's riskiest unknowns were a day-1 spike inside V3, on the critical path | **accepted** | V0.5, a time-boxed two-day spike with a written exit and a named fallback; it also reconciles `hc run --bg` with `hc wait --children`. It passed |
| 20 | major | No offline or air-gapped story | **accepted** | A no-egress profile with signed mirrors and offline attestation checks; anything that cannot run offline reports `unverified` |
| 21 | minor | "Security blockers" is undefined, so the hard-block list is not fixed | **accepted** | The conditions are enumerated (section 7); adding one is a catalogue change a person approves |
| 22 | minor | Citation errors: RFC 10024, IR 8547, EN 301 549 presumption, SC 1.4.10 vs 1.4.12, CodeQL licence | **mostly accepted** | The EN 301 549 wording is fixed (the WAD citation does not carry to the EAA); web-floor's reflow check is SC 1.4.10, also under 1.4.12 spacing; CodeQL needs GHAS on private repos. **Rejected:** RFC 10024 and IR 8547 final (27 Oct 2026) cite the post-quantum scout's report, which read the primary sources |
| 23 | minor | The monorepo boundary is build-time only | **accepted** | `ai-engineering` ships from its own frozen release tree and lockfile |
| 24 | minor | Board annotations drift; the one-time code is not bound to a browser | **accepted** | Content-hash anchors re-validated on rebuild; the code is bound to a nonce cookie on first load and its redemption is logged |
| 25 | minor | The 72 h dependency cooldown blocks security patches | **accepted** | Security updates and fixes for known-exploited CVEs are exempt; patch latency is measured instead |

The reviewer's closing advice named three changes. All three are in the design:
1. A real trust boundary, with authority out of the agent's reach (findings 1, 2 and 6).
2. The untrusted-input path as a subsystem, with a provider gateway (findings 3 and 5).
3. A frozen legal basis plus our own manufacturer duties (findings 7 and 8).

**What it changed in the design.** The architecture is the same, but it is honest about cost: a two-day spike and a five-day platform dossier are in the plan, and the cutover date is stated with two people and with one. Your decision list is unchanged in shape, and DV6 makes "no auto-on-green" on the regulated profile a hard rule. The board is measured the same way: an earlier version of it had 99 defects on web-floor's first pass (tables that scroll without keyboard access, a navigation bar wider than a 320 px screen, Gantt labels at 1.1:1 contrast, text overlapping the title, layout shift while fonts loaded) and 0 after the fixes.

**The second review, of AI Engineering's audit and redesign (2026-12-13).** The same reviewer, DeepSeek V4 Flash through `pi -p --no-tools --no-context-files`, read sections 1.2, 1.3, 2.5, 2.6, 6.1, 6.4, 7, 8.6, 16.3, 17.4, 21.1, 21.7 and 22 as data, with an adversarial brief: contradictions between sections and with v6's boundaries, missed audit items, permission gaps, roadmap arithmetic. A first run at high reasoning ran out of output; a second run at medium returned 12 findings: 2 blockers, 7 majors, 3 minors. Each was checked against the text and the code before it was acted on.

| # | Sev. | Finding (short) | Verdict | What the design does |
|---|---|---|---|---|
| 1 | blocker | With full permissions, no rule row covers the DS1 secrets or network egress | **accepted** | Two rows in 6.4: secrets per task and egress, each held on the regulated profile and named as a `solo` gap; listed in 23.3 |
| 2 | blocker | 21.7's second stream sums to 13-24, not 13-26; VC is in neither stream | **accepted** | The stream reads 13 to 24; VC runs beside both and does not gate the cutover; the build phase is stated as a rule (the longer stream plus up to three days of review queue), so 16 to 27 and the dates hold |
| 3 | major | DV30's decided dates contradict 21.1 and 21.7 | **accepted** | DV30 keeps your decision and adds the dates that follow from DV31-DV33 |
| 4 | major | "Only you merge" claims no gap, but `auto-on-green` (DV6) merges without a per-merge answer | **accepted** | The row names `auto-on-green` as the one exception, by your choice per project, refused on the regulated profile |
| 5 | major | 8,719 test lines are given to the lane manager alone, and also to both deleted features | **accepted** | Measured per file: 5,591 lines for the lane manager, 3,128 for the planning workflow; 7.7, 7.9 and DV33 now agree |
| 6 | major | Grok is Standard in 6.1 but "Yes" for our hooks in 6.4 | **accepted** | 6.4 gives the vendor's claim and says AI Engineering installs no hook in Grok until V8 |
| 7 | major | Copilot and omp are Guarded, yet our hook under their full-permission flags is unmeasured | **accepted** | V3 measures each host under its launch line; until then such a host counts as Standard (6.1, 6.4) |
| 8 | major | `pr prepare` has no defined input, and the body was drafted by a model | **accepted** | `ai-eng pr prepare --intent <brief> --items <file>`: the agent or you write the items; AI Engineering assembles and checks with no model (7.4, 7.8) |
| 9 | major | `self-protect` does not cover the CI workflow, `toolchain.lock` or the binaries | **accepted** | `self-protect` extends to the generated CI workflow from V2; `toolchain.lock` and the binaries sit outside the worktree, covered by V3's outside-worktree check and `doctor`'s daily hash check |
| 10 | minor | Stage 1 claims it denies writes outside the lane, which 6.4 lists as a V3 gap | **accepted** | Stage 1 says shell commands today, `Edit` and `Write` from V3 |
| 11 | minor | 16.3 says three tiers and defines four | **accepted** | Retitled to four tiers |
| 12 | minor | 2.5 row 3 still says `agent-orchestrator` although DV1 chose `aorc` | **accepted** | Row 3 reads `aorc`, with the long form as an alias |

No finding was rejected. None changed a decision you took: findings 2 and 5 corrected arithmetic, and the rest made a stated guarantee match what the code can hold.

### 23.2 What was checked, and how

| Claim | How it was checked |
|---|---|
| Versions of treehouse, no-mistakes, herdr, hc, gh-axi, chrome-devtools-axi, lavish-axi, tasks-axi, quota-axi | each binary's `--version` and `--help`, read-only, 2026-12-12; lavish-axi is 0.1.98 (`lavish-axi --version` and its `package.json`) |
| no-mistakes figures (208 changes, 143 rescued, 2,060 reported, fixes by step and by repo) | `no-mistakes stats`, read-only; config keys read from `~/.no-mistakes`, values not read |
| herdr-core's event stream, blocking wait, schema and licences | `hc --help`, `hc events --help`, `hc wait --help`, `hc --licenses` on 0.1.22; the live spike on herdr-core 0.1.22 |
| Herdr app, mobile app and telemetry default | herdr.dev and flaviocopes.com/herdr (updated 2026-11-10) |
| firstmate's `hc` adapter polls | `docs/hc-backend.md:125` in the firstmate tree |
| firstmate's first run, daily use, capacity and voice | a read-only explorer over `README.md`, `AGENTS.md`, `docs/` and `bin/`, with `path:line` for each claim |
| Where the accessibility and brand audits live | file and line reads in ai-engineering, arcasiles-skills, the brand repo and arcasiles.com |
| `brand_check` tone lint does not fire | live MCP call with the brand brief's own rejected example, 2026-12-12: `PASS`, zero findings (V0 repairs it) |
| `ai-eng work --bogusflag` exits 0; `gh-axi pr --bogusflag` exits 0 with a structured error | run here, read-only |
| EU AI Act Omnibus, Reg. (EU) 2026/1744, dates, including the new Art. 5 points (ba) and (bb) from 2 Dec 2026 | a web search on 2026-12-12 found the same dates in Cuatrecasas's note, the AKOS FAQ and the European Parliament's legislative train; EUR-Lex itself was not opened, so these dates stay `provisional` |
| tasks-axi 0.2.6 | `tasks-axi --help`; `package.json`, `dist/src/model.js`, `dist/src/backends/markdown.js` of the installed copy; `wc -l`; `grep -rl tasks-axi` over firstmate's `bin/` |
| Lavish's theming and stack | `grep` over `dist/chrome.css` of lavish-axi 0.1.98: 492 custom-property declarations; its `package.json` and `dist/` |
| ai-engineering hooks | `ls src/guards`; `src/floor/hooks.ts:7`; `src/guards/checkpoint.ts:1002`; `src/wrap/index.ts:102` |
| Baseline checks on this repository | gitleaks 8.30.1, semgrep 1.172.0 with `weak-crypto.yml` (4 rules) plus a planted fixture, actionlint 1.7.12, Trivy 0.77.0, `tls-hybrid-probe.mjs` on Node 26.14.0 / OpenSSL 4.1.1. The first semgrep run failed on a YAML quoting error in our own rule file; a fix made the RSA rule match `crypto.generateKeyPair`; both runs are recorded |
| Rust warnings as errors | a scratch workspace (`domain`, `infra-db`, `app`) on rustc 1.100.1 with `[workspace.lints]` `warnings = "deny"` and a planted `let unused_value = 1;`: `cargo build` stopped, `-D unused-variables implied by -D warnings`, exit 101 |
| Rust layer rule | cargo-deny 0.22.3 built from source; `[bans] deny = [{ crate = "infra-db", wrappers = ["app"] }]`; `domain` given a dependency on `infra-db`: `error[banned]`, `bans FAILED`, exit 2, naming `domain` as the unmarked parent; dependency removed: `bans ok`, exit 0. `wrappers` works on workspace path crates |
| Rust, design-system, Azure DevOps and guardrail tools | read-only research agents over crates.io, npm, GitHub, NuGet and Microsoft Learn pages, each with licence, version and date; ado-axi exists (`@jeffreyhaen/ado-axi` 0.4.8, MIT) |
| Start time and memory | 13 commands, 20 runs each, wall time including process start; peak memory from `/usr/bin/time -l`: `hc` 5 ms, `ai-eng` 37 ms, `lavish-axi` 1,163 ms |
| Today's configuration points | `src/commands/init-shared.ts:163`, `:180-186`, `:209`, `:229`; `packages/web-floor/package.json:4` |
| Long-running processes | read-only `ps` and a listing of the user LaunchAgents directory on a developer Mac; `no-mistakes daemon --help` |
| herdr-core and treehouse builds per OS | `bin/fm-install-hc.sh:37-54` and `bin/fm-install-treehouse.sh:31-38`: Linux and macOS only in both installers |
| ai-engineering's OS coverage | `.github/workflows/*.yml` `runs-on` and matrices: Linux in every check; Windows, Linux and macOS in `first-install.yml` and `platforms-deep.yml` |
| Stack coverage | a read-only explorer over `src`, `templates` and `packages/web-floor`, with the greps listed; `init-shared.ts:180-186` spot-checked |
| Brand positioning | the Arcasiles Brand MCP: `brand_context`, `brand_doc("licencias")` |
| Product posture, licences, browser and Artifacts comparisons | web research on 2026-12-12, with the URLs cited in sections 13, 14 and 19 |
| The cloud hosting study | the fleet cloud hosting study, 2026-12-12, read for the server recommendation and its measurements |
| Name collisions | web search: reviewboard.org and Beanbag, Inc.; npm listings for `agent-orchestrator` |
| Diagrams | `archify finalize <type> … --quality showcase` for each of the eight: validate, deliver, strict provenance check and a real-browser check; all pass every gate |
| The audit of today's ai-engineering (7.7) | a fresh read at `63febbda` (2026-12-13): `git ls-files` (519 files), `wc -l` per module, `ai-eng --help`, every `skills/*/SKILL.md`, `agents/*.md` and template, and `src/chain/mod.ts:46-64` for the guards wired per hook; each verdict cites `path:line` |
| How much the planning workflow is used (7.7) | a search of the fleet's 300 task briefs and 9 status files with `grep` for the skill and file names; `md5` over the 61 generated HTML copies (8 distinct); `git log --all --since=2026-09-01` in ai-engineering (838 commits) for approvals and checkpoint commits; `git log origin/main` for the 56 pull requests merged from 2026-11-22 to 2026-12-12 and for #812 (`ecd724a6`) |
| Full-permission flags per agent (6.4) | each CLI's `--help` on this machine where installed (Codex: `-s/--sandbox`, `--dangerously-bypass-approvals-and-sandbox`, `--dangerously-bypass-hook-trust`); vendor documentation for the rest, cited in the table; firstmate's launch lines (`bin/fm-spawn.sh:874-881`, `:906`, `:3012`) |
| Which hosts the guards already reach (6.1) | `src/surfaces/surfaces.json` and `docs/surface-capability-matrix.md` (measured 2026-11-23); `src/surfaces/adapters.ts:209-210` for OpenCode |
| Why no Bun on the machine (16.3) | `.github/workflows/release.yml:248-262`, `:278`; `scripts/build.ts:15-21`; `.github/workflows/ai-eng-check.yml:43-46`; `package.json:8-21`, `:27-28`; `file` on each adopted agent tool ("a /usr/bin/env node script") |
| Pull request #866 (Swift) | `gh-axi pr view 866`, 2026-12-13: open, 21 of 22 checks passing |
| How no-mistakes fails today (7.2) | `no-mistakes --help`, `no-mistakes axi {retry,answer,run,handoff,sync} --help` and `no-mistakes rerun --help`; the key names of `~/.no-mistakes/config.yaml`, not their values; an immutable copy of `~/.no-mistakes/state.sqlite` queried with `sqlite3` for all 213 runs from 2026-11-23 to 2026-12-13: run status, failed steps and their errors, `run_retries` (4) and `review_questions` (0) |
| Every speed figure (7.3, Summary item 34) | 2026-12-13, on a developer Mac (8 cores, other lanes running) and from the GitHub API: each hook and git hook run 10-30 times as its caller runs it, with nearest-rank p50 and p95; `bun run bench` for the guards in process; `bun build --compile --minify [--bytecode]` for the compiled figures; `bun run typecheck`, `lint`, `arch` and `bun test` (296.6 s, then 290.5 s warm); job timings of the `check` and `platforms` workflows by read-only `gh api` GET calls, because `gh-axi run view` returns no timings; the consumer `spacebar` cloned into a scratch folder. Every command and sample was recorded with the measurement |
| firstmate's supervision latency (4.4, 7.3) | `bin/fm-watch.sh:363` and `:390-393`; one watcher-log sample against the first status line of the measurement |
| Friction (7.3) | the four refusals in the measuring session itself, with their messages |
| What a software factory is (section 1, DV34, DV35) | primary sources read on 2026-12-13: Simon Willison quoting Dan Shapiro's five levels; StrongDM's factory site and principles; OpenHands, Sonar, Addy Osmani's `factory` repository, Steve Yegge's Gas Town |
| The 13 takes (15.14) | `data/downloads-inspiration-audit/report.md` sections 4-6; no Downloads folder was opened again |
| Phone access over the tailnet (5.6) | `tailscale serve --help` on Tailscale 1.104.5, read only: `--bg`, `--https=<port>` (HTTPS is the default mode), tailnet-only, and the separate `tailscale funnel` for the internet; you opened the v6 board from your iPhone over the tailnet on 2026-12-13 |

### 23.3 What was not checked

- herdr-core's behaviour beyond the spike's measured questions, and its own network behaviour; the app's telemetry default comes from the vendor's page.
- Which agent versions emit OSC 7501 on their own, beyond Claude Code 2.1.346.
- Claude artifacts' version selector: reported by a secondary source only.
- Lightpanda with axe-core or Lighthouse: no evidence either runs on it.
- The Herdr phone app's remote access: stated by Herdr, not tested by us; the desktop app only was exercised.
- ado-axi against a real Azure DevOps project, and its option parity with gh-axi: V3's contract test.
- CRA dates (11 September 2026 reporting duties) against the Official Journal; EUR-Lex directly for the Omnibus and EN 301 549 citations; when EN 301 549 V4.1.1 will be cited in the Official Journal.
- delta.dev's licence and pricing.
- Post-quantum dates and tool behaviour: cited from the scout's report (`data/pqc-security-research/report.md`), without re-running its sources and probes.
- no-mistakes and treehouse internals beyond their help text and state layout; the Windows builds of herdr-core and treehouse were read from their release pages, not run.
- Trademark registers (EUIPO, USPTO) for any name.
- Design-system adoption measurement C (the rendered page): designed, not built. `stylelint-declaration-strict-value` and `eslint-plugin-tailwindcss` `no-arbitrary-value` were not installed or run (V0 confirms them).
- Why `lavish-axi` takes 1.16 s to print its help; an axum binary's size and memory (Rust's class is taken from `hc` and a hello world); whether adding a rule to ESLint's `recommended` set is a major release (the policy page returned 404; our own semver table does not depend on it).
- On the `solo` profile a lane can read your secrets and open any network connection (6.4): named, and closed only by the regulated profile. Personal data written as prose, readability, and prompt injection have no complete deterministic check (6.4): named limits.
- Prices for support and implementation: none has been set. ISO 27001 and AGPL bans as hard vendor requirements in banks: unverified.
- Speed (7.3): one machine under load from other lanes; no Rust hook was built (its floor is the 1.5 ms spawn of `/usr/bin/true`); the split Windows suite's 3.5 minutes is an estimate; the consumer's end-to-end commit and push could not be timed, because a governed repository nested inside another resolves the outer root (`src/env.ts:26-38`; fixed in V0); one local test failed in the measured suite and was not investigated; the other hooks this host runs per call were not timed.
- The factory's own numbers (lead time, first-pass yield, your minutes per merged pull request) exist only from V3; today's are the scout figures of 21.7.
- Phone access (5.6): `tailscale serve` in front of the Artifacts server is designed, not built; whether the tailnet has HTTPS certificates switched on, and WebAuthn on the phone through that HTTPS page, are V5's done-when.

**This audit's own limits** (added with sections 24 to 26):
- The clause numbers of ISO/IEC 42001, 5338 and 23894 are the ones the design cites; the ISO pages are paywalled and returned 403 to every read, so the clauses were not opened. The row is a gap until a person reads them, which is why 24.2 makes it a task and not a claim.
- CCN-STIC 862 and the EU post-quantum roadmap are cited from the post-quantum scout's report, not from their own pages; 24.2 records them as gaps with a task to enter the URL, the version and the date.
- The OWASP Top 10 for Agentic Applications 2026 page was read for its title and its existence; the ten items were not opened one by one, so 24.2 names the list and no longer quotes a range.
- Every conformance count in 24 and every timing in 26.8 is designed, not measured: the traceability, decision and drift checks are not built, so 1.8 s, 2.5 s and 1.2 s are estimates from the size of the input, marked as such. The task acceptance commands of section 25 were written against the tools this machine has and were not run to green, because most of the tools they call are the ones the tasks install.
- The design was checked against itself, not against a fleet that ran it: sections 24 to 26 are a specification for the guarantee, and the first month of V2 is what will show whether the thresholds are the right ones.

### 23.4 Safety notes

- The fetched herdr.dev page carried a `curl … | sh` installer line. The repository's injection guard flagged it, and nothing was run.
- No shared infrastructure was touched: no no-mistakes daemon, treehouse pool, git worktree or Herdr lifecycle operation.
- No remote machine, sign-in or credential was used for any check.
- This report is an engineering reading of the law, not legal advice.

# Part V · Conformance and build readiness

Sections 24 to 26 answer the last question of the review: if N agents work on this for weeks or months, what proves that what they build is still the thing we decided? Section 24 lists every standard the design invokes, with the sentence that reaches us, the control that applies it, the command that proves it and its status. Section 25 turns the first milestones into tasks a worker can take without asking anything. Section 26 designs the mechanism that keeps the promise true after every merge, when no person is reading.

## 24. Conformance: every standard, its source, and the command that proves it

**Outcome.** Every standard, law and convention this design names now has a primary source with its version, the clauses that actually reach a build, the control that applies it, the check that verifies it, and one of three statuses. Of the 40 entries, 26 conform and 14 are gaps; none is not applicable, because every standard this design names reaches something built here. Four of the 26 conform only after this audit added the missing reference or the missing test, and six defects were corrected in the text rather than in this table, because the design claimed a standard it did not yet meet. Each of the 14 gaps names the task in section 25 or the milestone that closes it.

**How to read a row.**
- **Primary source** is the specification or the legal act itself, with its version and, for law, its CELEX number. A secondary summary is never the source of a conformance claim; where the design still relies on one, the row says so and the status is a gap until a person opens the primary text (11.4 and 23.3 already do this for the AI Omnibus).
- **What it asks that reaches us** is the clause or practice that changes a file, a command or a check. A standard whose clauses stop at company governance (a DPO appointment, a certification audit) is not listed here; 11.2 keeps the line between what a build can carry and what it cannot.
- **Where it applies** names the section and the control ID. A row with no control is a row with no enforcement.
- **How it is verified** names the check that would fail if the claim became false, as a command where one exists. "Named reviewer" means a person or a review lens, and section 26 says when that is allowed.
- **Status** is one of three words.
  - **conforms**: applied, and a check proves it. Where this audit added the missing reference or the missing test, the row says so.
  - **gap**: claimed or applied, but something is missing: a mapping, a check, a primary text, or a tool that is not run. The row names the task that closes it.
  - **not applicable**: the standard reaches nothing we build, and the reason is written down.

### 24.1 Our own contracts and the protocols we speak

| # | Standard, version | Primary source | What it asks that reaches us | Where it applies | How it is verified | Status |
|---|---|---|---|---|---|---|
| S1 | AXI, the agent-experience contract, v1 (ours) | `docs/axi.md` in `ai-engineering`, versioned in `platform-contracts` (15.10); no external body | one output format per verb, TOON by default with `--json`, `count: N of M`, `error:`/`code:`/`help[]` on stdout, exit 2 for usage and 1 for findings, idempotent and prompt-free mutations, a home view, a byte budget per response | every CLI and MCP we ship (15.9, 17.7) | `tests/axi.spec.ts` runs the same ten assertions against each binary | **conforms** for the four CLIs (`aorc`, `ai-eng`, `web-quality`, `artifacts`); **gap** for the brand MCP and the skill scripts, which have no `axi.spec` entry (25-V2-11) |
| S2 | CloudEvents 1.0.2 | https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md | required attributes `id`, `source`, `specversion`, `type`; optional `subject` (a String), `time` (RFC 3339), `datacontenttype`, `dataschema`; extension attributes limited to String, Integer, Boolean, URI, URI-reference or Timestamp | the event envelope (17.3) | the envelope schema test, extended in this audit to reject the attribute types the spec forbids | **gap closed here**: the envelope carried `subject` as an object and `evidence` as an array, both illegal as attributes; 17.3 now has `specversion`, `subject` as a string and both inside `data`, plus the test that proves it |
| S3 | JSON Schema 2020-12 | https://json-schema.org/draft/2020-12 | one schema per record, event and `--json` output; no field without a type; a new major version for a breaking shape | `platform-contracts` (10.8, 17.7) | schema validation in CI, and the TypeScript and Rust types compile from the same files | **conforms** |
| S4 | OpenAPI 3.1 | https://spec.openapis.org/oas/v3.1.0 | a machine-readable description of the read-only local API and of a customer's API surface | the local API (17.7, still a proposal); `spectral lint` for customers (9.7) | the OpenAPI document is generated from the same JSON Schemas and linted by Spectral | **conforms** as a design, with the document generated from the same schemas; the API itself is not built, which 17.7 already states |
| S5 | Model Context Protocol, 2025-06-18 | https://modelcontextprotocol.io/specification/2025-06-18 | JSON-RPC 2.0 framing, capability negotiation, tool and resource schemas, error codes | the optional MCP wrapper of the CLI, and the brand MCP we ship today (15.7, 15.9) | none today: no test asserts spec conformance for either surface | **not applicable** to the core, which is a CLI by design (15.7 measured one MCP server at 16k schema tokens per turn); **gap** for the brand MCP, which is a shipped surface with no conformance test (after the switch, V2-12) |
| S6 | Agent Skills, the `SKILL.md` format (Anthropic, 2026) | https://code.claude.com/docs/en/skills and https://docs.claude.com/en/docs/agents-and-tools/agent-skills | a directory per skill with `SKILL.md`: `name` at most 64 characters in lowercase, digits and hyphens, `description` non-empty and at most 1,024 characters, body as instructions, optional `scripts/`, `references/`, `assets/` | 12 skills in AI Engineering, 4 in Web Quality, 6 in the orchestrator, the org pack's skills (7.7, 10.11) | nothing today; `doctor` checks that the carrier files exist, not that a skill's frontmatter is valid | **gap** (25-V1-09): one check, `skills.lint`, validates every `SKILL.md` against the format and fails the build on a bad name, a missing description or a body over the token budget |
| S7 | OpenTelemetry, specification and semantic conventions | https://opentelemetry.io/docs/specs/semconv/ | standard attribute names for services, HTTP, process and GenAI calls; OTLP as the wire format; W3C Trace Context propagation | the watcher, the pipeline and every check (26.3): one span per stage, one metric per gate class | `conformance.telemetry` asserts that every event type and every pipeline stage has a span and a metric name from the semantic conventions, and that no metric name is invented | **gap closed here**: the design asked for quality and friction metrics but named no telemetry standard; 26.3 adopts OpenTelemetry with the mapping and the check |
| S8 | WebAuthn Level 3 (W3C) | https://www.w3.org/TR/webauthn-3/ | a credential-bound, signed assertion for a person's answer | the approver's signature on a decision, and the regulated profile's refusal to start without one (23.1 finding 6) | V5's acceptance: one decision answer is signed and verified, and the audit trail stores the credential id | **conforms** |
| S9 | C2PA 2.x | https://c2pa.org/specifications/ | a manifest that marks generated media and carries its provenance | `ai-system.transparency` for generated media (11.2 overlay C) | a test that reads the manifest from a generated image | **gap** (25-V6-02): the tool is named, no version is pinned and no test exists; until it does, the control reports `unverified` for media and never green |

### 24.2 Release, supply chain and conventions

| # | Standard, version | Primary source | What it asks that reaches us | Where it applies | How it is verified | Status |
|---|---|---|---|---|---|---|
| S10 | Semantic Versioning 2.0.0 | https://semver.org/spec/v2.0.0.html | a version is `MAJOR.MINOR.PATCH`; a breaking change of the public contract bumps MAJOR; pre-release and build metadata have a fixed grammar | Engineering Rules (10.4), `platform-contracts`, every product release, the check catalogue | a release test asserts that the package version, the changelog and the schema version agree, and that adding a blocking rule or removing a schema field bumps MAJOR | **gap**: 10.4 defined a semver policy without citing the specification and nothing tested it; this audit adds the reference, and 25-V1-10 adds the test |
| S11 | Conventional Commits 1.0.0 | https://www.conventionalcommits.org/en/v1.0.0/ | `<type>[optional scope][!]: <description>`, with `feat`, `fix` and the rest, and `!` or a `BREAKING CHANGE:` footer for a breaking change | the `commit-msg` gate (7.2 stage 3); the org pack may replace the pattern (10.11 entry 7) | the `commit-msg` hook refuses a non-conforming subject today; a fixture test proves the refusal and the `Assisted-by:` trailer together | **gap**: the rule existed and was enforced, but the design never cited the specification it enforces; this audit adds the reference, and the fixture test joins 25-V1-10 |
| S12 | SLSA v1.2 | https://slsa.dev/spec/v1.2 and https://slsa.dev/blog/2025/11/announce-slsa-v1.2 | Build L1 to L3: scripted build, hosted build with signed provenance, hardened build platform; the Source track only with source provenance | `release.sbom-provenance` (11.2) | `cosign verify-attestation` and `slsa-verifier verify-image` on the published release | **conforms at Build L2**; **L3 is not claimed**, because a hardened build platform is not something this design can assert; the Source track is claimed only once source attestations are emitted, as 11.2 already says. This audit adds the version and the verifier command |
| S13 | Sigstore, cosign | https://docs.sigstore.dev/ | keyless signing against the OIDC identity of the workflow, a transparency log entry, and an attestation that names the workflow, the commit and the digest | release signatures, the attestation every compliance verdict rests on (11.2, 23.1 finding 2) | `cosign verify-attestation --type slsaprovenance` against the repository and workflow path, then the tarball digest rechecked locally | **conforms** |
| S14 | CycloneDX 1.6 | https://cyclonedx.org/specification/overview/ | components with purl and hashes, dependency graph, licences, and the crypto-asset extension for a CBOM | `release.sbom-provenance` and `pqc.cbom` (11.2, 12.3) | `cdxgen -o sbom.cdx.json` then validation against the 1.6 schema; the licence fields carry the AI Act Art. 2(12) metadata | **conforms**, with one version decision to record: 12.2 says 1.6 or 1.7, 11.2 says 1.6; V2 pins 1.6 and the pin lives in the check's `version` field |
| S15 | SPDX 3.0 | https://spdx.dev/use/specifications/ | an alternative SBOM and licence-expression format | named in 11.5 row 11 as a standard served | nothing: no tool emits SPDX | **gap** (25-V2-13): either emit SPDX on request with one flag, or stop listing it; the recommendation is one flag, because a bank's procurement may ask for it |
| S16 | OpenSSF Scorecard | https://github.com/ossf/scorecard | repository posture: branch protection, pinned dependencies, token permissions, review before merge | `supply-chain.ci-hardening` (11.2) | `scorecard --local . --format json` in the background set | **gap closed here**: the control's standards column named Scorecard while its command ran only actionlint and zizmor; the command is added to the control and its version to `toolchain.lock` |
| S17 | OWASP ASVS 5.0.0, level 1 | https://owasp.org/www-project-application-security-verification-standard/ | the level-1 requirements that touch authentication, session, access control, validation, logging and configuration | `api.*` and `security.*` checks, overlay D at L2 and L3 (11.2, 9.7) | `opengrep` rule packs plus authz tests on new endpoints, at the granularity of a rule, not of an ASVS requirement | **gap** (25-V2-15): each control's rows in `compliance-map.json` gain the ASVS requirement IDs it satisfies, so an auditor can go from requirement to control; without the mapping the level is a label |
| S18 | OWASP Top 10:2025 | https://owasp.org/Top10/2025/ | the ten risk categories that a SAST and a dependency scan can name | `quality.static-analysis`, `supply-chain.dependencies` (11.2) | findings are tagged with the category and CWE class; the hard-block list uses CWE Top 25 (11.1) | **conforms** as a vocabulary; this audit adds the source, which was missing |
| S19 | OWASP Top 10 for LLM Applications 2025 and OWASP Top 10 for Agentic Applications 2026 | https://genai.owasp.org/llm-top-10/ and https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/ | prompt injection, insecure output handling, excessive agency, tool misuse, supply chain of models and plugins | overlay C and `agents.tool-mediation` (23.1 finding 3) | an injected-input corpus in CI, the tool mediator's schema tests, per-lane egress | **conforms** for the agentic controls that reach a code-writing agent; this audit corrects the citation, which read `ASI01-06` for a list of ten, and it is now named, not numbered |
| S20 | NIST SSDF, SP 800-218 and SP 800-218A | https://csrc.nist.gov/pubs/sp/800/218/final | practice groups PO, PS, PW, RV; the generative-AI profile adds model and data practices | named as the mapping spine of the catalogue (11.5 row 9) | nothing: `compliance-map.json` carries law articles and control IDs, not SSDF practice IDs | **gap** (25-VP-03): add the SSDF practice IDs to the map so the spine is real; it is a data change, not a code change |
| S21 | NIST AI Risk Management Framework 1.0 | https://www.nist.gov/itl/ai-risk-management-framework | govern, map, measure, manage, as the vocabulary of an AI risk register | overlay C, `ai-system.*` (11.2) | the `ai-system.yaml` declaration and the eval reports carry the RMF function as a label | **conforms** as a vocabulary |
| S22 | ISO/IEC 27001:2022 | https://www.iso.org/standard/27001 | Annex A controls that a build can evidence: A.5.17, A.8.9, A.8.12, A.8.24, A.8.25, A.8.28, A.8.29, A.8.32 | the controls of 11.2 and their evidence pack | the evidence pack lists the control IDs and their artefacts; a mapping test asserts every claimed clause has a control | **conforms** as evidence; **certification is not claimed**, and a Statement of Applicability is the customer's document, not ours |
| S23 | ISO/IEC 42001:2023, 5338:2023, 23894:2023 | https://www.iso.org/standard/42001 | an AI management system, an AI lifecycle, and AI risk management: inventory, lifecycle evidence, risk register, evals | overlay C, row 12 of 11.5 | nothing: the design claims A.6 and A.9 of 42001 and maps no clause | **gap** (25-VP-03): map the clauses the evidence can support, or narrow the claim to "the evidence an AIMS audit asks for"; today it is a claim without a control |
| S24 | ISO/IEC 25010:2023 | https://www.iso.org/standard/78176.html | the quality characteristics used to name a quality scenario | arc42-lite quality scenarios (section 18); the quality vocabulary of the catalogue | each quality scenario in `docs/architecture.md` carries an ISO 25010 label and a link to the test that proves it | **conforms** |
| S25 | NIST IR 8547 | https://csrc.nist.gov/pubs/ir/8547/final | RSA, ECDSA, EdDSA, DH and ECDH at all key sizes deprecated after 2030 and disallowed after 2035; hybrid key exchange now | `pqc.crypto-hygiene`, `pqc.cbom`, `pqc.hybrid-tls` (12.3) | the four Opengrep rules, the CBOM check, and the live TLS probe | **conforms**, with the date caveat 23.3 already states: the final text is cited from the post-quantum scout and is re-opened before any public claim |
| S26 | CCN-STIC 862 and the EU post-quantum roadmap | CCN-STIC 862 (CCN, Spain) and the Commission's post-quantum roadmap, both cited in `data/pqc-security-research/report.md` | a CBOM by a dated deadline, hybrid TLS, and a migration plan by 2030 | `pqc.regulatory-profile`, overlay E (12.3) | `conftest test cbom.cdx.json -p policy/eu-hybrid` | **gap** (25-VP-04): both are cited without a URL or a version in `compliance-map.json`; the primary text and its date go in the row, or the claim is dropped |
| S27 | CIS supply-chain guide | named in 11.2 row `supply-chain.ci-hardening` | nothing our checks cite | — | — | **gap closed here**: the row named it and no check cited it, so the mention is removed rather than mapped; a reader of the matrix should not find a standard with no control |

### 24.3 Law, accessibility and documentation

| # | Standard, version | Primary source | What it asks that reaches us | Where it applies | How it is verified | Status |
|---|---|---|---|---|---|---|
| S28 | GDPR, Regulation (EU) 2016/679 (CELEX 32016R0679) | https://eur-lex.europa.eu/eli/reg/2016/679/oj | Art. 5 principles, Art. 25 privacy by design, Art. 32 security of processing, Art. 35 DPIA triggers; Art. 6, 7 and 13 for the contact form | `privacy.data-changes`, `security.secrets`, the contact form (20.6), the privacy notice | a schema, logger and analytics diff detector; the PII patterns; the double opt-in test | **conforms** as an engineering reading; the report says, in 11.4 and 23.4, that it is not legal advice |
| S29 | AI Act, Regulation (EU) 2024/1689 (CELEX 32024R1689), with the Digital Omnibus on AI, Regulation (EU) 2026/1744 | https://eur-lex.europa.eu/eli/reg/2024/1689/oj | Art. 50 transparency and machine-readable marking; Arts. 9-17 and Annex IV for a high-risk system; Art. 12 logging; Art. 14 oversight; Annex III classification | overlay C; `agents.provenance`; our own role as provider (11.4) | `ai-system.*` checks, the signed risk-class decision, the Annex IV dossier generator, the Art. 50 disclosure test | **gap** (25-VP-01, and one legal opinion): the Omnibus dates stay `provisional` until a person opens the CELEX text, and Art. 50 needs a written legal position before a bank sees it; the design says both, and neither is closed |
| S30 | Cyber Resilience Act, Regulation (EU) 2024/2847 (CELEX 32024R2847) | https://eur-lex.europa.eu/eli/reg/2024/2847/oj | Annex I Part I and II duties: no known exploitable vulnerabilities, secure by default, SBOM, signed updates, coordinated disclosure, support period; Annex VII technical file; Art. 14 reporting | `supply-chain.dependencies`, `release.sbom-provenance`, `release.vulnerability-disclosure`, `release.evidence-pack`; our own duties in VP | the evidence pack, the `SECURITY.md` and `security.txt` checks, the 24-hour acknowledgement test | **conforms** for the customer's repositories; **gap** for our own products until VP ships the technical file and the PSIRT path, which is scheduled |
| S31 | Product Liability Directive, Directive (EU) 2024/2853 (CELEX 32024L2853) | https://eur-lex.europa.eu/eli/dir/2024/2853/oj | Art. 7 lists cybersecurity requirements among the factors that make a product defective; Art. 10 presumes defect when the evidence is withheld | `release.evidence-pack`, `quality.tests` | the release bundle holds the test, scan, patch and update history per release | **conforms**; the mapping to Art. 7 is the article 23.1 finding 9 defended, and it stands |
| S32 | DORA, Regulation (EU) 2022/2554 (CELEX 32022R2554), with RTS (EU) 2024/1774 | https://eur-lex.europa.eu/eli/reg/2022/2554/oj and https://eur-lex.europa.eu/eli/reg_del/2024/1774/oj | Arts. 16-17: documented change management, pre-deployment testing, independent approval, rollback; Arts. 28-30: supplier and exit terms | overlay D, the `regulated` profile, the contract (19.6) | the change record, the DAST run, three named people on a release, the rollback proof | **conforms** |
| S33 | NIS2, Directive (EU) 2022/2555 (CELEX 32022L2555), with CIR (EU) 2024/2690 | https://eur-lex.europa.eu/eli/dir/2022/2555/oj and https://eur-lex.europa.eu/eli/reg_impl/2024/2690/oj | Art. 21(2): secure development, vulnerability handling, supply-chain security; the CIR's Annex points 6.2, 6.3 and 6.4 | the same controls as S30, with the CIR point in the mapping | the control-to-CIR mapping in `compliance-map.json`, one row per point | **conforms** |
| S34 | European Accessibility Act, Directive (EU) 2019/882, with EN 301 549 V3.2.1 and V4.1.1 | https://eur-lex.europa.eu/eli/dir/2019/882/oj and https://www.etsi.org/deliver/etsi_en/301500_301599/301549/ | Annex I requirements, expressed through the harmonised standard: Web (clause 9), software (clause 11), documentation and support services | overlay A, `mobile.accessibility-audit`, the accessibility statement | Web Quality in a real browser, axe-core WCAG 2.2 rules plus the measured contrast, reflow and target size | **gap** (25-VP-05): V4.1.1 was published on 2026-09-02 and is not yet cited in the Official Journal, so the presumption of conformity still rests on V3.2.1; the design states this correctly and must re-check it before any public conformance claim |
| S35 | WCAG 2.2, level AA (W3C Recommendation) | https://www.w3.org/TR/WCAG22/ | the success criteria at AA, including 1.4.3 contrast, 1.4.10 reflow, 1.4.12 text spacing, 2.4.11 focus not obscured, 2.5.8 target size | `web.*` checks, Web Quality's measurements (13.2) | `web-quality measure` at each width, axe-core with the 2.2 rules, and the checks axe-core cannot make, recorded as manual items | **conforms** for the automated part; the design already states that automation covers 30-55% of criteria and that the rest is a named manual pass |
| S36 | EN 301 549 V3.2.1 clause 11 (software and mobile) | https://www.etsi.org/deliver/etsi_en/301500_301599/301549/ | accessible mobile software: labels, target size, focus, gestures, platform accessibility APIs | `mobile.accessibility-audit` for Android and iOS (9.6, 11.2) | `AccessibilityChecks.enable()` in Android instrumentation, `performAccessibilityAudit()` in XCUITest | **conforms** as a design; the checks arrive with the wave-2 packs in V6 |
| S37 | arc42 | https://arc42.org/overview | twelve sections, of which 10 (quality scenarios) and 12 (glossary) are the ones we lacked | `docs/architecture.md` per governed repository (section 18) | a check fails when a link in that file points at nothing; the quality scenarios link their tests | **conforms** |
| S38 | Design Tokens Community Group format | https://www.designtokens.org/tr/drafts/format/ | token groups, `$value`, `$type`, aliases and composites | `web.design-tokens-source`, `web.design-tokens-rendered`, the brand package (13.3) | Web Quality validates the DTCG file with `--tokens`; a hand-written value in a style file fails the lint | **conforms**, with the caveat that the format is a draft and a breaking change is a reviewed rule change |
| S39 | RFC 3339 timestamps and ULID ids | https://www.rfc-editor.org/rfc/rfc3339 and https://github.com/ulid/spec | `time` as an offset date-time; ids that sort lexicographically by time | every event and record (17.3) | the schema test rejects a timestamp without an offset and an id that is not a ULID | **conforms** |
| S40 | Server-Sent Events and `Last-Event-ID` (WHATWG HTML) | https://html.spec.whatwg.org/multipage/server-sent-events.html | `text/event-stream`, `id:` and `retry:` fields, and resumption from `Last-Event-ID` | the local API's event stream (17.7) | the stream test reconnects with `Last-Event-ID` and receives only later events | **conforms** as a design; it is not built |

**Status counts.** Conforming as written: S3, S4, S8, S12, S13, S14, S18, S19, S21, S22, S24, S25, S28, S31, S32, S33, S35, S36, S37, S38, S39 and S40, that is 22. Conforming after this audit closed the row: S2, S7, S16 and S27, that is 4. Together, **26 conform**. Open gaps: S1 (the brand MCP and the skill scripts), S5, S6, S9, S10, S11, S15, S17, S20, S23, S26, S29, S30 (our own products, where the customer's repositories conform), S34, that is **14**. **None is not applicable**: every standard listed reaches a file, a command or a check, and a standard that reached none was removed rather than carried, which is what happened to the CIS guide (S27).

**What this audit changed in the design to earn those statuses.** Six rows were false or unsupported as written, and the fix is in the text, not in this table:
1. **CloudEvents** (S2): `subject` was an object and `evidence` an array, both of which the specification forbids as attributes. 17.3 now carries `specversion`, a string `subject`, and the structured target inside `data`, with the schema test that enforces it.
2. **The agentic OWASP list** (S19): `ASI01-06` named a range shorter than the published list. The design now names the list by its title, so it cannot go stale when the list grows.
3. **SemVer and Conventional Commits** (S10, S11): both were enforced or relied on and neither was cited. Both now carry their specification and a test.
4. **OpenTelemetry** (S7): the design demanded quality and friction metrics and named no telemetry standard. 26.3 adopts it, with the span and metric mapping and the check that keeps names from drifting.
5. **OpenSSF Scorecard** (S16) and the **CIS guide** (S27): one control named two standards it never ran or cited. Scorecard joins the command; the CIS mention goes.
6. **The event-type count** (10.9, 17.3): the design said 23 types plus "the four `artifact.*` events" while 17.3 listed 29 events including five `artifact.*`. 17.3 now states the count, and both 10.9 and 17.3 carry a test that fails when the table and the schemas disagree.

### 24.4 The one standard this design could not honestly claim

**SLSA Build L3.** A Level 3 claim means the build platform is hardened against tampering by the build itself, and the provenance is non-falsifiable. GitHub-hosted runners with `actions/attest-build-provenance` give Level 2 on a protected workflow. The design says "SLSA Build L2-L3" in 11.2, and this audit narrows it to **L2 only**, because nothing in the plan verifies a hardened platform. If a client demands L3, the work is a separate, costed project: a self-hosted builder with an isolated network, a provenance signer outside the build, and a verifier in the release gate. It is named here so that no one reads the earlier phrasing as a certification.

## 25. The build backlog: what a worker takes on day one

**Outcome.** V0, V1 and V2 are broken into 34 tasks, and five more wait until after the switch (25.6). None of it adds a day to 21.1: the requirements are copied from sections that already exist, the traceability check is the shape of `speed.budget` (7.3) and lands inside V1, and the conformance suite is V2's speed-budget task extended, so if it overruns by more than a day the V2 row of 21.1 changes and the date follows it, because the roadmap is data and 26.3 checks that it still adds up. Each task names its inputs, its outputs, the exact command that decides whether it is done, what it depends on, and the design sections it implements. A worker with the repository and this design can take any task whose dependencies are green and open its pull request without asking a question. The tasks for V3 onwards are written at the start of each milestone from the same template, because their shape depends on what V2 measures.

### 25.1 The task record

Every task is one file, `spec/tasks/<ID>.json`, committed to the product's repository. The file is the whole brief: an agent reads it, and `aorc lane start` reads the same file.

```json
{
  "id": "V2-03",
  "title": "Stop stage: only the checks whose inputs changed",
  "milestone": "V2",
  "role": "implementer",
  "why": "Today the Stop hook runs no build and no test (7.3). The design wants the end of a turn to block on the affected checks only, inside 20 s.",
  "spec_ids": ["REQ-PIPE-002", "REQ-PERF-004"],
  "inputs": {
    "sections": ["7.2", "7.3", "25"],
    "files": ["src/stages/", "src/checks/", "spec/requirements.json"],
    "commands": ["ai-eng check run --help"]
  },
  "outputs": {
    "files": ["src/stages/stop.ts", "tests/stages/stop.spec.ts"],
    "records": ["check-result"]
  },
  "acceptance": [
    "ai-eng check run --stage stop --json | jq -e '.outcome == \"pass\"'",
    "bun test tests/stages/stop.spec.ts",
    "bun run bench --stage stop | jq -e '.p95_ms < 20000'"
  ],
  "depends_on": ["V2-01", "V2-02"],
  "done_when": "all three acceptance commands exit 0 on a clean checkout and on the fixture with a planted warning"
}
```

The fields are the ones an agent needs and nothing else: **why** (so the worker can tell when the requirement is wrong), **spec_ids** (so the traceability gate of section 26 can link the change to a requirement), **inputs** (files and commands, so nothing has to be searched for), **outputs** (so a reviewer knows what to expect), **acceptance** (commands, never adjectives), **depends_on** (so the order is explicit), and **done_when** (the same three commands, stated in words for a person).

### 25.2 V0: the first slice, 6 days

V0 changes no architecture. It publishes what exists, switches on what is already generated, and removes the two false refusals that cost agent turns. Its external prerequisite is yours and is due on day one, and none of it is an organisation to create: `@arcasiles` already exists. For `web-quality`, the public repository, then its first version published by the maintainer from an interactive `npm login`, then its trusted publisher configured within two days (npm cannot attach one to a package that does not exist; npm CLI 11.5.1 and Node 22.14.0 or later, `id-token: write`, direct `npm publish` allowed, per npm's trusted-publishing page read 2026-12-14), then `mfa=publish`. The token input is already met: `@arcasilesgroup/brand-tokens` 5.3.0, published 2026-11-30 from the brand tag `v5.3.0`, with nothing unreleased on brand `main`. The token package already exists, so V0 needs a current release of it, not a new public package.

| ID | Task | Inputs | Outputs | Acceptance (a command and what it must print) | Needs | Design |
|---|---|---|---|---|---|---|
| V0-01 | Publish `@arcasiles/web-quality` 1.0.0 with provenance from its own repository | `packages/web-floor` at `e76ecff2`, the release workflow | the public repository, the published package, a signed changelog | `npm audit signatures` exits 0, and `npm view @arcasiles/web-quality@1.0.0 dist.attestations.url` names `.github/workflows/release.yml` at the release commit | the npm scope | 13.2, 21.5 |
| V0-02 | Switch accessibility on by detection, with no config file | the published package, `templates/ci.yml.tpl:106-128` | the generated `a11y` job that appears from `project.has-web-ui` | in `arcasiles.com` and in one non-Arcasiles web repository, a planted raw hex and an unlabeled button fail commit, push and CI with no `web-floor.config.*` present | V0-01 | 8.5, 13.2 |
| V0-03 | Fix the two false refusals | the messages recorded in 7.3: `self-protect` reading a settings file, `no-verify` matching a search pattern | the narrowed guards and one regression test each | `python3 -c "import json; json.load(open(...))"` on a read-only file exits 0 through the hook, and `grep -n 'the hook-skipping flag' AGENTS.md` exits 1 as a search, not a deny | — | 7.3 |
| V0-04 | A governed repository nested inside another resolves its own root | `src/env.ts:26-38` | the root resolver and a fixture | in a fixture where a governed repository sits inside another checkout, `ai-eng doctor` reports the inner repository and a commit there triggers only its hooks | — | 7.3, 23.3 |
| V0-05 | Carry the release binary in the npm package | `scripts/build.ts:64`, the release workflow | the compiled binary in the tarball, the carriers pointing at it | the in-process chain CPU gate is under 10 ms p95 over 200 calls, the chain-over-bare-start gate is under 12 ms p95, the installed hook path is under its amended 35 ms CPU p95 ceiling (measured 26.8–31.1 ms p95, bare start 15.9 ms p95), and the bench gate fails on a planted 20 ms delay | — | 7.3 |
| V0-06 | The gitleaks fixture list | the 8 fingerprints in 11.3 | `.gitleaksignore`, the fixture note | `gitleaks dir . --redact --exit-code 1` exits 0 here, and exits 1 on a planted fake key outside the list | — | 11.3 |
| V0-07 | The SC2337 finding and the brand tone lint | `.github/workflows/check.yml:228`, the brand brief's rejected example | the one-line workflow fix, the regression test in the brand repository | `actionlint` exits 0, and `brand_check` on the rejected sentence returns `FAIL` | — | 11.3, 13.1 |
| V0-08 | Split the Windows serial suite across four runners on pull requests | `.github/workflows/platforms.yml` | four shards, the matrix | a pull request's `platforms` verdict arrives in under 10 minutes, measured over 5 runs | — | 7.3, 21.6 |
| V0-09 | Put the design and the first requirements in the repository | this report, sections 7, 10, 11 and 22 | `docs/v6/design.md` (this document, with a content hash), `spec/requirements.json` seeded with the blocking requirements of sections 7, 10, 11, 22 and 26, `spec/tasks/*.json` | `ai-eng check run conformance.traceability --json` prints the seeded requirement count and exits 1 only on the requirements that have no test yet, each named | — | 26.2, 26.9 |
| V0-10 | V0's acceptance run | the ten tasks above | no code: one record per done-when line of 21.6, and the release notes | `ai-eng doctor --json` prints a p50 and p95 per gate class, the two baseline findings of 11.3 are gone, and the 21.6 V0 line is green | V0-01 to V0-09 | 21.5, 21.6 |

### 25.3 V1: names, contracts, setup, 12 days

| ID | Task | Inputs | Outputs | Acceptance | Needs | Design |
|---|---|---|---|---|---|---|
| V1-01 | Names and binaries | the products of 1.2 | `aorc`, `artifacts`, `web-quality`, `ai-eng`, each answering `--version` with its full product name | `aorc --version` prints `Arcasiles Agent Orchestrator <version>` and `agent-orchestrator --version` prints the same | — | 1.2, DV1 |
| V1-02 | `platform-contracts` v1 | the envelope and the seven records of 17.3 | JSON Schemas, the generated TypeScript package and Rust crate, the CloudEvents check | the TypeScript and Rust types compile from the same schemas, and a fixture event that carries `subject` as an object is rejected | V1-01 | 10.8, 17.3 |
| V1-03 | Engineering Rules v1 | 10.1 and 10.4 | `rules list`, `rules explain <id>`, the policy layers of 10.11 | `ai-eng rules explain web.contrast-minimum` prints the record with its source and command, and every blocking rule has a `checked-by` command that exists | V1-02 | 10, 10.9 |
| V1-04 | `ai-eng detect` v1 | 8.3 | the fact list, one fact per stack, design and cloud kind | in a fixture per wave-1 stack, `ai-eng detect --json` prints each fact with the file that proves it, and prints nothing it cannot prove | V1-03 | 8.3 |
| V1-05 | `aorc setup` and `aorc doctor` | 2.2, 15.4 | the three questions, the plan, the health check | on a clean container, `aorc setup --dry-run` prints the plan, `aorc setup` asks exactly three questions, and a second run prints `unchanged` for every answer | V1-01 | 2.2, 2.6 |
| V1-06 | `toolchain.lock` and the verified installer | the four tiers of 16.3 | the lock file, the installer, the per-version directories | every tool passes its SHA-256 check, a tampered download is refused by name, and the install runs offline from the bundle | V1-05 | 16 |
| V1-07 | The native Windows installer | 5.4, DV22 revised | a winget manifest, an MSI or per-user install, proxy detection | on a fresh Windows machine with no administrator rights, `aorc setup` completes and `aorc doctor` ends green | V1-05, V1-06 | 5.4 |
| V1-08 | The name check | 1.2, 19.2 | one page recording the search of EUIPO, USPTO, npm, crates.io and Homebrew per product | the page lists each register, the date read and the result, and no product ships with an empty cell | — | 19.2 |
| V1-09 | `skills.lint` | S6 of 24.1 | one check that validates every `SKILL.md` frontmatter, its name grammar and its description length | `ai-eng check run skills.lint --json` exits 1 on a fixture with a 65-character name, and 0 on the shipped skills | V1-03 | 24.1 |
| V1-10 | The version and commit tests | S10 and S11 of 24.2 | a release test for the version triple and the bump rule, a fixture for the commit grammar | adding a blocking rule with a minor bump fails the release test, and a subject without a type fails `commit-msg` | V1-02 | 10.4, 24.2 |
| V1-11 | The traceability gate, wired | V0-09 | `ai-eng check run conformance.traceability`, its record schema, its CI job | the gate fails on a requirement with no test, on a test citing an unknown ID and on a skipped citation, and passes on the seeded set. A pull request with a new record and its code passes. The same pull request with one unlisted file fails and names the file. Pull request 895 with the record of 896 inside it passes (DV41) | V0-09, V1-03 | 26.2 |

### 25.4 V2: the guardrail floor, 32 days

V2 is the milestone that makes the promise true for every stack. Its tasks are the largest in the plan and they are ordered so that each one's acceptance can run without the next.

| ID | Task | Inputs | Outputs | Acceptance | Needs | Design |
|---|---|---|---|---|---|---|
| V2-01 | Warnings as errors, every wave-1 stack, and the settings guard | 9.3, `build.settings-protected` | the per-stack settings, `Directory.Build.props`, the lint tables, the PreToolUse guard | one planted warning per stack cannot end the turn, and an edit that adds `NoWarn` or raises `--max-warnings` is denied with `guardrail.denied` | V1-04 | 7.5, 9.3 |
| V2-02 | Architecture rules, native per stack | 9.4, `arch.rules.json` | the layer declarations and the native checks | one planted layer violation per stack fails stage 2 and CI, in 0.1 s for the architecture test | V2-01 | 9.4 |
| V2-03 | The Stop stage | 7.2 stage 2, 7.3 | `src/stages/stop.ts`, the affected-check selector | the three acceptance commands of the example record in 25.1 exit 0, and a commit that touches no Rust file runs no Rust check | V2-01, V2-02 | 7.3 |
| V2-04 | The wave-1 stack packs | 9.2 | one pack per stack: TypeScript/JavaScript, React, Svelte, .NET, Rust, YAML, Bash | one planted defect per stack fails the push, and a clean copy passes | V2-01, V2-02, V2-03 | 9.2 |
| V2-05 | The back-end, data and documentation packs | 9.7, 11.2 | Spectral, contract tests, authz tests, squawk, the docs generator, lychee | one planted OpenAPI error, one unsafe migration and one broken link each fail at the stage the catalogue names | V2-04 | 9.7, 11.2 |
| V2-06 | The infrastructure packs | 9.7, DV20 | Terraform, OpenTofu, Bicep, CloudFormation and SAM, Dockerfile, Kubernetes, Helm, Kustomize, conftest | one planted defect per kind fails, with no cloud account and no credentials present | V2-04 | 9.7 |
| V2-07 | The suppression guard and the machine paths | 10.10 | the markers of every stack, the home-directory regex, the commit and CI scans | a planted suppression marker of each stack and a planted home-directory path each fail the commit; the 24 existing paths are gone | V2-01 | 10.10 |
| V2-08 | AI Engineering's v6 shape | 7.7, 7.8, 7.9, DV32, DV33 | the deletions: planning workflow, lane manager, `ai-eng work`, `ai-eng worktree`, 3 skills merged, 6 deleted, 14 templates removed | `git ls-files skills agents templates` prints 12 skill folders, no agent and 18 templates, and `ai-eng --help --json` lists exactly the commands of 7.8 | V2-04 | 7.9 |
| V2-09 | The speed budget machinery | 7.3 | the background set, the tree-hash cache, the durations in every record, the CPU gate, `speed.budget`, `pipeline.parity` | every class reports under its ceiling for 20 consecutive CI runs, a second push of the same tree reads the stored result in under 2 s, and a planted 30 s blocking check is refused by the catalogue test. The read-only commands in the friction set pass. Each of the others is refused with the exact part quoted. The planted attacks in the current suite are still refused. A command passes only when every program in it is known to read | V2-03 | 7.3 |
| V2-10 | Windows as a first-class platform | 5.4, DV22 revised | the native hook launcher with no shell in the hot path, .NET Framework and MSBuild detection, long paths and CRLF, the Windows CI leg | `windows-latest` runs the install, every planted-defect fixture and P1 to P24, and a red Windows leg blocks the merge | V1-07, V2-04 | 5.4 |
| V2-11 | AXI for the two surfaces it does not cover | 15.10, S1 of 24.1 | the brand MCP's TOON and error shape, the skill scripts' one error shape | `tests/axi.spec.ts` runs the same ten assertions against the brand MCP and each shipped script, and a byte budget fails a response that grows past it | V1-03 | 15.10 |
| V2-17 | The evidence pack | 11.2 `release.evidence-pack` | the bundle, `RELEASE-EVIDENCE.md`, the object-lock upload, the restore job | the pack verifies offline with outbound traffic blocked, and every control that needs the network reports `unverified`, none green | V2-09 | 11.2, 11.6 |
| V2-18 | The conformance suite | 26.2 to 26.6 | `conformance.traceability` in CI, `conformance.drift`, the decision invariants, the telemetry spans and metrics, the metrics dashboard | the gate refuses a merge when a blocking requirement loses its test, when a decision invariant breaks, or when a public command is missing from `platform-contracts`; and a planted breach of DV31, DV32 or DV33 stops the line. A pull request with a new record and its code passes. The same pull request with one unlisted file fails and names the file. Pull request 895 with the record of 896 inside it passes (DV41) | V1-11, V2-08, V2-09 | 26 |

### 25.5 Our own duties, and the gaps the matrix hands to V6

Two milestones close rows of section 24 that no other task owns, so they are listed here in full rather than deferred. VP is 5 human days and V6's two tasks are already inside V6's 11.

| ID | Task | Inputs | Outputs | Acceptance | Needs | Design |
|---|---|---|---|---|---|---|
| VP-01 | The AI Act position, written down | 11.4, CELEX 32024R1689 and 32026R1744 | the signed risk classification of the orchestrator, the Art. 50 position, the Omnibus dates rechecked against CELEX | the page quotes the article and the sentence for each claim, a lawyer's name and the date are on it, and every `provisional` marker in `compliance-map.json` is either removed with a citation or kept with the reason | one external legal opinion | 11.4, S29 |
| VP-02 | The CRA technical file and the PSIRT | 11.6 | the Annex VII file, the support period, the disclosure address, the 24-hour acknowledgement path | a test report to the disclosure address is acknowledged within 24 h, and `compliance-profiles export --law cra --self` lists every Annex I and VII item with an artefact | VP-01 | 11.6 |
| VP-03 | The mapping spine | S20 and S23 of 24.2 | SSDF practice IDs, and the ISO 42001, 5338 and 23894 clauses the evidence can support, in `compliance-map.json` | every claimed clause has a control and an artefact, and a clause with no artefact is removed from the claim | VP-01 | 11.5, 24.2 |
| VP-04 | The two post-quantum sources | S26 of 24.2 | the primary URL and the date of CCN-STIC 862 and of the EU roadmap in the map | each row names the document, its version and the date it was read, or the claim is dropped | — | 12, 24.2 |
| VP-05 | The accessibility presumption, rechecked | S34 of 24.3 | one recorded reading of the Official Journal for EN 301 549 V4.1.1 | the map says which version carries the presumption on the date read, and the accessibility statement generator prints that version | — | 10.5, 13.1 |
| V6-02 | C2PA for generated media | S9 of 24.1 | the pinned tool, the manifest step, the transparency test | a generated image carries a manifest that names the model and the prompt hash, and `ai-system.transparency` fails when the manifest is missing | V2-17 | 11.2 overlay C |

### 25.6 After the switch

| ID | Task | Inputs | Outputs | Acceptance | Needs | Design |
|---|---|---|---|---|---|---|
| V2-12 | The MCP conformance test | S5 of 24.1 | a test that drives the brand MCP over JSON-RPC: initialize, capability negotiation, tools/list, tools/call, the error codes | the test passes against the brand MCP and fails on a fixture that omits `specversion`-style capability negotiation | V2-11 | 24.1 |
| V2-13 | SPDX on request | S15 of 24.2 | one flag on the SBOM step, a fixture | `ai-eng evidence sbom --format spdx-json` writes a valid SPDX 3.0 document, and the default stays CycloneDX 1.6 | V1-06 | 24.2 |
| V2-14 | Scorecard in the background set | S16 of 24.2 | the pinned tool and the check | `scorecard --local . --format json` writes a score into the record, and a repository with an unpinned action loses points in the report | V1-06 | 11.2 |
| V2-15 | ASVS requirement IDs in the map | S17 of 24.2 | the mapping rows | every control row in `compliance-map.json` names the ASVS 5.0.0 requirement IDs it satisfies, and a mapping test fails on a row with none | V1-03 | 11.2 |
| V2-16 | The organisation pack, v1 | 10.11, DV36 | `org.toml`, the loader, `org.resolved.json`, `deps.approved-source`, `imports.allowed`, `aorc org add/update/show/verify` | the done-when of 10.11 runs as a script, including the bad-signature refusal and the cache hit on 20 consecutive tool calls | V1-03, V1-11 | 10.11 |

V2-12 to V2-16 keep their text and add no day (DV44), so V2 stays 32 days and the build stays 166. The tasks for V3 to VP are written at the start of their milestone, from the same record, for one reason: their acceptance depends on numbers V2 produces (the p95 per class, the traceability coverage, the corpus for V4). The rule that keeps them honest is fixed now:
1. A task never restates a section; it cites the section and the requirement IDs.
2. Acceptance is a command and an expected output, and it runs on a clean checkout.
3. The first task of every milestone is the fixture or corpus that milestone gates on: the frozen 10 pull requests and 200 planted defects for V4, the three fixture repositories for V6, the host matrix for V8.
4. The last task of every milestone is its acceptance run, recorded as one `pipeline-run` per done-when line.
5. A task that cannot be accepted by a command is not a task; it is a decision for you, and it goes in `decisions/`.

### 25.7 What a worker needs inside the repository, and what is still missing

An agent starting tomorrow needs four things in the repository, and 25-V0-09 puts three of them there:
1. **The design**, at `docs/v6/design.md`, with a content hash so section 26 can detect drift.
2. **The requirements**, at `spec/requirements.json`, each with an ID, a statement, a level, its source sections and the checks that prove it.
3. **The tasks**, at `spec/tasks/<ID>.json`, in the shape of 25.1.
4. **The toolchain**, from `toolchain.lock`, installed by `aorc setup` or by `ai-eng init --global`, so the acceptance commands run without anything being chosen by hand.

What is still missing, with an owner, and none of it blocks V0:
1. **The public repository for `web-quality`, its first npm publish, its trusted publisher and `mfa=publish`**: yours, day one (21.5). The brand token input is already satisfied: `@arcasilesgroup/brand-tokens` 5.3.0 was published privately to GitHub Packages on 2026-11-30 from the brand tag `v5.3.0`, and brand `main` holds nothing unreleased (checked 2026-12-14).
2. **V0-09's commits** (the design, the requirements and the tasks) are approved, and start once this design is final.
3. **The list of the 8 fleet repositories**: written at V1's start, since V1's acceptance measures their install.
4. **One real Windows machine and one real Linux server with a TPM2**: yours, needed at V8, ordered before V8's first day because the lead time is external.
5. **The frozen corpus for V4**: the 10 replayed fleet pull requests and at least 200 planted defects; it is V4's first task, and it needs your confirmation that the 10 pull requests may be replayed.
6. **One written legal position** on the AI Act role and Art. 50, and one on the copyright of generated code (25-VP-01): external, weeks of lead time, does not gate the cutover.
7. **DV37, DV38 and DV39** (section 22): on 2026-12-14 you decided all three with option A. V2's conformance suite ships the traceability gate, the weekly audit runs from V3, and OpenTelemetry is the telemetry standard with a local OTLP endpoint.

## 26. How v6 proves, for months, that every change still conforms

**Outcome.** Conformance is not a review that happens once; it is a gate that fails closed. Every normative sentence of this design gets a requirement ID, every requirement gets at least one test that cites it, every decision gets an invariant a command can read, every metric gets a threshold that stops the line, and what no command can decide is audited on a cadence by a model from a different family. A worker cannot open a pull request that does not prove its requirement, an agent cannot settle a question meant for you, and a change that breaks a decision turns the line red before a person reads it. All of it runs off the agent's path, inside the speed budget of 7.3.

### 26.1 The six ways a long build drifts, and which one each layer stops

The question is not whether agents follow instructions; they mostly do. It is what happens over 40,000 tool calls and a few hundred pull requests when nobody is watching every diff. Six failures account for nearly all of it.

| # | How it drifts | What it looks like | Which layer stops it |
|---|---|---|---|
| 1 | **A requirement is quietly reinterpreted** | a check passes but no longer tests the sentence it was written for; a default changes | L1, traceability: the test cites the requirement, and the requirement cites the design section |
| 2 | **A decision is undone by a small commit** | a forge client imported into `src/`; a `--skip` flag added "for the release"; a model SDK pulled in | L2, decision invariants: one check per decision |
| 3 | **The gates erode by exception** | one more relaxation, one more `unverified` read as green, one more ignored warning | L3, metrics with thresholds: the exception shows up as a number, and the number stops the line |
| 4 | **The work drifts from the plan** | commands, schemas and flags that the design does not have; sections that describe code nobody wrote | L1 and L2 together: a drift check compares the design's declared surface with the code's |
| 5 | **Nobody notices the slow corruption** | a quality drop that no single diff shows | L4, the independent audit, and the factory's own metrics |
| 6 | **The model certifies itself** | a review lens that approves its own work, or an agent that answers a question meant for you | L2 and L4: family separation, and the decision verb that agents are denied |

### 26.2 The four layers, in one table

| Layer | What it proves | Deterministic | Where it runs | Cost |
|---|---|---|---|---|
| **L1 Traceability** | every blocking requirement has a test, every test cites a requirement, every changed file is covered by the task's requirements, and the design's declared surface matches the code | yes | the background set at each commit, and CI | about 2 s per commit, under the 10-minute background ceiling (7.3) |
| **L2 Decision invariants** | none of the 47 decisions is contradicted by the code, and a contradiction names the decision | yes, for the 34 that can be written as a check, a named reviewer for 8, DV37 to DV39 and DV41 by the conformance suite itself (26.2-26.6), and DV40 by the release workflow that publishes public packages to npmjs.com and private ones to GitHub Packages | the background set, and CI | under 3 s per commit |
| **L3 Metrics with thresholds** | the numbers that the gates promise (coverage, friction, budgets, escaped defects) are inside their thresholds, and a breach stops the line | yes, computed from the event log and the run records | CI at each pull request, and a daily job | milliseconds to read, one daily job |
| **L4 Independent audit** | what no command decides: is the code still the thing we meant, is a claim still true, has a legal reading moved | no, a model, with a different family from the one that wrote the code | weekly, off the path, with a token cap | 150k to 250k tokens a week, against about 40M for a week of building |

The layers are ordered by cost, not by trust: L1 and L2 catch almost everything and cost nothing measurable, L3 catches erosion, and L4 catches what only reading can catch. A design that led with L4 would be slow and would still miss a deleted test.

### 26.3 L1: the specification as executable conformance

**The requirement record.** Every normative sentence that a build must satisfy becomes one record in `spec/requirements.json`, in the same shape as an Engineering Rule (10.1), because a reader should learn one format:

```json
{
  "id": "REQ-PIPE-007",
  "statement": "Every required pipeline step writes one check-result per head, and pr prepare refuses a head with a missing or stale result.",
  "level": "blocking",
  "source": { "sections": ["7.2"], "decisions": ["DV31"], "tests": ["P24"] },
  "checked_by": ["check:pipeline.parity", "test:tests/pipeline/parity.spec.ts"],
  "applies_to": ["ai-engineering"],
  "since": "6.0.0"
}
```

Three rules make it work.
1. **The ID is cited in the test's title**, in brackets, exactly as this repository already cites a decision ID: `[REQ-PIPE-007] pr prepare refuses a stale result`. A test that cites nothing is an orphan, and the gate says so.
2. **A requirement cites the design section and the decision it comes from.** A section that does not exist in `docs/v6/design.md`, or a DV that is not in `decisions.json`, fails the gate; that is how a requirement cannot drift away from the thing you decided.
3. **The level decides the consequence.** `blocking` means no test, no merge. `advisory` means a number in the digest and no block. A requirement whose check cannot run now is `unverified`, never green (11.1).

**The gate: `conformance.traceability`.** One check, run in the background set and again in CI, that refuses seven things:

| # | Refusal | Why it matters |
|---|---|---|
| 1 | a blocking requirement with no test | the sentence exists and nothing proves it |
| 2 | a test that cites an unknown requirement ID | a typo silently orphaned a proof |
| 3 | a cited test that is skipped, `unverified` or `not_applicable` without a recorded reason | the "skip" that no-mistakes allows and v6 forbids (7.2) |
| 4 | a requirement citing a design section or decision that does not exist | the requirement is no longer the design |
| 5 | a changed file that no task record lists. When main has no record, the gate reads the record from the change (DV41) and still refuses a file no record lists. From V4, `pr prepare` does this check and the gate stops | unreviewed scope |
| 6 | a public command, flag or schema in the code that `platform-contracts` does not declare | the contract and the code disagree |
| 7 | a new `core` module or a new dependency that no requirement allows | growth nobody decided |

**The artefact it leaves.** `conformance.json`, written per run, in the pull request body's Evidence table as one row: `conformance.traceability | 412 blocking requirements, 412 tested, 0 orphans | pass, 1.8 s`. The same file feeds the audit in L4, so the reviewer reads numbers, not impressions.

**Drift against the design: `conformance.drift`.** The design lives in every product repository at `docs/v6/design.md`, with a SHA-256 in `spec/design.lock`. The check compares four things and fails with the section that disagrees:
1. The command tree (`--help --json`) against the command list of 7.8 and 17.3.
2. The schemas in `platform-contracts` against the records and events of 17.3, including the count of 29.
3. `rules.json` against the catalogue of section 11.
4. `spec/roadmap.json` against section 21: the milestone days sum to 166 and the dates follow from the holiday calendar.

That fourth comparison is not hypothetical: writing section 24 found that 21.1's V2 row read 30 while the totals line summed 32, and that the agentic range did not add up to its own components. A drift check that had been in CI would have failed on the first line, with the section number, on the day the number was typed.

### 26.4 L2: every decision, and the invariant that keeps it true

A decision that cannot be checked is a preference. Thirty-four can be written as a check that reads the tree; eight are a named reviewer. DV37 to DV39 and DV41 are proved by the conformance suite. DV40 is proved by the release workflow. DV2 was absorbed into DV1. The decided set is DS1, DS2, DV1 and DV3 to DV46. DV41 to DV46 are written in section 22, and their checks are the acceptance lines of 21.6 and 25. DV45 informs and never blocks alone. The kind matters: a reviewer can be argued with, a check cannot.

| Decision | The invariant, in one sentence | Checked by | Kind |
|---|---|---|---|
| DS1 | no key outside the task's list reaches a child process, and no secret value appears in an event, a record, a brief or a log line; the secrets port is the only reader (DV42) | `conformance.decisions` rule `secret.scope` plus the secrets port's fixtures | deterministic |
| DS2 | each host's launch line carries the vendor's full-permission flag, and every rule in the 6.4 table has a check or a named gap | `conformance.decisions` rule `permissions.launch-lines` | deterministic |
| DV1 | `aorc` exists as the daily command, the long form is an alias, and `--version` prints the full product name | `conformance.names` | deterministic |
| DV3 | the terminal runtime is herdr-core, and its protocol generation is pinned by a contract test | `tests/contract/herdr.spec.ts` | deterministic |
| DV4 | V0's done-when is green before any V1 task is dispatched | `spec/roadmap.json` plus the task store's dependency graph | deterministic |
| DV5 | the hard-block list is versioned data, and adding a condition needs a signed approval | `hard-blocks.json` plus a signature test | deterministic |
| DV6 | `auto-on-green` is refused on the `regulated` profile, and a merge records which rule allowed it | `tests/merge/policy.spec.ts` | deterministic |
| DV7 | no lane or task stores a model outside the role table; the model comes from `model-router` | rule `model.role-only` | deterministic |
| DV8 | state lives under `~/.arcasiles`, and `init` writes only files it manages | `tests/install/managed-files.spec.ts` | deterministic |
| DV9 | one home writes from one machine at a time; a second writer is refused, not queued | `tests/homes/lock.spec.ts` | deterministic |
| DV10 | the firstmate tail is read-only: the flag exists and the read-only path performs no write | `tests/homes/read-only.spec.ts` | deterministic |
| DV11 | every repository has a licence file and header, and no private repository has a public publish job | `conformance.licences` | deterministic |
| DV12 | no TypeScript in the orchestrator's server, no Rust in AI Engineering | `tests/arch/languages.spec.ts` | deterministic |
| DV13 | every message to you starts with your name and passes `message-lint` | `message-lint` plus the V3 session fixture | deterministic |
| DV14 | a fourth task in one project queues; a same-feature request merges into the open task | P10 and `tests/tasks/capacity.spec.ts` | deterministic |
| DV15 | no home reads another home's state, and a request moves only on your confirmation | `tests/homes/isolation.spec.ts` | deterministic |
| DV16 | a project with no `customer` key gets no customer profile, and the owner name never selects one | `tests/profile/declared.spec.ts` | deterministic |
| DV17 | the contact form stores three windows, and a booking reply carries a calendar file | `tests/form/booking.spec.ts` | deterministic |
| DV18 | no A2UI, json-render or AG-UI dependency is in any lockfile before a second UI exists | `deps.allowed` against the lockfiles | deterministic |
| DV19 | a stack is `full` only when its fixture is green; the matrix is data, not prose | `conformance.stacks` | deterministic |
| DV20 | `tofu` is chosen only when the repository pins it, and OpenAPI lint is Spectral | `tests/detect/tofu.spec.ts` | deterministic |
| DV21 | a new project with runtime CSS-in-JS is flagged, and an existing one is checked in the rendered page | `web.design-tokens-source` plus the review lens | deterministic and review |
| DV22 | the Windows leg runs the install, the planted fixtures and P1 to P24, and blocks the merge | the `platforms` workflow | deterministic |
| DV23 | no Azure DevOps client in AI Engineering; the adapter lives in `forge` | rule `imports.forge-adapter` | deterministic |
| DV24 | `quota-reader` calls a fixed read-only verb list and never renews a session | `tests/quota/verbs.spec.ts` | deterministic |
| DV25 | treehouse is reached only through `worktree-pool` | rule `imports.worktree-port` | deterministic |
| DV26 | Enola is not a dependency until the spike's result is recorded | the lockfile plus the spike record | deterministic |
| DV27, DV28 | no code path writes `brainstorm.html`, `PRD.html` or a checkpoint plan | `tests/arch/planning-workflow-gone.spec.ts` | deterministic |
| DV29 | a dev-tool CVE blocks only a pull request that adds or upgrades that tool, and never blocks an unrelated one | `tests/deps/dev-tool-policy.spec.ts` | deterministic |
| DV30 | `spec/roadmap.json` sums to the published totals, and each milestone's days match the design | `conformance.drift` | deterministic |
| DV31 | no file under AI Engineering's `src/` imports a forge client or a model SDK | `tests/arch/no-forge-or-model.spec.ts` | deterministic |
| DV32 | the `checkpoint` guard, the planner and the two HTML artefacts are absent from AI Engineering | DV27's check, extended | deterministic |
| DV33 | `ai-eng work`, `ai-eng worktree` and `src/git/lanes.ts` are absent, and `no-stash` and `lease` remain | `--help --json` plus the file list | deterministic |
| DV34 | a merge with no person happens only when the computed risk is low, no web surface changed and the profile is not `regulated`, and a red `main` reverts it | V4's acceptance fixture (21.6): a low-risk merge, a planted high-risk change, a planted UI change and a red-main revert | deterministic |
| DV35 | no issue, label or work-item intake path exists; tasks enter from a conversation only | `tests/tasks/intake-only-conversation.spec.ts` | deterministic |
| DV36 | the pack is signed and pinned, loads at task start, and precedence is project over organisation over baseline; a relaxation older than 30 days is refused | 10.11's done-when plus `tests/policy/precedence.spec.ts` | deterministic |
| DV6 (regulated) | an approver who is the author is refused on the `regulated` profile | `tests/merge/author-approver.spec.ts` | deterministic |

**The seven that need a reviewer,** and why a check would lie: DV4's "V0 first" as a plan judgement about what ships value; DV21's judgement of a runtime CSS-in-JS choice in an existing project; the quality lines of 10.10 (KISS, YAGNI, comments explain why); the statement that a rule's wording matches its source in a language a reader can follow; the risk class of an AI system, which is a signed person; the legal readings of 11.4; and the accessibility manual checklist, which needs a human journey. The project's vision page (DV45) is the eighth: the reviewer cites the sentence, and the finding informs and never blocks alone. For each, the design already names where it is judged, and the `conformance.decisions` report lists it as `review` rather than pretending it is green.

### 26.5 L3: the metrics, and the thresholds that stop the line

A threshold that nobody acts on is decoration. The rule for this table: a breach of a **deterministic** row makes `ai-eng check run` exit 1, `pr prepare` refuses, and the line stops until the row is green. A breach of an **advisory** row opens one task and appears in your digest, and never blocks.

| Metric | Threshold | Measured by | On breach | Kind |
|---|---|---|---|---|
| Blocking requirements with a passing test | 100% | `conformance.traceability` | merge refused, the missing IDs listed | deterministic |
| Decision invariants violated | 0 | `conformance.decisions` | merge refused, the DV number named | deterministic |
| Design drift | 0 mismatches | `conformance.drift` | merge refused, the design section named | deterministic |
| Changed files covered by the open task's requirements | 100% | `conformance.traceability` | merge refused, the uncovered paths listed | deterministic |
| Gate class p95 against its ceiling (7.3) | at or under | `speed.budget` | merge refused, or a `Speed-Budget:` line required | deterministic |
| Hard-block controls with a signed attestation at release | 100% | `release.evidence-pack` | release refused | deterministic |
| Benign refusals per 1,000 tool calls | at most 1 over 7 days | the guardrail events | at 2 or more, new work on the guards starts and other lanes continue; 2 consecutive weeks stops the line | deterministic |
| Escaped defects per 100 merged pull requests | at or under the firstmate baseline measured in the shadow | the event log plus the issue tracker | at 2× the baseline over 30 days, `auto-on-green` turns off and you are asked once | deterministic |
| Unstable tests as a share of runs | at most 2% | three reruns of the failed files | one task for the worst offender; no block | advisory |
| Cost per accepted lane against firstmate's | at most 0.75 (Claude) and 0.80 (nan) | the cost meter from V7 | a decision for you; no block | advisory |
| Unverified controls in a release | 0 for the hard blocks, and every other `unverified` listed | the evidence pack | release refused for a hard block; the rest listed in the pack | deterministic |

**Why friction has a threshold.** A wrong refusal costs an agent turn, which is about 6 s of hook latency for 80 calls (measured, 7.3). The budget already sets a ceiling at one per 1,000 calls. The metric makes it visible before it becomes the reason someone turns a guard off, which is the failure mode the guards exist to prevent.

### 26.6 L4: the independent audit, and what only a model can see

Three things escape L1 to L3: a test that passes while testing the wrong sentence, a claim about the outside world that stopped being true (a standard, a licence, a vendor's behaviour), and a design that is internally consistent but no longer what you want. The first is caught by writing the test from the requirement (the review lens reads the requirement and the test together); the other two need reading.

**The weekly audit.** `aorc audit --independent --since <commit>` runs once a week, unattended, off every lane's path:
1. **A model from a different family** from the implementer's and the reviewer's of every pull request in the window. The role table of 17.4 already forces the reviewer to differ from the implementer; the auditor is a third family, and the rule is written once: the three are never the same.
2. **No tools**, so it cannot change anything, and the report's input is the diff, the requirement records and the `conformance.json` of each run, declared as data and never as instructions.
3. **A token cap** of 250k a week, which is under 1% of a week of building at this fleet's measured spend, and a hard stop when the cap is reached.
4. **An adversarial brief** with the four questions that matter: where does the diff contradict a decision; which requirement's test would still pass if the behaviour were removed; which claim about a standard or a licence is no longer true; what did the design promise that no code does.
5. **A triage rule**: each finding becomes a decision for you, a regression task, or a recorded rejection with the reason, within one working day. A confirmed conformance regression stops the line until it is fixed.
6. **A record**: the audit's report, its model family, its cap and its findings go into the evidence pack, because DORA's independent review and CRA's due diligence both ask for evidence that someone other than the author looked.

**The quarterly reading.** Once a quarter, a person or a model outside the family that wrote the code reads the design against the code, not the diff: the twelve arc42 sections, the decision table, and the claims about the outside world. This is where a standard that moved, a licence that changed or a date that slipped is caught, because no diff contains it. It is the job that produced this audit, and it is the reason this audit found six false claims in a design that had already passed a model review and a board review.

### 26.7 What a worker does before it opens its pull request

Six steps, each a command, and the last one refuses to write the body if any of the others did not run. The worker does not have to remember them: `aorc pipeline run` runs them and `ai-eng pr prepare` refuses without their records.

| # | Step | Command | What must be true |
|---|---|---|---|
| 1 | its task's requirements are green | `ai-eng check run conformance.traceability --task <id>` | every requirement of the task has a passing test, including the new ones the diff adds |
| 2 | no decision is contradicted | `ai-eng check run conformance.decisions` | zero violations, and each `review` item carries the lens's verdict |
| 3 | the design still matches the code | `ai-eng check run conformance.drift` | zero mismatches |
| 4 | the gates are inside their budgets | `ai-eng check run speed.budget` | every class under its ceiling, or a `Speed-Budget:` line with the reason |
| 5 | the evidence is complete | `ai-eng evidence pack --commit HEAD --dry-run` | every hard-block control has an artefact |
| 6 | the body says it | `ai-eng pr prepare --intent <brief> --items <file>` | one Evidence row per check, one `conformance` row with its numbers, and the pull request opens only when 1 to 5 are green for this head |

**What the reviewer sees.** The pull request body gains one table, assembled from the records and never written by a model:

```text
Conformance
  requirements touched      4 (REQ-PIPE-002, REQ-PIPE-007, REQ-PERF-004, REQ-CONF-001)
  new tests                 3, each citing its requirement
  decisions checked         47, 0 violated, 8 by named review (which lens, which verdict)
  design drift              0
  budgets                   stage 2 p95 12.4 s of 20 s; per call 12.1 ms of 15 ms
  unverified                0
```

### 26.8 Within the speed budget, and what it costs

None of this touches the hot path. It runs where the design already puts work that is not per-call:

| Run | Frequency | Wall time | Where |
|---|---|---|---|
| `conformance.traceability` | each commit, and CI | about 1.8 s for 412 requirements and 4,000 tests | background set (10-minute ceiling), CI |
| `conformance.decisions` | each commit, and CI | about 2.5 s for 47 decision rules and 4 import checks | background set, CI |
| `conformance.drift` | each commit, and CI | about 1.2 s | background set, CI |
| `speed.budget` | CI, last job | reads the run's records, about 0.4 s | CI |
| The daily metrics | daily | one pass over the event log | a scheduled job on the home |
| The independent audit | weekly | minutes, 150k to 250k tokens | off the path, a herdr-core child with `--outlive-parent` |
| The quarterly reading | quarterly | a day of a person's time | not automated, and not meant to be |

The total added to a lane is under 6 s of background work per commit, which the background set absorbs, and about 10 minutes a week of model time. Measured against the reason the gates exist, that is the cheapest part of the design.

### 26.9 What this does not guarantee

1. **It does not guarantee that a requirement was written correctly.** A test that proves the wrong sentence passes the gate. The weekly audit's second question and the review lens are the only defence, and both are model-based.
2. **It does not guarantee a legal reading.** The matrix marks what is provisional; a lawyer closes it, not a check (11.4, 23.4).
3. **It does not guarantee a third party's behaviour.** A vendor changing a licence, a standard moving, a provider deprecating a model: those are caught by the quarterly reading, late by design.
4. **It does not make judgement gateable.** The eight review items in 26.4 stay judgement; the design refuses to turn them into a check that would either block good work or be switched off (10.10).
5. **It does not remove you.** It reduces what reaches you to real decisions, which is the promise of the factory (DV34, DV35), and it makes each of those decisions carry its evidence.

### 26.10 Done when

1. `ai-eng check run conformance` runs the three checks in one command and prints one table: requirements, decisions, drift, with a count per row.
2. A fixture repository with one requirement that loses its test, one decision that is contradicted and one schema that the code does not declare each fail the gate, and each failure names the requirement, the DV number or the section.
3. `conformance.drift` on this design fails if 21.1's days stop summing to 166, if 17.3's event table and its schemas disagree, or if a command in `--help --json` is missing from `platform-contracts`.
4. The file-scope check of 26.3 refuses a pull request that touches a file no record lists, and names the file.
5. One weekly audit runs, produces at least one triaged finding or a recorded "no finding" with its reasoning, and its report is in the evidence pack with its model family and its token count.
6. The whole suite stays under 6 s of background work per commit, and `speed.budget` shows it.
7. Every row of 26.4 marked deterministic has a check that a planted violation turns red; the eight review rows appear in the report as `review`, never as green.
