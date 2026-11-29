// Core Web Vitals, the one that can be a gate.
//
// CLS is a property of the layout, not of the machine: the same page shifts the same
// amount on a loaded CI runner and on an idle laptop. LCP and INP are not — a shared
// runner introduces enough CPU jitter to make a millisecond budget red on Tuesday and
// green on Wednesday — so LCP is reported and never gated, and INP is not measured
// because it needs a real user doing something (the skill's reference says the same).
//
// The shift is measured for the load only, before anything walks the page: content that
// appears when a reader scrolls is a real shift, but it is not the one a build failed.

import type { Finding } from "./types.ts";

/** Installed before the document runs, so a shift in the first frame is still counted. */
export const VITALS_INIT = `(() => {
  window.__webFloorVitals = { layoutShift: 0, largestContentfulPaint: null };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__webFloorVitals.layoutShift += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) window.__webFloorVitals.largestContentfulPaint = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
})();`;

export interface VitalsReading {
  readonly layoutShift: number;
  readonly largestContentfulPaint: number | null;
}

/**
 * A shift small enough to be invisible is still a shift, and the report's rule is zero.
 * The threshold is one thousandth of the viewport: below it, the number is rounding.
 */
const SHIFT_FLOOR = 0.001;

export function vitalsFindings(reading: VitalsReading, where: { page: string; width: number }): Finding[] {
  if (reading.layoutShift <= SHIFT_FLOOR) return [];
  return [
    {
      check: "vitals",
      page: where.page,
      width: where.width,
      message: `cumulative layout shift is ${reading.layoutShift.toFixed(4)} during load; the floor is 0`,
    },
  ];
}
