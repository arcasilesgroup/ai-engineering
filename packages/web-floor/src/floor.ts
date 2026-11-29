// The run: open each page at each width in the system Chrome, measure, and hand back
// what was measured. No judgement beyond the floors the standards name — this module
// decides *what to look at* and *in what order*, never what a page should look like.

import type { Browser, Page } from "playwright-core";
import { axeFindings } from "./axe.ts";
import { axeSource, openBrowser } from "./browser.ts";
import { collectLayout, type LayoutData, type RunRow } from "./collect.ts";
import { contrastFindings } from "./contrast.ts";
import { decodePng } from "./png.ts";
import { resolveLinks } from "./links.ts";
import { alignmentFindings, linkFindings, overlapFindings, reflowFindings, targetFindings, tokenFindings } from "./rules.ts";
import {
  CHECKS,
  REFLOW_WIDTH,
  type CheckName,
  type Finding,
  type FloorOptions,
  type FloorResult,
  type FloorTarget,
  type Measurements,
  type PageReport,
  type TextAnchor,
} from "./types.ts";
import { VITALS_INIT, vitalsFindings, type VitalsReading } from "./vitals.ts";

const VIEWPORT_HEIGHT = 900;
/**
 * Two device pixels per CSS pixel. Text antialiasing on a 1× capture fuses ink and
 * ground into the same colours exactly when they are close, which is the case a contrast
 * floor exists to catch.
 */
const DEVICE_SCALE = 2;
/** WCAG 1.4.12: a reader may apply their own spacing; the page has to survive it. */
const TEXT_SPACING =
  "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }";
/** How long the page gets to settle before the load's layout shift is read. */
const SETTLE_MS = 250;

interface Settings {
  readonly checks: ReadonlySet<CheckName>;
  readonly contrastLevel: "aa" | "aaa";
  readonly axe: string | null;
  /** The colours the tokens file defines, or null when no file is configured. */
  readonly tokenColours: ReadonlySet<string> | null;
  /** The project's storage state path, or null when the run is anonymous. */
  readonly storageState: string | null;
}

function anchors(data: LayoutData): TextAnchor[] {
  return data.runs.flatMap((run) =>
    run.lines.map((line) => ({
      key: `${run.key}|${line.run}|${run.text.slice(0, 24)}`,
      x: line.x,
      y: line.y,
    })),
  );
}

function measurementsOf(reading: VitalsReading, data: LayoutData): Measurements {
  return {
    layoutShift: Math.round(reading.layoutShift * 10_000) / 10_000,
    largestContentfulPaint: reading.largestContentfulPaint,
    anchors: anchors(data),
  };
}

async function open(browser: Browser, target: FloorTarget, width: number, storageState: string | null): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: VIEWPORT_HEIGHT },
    deviceScaleFactor: DEVICE_SCALE,
    ...(storageState === null ? {} : { storageState }),
    // Animations that move a box mid-measurement turn one page into two, and the one
    // measured is the one nobody visits. `reduce` asks the page to hold still.
    reducedMotion: "reduce",
    // axe-core is injected as a script tag; a page whose CSP forbids that would otherwise
    // lose the whole accessibility pass. Only the audit's own injection is affected.
    bypassCSP: true,
  });
  const page = await context.newPage();
  // Before the document runs, so a shift in the very first frame is still counted.
  await page.addInitScript(VITALS_INIT);
  const response = await page.goto(target.url, { waitUntil: "load" });
  if (response && response.status() >= 400) {
    await context.close();
    throw new Error(`${target.label} at ${width}px answered HTTP ${response.status()} (${target.url})`);
  }
  // A page that scrolls smoothly keeps moving after `scrollTo` returns, so the offset read
  // before a capture and the capture itself disagree. Every scroll this run makes is
  // instantaneous from here on, before the page is walked or banded.
  await page.evaluate(() => {
    for (const element of [document.documentElement, document.body]) {
      element.style.setProperty("scroll-behavior", "auto", "important");
    }
  });
  return page;
}

/** Walk the page once, so a reveal-on-scroll section is measured after it revealed. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts?.ready.then(() => undefined)).catch(() => undefined);
  await page.waitForTimeout(SETTLE_MS);
}

async function readVitals(page: Page): Promise<VitalsReading> {
  return page.evaluate(() => {
    const vitals = (window as unknown as { __webFloorVitals?: VitalsReading }).__webFloorVitals;
    return vitals ?? { layoutShift: 0, largestContentfulPaint: null };
  });
}

async function walk(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const step = 400;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

/** Paint-only: the boxes and coordinates stay, the glyphs stop covering the ground. */
async function hideGlyphPaint(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of [document.body, ...document.querySelectorAll("body *")]) {
      const own = [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);
      if (!own) continue;
      if (element instanceof HTMLElement) {
        element.style.setProperty("-webkit-text-fill-color", "transparent", "important");
        element.style.setProperty("text-shadow", "none", "important");
        element.style.setProperty("text-decoration-color", "transparent", "important");
      } else if (element instanceof SVGElement) {
        element.style.setProperty("fill", "transparent", "important");
        element.style.setProperty("stroke", "transparent", "important");
      }
    }
  });
}

/**
 * Pinned chrome paints over the band it floats above. It is hidden, never unpinned:
 * `position: fixed` is out of flow, so making it static puts it back in and pushes the
 * whole document down — after every coordinate has already been collected.
 */
async function hidePinned(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of [document.body, ...document.querySelectorAll("body *")]) {
      if (!(element instanceof HTMLElement)) continue;
      const position = getComputedStyle(element).position;
      if (position === "fixed") element.style.setProperty("visibility", "hidden", "important");
      else if (position === "sticky") element.style.setProperty("position", "static", "important");
    }
  });
}

