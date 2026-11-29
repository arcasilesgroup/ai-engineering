// What the measurements mean, in words. No browser here: every function takes numbers
// and returns findings, so the wording can be tested on its own and the page pass stays
// a pure measurement.

import type { ClippedRow, LayoutData } from "./collect.ts";
import type { Finding } from "./types.ts";

export interface Where {
  readonly page: string;
  readonly width: number;
}

/** Glyphs of one element printed over another's. */
export function overlapFindings(data: LayoutData, where: Where): Finding[] {
  return data.overlaps.map((row) => ({
    check: "overlap" as const,
    page: where.page,
    width: where.width,
    message: `${row.first} prints over ${row.second} (${row.overlapW}×${row.overlapH}px shared)`,
  }));
}

/** Controls a finger cannot hit, named with the box it actually got. */
export function targetFindings(data: LayoutData, where: Where, targetSize: number): Finding[] {
  return data.smallTargets.map((row) => ({
    check: "touch-target" as const,
    page: where.page,
    width: where.width,
    message: `${row.selector}${row.text === "" ? "" : ` "${row.text.slice(0, 24)}"`} measures ${row.w}×${row.h}px; the floor is ${targetSize}×${targetSize}px`,
  }));
}

/** Like containers in one row whose first ink does not start on the same line. */
export function alignmentFindings(data: LayoutData, where: Where): Finding[] {
  return data.misalignedRows.map((row) => ({
    check: "alignment" as const,
    page: where.page,
    width: where.width,
    message:
      `${row.most} starts its first line ${row.spread}px lower than ${row.least} ` +
      `(${row.mostInk}px vs ${row.leastInk}px from their own top edge, siblings in ${row.parent})`,
  }));
}

export interface ReflowReading {
  readonly scrollsSideways: boolean;
  readonly scrollsWithTextSpacing: boolean;
  readonly clipped: readonly ClippedRow[];
}

/**
 * WCAG 1.4.10 and 1.4.12, plus the clipping they cannot see: an inner box that hides its
 * own overflow never makes the page scroll, so a sideways-scroll check calls it clean
 * while the text inside is cut off.
 */
export function reflowFindings(reading: ReflowReading, where: Where): Finding[] {
  const findings: Finding[] = [];
  if (reading.scrollsSideways) {
    findings.push({
      check: "reflow",
      page: where.page,
      width: where.width,
      message: `the page scrolls sideways at ${where.width}px`,
    });
  }
  if (reading.scrollsWithTextSpacing) {
    findings.push({
      check: "reflow",
      page: where.page,
      width: where.width,
      message: `the page scrolls sideways at ${where.width}px once the reader applies WCAG 1.4.12 text spacing`,
    });
  }
  for (const row of reading.clipped) {
    findings.push({
      check: "reflow",
      page: where.page,
      width: where.width,
      message: `${row.selector} hides ${row.hidden}px of its own content under overflow:hidden (${row.visible}px visible)`,
    });
  }
  return findings;
}
