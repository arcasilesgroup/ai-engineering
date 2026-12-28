# Fixes that change what you meant and nothing else

The hard part of a visual fix is not the change; it is proving the change was the only one. Run
with `--baseline before.json` afterwards and read the count of moved text runs. For anything
meant to be invisible, that count is zero.

## Grow a touch target without moving its text

```css
padding-block: 10px;
margin-block: -10px;
```

The touch box grows, the glyphs stay, the rhythm of the block around it is identical. Two traps:

**Vertical padding on an *inline* box paints and hits but does not push its neighbours**, so it
reaches into whatever sits below and takes clicks meant for that. Give the element `inline-block`
first.

**Do not reach for `inline-flex` to get `align-items: center`.** It makes the element a flex
*container*, and a flex container discards the whitespace between a text node and a following
element — the space before a trailing arrow vanishes and the whole group shifts. An element that
is already a flex item is blockified anyway, so the padding is layout without declaring anything.

Where the box *is* the thing you see — a pill with a border and a fill on hover — there is
nothing to borrow back. Raise its `min-height` and accept the four pixels.

## Make a row read from one line

Top-anchor the stack. `justify-content: flex-end` agrees the bottoms; the slack then collects at
the bottom, which is usually where a watermark or a lift already lives, and reads as room rather
than as a gap.

Check the narrow case in the same commit. Two labels that share a line at 1440 may not fit at
320, and a stack anchored the other way was the only thing keeping them apart.

## Give text over a busy ground its own floor

A scrim, not a shadow: `background: linear-gradient(180deg, rgb(0 0 0 / 0.55), rgb(0 0 0 / 0.75))`
under the caption, or a solid plate with `backdrop-filter: blur(8px)`. The bar is the measured
ratio, so measure again after the change — the gradient's lightest stop is the one that decides.

Do not fix a contrast finding by darkening the whole photograph. The photograph is the design;
the plate under the words is the correction.

## Separate what is printing over what

Two absolute elements in one box do not know about each other. Either take the second one out of
the flow entirely — it is a badge, so give it a corner and let it clip — or make the first one
reserve the room with `padding-inline-end: 2rem`. What never works is nudging both until the
overlap stops at one width.

## Bring a document back inside 320px

The usual culprits, in order of frequency: a fixed `min-width` on a grid track, a `white-space:
nowrap` on a label, a table without `display: block` on a narrow screen, and an absolutely
positioned decoration with a negative offset. `overflow-x: clip` on the culprit hides the symptom
from the reader and produces a clipping finding of its own — the box is now cutting text off.

## Prove it

```bash
bunx @arcasiles/web-quality@1.3.0 --design --base $URL --routes … --widths … --json before.json    # on the branch point
# … make the change …
bunx @arcasiles/web-quality@1.3.0 --design --base $URL --routes … --widths … --baseline before.json
```

Then a pixel diff, if the project has one, and eyes last. The numbers say nothing moved; only a
person says it reads right.
