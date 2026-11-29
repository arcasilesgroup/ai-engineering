// Layer 3 declares what this project measures: `web-floor.config.*` carries the base URL,
// the route list, the widths and the optional storage state of a signed-in session, and
// nothing else. The engine reads it when the command line names no target, and a flag always
// wins over it.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface FloorConfig {
  readonly base?: string;
  readonly routes?: string[];
  readonly widths?: number[];
  /** The project's own Playwright storage state, holding session cookies; never credentials. */
  readonly storageState?: string;
}

const CONFIG_NAMES = ["web-floor.config.json", "web-floor.config.js", "web-floor.config.mjs", "web-floor.config.ts"];

function readWidths(value: unknown, file: string): number[] | null {
  if (!Array.isArray(value)) {
    throw new Error(`${file}: widths takes an array of positive integers, got ${JSON.stringify(value)}`);
  }
  for (const width of value) {
    if (typeof width !== "number" || !Number.isInteger(width) || width < 1) {
      throw new Error(`${file}: widths takes positive integers, got ${JSON.stringify(width)}`);
    }
  }
  return value;
}

function readStorageState(value: unknown, file: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value === "") {
    throw new Error(`${file}: storageState takes a path to a Playwright storage state, got ${JSON.stringify(value)}`);
  }
  return value;
}

function readValue(value: unknown, file: string): FloorConfig {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const base = typeof record["base"] === "string" ? record["base"] : null;
  const routes = Array.isArray(record["routes"])
    ? record["routes"].filter((route): route is string => typeof route === "string")
    : null;
  const widths = record["widths"] === undefined ? null : readWidths(record["widths"], file);
  const storageState = readStorageState(record["storageState"], file);
  return {
    ...(base === null ? {} : { base }),
    ...(routes === null ? {} : { routes }),
    ...(widths === null ? {} : { widths }),
    ...(storageState === null ? {} : { storageState }),
  };
}

/** The config in `root`, or null when the project declares none. A JSON file is parsed; a
 *  module is imported and its default export read. */
export async function readFloorConfig(root: string): Promise<FloorConfig | null> {
  const directory = resolve(root);
  const name = CONFIG_NAMES.find((candidate) => existsSync(join(directory, candidate)));
  if (name === undefined) return null;
  const file = join(directory, name);
  if (name.endsWith(".json")) return readValue(JSON.parse(readFileSync(file, "utf8")) as unknown, name);
  const loaded = (await import(pathToFileURL(file).href)) as { default?: unknown };
  return readValue(loaded.default, name);
}
