# Skills

`ai-eng init` and `ai-eng update` install every skill from `skills/`, with its resources.
They write the skill files and never run them. Attribution for upstream skills travels with
them: [NOTICE.md](../NOTICE.md) and [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

Each skill works on its own, with any coding agent. None needs another one to run first, and
none plans the whole change for you: your coding agent does that.

## Which change calls for which skill

A **path** trigger is read from the diff. A **judgment** trigger is not, so the agent asks you.

| Trigger | Kind | Skill | Fires when |
|---|---|---|---|
| `ui` | path | `ai-audit-design` | the diff touches TSX, JSX, CSS, SCSS, SASS, LESS, Vue, Svelte, components or the Tailwind config, outside `docs/` and `.ai-engineering/` |
| `security` | path | `ai-security` | the diff touches auth, sessions, crypto, secrets, SQL, migrations, dependency manifests, `.github/workflows/`, `src/chain/` or `src/guards/` |
| `open-questions` | judgment | `ai-research` | the work has open questions, or depends on an external API or version |
| `arch-change` | judgment | `ai-architect` | the work adds a subsystem, or changes a layer contract or a dependency direction |
| `public-interface` | judgment | `ai-write` | the diff changes a public interface, a documented behavior or a command shown in the README |

## As Infinitary runbooks

Eight of the skills, the Engineering Rules and a web page check can also be added to
Infinitary, or an app built on it, without `ai-eng`. Ask your first mate to add a runbook from
one of these git addresses, then choose Add it on the card:

| Runbook | What it holds | Git address |
|---|---|---|
| Writing and documents | `ai-write`, `ai-audit-docs` | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/writing-and-documents` |
| Design and web | `ai-audit-design`, `ai-geo-seo` | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/design-and-web` |
| Security and load | `ai-security`, `ai-stress-test` | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/security-and-load` |
| Advice and backlog | `ai-architect`, `ai-triage` | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/advice-and-backlog` |
| Arcasiles Engineering Rules | the rules by topic | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/arcasiles-engineering-rules` |
| Web page check | `web-page-check` | `https://github.com/arcasilesgroup/ai-engineering.git#origin/runbook/web-page-check` |

- `skills/` is the one source of the first four. `scripts/runbooks.ts` rebuilds each branch
  when its source, the script, the version or a licence file changes on `main`; never edit a
  branch by hand.
- The Engineering Rules runbook is `templates/infinitary/runbook/`, which
  `ai-eng rules infinitary --out templates/infinitary` writes from the pinned `@arcasiles/engineering-rules`. The web page
  check is `runbooks/web-page-check/`. Both are advice: neither stops a task or a merge.
- Each runbook has its own switch in Settings, Runbooks, so one can be turned off alone.
- Infinitary refuses an id it already holds from another place. Remove a runbook you added
  from a local folder before you add it from its git address.
- A runbook holds no programs or page templates, because Infinitary refuses them. A skill
  that needs one fetches it from this repository at a pinned commit and runs it with `node`.
- Where Infinitary's Clean UI runbook already says something, the copy points to it
  instead: rules 1 to 3 for screen text in `ai-write`, and rules 1, 2, 3, 5, 7, 9, 14,
  18 and 22 of the 25 questions in `ai-audit-design`.
- To take a newer version, ask your first mate to add the same address again.

## All 21 skills

| Skill | What it does |
|---|---|
| `ai-architect` | Advises on approach, stack, cost and prior art before the build starts |
| `ai-audit-code` | Finds the simplest solution that works: least code, fewest dependencies |
| `ai-audit-design` | Finds the project's design guide, measures the rendered page with `@arcasiles/web-quality`, judges it by that guide and, where the guide is silent, 25 general rules, then fixes what it found; no guide lowers accessibility or a true fact |
| `ai-audit-docs` | Checks the docs against the repository: dead links, false claims, stale versions |
| `ai-debug` | Names the root cause at `file:line` and writes the failing check before the fix |
| `ai-design-md-planner` | Writes a `DESIGN.md` design system and lints it with the official CLI |
| `ai-explore` | Answers "where does this live", with `file:line` evidence |
| `ai-geo-seo` | Gets a product found, quoted and recommended by search engines, answer engines and agents; hands account steps to a person with exact URLs |
| `ai-issue-report` | Drafts a bug report locally, with sensitive fields removed; sends nothing without your yes |
| `ai-note` | Saves a hard-won finding as committed Markdown, stamped so staleness shows |
| `ai-prototype` | Builds a clickable single-file HTML prototype of a screen or flow |
| `ai-read-docs` | Reads the current docs before you depend on external or versioned behavior |
| `ai-refresh-project` | Aligns `AGENTS.md`, the docs, the governance files and the branches with the tree |
| `ai-research` | Answers from outside the repository with numbered sources, or marks a claim `[unsourced]` |
| `ai-review-ui` | Screenshots the live UI and its prototype, then compares them |
| `ai-security` | Runs a six-phase security audit; the finder never verifies its own findings |
| `ai-stress-test` | Finds the load that breaks the system |
| `ai-test-planner` | Plans and writes tests from the bottom layer up |
| `ai-triage` | Ranks one GitHub or Azure DevOps backlog in a read-only report, and in the Infinitary app files each new fault of your projects as one task once a day |
| `ai-verify` | Checks finished work at the right depth and returns a verdict with evidence. Its lanes are in `skills/ai-verify/lanes/` |
| `ai-write` | Writes a README, wiki page or API doc verified against the tree, edits drafts so they read like their writer and not like AI, and writes screen text (buttons, labels, errors, empty states, tooltips) that follows its interface rules |

Seven skills left after version 5.1.0. [D-030](../DECISIONS.md#d-030-the-planner-leaves-and-21-skills-stay)
names each one and says what does its job now.
