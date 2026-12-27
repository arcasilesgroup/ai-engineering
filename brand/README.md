# The brand, in one file

`brand/tokens.json` is the single source of truth for how `{ai} engineering` looks.
Every colour, every type step, every corner radius and every shadow in the product —
the `ai-eng` CLI, the landing site, the product blueprint and the HTML artifacts the
framework generates — is declared there once and derived from there.

Nothing downstream invents a value. If you want to change the brand, you change this
file and run one command.

## Where it comes from

The palette is LeafyGreen UI, MongoDB's design system, taken **verbatim** from
[`mongodb/leafygreen-ui`](https://github.com/mongodb/leafygreen-ui/blob/main/packages/palette/src/palette.ts)
(`packages/palette/src/palette.ts`, Apache-2.0). We adopt the palette, the type
treatment, the geometry and the component shapes — the visual grammar.

We do **not** adopt the identity: no MongoDB logo, wordmark or leaf glyph appears
anywhere in this repository, and none may be added. Those are trademarks, and this
system is `{ai} engineering`'s own.

Two deliberate substitutions, both stated rather than hidden:

- **Type.** MongoDB's own faces (Euclid Circular A, and the condensed display face on
  mongodb.com) are commercial and are not shipped. Archivo stands in for the language,
  JetBrains Mono keeps the instruments. See `DESIGN.md` in the landing site.
- **Artifacts.** The generated HTML artifacts (a brainstorm, a research page, a recap, the checkpoint viewer) name
  system font stacks instead of the brand's, because an artifact has to render when it
  is opened from a folder with no network and no installed webfont.

## The commands

Run these from the repository root.

| Command | What it answers |
|---|---|
| `bun scripts/brand.ts check` | Is `tokens.json` itself valid — every reference resolvable, every colour family running dark to light, every required section present? |
| `bun scripts/brand.ts gen` | Write everything the tokens produce, and refresh every copy a skill carries of a page template or a shared reference. Never hand-edit those files; this command owns them. |
| `bun scripts/brand.ts parity` | Do the committed token outputs still match `brand/tokens.json`, does every template's brand region still match `brand/components.css` and `brand/components.js`, and does every skill copy still match its source? A template missing a marker fails with the file and the marker named. Also fails when the `theme-color` meta tag, the one palette value that lives in hand-written markup, has gone stale. |
| `bun scripts/brand.ts contrast` | Is every text-on-surface pair legible? Prints each measured WCAG 2.1 ratio and the level it must reach. |
| `bun scripts/brand.ts artifact` | Do the inline token blocks in the generated artifacts still match the brand? |
| `bun run a11y` | Do the pages still pass WCAG 2.2 AA in a real browser? Runs web-quality's `axe`, `reflow`, `contrast`, `touch-target` and `vitals` passes on every template and the gallery at 320, 390, 768, 820 and 1440px, then walks every tab set with the arrow keys and opens every page with the script off. Needs Google Chrome, and downloads the Chromium web-quality pins once. |

## What keeps the gates honest

A gate that only ever says yes is indistinguishable from one that stopped checking. Three
test suites here hold the tooling to an oracle, so a checker that silently stops checking
is itself a failing build:

| Test | What it defends | How the oracle works |
|---|---|---|
| `tests/brand-check.spec.ts` | the validator, fed a declaration that breaks each rule | a validator must **report** a malformed entry, never crash on it, and must accept the declared `lineHeight` type — a build that fails on a valid file is a bug the suite catches |
| `tests/brand-contrast.spec.ts` | the WCAG maths, against published values (`#767676` passes AA on white, `#777777` does not) | pins the border decision: `--border` is `gray.base` because `#5C6C75` measures 2.76:1 on a raised surface, below the level a border pair must reach |
| `tests/brand-generated.spec.ts` | that `gen` computes the *right* thing, not merely a stable thing | a breakpoint derivation that leaves `design.json` claiming the site has no responsive thresholds fails here even with `parity` green |
| `tests/artifact-a11y.spec.ts` | the static accessibility gate, on both sides | every shipped page passes; and each rule gets a fixture that breaks exactly it, so the message it prints is proven to come from that rule and no other |
| `tests/pages.browser.ts` | the browser gate, `bun run a11y` | web-quality is the oracle for the passes it runs; the tab keys and the script-off reading are asserted by reading the page |

Run them with `bun test tests/brand-*.spec.ts`, or as part of `bun test`.

## What `gen` writes

