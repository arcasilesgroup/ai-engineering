// src/commands/rules.ts — `ai-eng rules`: the pinned Engineering Rules catalogue.
//
// The catalogue is data. Importing it here bundles the JSON into the binary, so
// `rules` and `rules explain` work with no network and no second copy of the rules.

import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import { editDistance, verbUsage } from "../shared-verbs.ts";
import { VERSION } from "../version.ts";

/** The version of the JSON document `ai-eng rules --json` prints. Bump it when a
 *  field is removed or changes meaning. `rules explain --json` prints the catalogue
 *  record itself, not this document. */
export const RULES_JSON_SCHEMA = "urn:ai-eng:rules:1";

type CatalogueRule = {
  readonly id: string;
  readonly statement: string;
  readonly level: string;
  readonly since: string;
  readonly source: readonly string[];
  readonly "applies-when": string;
  readonly "checked-by": string | null;
  readonly "fixes-by-itself": string | null;
  readonly owner: string;
  readonly "unchecked-because"?: string;
  readonly "axe-rules"?: readonly string[];
  readonly "ahead-of-legal-baseline"?: true;
};

type Catalogue = {
  readonly version: string;
  readonly rules: readonly CatalogueRule[];
};

const release = catalogue as Catalogue;

const MAX_CLOSEST = 8;

/** The ids at the same distance as the nearest one, in id order, capped so a tie
 *  across the whole catalogue does not flood the error. */
function closestIds(typed: string, ids: readonly string[]): readonly string[] {
  const needle = typed.trim().toLowerCase();
  const ranked = ids
    .map((id) => ({ id, distance: editDistance(needle, id.toLowerCase()) }))
    .sort((left, right) => left.distance - right.distance || left.id.localeCompare(right.id));
  const best = ranked[0];
  if (best === undefined) return [];
  return ranked.filter((item) => item.distance === best.distance).slice(0, MAX_CLOSEST).map((item) => item.id);
}

function byId(rules: readonly CatalogueRule[]): CatalogueRule[] {
  return [...rules].sort((left, right) => left.id.localeCompare(right.id));
}

function writeList(rules: readonly CatalogueRule[]): void {
  const idColumn = Math.max(...rules.map((rule) => rule.id.length)) + 2;
  for (const rule of rules) {
    process.stdout.write(`${rule.id.padEnd(idColumn)}${rule.level.padEnd(12)}${rule.source.join("; ")}\n`);
  }
}

function writeRecord(rule: CatalogueRule): void {
  const lines = [
    rule.id,
    `level: ${rule.level}`,
    `since: ${rule.since}`,
    `statement: ${rule.statement}`,
    "source:",
    ...rule.source.map((source) => `  ${source}`),
    `applies-when: ${rule["applies-when"]}`,
    `checked-by: ${rule["checked-by"] ?? "none"}`,
  ];
  if (rule["unchecked-because"] !== undefined) lines.push(`unchecked-because: ${rule["unchecked-because"]}`);
  if (rule["fixes-by-itself"] !== null) lines.push(`fixes-by-itself: ${rule["fixes-by-itself"]}`);
  lines.push(`owner: ${rule.owner}`);
  if (rule["axe-rules"] !== undefined) lines.push(`axe-rules: ${rule["axe-rules"].join(", ")}`);
  if (rule["ahead-of-legal-baseline"] === true) lines.push("ahead-of-legal-baseline: true");
  lines.push("", "Arcasiles Engineering Rules, Arcasiles Group. Rule text is CC-BY-4.0.");
  process.stdout.write(`${lines.join("\n")}\n`);
}

function writeListJson(rules: readonly CatalogueRule[]): void {
  const document = {
    schema: RULES_JSON_SCHEMA,
    version: VERSION,
    catalogue: release.version,
    rules: rules.map((rule) => ({ id: rule.id, level: rule.level, source: rule.source })),
  };
  process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
}

function refuseUnknown(id: string, ids: readonly string[]): number {
  const closest = closestIds(id, ids);
  process.stderr.write(`unknown rule: ${id}\n`);
  process.stderr.write(closest.length === 0 ? "run `ai-eng rules` for the catalogue.\n" : `closest: ${closest.join(", ")}\n`);
  return 2;
}

/** Exit 0 when the catalogue answered. Exit 2 when the arguments do not fit or the
 *  id is not in the catalogue. */
export function rulesMain(args: readonly string[], options: { readonly json: boolean }): number {
  const rules = byId(release.rules);
  const [command, id, extra] = args;
  if (command === undefined) {
    if (options.json) writeListJson(rules);
    else writeList(rules);
    return 0;
  }
  if (command !== "explain" || id === undefined || extra !== undefined) {
    process.stderr.write(`${verbUsage("rules")}\n`);
    return 2;
  }
  const rule = rules.find((item) => item.id === id);
  if (rule === undefined) return refuseUnknown(id, rules.map((item) => item.id));
  if (options.json) process.stdout.write(`${JSON.stringify(rule, null, 2)}\n`);
  else writeRecord(rule);
  return 0;
}
