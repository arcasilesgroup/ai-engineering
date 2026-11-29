// Where the browser and the accessibility engine come from.
//
// Both are peer dependencies rather than bundled ones: the system Chrome is driven
// through `channel: "chrome"`, so nothing is downloaded into an air-gapped machine or a
// CI image that already ships a browser, and axe-core's source is injected into the page
// rather than vendored.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, type Browser } from "playwright-core";

/** Chrome, from the machine. A downloaded Playwright browser is not offered on purpose. */
export async function openBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: "chrome" });
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Google Chrome was not found or would not start (${cause}). This floor drives the system Chrome through channel "chrome" and downloads no browser; install Chrome, or run this command on the machine that has it.`,
    );
  }
}

/** axe-core's minified source, read once, injected into each page the gate opens. */
export function axeSource(): string {
  const require = createRequire(import.meta.url);
  return readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
}