| File | Who reads it |
|---|---|
| `../ai-engineering-web/src/styles/tokens.css` | The landing site. Its CSS custom properties are the names the components already use. |
| `../ai-engineering-web/src/styles/tokens.json` | **The declaration itself, byte-for-byte.** The site consumes the CSS, not this file — it exists so somebody working only in that repository can read the whole system: the semantic layer, the reason beside each value, the contrast pairs, the artifact vocabulary. Generated and parity-checked, so "verbatim" is enforced rather than promised. |
| `src/theme.ts` | The CLI. The banner's brand green and the terminal-native status marks. |
| `../ai-engineering-web/.impeccable/design.json` | The design record the `impeccable` skill reads: every colour with its ramp, the type scale, the shadows, and the contrast table. |
| `brand/components.css` | The style body. `gen` reads it and writes those bytes between `/* brand:begin */` and `/* brand:end */` inside `<style>`. |
| `brand/components.js` | The scroll-spy, with no `<script>` tags. `gen` writes one classic `<script>` of these bytes between `<!-- brand:js:begin -->` and `<!-- brand:js:end -->`. |
| `templates/*.html.tpl` | Every template, found by glob; each must carry both marker pairs. Only the marked bytes are rewritten; `{{placeholders}}` and every byte outside the markers stay. A missing, doubled, reversed or nested marker names the file and the marker, and that file is not written. No template declares a token outside its brand region. |
| `brand/gallery.html.tpl` | The reference page: every component live, its markup with a copy button, its keyboard behaviour and a do and don't. Hand-written like a template, spliced in place by the same markers, and checked by the same parity line — a hand edit to its brand region is drift. It stays in this repository: it does not install with the templates. |
| `skills/**/*.html.tpl` | A whole copy of the page template with the same name in `templates/`. A skill's folder can be installed alone, so it carries the templates it uses. |
| `artifact-design.md` and `documentation-writer.md` in any other skill | A whole copy of the reference in the skill that owns it: `skills/ai-brainstorm/references/artifact-design.md` and `skills/ai-write/references/documentation-writer.md`. To share another reference, add its source to `SHARED_REFERENCES` in `scripts/brand.ts`. |

`gen` is idempotent: running it twice changes nothing the second time. `parity` is what
proves that, and it is the reason a hand edit to `tokens.css` — or to a template's brand
region — cannot survive a review. A missing website checkout is not template drift:
`parity` still reports every template and every skill copy.

The pull request check runs `tests/brand-templates.spec.ts`, which fails and names the file
when a template or a skill copy is stale. Edit the source, never the copy, then run `gen`.

`artifact` reads `artifact.files` in `tokens.json`: `brand/components.css` first, as the
reference block, then every template, then the two frozen pages in `docs/history/`. The
font stacks (`--mono`, `--sans`) are left out of that comparison: they name each OS's own
faces, and a frozen page keeps the stack it shipped with.

Two semantic groups exist for the artifact components alone, and every pair they form is
declared and measured by `contrast`:

| Group | What it holds | Why it exists |
|---|---|---|
| `category` | the text tone of each category chip (`cat-green`, `cat-purple`, `cat-amber`, `cat-red`, `cat-blue`) and the blue chip hue | a chip label is 11px; the base hues measure under 4.5:1 on a card (purple 4.17, red 4.20), the light tones clear it on the field and on a card |
| `print` | paper, ink, muted, green, red, amber and rule | printing swaps every surface token to white and every text token to a dark brand shade that clears 4.5:1 on it |

Code wells sit on `--surface` (gray.dark4), not `--surface-2`: a code comment
(`--comment`, gray.base) measures 4.499:1 on gray.dark3, a hair under AA.

Two ways to check it, depending on whether the work is committed:

```sh
# Before committing (what to run here and now): the artifacts must hash identically
# across two runs.
shasum ../ai-engineering-web/src/styles/tokens.css src/theme.ts \
       ../ai-engineering-web/.impeccable/design.json \
       ../ai-engineering-web/src/styles/tokens.json > /tmp/before
bun scripts/brand.ts gen && shasum -c /tmp/before      # every line: OK

# After committing: the criterion's own form, which can only be empty once the
# generated files are in the tree's history.
git status --porcelain -- ../ai-engineering-web/src/styles/tokens.css \
                            ../ai-engineering-web/src/styles/tokens.json \
                            ../ai-engineering-web/.impeccable/design.json src/theme.ts
```

## If you are not a coder

Read `tokens.json` top to bottom. The first section after the provenance note is the
raw palette — eight colour families, each with its shades ordered from darkest to
lightest. The section after that, `semantic`, gives those shades a **job**: this one is
the page background, this one is a border, this one is text you must be able to read.
The rest describes type, corners, shadows and motion.

The rules that matter are written as `purpose` strings beside each token. They are the
reason a value exists, and they are the thing to read before changing one.
