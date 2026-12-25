/**
 * What only a browser can tell about the pages this repository ships. Measuring them belongs
 * to the released `@arcasiles/web-quality`; the tab keys and the reading without a script are
 * behaviour of our own page script, which no measurement of a resting page can see.
 *
 * Named `.browser.ts` to stay out of `bun test`, which has to pass with no browser.
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser } from "playwright-core";
import { carrierPaths } from "../scripts/brand.ts";

const ROOT = join(import.meta.dir, "..");
const ENGINE = join(
  dirname(createRequire(import.meta.url).resolve("@arcasiles/web-quality/package.json")),
  "dist",
  "cli.js",
);
/** The engine's own four widths, and the 768px tablet these pages were always measured at. */
const WIDTHS = ["320", "390", "768", "820", "1440"];
const PAGES = carrierPaths(ROOT);
// Bun's 5 s default is shorter than a browser launch on a busy machine, and a first run also
// downloads the engine's pinned browser.
setDefaultTimeout(600_000);

const scratch = mkdtempSync(join(tmpdir(), "pages-"));
const stagedDir = join(scratch, "pages");
/** Chrome picks how to render a file by its extension, so a `.tpl` is staged as `.html`. */
const stagedPath = (page: string): string => join(stagedDir, `${page.split("/").join("-")}.html`);
let browser: Browser;

function measure(folder: string, args: string[]): { status: number; output: string } {
  const run = Bun.spawnSync([process.execPath, ENGINE, "--dir", ".", ...args], { cwd: folder });
  return { status: run.exitCode, output: `${run.stdout.toString()}${run.stderr.toString()}` };
}

beforeAll(async () => {
  mkdirSync(stagedDir);
  for (const page of PAGES) cpSync(join(ROOT, page), stagedPath(page));
  browser = await chromium.launch({ channel: "chrome" });
});

afterAll(async () => {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
});

test("every shipped page passes the released web-quality passes", () => {
  const run = measure(stagedDir, ["--checks", "axe", "reflow", "contrast", "touch-target", "vitals", "--widths", ...WIDTHS]);
  expect(run.status, run.output).toBe(0);
});

test("every tab set moves selection, focus and panel together from the keyboard", async () => {
  const problems: string[] = [];
  let tabSets = 0;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const carrier of PAGES) {
    await page.goto(pathToFileURL(stagedPath(carrier)).href);
    const sets = await page.locator(".tabs").count();
    for (let index = 0; index < sets; index += 1) {
      const tabs = page.locator(".tabs").nth(index).locator('[role="tab"]');
      if ((await tabs.count()) < 2) continue;
      tabSets += 1;
      await tabs.first().focus();
      for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "End", "Home"]) {
        await page.keyboard.press(key);
        const state = await page.locator(".tabs").nth(index).evaluate((set) => {
          const buttons = [...set.querySelectorAll('[role="tab"]')];
          const selected = buttons.filter((button) => button.getAttribute("aria-selected") === "true");
          const panels = [...set.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
          return {
            selected: selected.length,
            visible: panels.filter((panel) => !panel.hidden).length,
            isFocusOnSelected: document.activeElement === selected[0],
            isLaidOut: buttons.every((button) => button.getBoundingClientRect().width > 0),
          };
        });
        if (state.selected !== 1 || state.visible !== 1 || !state.isFocusOnSelected || !state.isLaidOut) {
          problems.push(`${carrier} · tab set ${index + 1} · ${key} · ${JSON.stringify(state)}`);
        }
      }
    }
  }
  await page.close();
  expect(tabSets).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test("with the script off every panel is readable and no control asks for a click", async () => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 900 } });
  const page = await context.newPage();
  const problems: string[] = [];
  let panelCount = 0;
  for (const carrier of PAGES) {
    await page.goto(pathToFileURL(stagedPath(carrier)).href);
    const state = await page.evaluate(() => {
      const panels = [...document.querySelectorAll<HTMLElement>(".tabpanel")];
      const controls = [...document.querySelectorAll<HTMLElement>(".copy, .chip, .tool")];
      return {
        panels: panels.length,
        hiddenPanels: panels.filter((panel) => panel.hidden).length,
        visibleControls: controls.filter((control) => control.offsetParent !== null).length,
      };
    });
    panelCount += state.panels;
    if (state.hiddenPanels > 0) problems.push(`${carrier} · ${state.hiddenPanels} tab panel(s) hidden`);
    if (state.visibleControls > 0) problems.push(`${carrier} · ${state.visibleControls} control(s) still ask for a click`);
  }
  await context.close();
  expect(panelCount).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

/** The two trees of tests/fixtures/web-ui, measured with the arguments of the generated `a11y` job. */
function measureFixture(tree: "sound" | "planted"): { status: number; output: string } {
  const copy = join(scratch, tree);
  cpSync(join(ROOT, "tests", "fixtures", "web-ui", tree), copy, { recursive: true });
  return measure(copy, ["--tokens", "tokens.json"]);
}

test("the sound page breaks nothing", () => {
  const run = measureFixture("sound");
  expect(run.status, run.output).toBe(0);
});

test("the planted page fails on the raw hex and on the unlabeled button", () => {
  const run = measureFixture("planted");
  expect(run.status, run.output).toBe(1);
  expect(run.output).toContain("#4b5563");
  expect(run.output).toContain("button-name");
});
