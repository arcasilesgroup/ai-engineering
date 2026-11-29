#!/usr/bin/env bun
// scripts/surface-docs.ts — the host lines the documents print, derived from
// src/surfaces/surfaces.json, so no document keeps a count or a label of its own.
//
// A host's standing comes from the registry alone (surfaceStanding in
// src/surfaces/adapters.ts): `can.deny` decides enforced or advisory, and a `verified`
// date decides verified or not. `bun scripts/surface-docs.ts` rewrites the standing table
// in docs/configuration.md and the host lines in README.md, between the markers it owns;
// tests/docs-lint.spec.ts fails when either document is stale, and tests/readme-assets.spec.ts
// fails when figure 4 disagrees.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SURFACES, surfaceHosts, surfaceStanding, type Standing, type Surface } from "../src/surfaces/adapters.ts";

export const CONFIGURATION_DOC = join(import.meta.dir, "..", "docs", "configuration.md");
export const README_DOC = join(import.meta.dir, "..", "README.md");
const TABLE_START = "<!-- The standing table is written from src/surfaces/surfaces.json by `bun scripts/surface-docs.ts`. -->";
const TABLE_END = "<!-- End of the standing table. -->";

const STANDINGS: readonly Standing[] = ["enforced, verified", "enforced, unverified", "advisory"];

const MEANING: Record<Standing, string> = {
  "enforced, verified": "a denial blocks the call, and a live probe saw it do so",
  "enforced, unverified": "wired to deny, but no live probe has seen a denial yet",
  advisory: "skills and advice, never a refusal of ours",
};

/** Every surface in registry order, under its standing, named by `namesOf`. */
function byStanding(namesOf: (surface: Surface) => readonly string[]): Record<Standing, string[]> {
  const groups: Record<Standing, string[]> = { "enforced, verified": [], "enforced, unverified": [], advisory: [] };
  for (const surface of SURFACES) groups[surfaceStanding(surface)].push(...namesOf(surface));
  return groups;
}

/** Every host, in registry order, under its standing. */
export function hostsByStanding(): Record<Standing, string[]> {
  return byStanding(surfaceHosts);
}

/** Every surface under the name its product goes by, in registry order, under its standing. */
export function labelsByStanding(): Record<Standing, string[]> {
  return byStanding((surface) => [surface.label]);
}

/** The one date the verified hosts carry. The README says "verified on <date>" once, so a
 *  second date has to be a deliberate rewording, not a silent pick. */
export function verifiedOn(): string {
  const dates = [...new Set(SURFACES.flatMap((surface) => (surface.verified === undefined ? [] : [surface.verified])))];
  if (dates.length !== 1) throw new Error(`surfaces.json carries ${dates.length} verified dates; the README states one, so reword its host lines first`);
  return dates[0] as string;
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

export function numberWord(count: number): string {
  const word = NUMBER_WORDS[count];
  if (word === undefined) throw new Error(`no word for ${count}: extend NUMBER_WORDS`);
  return word;
}

export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `a`, `a and b`, `a, b and c`. */
export function spokenList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The word or verb that agrees with `count`. */
export const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export function hostCounts(): { hosts: number; verified: number; unverified: number; advisory: number } {
  const groups = hostsByStanding();
  const verified = groups["enforced, verified"].length;
  const unverified = groups["enforced, unverified"].length;
  const advisory = groups.advisory.length;
  return { hosts: verified + unverified + advisory, verified, unverified, advisory };
}

/** A host set spoken with its registry ids in code ticks: `a`, `b` and `c`. */
export const spokenHostsInCode = (hosts: readonly string[]): string => spokenList(hosts.map((host) => `\`${host}\``));

/** The answer to "which agents does it work with?", each host under the standing the registry gives it. */
export function readmeFaqLine(): string {
  const groups = labelsByStanding();
  const unverified = groups["enforced, unverified"];
  const advisory = groups.advisory;
  const sentences = [`Measured on ${verifiedOn()}, it enforces and has verified ${spokenList(groups["enforced, verified"])}.`];
  if (unverified.length > 0) sentences.push(`It enforces ${spokenList(unverified)}, but we have not verified ${unverified.length === 1 ? "it" : "them"} on our machine yet.`);
  if (advisory.length > 0) sentences.push(`On ${spokenList(advisory)} it is advisory only.`);
  return sentences.join(" ");
}

/** The two card lines the README prints, in the count they are given, so one host, many hosts and none all read right. */
export function hostCardLines(verified: number, advisoryNames: readonly string[]): { enforced: string; advisory: string } {
  return {
    enforced: `On the ${verified} ${plural(verified, "host", "hosts")} enforced and verified.`,
    advisory: advisoryNames.length === 0 ? "no host" : spokenList(advisoryNames),
  };
}

/** The README's host lines, word for word as the README prints them, in the order the reader meets them. */
export function readmeHostLines(): string[] {
  const { hosts, verified, unverified, advisory } = hostCounts();
  const advisoryNames = spokenList(labelsByStanding().advisory);
  const cards = hostCardLines(verified, labelsByStanding().advisory);
  return [
    `${verified} of ${hosts} agent hosts enforced and verified on ${verifiedOn()}`,
    cards.enforced,
    cards.advisory,
    `${verified} of the ${hosts} agents we list ${plural(verified, "is", "are")} enforced and tested`,
    `${verified} of ${hosts} agent hosts enforced and verified; ${unverified} enforced but unverified, ${advisory} advisory only`,
    `${capitalised(numberWord(verified + unverified))} of the agent tools we list ${plural(verified + unverified, "asks", "ask")} the same small program before each action; we have tested ${numberWord(verified)}.`,
    advisory === 0 ? "" : `The ${numberWord(advisory)} advisory ${plural(advisory, "host", "hosts")}: ${advisoryNames}.`,
    readmeFaqLine(),
  ];
}

export function standingTable(): string {
  const groups = hostsByStanding();
  const rows = STANDINGS.map((standing) => `| ${standing} | ${MEANING[standing]} | ${groups[standing].map((host) => `\`${host}\``).join(", ")} |`);
  return [TABLE_START, "", "| Standing | Meaning | Hosts |", "|---|---|---|", ...rows, "", TABLE_END].join("\n");
}

function hostLineMarkers(index: number): { start: string; end: string } {
  return { start: `<!-- host line ${index + 1} -->`, end: `<!-- end of host line ${index + 1} -->` };
}

/** The document with its standing table replaced by the one the registry renders. */
export function withStandingTable(document: string): string {
  const start = document.indexOf(TABLE_START);
  const end = document.indexOf(TABLE_END);
  if (start < 0 || end < start) throw new Error("docs/configuration.md lost the standing table markers");
  return document.slice(0, start) + standingTable() + document.slice(end + TABLE_END.length);
}

/** README with each host line replaced by the one the registry renders. */
export function withHostLines(document: string): string {
  return readmeHostLines().reduce((rendered, line, index) => {
    const { start, end } = hostLineMarkers(index);
    const from = rendered.indexOf(start);
    const to = rendered.indexOf(end);
    if (from < 0 || to < from) throw new Error(`README.md lost host line ${index + 1}`);
    return rendered.slice(0, from + start.length) + line + rendered.slice(to);
  }, document);
}

if (import.meta.main) {
  writeFileSync(CONFIGURATION_DOC, withStandingTable(readFileSync(CONFIGURATION_DOC, "utf8")));
  writeFileSync(README_DOC, withHostLines(readFileSync(README_DOC, "utf8")));
}
