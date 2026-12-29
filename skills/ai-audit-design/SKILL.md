---
name: ai-audit-design
description: >-
  Use when a web page or app screen must be checked before people see it, or its
  visual defects found and fixed: contrast, overlap, alignment, small targets,
  clutter, repeated facts, unclear hierarchy. Works with any brand guide, or none.
  Not for choosing a brand's look (ai-design-md-planner) or writing its text (ai-write).
license: Apache-2.0
---

> **This runbook holds no programs or page templates.** Before the first step that uses
> `templates/research.html.tpl`, fetch this skill at the commit it was built from:
>
> ```sh
> dir="$(mktemp -d)"
> git -C "$dir" init -q
> git -C "$dir" fetch -q --depth 1 https://github.com/arcasilesgroup/ai-engineering.git 36af39d4fc718713cc014739db533a6f75bdf3d9
> git -C "$dir" checkout -q FETCH_HEAD
> ```
>
> Those files are then under `$dir/skills/ai-audit-design/`. Run a program with `node`, never by its path alone.

# ai-audit-design

Measure the built page, judge what a machine cannot, then fix. The rules hold for every website.

## 1. Find the project's design guide

Read `AGENTS.md` for the design guide it names. With none named, take the first that exists:
`.ai-engineering/DESIGN.md`, then `DESIGN.md`.
If a guide AGENTS.md names cannot be opened, say its name, try the next source, and never
treat the project as having no guide in silence.
A statement in the guide's text counts as well as a row in its exceptions table.
With no guide, every rule below holds and the report says so; offer ai-design-md-planner.

- Where the guide states something else, the guide wins. Where it is silent, these rules hold.
- The guide never wins on accessibility, a measured floor or a true fact: it cannot lower a step 2
  error or allow an invented fact.
- A difference the guide does not state is a finding, not a style.

## 2. Measure

Serve the built page, never a hot-reload server. If the project declares an `a11y`, `web:floor` or
`web-floor` script, run it too; these rules always run the design pass:

```bash
bunx @arcasiles/web-quality@1.3.0 --design --base http://127.0.0.1:4399 \
  --routes / /about --widths 320 390 820 1440 --json before.json
```

`web-floor.config.*` carries the base, routes, widths, a `storageState` path for pages behind a
sign-in and each allowed exception's check, place and reason; a flag overrides only the field it
names. That state file holds session cookies: gitignore it and never commit it. Errors are
floors: fix them. Design finds are
warnings: fix them, or cite the line of the guide that allows them. If the engine cannot run, say
so and stop. [reading.md](references/reading.md) names shapes that look like defects and are not.

## 3. Judge

Grade each screen heavy, light or none. Leave a good screen alone.

**Say less**
Rules 1, 2, 3, 5, 7, 9, 14, 18 and 22 (one fact per page, nothing a person
would not miss, numbers someone can act on, hidden sections that do not apply,
one dominant element, main content above the fold, a control beside what it
changes, a summary before long lists, and a component reused on every sibling
page) are already in Infinitary's Clean UI: open the clean-ui skill.

4. A badge marks an exception, never the normal case.
6. A field has one label. A line under it is only for an error; "optional" goes in the label.

**Lead the eye**
8. The page is simple, with one strong anchor, not bland.
10. Colour carries meaning.
11. An icon matches its meaning. Never the sparkles icon.
12. A brand, tool or integration shows its logo instead of its name.

**Use the space**
13. Text uses the shared page container, with no extra maximum width.
15. Monospace is for code, commands and identifiers. Menus and numbers use the text face.
16. Charts use straight lines and square marks, and show lone points.

**Behave**
17. The whole row is clickable, with a cue before hover.
19. One skeleton, shaped like the final layout. No empty flash while loading.
20. No dialog opens another.
21. Tabs and filters live in the address.

**For a large redesign**
23. Study real apps that solve the same job.
24. Draw three different structures and wait for a choice.
25. Before showing, critique your screen and delete more.

## 4. Fix and prove

Fix in this order: floors, removals, hierarchy, space, behaviour. One change per commit;
[fixes.md](references/fixes.md) has the patterns. Run again with `--baseline before.json`, and show
before and after at the widths that changed. Capture tall pages in bands.

## 5. Report

One line per find: rule, page, picture, heavy or light, and what a person gains. Name the guide used,
the exceptions it allowed and the screens left alone. Render it with the artifact design system in
[artifact-design.md](references/artifact-design.md). Copy `templates/research.html.tpl` and fill its sections; write no CSS and no script.
In a repository with `.ai-engineering/`, save it as `.ai-engineering/design/audits/NNN-name.html`.

PDF, Word and slide files: [accessibility-checklist](references/accessibility-checklist.md).

## Lifecycle

Lane: full
Trigger: ui
Trigger kind: path
Trigger when: **/*.tsx, **/*.jsx, **/*.css, **/*.scss, **/*.sass, **/*.less, **/*.vue, **/*.svelte, **/components/**, **/tailwind.config.*
Trigger excludes: docs/**, .ai-engineering/**
Writes: .ai-engineering/design/audits/NNN-name.html
Read by: the human, the milestone gate
Dies: immune while a permanent governor cites it; doctor --gc after older_than when nothing cites it
Next: none
