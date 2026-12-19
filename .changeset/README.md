# Changesets

This repo uses [changesets](https://github.com/changesets/changesets) to version
the `ai-engineering` npm package and generate CHANGELOG.md entries.

## When you need a changeset

Every PR that changes user-visible behavior (CLI, guards, skills, templates) ships
with one changeset file. Docs-only or test-only PRs do not need one.

## How to add one

```bash
bun run changeset
```

Pick the bump type and follow the release flow in
[Changesets and releases](../CONTRIBUTING.md#changesets-and-releases).
Write the summary in one sentence; the version PR merges it into CHANGELOG.md.
