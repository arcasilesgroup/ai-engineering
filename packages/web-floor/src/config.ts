// Layer 3 declares what this project measures: `web-floor.config.*` carries the base URL
// and the route list, and nothing else. The engine reads it when the command line names no
// target, and a flag always wins over it.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface FloorConfig {
  readonly base?: string;
  readonly routes?: string[];
}

const CONFIG_NAMES = ["web-floor.config.json", "web-floor.config.js", "web-floor.config.mjs", "web-floor.config.ts"];

function readValue(value: unknown): FloorConfig {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const base = typeof record["base"] === "string" ? record["base"] : null;
  const routes = Array.isArray(record["routes"])
    ? record["routes"].filter((route): route is string => typeof route === "string")
    : null;
  return {
    ...(base === null ? {} : { base }),
    ...(routes === null ? {} : { routes }),
  };
}

/** The config in `root`, or null when the project declares none. A JSON file is parsed; a
 *  module is imported and its default export read. */
export async function readFloorConfig(root: string): Promise<FloorConfig | null> {
  const directory = resolve(root);
  const name = CONFIG_NAMES.find((candidate) => existsSync(join(directory, candidate)));
  if (name === undefined) return null;
  const file = join(directory, name);
  if (name.endsWith(".json")) return readValue(JSON.parse(readFileSync(file, "utf8")) as unknown);
  const loaded = (await import(pathToFileURL(file).href)) as { default?: unknown };
  return readValue(loaded.default);
}
