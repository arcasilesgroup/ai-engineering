// The optional DTCG 2025.10 module: a tokens file, when the project declares one, is the
// list of colours the page is allowed to paint. Anything else on the page is drift.
//
// Only colours are read. A token tree carries type, spacing and motion too, and the floor
// has no measurement that would make a judgement about them.

import { readFileSync } from "node:fs";

const LONG_HEX = /^#[0-9a-f]{6}$/i;
const SHORT_HEX = /^#[0-9a-f]{3}$/i;

function normalised(value: string): string | null {
  if (LONG_HEX.test(value)) return value.toLowerCase();
  if (SHORT_HEX.test(value)) return `#${value.slice(1).split("").map((digit) => digit + digit).join("")}`.toLowerCase();
  return null;
}

function fromComponents(components: readonly number[]): string {
  return `#${components
    .slice(0, 3)
    .map((component) => Math.round(component * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Every colour a DTCG tree defines, as `#rrggbb`. */
function tokenColours(tree: unknown): string[] {
  const colours = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const record = node as Record<string, unknown>;
    const value = record["$value"];
    if (typeof value === "string") {
      const hex = normalised(value);
      if (hex !== null) colours.add(hex);
    }
    if (typeof value === "object" && value !== null) {
      const colour = value as Record<string, unknown>;
      const hex = typeof colour["hex"] === "string" ? normalised(colour["hex"]) : null;
      const components = colour["components"];
      if (hex !== null) colours.add(hex);
      else if (Array.isArray(components) && components.length >= 3 && components.every((part) => typeof part === "number")) {
        const space = colour["colorSpace"];
        if (space !== undefined && space !== "srgb") {
          throw new Error(`unsupported DTCG colour space ${JSON.stringify(space)}: only srgb or an explicit hex is read`);
        }
        colours.add(fromComponents(components as number[]));
      }
    }
    for (const [key, child] of Object.entries(record)) if (key !== "$value") walk(child);
  };
  walk(tree);
  return [...colours];
}

/** The colours a DTCG 2025.10 tokens file defines, as `#rrggbb`. */
export function readTokenColours(path: string): string[] {
  return tokenColours(JSON.parse(readFileSync(path, "utf8")) as unknown);
}
