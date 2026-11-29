// axe-core, driven from the page it judges.
//
// The rules that can be decided from markup and computed styles are axe-core's: role
// validity, name/label coverage, heading order, landmarks, contrast for the cases where
// a single background colour is enough. This pass adds no opinion of its own — it runs
// the tags the standard names and reports what comes back, node by node.

import type { Page } from "playwright-core";
import type { Finding } from "./types.ts";

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. AAA stays out: it is not the floor. */
export const AXE_TAGS: readonly string[] = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export interface AxeViolation {
  readonly id: string;
  readonly help: string;
  readonly nodes: readonly { readonly target: readonly string[] }[];
}

interface AxeWindow {
  axe: {
    run: (context: Document, options: unknown) => Promise<{ violations: AxeViolation[] }>;
  };
}

/**
 * In forced colours the operating system owns every colour, so the page cannot be
 * measured for contrast there — axe would compare the reader's palette with itself. The
 * pass still earns its keep: it catches a box that loses its border, a stroke that
 * disappears, a control that becomes invisible.
 */
export async function axeFindings(
  page: Page,
  source: string,
  options: { page: string; width: number; forcedColours: boolean },
): Promise<Finding[]> {
  await page.addScriptTag({ content: source });
  const result = await page.evaluate(
    async ([tags, isForced]) =>
      (window as unknown as AxeWindow).axe.run(document, {
        runOnly: { type: "tag", values: tags },
        rules: isForced ? { "color-contrast": { enabled: false } } : {},
      }),
    [[...AXE_TAGS], options.forcedColours] as const,
  );
  const forced = options.forcedColours ? " · forced colours" : "";
  return result.violations.flatMap((violation) =>
    violation.nodes.map((node) => ({
      check: "axe" as const,
      page: options.page,
      width: options.width,
      message: `${violation.id} on ${node.target.join(" ")}${forced} — ${violation.help}`,
    })),
  );
}
