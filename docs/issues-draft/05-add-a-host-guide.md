# Write the guide to adding a host

Labels: `good first issue`, `docs`

## What is wrong

Ten hosts are listed, and each one is a few lines in `src/surfaces/surfaces.json`, a carrier template, and a probe. Nothing explains the steps, so adding an eleventh host means reading the registry, the adapters and the tests until the pattern shows. `CONTRIBUTING.md` says where code lives and nothing about hosts.

## What to do

Write `docs/adding-a-host.md`, in plain words for someone who has not read the code:

1. What a host entry holds, field by field, using two real entries as examples (an enforced one such as `cursor`, and an advisory one such as `zed`).
2. Where the carrier template lives and how it is rendered per operating system (`src/surfaces/adapters.ts`).
3. What a probe must show before a host may be called enforced, with the capability matrix as the example.
4. Which tests to run: `bun test tests/surfaces.spec.ts` and `bun test tests/docs-lint.spec.ts`.

Add the new file to the `docs/` list in `FILEMAP.md` and link it from `CONTRIBUTING.md`.

## Done when

Someone who has never opened the repository can list the files they would touch to add a host. `bun test` passes.

## Where to look

`src/surfaces/surfaces.json`, `src/surfaces/adapters.ts`, `docs/surface-capability-matrix.md`, `CONTRIBUTING.md`.
