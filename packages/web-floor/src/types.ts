// The vocabulary every module shares: what a pass is called, what a finding is, and
// what one measurement of one page at one width carries. Kept in one file so the CLI,
// the orchestrator and the tests cannot drift apart on the shape they exchange.

/** One deterministic pass. A pass measures; it never judges whether a page is good. */
export type CheckName = "alignment" | "axe" | "contrast" | "links" | "overlap" | "reflow" | "tokens" | "touch-target" | "vitals";

export const CHECKS: readonly CheckName[] = ["alignment", "contrast", "links", "overlap", "tokens", "touch-target", "reflow", "vitals", "axe"];

/** One line per pass, for `--help`: what it measures, never what it prefers. */
export const CHECK_SUMMARY: Readonly<Record<CheckName, string>> = {
  alignment: "containers in one row start reading on the same line",
  contrast: "text against the ground actually painted behind it, sampled from a screenshot",
  links: "same-origin links that answer 4xx or 5xx, and anchors no element carries",
  overlap: "glyph rectangles of one element printed over another's",
  tokens: "colours painted on the page that the DTCG tokens file does not define",
  "touch-target": "controls smaller than the WCAG 2.5.8 minimum",
  reflow: "sideways scroll at 320px, with and without text spacing, and text clipped under overflow",
  vitals: "cumulative layout shift, the one Core Web Vital a shared runner measures the same way twice",
  axe: "axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, at every width and in forced colours",
};

/** One measured defect: the pass, where it was seen, and a line a person can act on. */
export interface Finding {
  readonly check: CheckName;
  /** The page as the caller named it: a route (`/about`) or a file (`about.html`). */
  readonly page: string;
  /** The viewport width in CSS pixels, or 0 for a pass that does not depend on width. */
  readonly width: number;
  /** What was measured, where, and by how much. No advice: the fix belongs to the page. */
  readonly message: string;
  /** A finding to confirm, not a failure: absent means the page fails the floor. */
  readonly severity?: "warning";
}

/** Where a run of text was painted, so a later run can say whether it moved. */
export interface TextAnchor {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

/** The numbers a page produced that are not defects. Reported, never gated. */
export interface Measurements {
  /** Cumulative layout shift over the whole load, rounded to four decimals. */
  readonly layoutShift: number;
  /** Largest contentful paint in milliseconds, or null when the page never painted one. */
  readonly largestContentfulPaint: number | null;
  readonly anchors: readonly TextAnchor[];
}

export interface PageReport {
  readonly page: string;
  readonly width: number;
  readonly findings: readonly Finding[];
  readonly measurements: Measurements;
}

/** One page to measure: the label a finding quotes, and where to open it. */
export interface FloorTarget {
  readonly label: string;
  readonly url: string;
}

export interface FloorOptions {
  readonly targets: readonly FloorTarget[];
  readonly widths: readonly number[];
  readonly checks?: readonly CheckName[];
  /** AA is the floor; AAA is a stricter reading of the same measurement. */
  readonly contrastLevel?: "aa" | "aaa";
  /** The colours a DTCG 2025.10 tokens file defines, as `#rrggbb`. Absent or null turns the
   *  token pass off; an empty list reports every colour the page paints. */
  readonly tokens?: readonly string[] | null;
  /** The project's own Playwright storage state, holding session cookies for every page. */
  readonly storageState?: string | null;
  /** Called once per page and width as it finishes, so a long run shows progress. */
  readonly onPage?: (report: PageReport) => void;
}

export interface FloorResult {
  readonly pages: readonly PageReport[];
  readonly findings: readonly Finding[];
}

export const DEFAULT_WIDTHS: readonly number[] = [320, 390, 820, 1440];

/** WCAG 2.5.8's minimum, in CSS pixels. The audit used to default to 44; the standard says 24. */
export const TARGET_SIZE = 24;

/** WCAG 1.4.10's reflow width. The reflow pass runs here whatever `--widths` asked for. */
export const REFLOW_WIDTH = 320;
