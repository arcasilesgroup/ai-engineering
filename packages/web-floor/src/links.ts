// Where a link actually lands. The floor asks the target and never walks the site: only a
// link on the same origin is requested, its fragment is not sent, and a redirect is read
// as the answer it is rather than followed off the origin. The probe runs in its own
// anonymous context, so a link such as /logout can never act with the project's session.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import type { LinkRow } from "./collect.ts";
import { isPageLink, withoutFragment } from "./rules.ts";

/** The answer for every same-origin page link on one page, keyed by URL without fragment. */
export async function resolveLinks(page: Page, links: readonly LinkRow[], pageUrl: string): Promise<Map<string, number | null>> {
  const here = new URL(pageUrl);
  const answers = new Map<string, number | null>();
  const browser = page.context().browser();
  const probe = browser === null ? null : await browser.newContext();
  try {
    for (const link of links) {
      let target: URL;
      try {
        target = new URL(link.url);
      } catch {
        continue;
      }
      if (!isPageLink(target) || target.origin !== here.origin) continue;
      const key = withoutFragment(link.url);
      if (answers.has(key)) continue;
      if (target.protocol === "file:") {
        answers.set(key, existsSync(fileURLToPath(target)) ? 200 : 404);
        continue;
      }
      if (probe === null) {
        answers.set(key, null);
        continue;
      }
      try {
        const head = await probe.request.fetch(key, { method: "HEAD", maxRedirects: 0, failOnStatusCode: false });
        const status =
          head.status() === 405
            ? (await probe.request.fetch(key, { method: "GET", maxRedirects: 0, failOnStatusCode: false })).status()
            : head.status();
        answers.set(key, status);
      } catch {
        answers.set(key, null);
      }
    }
  } finally {
    await probe?.close();
  }
  return answers;
}
