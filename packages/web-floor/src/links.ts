// Where a link actually lands. The floor asks the target and never walks the site: only a
// link on the same origin is requested, its fragment is not sent, and a redirect is read
// as the answer it is rather than followed off the origin.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { LinkRow } from "./collect.ts";
import { isPageLink, withoutFragment } from "./rules.ts";

async function answer(url: string): Promise<number | null> {
  const target = new URL(url);
  if (target.protocol === "file:") return existsSync(fileURLToPath(target)) ? 200 : 404;
  try {
    const head = await fetch(target, { method: "HEAD", redirect: "manual" });
    if (head.status !== 405) return head.status;
    return (await fetch(target, { method: "GET", redirect: "manual" })).status;
  } catch {
    return null;
  }
}

/** The answer for every same-origin page link on one page, keyed by URL without fragment. */
export async function resolveLinks(links: readonly LinkRow[], pageUrl: string): Promise<Map<string, number | null>> {
  const here = new URL(pageUrl);
  const answers = new Map<string, number | null>();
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
    answers.set(key, await answer(key));
  }
  return answers;
}
