# Judging the output

Severity is a guess about impact, not a verdict. Every finding still has to be argued against
the code, and roughly a third of a first run is usually the floor misreading a decision.

## The shapes that look like defects and are not

**An emoji reported at 1.0:1.** A colour glyph paints its own colours and ignores `color`.
The contrast pass skips runs that are only pictographs; a pictograph inside a sentence still
gets measured against the sentence's ink, which is right.

**A heading level skipped by a visually hidden landmark.** Structure is read from the DOM, not
from what is painted, so an `sr-only` `h2` counts. If a jump still reports, it is real.

**A cut-off remainder under `overflow: hidden`.** A card that crops a portrait to a circle, a
marquee waiting to move, a carousel whose track is wider than its window: all report as
clipped. When the crop hides nothing a person needs, report it as an engine false alarm; any
other crop hides content a person cannot reach and is fixed, never excused by a note. An
ellipsis is already exempt, because the ellipsis *is* the admission.

**Two cards whose first ink differs because one starts with a picture.** Measured from the
container's top edge, an image and a heading usually begin on the same line, which is why the
check works; when a variant genuinely starts higher, the row is the argument, not the number.

**A layout shift during the load of a page whose fonts arrive late.** The shift is real and
the reader saw it. The fix is a `font-display` and a size-adjusted fallback, not a waiver.

**A touch target inside a sentence, or one with room around it.** WCAG 2.5.8 exempts a target
inline in a sentence and an undersized target whose 24px circle reaches no other target; the
pass applies both. A 20px icon in a row of 20px icons is a real finding even when it looks
tidy, because the circles intersect. A native form control under 24px is a warning to confirm,
not a finding to fix: the browser may have set a size the author never changed.

**A link whose server answers 405 to a HEAD request.** The pass asks the target for its
status; a server that does not allow HEAD is re-asked with GET, and a link that still answers
4xx or 5xx is a real finding: a person cannot reach it either. A redirect is read as the
answer it is, never followed off the origin.

## The shapes that are almost always real

**Two containers in one row starting to read at different heights.** Bottom-anchored content
(`justify-content: flex-end`) agrees the bottoms of a row and lets the tops fall wherever the
copy leaves them. The eye scans a row across, so the line that matters is the first one.

**An absolutely positioned label over a flow label.** It does not push anything, so it simply
paints on top when the container gets narrow. Nothing catches it because nothing looks at the
narrow case — this floor does, at every width asked for.

**Text over a photograph.** The only contrast case a token system cannot predict. The ground
is whatever the image happens to be at that point, and it changes with the crop, the width and
the art direction.

**A document that scrolls sideways at 320px.** Not a note: a high finding. Everything else on
the page is now harder to reach, including the part that fits.

## Two things worth checking before you believe any run

**The server.** Point at the built output on a port you own. A stale daemon holding the port
answers instead, and the floor measures a build from three commits ago with total confidence.
`curl` one route and one asset before trusting a number.

**Scroll-linked effects.** Parallax, scroll-driven animations and reveals gated on an observer
all depend on where the page is when it is measured. The floor walks the page to fire them and
returns to the top; anything whose appearance depends on scroll position is measured in one
state, not all of them.
