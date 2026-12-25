# Give each open row on the misses page a repro that runs in a fresh clone

Labels: `good first issue`, `tests`, `docs`

## What is wrong

[What this misses](../what-this-misses.md) lists the ways past ai-eng that are still open. Several of them (`M-09`, `M-21`, `M-24`, `M-25`) cite code or a document, which a reader has to interpret, instead of a command that anyone can paste.

## What to do

Pick one open row and write a single command or a short script that a stranger can run in a fresh clone and that prints what the row claims. Examples of the shape we want:

- `M-09`: print the `PreToolUse` matcher from `templates/settings.claude.json.tpl` and show that no name starting with `mcp__` matches it.
- `M-25`: send the chain a call with a tool name it does not know and show that it runs with no guard asked.

Then put the command in the row's evidence cell. If you want a script file, put it under `scripts/evasions/` and describe it in `TREE_DESCRIPTIONS` in `scripts/filemap.ts`, then run `bun run filemap` — that block of `FILEMAP.md` is generated, and editing it by hand fails `tests/filemap.spec.ts`.

## Done when

The row names a command, you ran it, and the pull request pastes what it printed. `bun test` passes, including `tests/docs-lint.spec.ts`.

## Where to look

`docs/what-this-misses.md`, `templates/`, `src/payload.ts`, `src/chain/mod.ts` (`TABLE`).
