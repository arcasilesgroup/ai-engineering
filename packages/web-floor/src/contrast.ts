// Contrast, measured off the pixels that were painted rather than off a stylesheet.
//
// The ink is known: it is the element's computed `color`, already normalised to sRGB by
// the page. The ground is not — it can be a gradient, a photograph, or a texture drawn
// behind the text — so the only honest source is a screenshot. The screenshot is taken
// with the text fill made transparent: that is paint-only, it moves no box, and it means
// the crop holds ground and nothing else. Sampling a crop that still contains the glyphs
// fails exactly when it matters: ink and ground look alike, antialiasing fuses them, and
// the low contrast disappears into a cluster of one colour.

import { composite, hex, luminance, ratio, requiredRatio, type Channels } from "./colour.ts";
import type { RunRow } from "./collect.ts";
import type { Finding } from "./types.ts";
import type { Bitmap } from "./png.ts";

/** A glyph that paints its own colours ignores `color`, so this pair would describe nothing. */
const COLOUR_GLYPH = /\p{Extended_Pictographic}/u;

function isColourGlyph(text: string): boolean {
  return COLOUR_GLYPH.test(text) && text.replace(/\p{Extended_Pictographic}|\s/gu, "").length < 2;
}

/**
 * The ground under one run: its crop's colours, ranked from the least contrast against
 * the ink, read at the fifth percentile rather than at the single worst pixel (grain and
 * noise) or at the mode (which misses the bad patch under text over a photograph).
 */
function groundUnder(
  bitmap: Bitmap,
  run: RunRow,
  topInDocument: number,
  scale: number,
): Channels | null {
  // The crop is intersected with the bitmap: a run can cross the band the screenshot
  // covers, and a page that scrolls sideways puts part of its text past the viewport.
  // Reading outside would invent black ground or wrap into the next row.
  const left = Math.max(0, Math.round(run.box.x * scale));
  const right = Math.min(bitmap.width, Math.round((run.box.x + run.box.w) * scale));
  const top = Math.max(0, Math.round((run.box.y - topInDocument) * scale));
  const bottom = Math.min(bitmap.height, Math.round((run.box.y - topInDocument + run.box.h) * scale));
  if (right - left < 4 || bottom - top < 4) return null;

  const counts = new Map<number, number>();
  let total = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = (bitmap.width * y + x) * 4;
      const key = ((bitmap.pixels[index] ?? 0) << 16) | ((bitmap.pixels[index + 1] ?? 0) << 8) | (bitmap.pixels[index + 2] ?? 0);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      total += 1;
    }
  }
  if (total < 60) return null;

  const ranked = [...counts]
    .map(([key, count]) => {
      const ground: Channels = [(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff];
      return { ground, count, contrast: ratio(luminance(composite(run.ink, ground)), luminance(ground)) };
    })
    .sort((first, second) => first.contrast - second.contrast);

  const threshold = Math.max(1, Math.ceil(total * 0.05));
  let seen = 0;
  for (const pixel of ranked) {
    seen += pixel.count;
    if (seen >= threshold) return pixel.ground;
  }
  return null;
}

export interface ContrastOptions {
  readonly page: string;
  readonly width: number;
  readonly level: "aa" | "aaa";
  /** Device pixels per CSS pixel in this screenshot. */
  readonly scale: number;
  /** The document Y the screenshot starts at: the run's own Y is relative to the page. */
  readonly topInDocument: number;
}

/** Every run whose measured ratio falls below the floor its size and weight demand. */
export function contrastFindings(bitmap: Bitmap, runs: readonly RunRow[], options: ContrastOptions): Finding[] {
  const findings: Finding[] = [];
  for (const run of runs) {
    if (isColourGlyph(run.text)) continue;
    if (run.ink[3] === 0) continue;
    const ground = groundUnder(bitmap, run, options.topInDocument, options.scale);
    if (!ground) continue;
    const ink = composite(run.ink, ground);
    const measured = ratio(luminance(ink), luminance(ground));
    const need = requiredRatio(run.fontSize, run.fontWeight, options.level);
    if (measured >= need.ratio) continue;
    findings.push({
      check: "contrast",
      page: options.page,
      width: options.width,
      message:
        `"${run.text.slice(0, 24)}" in ${run.selector} measures ${measured.toFixed(2)}:1 ` +
        `(${hex(ink)} on ${hex(ground)} at ${run.fontSize}px${need.large ? ", large" : ""}); ` +
        `the floor is ${need.ratio}:1`,
    });
  }
  return findings;
}
