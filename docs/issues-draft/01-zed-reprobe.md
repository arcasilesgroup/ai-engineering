# Zed: re-probe the host and make our two version numbers agree

Labels: `good first issue`, `docs`, `hosts`

## What is wrong

We say Zed cannot refuse a tool call, so `zed` is advisory. That claim is dated, and the repository gives two different Zed versions for it:

- `docs/surface-capability-matrix.md:38` says `zed 1.28.1`.
- `src/surfaces/surfaces.json` (the `zed` entry, `loopEvidence` and `note`) says `zed 1.19.2`, probed 2026-09-11 and 2026-09-14.

Both cannot be the version we probed. The claim "its extension API cannot intercept a tool call" may also have changed since.

## What to do

1. Install the current Zed and read its extension documentation and `zed --help`.
2. Check whether anything lets an extension or a setting intercept an agent tool call before it runs.
3. Update the `zed` entry in `src/surfaces/surfaces.json` and the row in `docs/surface-capability-matrix.md` with the version you used, the date, and what you found. If Zed now has a hook, say so in the issue instead of editing the claim, and we will plan the adapter.
4. Run `bun scripts/surface-docs.ts`: it rewrites the README's host lines and the configuration table from that file.

## Done when

- One Zed version appears in both files, with the probe date.
- `bun test` passes, including `tests/docs-lint.spec.ts`.
- The pull request says what you ran and what it printed.

## Where to look

`src/surfaces/surfaces.json`, `docs/surface-capability-matrix.md`, `scripts/surface-docs.ts`, and the row `M-11` in [What this misses](../what-this-misses.md).
