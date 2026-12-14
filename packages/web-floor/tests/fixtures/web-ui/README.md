# The web UI fixture

Two pages that differ by exactly the two defects a governed web repository must not be able
to commit, and one palette both pages are measured against. The suite in
`floor.browser.ts` proves both halves: the sound page passes and the planted page fails on
`tokens` and on `axe`, with the message a person reads.

| Path | What it is |
|---|---|
| `sound/index.html` | a page that breaks nothing: every colour comes from `tokens.json`, the button carries its accessible name |
| `planted/index.html` | the sound page with two edits: `.notice` paints `#4b5563`, a colour `tokens.json` does not declare, and the button lost its `aria-label` |
| `tokens.json` | the palette, in the DTCG 2025.10 shape the floor reads |

From the repository root:

```bash
# 0 problems
bun packages/web-floor/src/cli.ts \
  --dir packages/web-floor/tests/fixtures/web-ui/sound \
  --tokens packages/web-floor/tests/fixtures/web-ui/tokens.json

# exits 1, naming both defects
bun packages/web-floor/src/cli.ts \
  --dir packages/web-floor/tests/fixtures/web-ui/planted \
  --tokens packages/web-floor/tests/fixtures/web-ui/tokens.json
```

The fixture is a web UI without a `web-floor.config.*`: `ai-eng init` in a tree that holds
this page writes the accessibility job by detection alone. That is why the pages live here
rather than in a configuration this fixture would have to carry.
