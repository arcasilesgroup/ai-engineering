# The web UI fixture

Two project trees that differ by exactly two defects: a raw hex the palette does not declare,
and a button with no accessible name. Each tree is what a governed web repository looks like at
its root — an `index.html` and a DTCG `tokens.json`, and no `web-floor.config.*`. The suite in
`floor.browser.ts` proves both halves: the sound tree passes and the planted tree fails on
`tokens` and on `axe`, with the message a person reads.

| Path | What it is |
|---|---|
| `sound/index.html` | a page that breaks nothing: every colour comes from `tokens.json`, the button carries its accessible name |
| `planted/index.html` | the sound page with two edits: `.notice` paints `#4b5563`, a colour `tokens.json` does not declare, and the button lost its `aria-label` |
| `sound/tokens.json`, `planted/tokens.json` | the same palette, in the DTCG 2025.10 shape the floor reads |

`ai-eng init` in either tree writes the accessibility job by detection alone, and that job
measures a copy of the tree with `--dir <copy> --tokens tokens.json`: the root `index.html` is
the page, and the root `tokens.json` is the palette. `tests/ci-template-pins.spec.ts` reads
those arguments off the generated job, and the browser suite measures the same way. Without a tokens file the job
still runs every other check, but a raw hex is not a finding: the colour check needs a palette
to compare against.

From the repository root:

```bash
# 0 problems
(cd packages/web-floor/tests/fixtures/web-ui/sound && bun ../../../../src/cli.ts --dir . --tokens tokens.json)

# exits 1, naming both defects
(cd packages/web-floor/tests/fixtures/web-ui/planted && bun ../../../../src/cli.ts --dir . --tokens tokens.json)
```
