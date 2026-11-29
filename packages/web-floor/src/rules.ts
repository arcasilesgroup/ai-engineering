// What the measurements mean, in words. No browser here: every function takes numbers
// and returns findings, so the wording can be tested on its own and the page pass stays
// a pure measurement.

import type { ClippedRow, LayoutData } from "./collect.ts";
import { TARGET_SIZE, type Finding } from "./types.ts";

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

/** A URL without the parts that do not name a page: the query, the fragment, the
 *  trailing slash, and the `index.html` that sits in the directory it names. */
function pageKey(url: string): string {
  const parsed = new URL(url);
  const path = parsed.pathname.replace(/\/index\.html?$/i, "/").replace(/\/+$/, "");
  return `${parsed.origin}${path}`;
}

/** A URL without the fragment: what actually gets requested. */
export function withoutFragment(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

/** A link that names a page rather than an asset, and that the floor can resolve. */
export function isPageLink(target: URL): boolean {
  if (!/^(?:https?|file):$/.test(target.protocol)) return false;
  const name = target.pathname.slice(target.pathname.lastIndexOf("/") + 1);
  return name === "" || !name.includes(".") || /\.html?$/i.test(name);
}

function hashNames(hash: string): string[] {
  const name = hash.slice(1);
  try {
    const decoded = decodeURIComponent(name);
    return decoded === name ? [name] : [name, decoded];
  } catch {
    return [name];
  }
}

/**
 * Broken links: a same-origin page link whose target does not answer (an HTTP 4xx or 5xx,
 * except a protected 401 or 403, a file that is not on disk, or no answer at all), and a
 * fragment no element on the page carries. Another origin is never fetched — the floor
 * measures the pages it was given, and nothing else.
 */
export function linkFindings(
  data: LayoutData,
  answers: ReadonlyMap<string, number | null>,
  where: Where,
): Finding[] {
  const findings: Finding[] = [];
  const here = new URL(data.url);
  const own = pageKey(data.url);
  const anchors = new Set(data.ids);
  for (const link of data.links) {
    let target: URL;
    try {
      target = new URL(link.url);
    } catch {
      continue;
    }
    if (!isPageLink(target) || target.origin !== here.origin) continue;
    const answer = answers.get(withoutFragment(link.url));
    if (answer === null) {
      findings.push({
        check: "links",
        page: where.page,
        width: where.width,
        message: `${link.selector} links to "${link.href}", which did not answer`,
      });
      continue;
    }
    if (typeof answer === "number" && answer >= 400 && answer !== 401 && answer !== 403) {
      findings.push({
        check: "links",
        page: where.page,
        width: where.width,
        message:
          target.protocol === "file:"
            ? `${link.selector} links to "${link.href}", which is not a file on disk`
            : `${link.selector} links to "${link.href}", which answered HTTP ${answer}`,
      });
      continue;
    }
    if (pageKey(link.url) === own && target.hash.length > 1 && !hashNames(target.hash).some((name) => anchors.has(name))) {
      findings.push({
        check: "links",
        page: where.page,
        width: where.width,
        message: `${link.selector} links to "${link.href}", and no element on this page carries that anchor`,
      });
    }
  }
  return findings;
}

/** Colours the page paints that the token file does not define. */
export function tokenFindings(colours: readonly string[], tokens: ReadonlySet<string>, where: Where): Finding[] {
  return colours
    .filter((colour) => !tokens.has(colour))
    .map((colour) => ({
      check: "tokens" as const,
      page: where.page,
      width: where.width,
      message: `${colour} is painted on the page and is not in the tokens file`,
    }));
}

/** Controls a finger cannot hit, named with the box it actually got. A native control is a
 *  warning to confirm: the browser may have set a size the author never changed. */
export function targetFindings(data: LayoutData, where: Where): Finding[] {
  return data.smallTargets.map((row) => {
    const named = `${row.selector}${row.text === "" ? "" : ` "${row.text.slice(0, 24)}"`} measures ${row.w}×${row.h}px`;
    return {
      check: "touch-target" as const,
      page: where.page,
      width: where.width,
      ...(row.native ? { severity: "warning" as const } : {}),
      message: row.native
        ? `${named}; native control under 24px: confirm the browser default is unstyled or enlarge it`
        : `${named}; the floor is ${TARGET_SIZE}×${TARGET_SIZE}px`,
    };
  });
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
