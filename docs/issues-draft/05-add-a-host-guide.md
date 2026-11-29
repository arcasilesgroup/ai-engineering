# Hosts: say what the adding-a-surface guide leaves out

Labels: `good first issue`, `docs`, `hosts`

## What is wrong

[`docs/global-carriers.md`](../global-carriers.md#adding-a-new-surface) already lists the four pieces a new surface needs: the declaration in `src/surfaces/surfaces.json` and `bun scripts/surface-docs.ts` after it, the `carrierFiles(id, scope)` case in `src/surfaces/adapters.ts` with the `surfaceCanGovern` rule, a template under `templates/`, and a load proof. Three things a stranger still cannot answer from it: what each field of a registry entry means, how the hook line is rendered per operating system, and which tests to run.

## What to do

Extend that section in `docs/global-carriers.md`. Do not write a second guide beside it, and do not repeat the four steps it already has.

1. A field-by-field anatomy of an entry, using `cursor` (enforced, one settings carrier) and `zed` (advisory, no carrier) as the two shapes people will meet. Ten hosts are listed across nine entries, because the two Copilot hosts share one.
2. How the hook line is rendered per operating system: `withLauncher` in `src/surfaces/adapters.ts`, and what `EXIT_STATUS_DEFAULT` and `KEEP_EXIT_STATUS` put around the `PreToolUse` call on Windows (`src/install.ts:85-94`).
3. Which tests to run: `bun test tests/surfaces.spec.ts` and `bun test tests/docs-lint.spec.ts`.

## Done when

That one section is enough to add a surface: someone who has never opened the repository can name the fields they would add and the tests they would run, without opening the adapters to find out. `bun test` passes.

## Where to look

`docs/global-carriers.md`, `src/surfaces/surfaces.json`, `src/surfaces/adapters.ts`, `src/install.ts`, `docs/surface-capability-matrix.md`.