/**
 * The ground under every run, sampled from screenshots. One viewport-sized capture per
 * band of text, never one tall page: a tall page times a 2× scale runs past the
 * compositor's texture limit and comes back stitched, and every coordinate then points at
 * a pixel it does not describe.
 */
async function contrastPass(page: Page, data: LayoutData, where: { page: string; width: number }, level: "aa" | "aaa"): Promise<Finding[]> {
  const findings: Finding[] = [];
  const measure = async (runs: readonly RunRow[], topInDocument: number): Promise<Finding[]> => {
    const bitmap = decodePng(await page.screenshot());
    return contrastFindings(bitmap, runs, { page: where.page, width: where.width, level, scale: DEVICE_SCALE, topInDocument });
  };

  await hideGlyphPaint(page);
  // Pinned chrome needs its own ground before it is hidden from the bands below.
  const pinned = data.runs.filter((run) => run.fixed);
  if (pinned.length > 0) findings.push(...(await measure(pinned, 0)));
  await hidePinned(page);

  const bands = new Map<number, RunRow[]>();
  for (const run of data.runs) {
    if (run.fixed) continue;
    const band = Math.floor(run.box.y / VIEWPORT_HEIGHT);
    const list = bands.get(band) ?? [];
    list.push(run);
    bands.set(band, list);
  }
  for (const band of [...bands.keys()].sort((first, second) => first - second)) {
    await page.evaluate((top) => window.scrollTo(0, top), band * VIEWPORT_HEIGHT);
    await page.waitForTimeout(60);
    // The page may be shorter than the band asked for, so read where it actually landed.
    const scrolledTo = await page.evaluate(() => window.scrollY);
    findings.push(...(await measure(bands.get(band) ?? [], scrolledTo)));
  }
  return findings;
}

/** Every pass that needs a rendered page, at one width, once. */
async function measurePage(browser: Browser, target: FloorTarget, width: number, settings: Settings): Promise<PageReport> {
  const page = await open(browser, target, width, settings.storageState);
  const where = { page: target.label, width };
  try {
    await settle(page);
    const vitals = await readVitals(page);
    await walk(page);

    const data = await page.evaluate(collectLayout, { colours: settings.tokenColours !== null });
    const findings: Finding[] = [];
    if (settings.checks.has("overlap")) findings.push(...overlapFindings(data, where));
    if (settings.checks.has("touch-target")) findings.push(...targetFindings(data, where));
    if (settings.checks.has("alignment")) findings.push(...alignmentFindings(data, where));
    if (settings.checks.has("tokens") && settings.tokenColours !== null) {
      findings.push(...tokenFindings(data.colours, settings.tokenColours, where));
    }
    if (settings.checks.has("links")) {
      findings.push(...linkFindings(data, await resolveLinks(page, data.links, data.url), where));
    }
    if (settings.checks.has("vitals")) findings.push(...vitalsFindings(vitals, where));
    if (settings.checks.has("axe") && settings.axe) {
      findings.push(...(await axeFindings(page, settings.axe, { ...where, forcedColours: false })));
      await page.emulateMedia({ forcedColors: "active" });
      findings.push(...(await axeFindings(page, settings.axe, { ...where, forcedColours: true })));
      await page.emulateMedia({ forcedColors: "none" });
    }
    if (settings.checks.has("contrast")) findings.push(...(await contrastPass(page, data, where, settings.contrastLevel)));

    return { ...where, findings, measurements: measurementsOf(vitals, data) };
  } finally {
    await page.context().close();
  }
}

/** WCAG 1.4.10 and 1.4.12 at their own width, whatever `--widths` asked for. */
async function measureReflow(browser: Browser, target: FloorTarget, settings: Settings): Promise<PageReport> {
  const page = await open(browser, target, REFLOW_WIDTH, settings.storageState);
  const where = { page: target.label, width: REFLOW_WIDTH };
  try {
    await settle(page);
    const vitals = await readVitals(page);
    await walk(page);
    const scrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    // The collector measures everything in one pass; the reflow check reads only what it
    // found clipped, and pays for the rest rather than growing a second collector to keep
    // in step with the first.
    const data = await page.evaluate(collectLayout, { colours: false });
    await page.addStyleTag({ content: TEXT_SPACING });
    const scrollsWithTextSpacing = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    return {
      ...where,
      findings: reflowFindings({ scrollsSideways, scrollsWithTextSpacing, clipped: data.clipped }, where),
      measurements: measurementsOf(vitals, data),
    };
  } finally {
    await page.context().close();
  }
}

/**
 * Measure every target at every width. One browser for the whole run: launching Chrome
 * per page costs more than the measurement does.
 */
export async function runFloor(options: FloorOptions): Promise<FloorResult> {
  const checks = new Set<CheckName>(options.checks ?? CHECKS);
  const settings: Settings = {
    checks,
    contrastLevel: options.contrastLevel ?? "aa",
    axe: checks.has("axe") ? axeSource() : null,
    tokenColours:
      options.tokens === undefined || options.tokens === null
        ? null
        : new Set(options.tokens.map((colour) => colour.toLowerCase())),
    storageState: options.storageState ?? null,
  };
  if (options.targets.length === 0) throw new Error("no page to measure");
  if (options.widths.length === 0) throw new Error("no width to measure at");

  const browser = await openBrowser();
  const pages: PageReport[] = [];
  try {
    for (const target of options.targets) {
      for (const width of options.widths) {
        const report = await measurePage(browser, target, width, settings);
        pages.push(report);
        options.onPage?.(report);
      }
      if (checks.has("reflow")) {
        const report = await measureReflow(browser, target, settings);
        pages.push(report);
        options.onPage?.(report);
      }
    }
  } finally {
    await browser.close();
  }
  return { pages, findings: pages.flatMap((report) => report.findings) };
}
