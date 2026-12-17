# @arcasiles/web-floor

The web quality floor: a deterministic engine that measures a rendered page and reports what
it measured. No model, no telemetry, no opinion about your design; the only requests it makes
are the pages it measures and the same-origin links on them.

```bash
# every .html below a folder, opened as files
bun packages/web-floor/src/cli.ts --dir dist

# a running build: one route per page
bun packages/web-floor/src/cli.ts --base http://127.0.0.1:4399 --routes / /about /pricing

# the project's own declaration, read when no --dir or --base is given
cat web-floor.config.json   # { "base": "http://127.0.0.1:4399/", "routes": ["/", "/about"], "widths": [390, 1440], "storageState": ".auth/state.json" }
bun packages/web-floor/src/cli.ts --tokens tokens.json
```

Exit codes: `0` nothing to fix — a warning to confirm does not fail the run, `1` one or more
problems, `2` a usage or configuration error, or a page that would not open. Nothing is
waived — every finding names the page, the width, the measurement and the floor it missed.

## The passes

| Pass | What it measures | Floor |
|---|---|---|
| `contrast` | text against the ground actually painted behind it, sampled from a screenshot taken with the glyphs made transparent | WCAG 2.2 AA: 4.5:1, or 3:1 when large (`--aaa` asks 7:1) |
| `links` | every same-origin page link, asked for the answer it gives from an anonymous probe, plus a fragment on the page being measured; another origin is never fetched | no HTTP 4xx or 5xx (a protected 401 or 403 counts as existing), no missing file, and the fragment on an id that page carries |
| `overlap` | glyph rectangles of one run printed over another's | none: any shared paper is a finding |
| `touch-target` | the box a finger actually gets, stretched links included; targets inline in a sentence and undersized targets with a clear 24px circle are exempt, and a native control under 24px is a warning to confirm | WCAG 2.5.8: 24×24 CSS px |
| `alignment` | like containers in one row, by where their first ink starts relative to their own top edge | 1px of tolerance across a row |
| `reflow` | sideways scroll at 320px, with and without WCAG 1.4.12 text spacing; horizontal clipping under `overflow: hidden` | none: a document that scrolls sideways is a finding |
| `tokens` | the colours the page declares, when `--tokens` names a DTCG 2025.10 file; the pass is off without one | every colour the page paints is in the tokens file |
| `vitals` | cumulative layout shift for the load; largest contentful paint reported, never gated | CLS 0 |
| `axe` | axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, at every width and again in forced colours | axe's own thresholds |

`--checks` selects passes; `--widths` defaults to `320 390 820 1440`; `--json out.json` writes
every finding plus the position of every run of text, so `--baseline before.json` can say how
many runs moved since. `web-floor.config.json` (or `.js`, `.mjs`, `.ts`) is read on every run:
its base URL and route list apply when the command line names no target, its widths unless
`--widths` is given, and its optional `storageState` file always. A flag overrides only the
field it names — `--base` still picks up the config's routes and session. The storage state is
the project's own Playwright session — the cookies a signed-in browser carries, never
credentials this engine writes — so keep it out of git and never commit it.

## Why the measurements are these measurements

- **The ground is sampled, not inferred.** A token system cannot predict the colour of a
  photograph under a caption. The screenshot is taken with `-webkit-text-fill-color:
  transparent`, which is paint-only: no box moves, and the crop holds ground and nothing else.
  Each crop's fifth percentile against the ink is used, so grain does not read as a defect and
  a dark patch under a heading still does.
- **Glyph rectangles, not element boxes.** Boxes overlap constantly and mean nothing.
- **Two device pixels per CSS pixel.** At 1×, antialiasing fuses ink and ground into the same
  colours exactly when they are close — the case a contrast floor exists to catch.
- **Bands, never one tall capture.** A tall page times a 2× scale runs past the compositor's
  texture limit and comes back stitched, and every coordinate then points at a pixel it does
  not describe.
- **Pinned chrome is hidden, never unpinned.** `position: fixed` is out of flow: making it
  static puts it back in and pushes the whole document down after the coordinates were
  collected, which reports a misaligned page nobody has.
- **CLS is measured for the load only**, before the page is walked, and LCP is never a gate:
  a shared runner's CPU jitter makes a millisecond budget red on Tuesday and green on Thursday.

## Requirements

- Google Chrome on the machine. The engine drives the system Chrome through Playwright's
  `channel: "chrome"` and downloads no browser, so it works on an air-gapped machine and on a
  CI image that already ships one.
- `playwright-core` and `axe-core` as peer dependencies. In this repository both are root dev
  dependencies. This package is private and never published here: the engine the generated
  `a11y` job runs is `@arcasiles/web-quality@1.0.2`, published to npm from its own repository,
  whose binaries are `web-quality` and `web-floor`.

## Tests

```bash
bun run web-floor:test     # from the repository root
```

The suite measures one sound fixture page and one page per defect — a misaligned row, a small
touch target, two undersized targets with no room between them, an inline anchor stretched
over a small chip, low contrast (including SVG text painted with `fill`), overlapping text, a
layout shift, an image with no alt, a broken fragment, a link to a file that is not there, an
HTTP 404, and a colour the token file does not define — through the package's own interface
in a real browser, plus the two WCAG 2.5.8 exemptions a clean page relies on. Each defect page
is the sound page with exactly one edit, so a passing run proves the defect fires and that
nothing else fired with it.

Two of those pages are committed rather than built in memory: `tests/fixtures/web-ui` holds a
sound tree and the same tree with a raw hex and an unlabeled button, each an `index.html` beside
a DTCG `tokens.json` and no config, measured through the command line the way the generated
`a11y` job measures it there (`--dir <copy of the tree> --tokens tokens.json`). The raw hex fails only
because the tree carries that tokens file: in a project with none, the job runs every other
check and the colour check does not run. `tests/fixtures/web-ui/README.md` says how to run both
halves by hand. Not part of `bun test`: that suite has to pass on a machine with no Chrome.

## Licence

Apache-2.0, the same as the rest of this repository.
