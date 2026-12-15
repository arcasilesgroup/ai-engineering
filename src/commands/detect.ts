// src/commands/detect.ts — `ai-eng detect`: the project profile, design 8.3.
//
// One line per fact with the file that proves it; `--json` prints the same list as one
// machine-readable document. This verb switches nothing on: V2 reads the facts. It
// reads the tree at the repository root, needs no configuration, runs nothing the
// project owns and touches no network path.

import { repoRoot } from "../env.ts";
import { verbUsage } from "../shared-verbs.ts";
import { VERSION } from "../version.ts";
import { detectFacts, type DetectedFact } from "./detect-facts.ts";

/** The version of the JSON document `ai-eng detect --json` prints; its fields and the
 *  fact list are documented in docs/cli.md. Bump the number when a field is removed or
 *  changes meaning. */
export const DETECT_JSON_SCHEMA = "urn:ai-eng:detect:1";

export type DetectDocument = {
  readonly schema: typeof DETECT_JSON_SCHEMA;
  readonly version: string;
  readonly generated_at: string;
  readonly facts: readonly DetectedFact[];
};

export function detectDocument(facts: readonly DetectedFact[], now: Date = new Date()): DetectDocument {
  return { schema: DETECT_JSON_SCHEMA, version: VERSION, generated_at: now.toISOString(), facts };
}

/** One fact per line, its id padded to a column so the evidence files line up. */
function writeHuman(facts: readonly DetectedFact[]): void {
  const noun = facts.length === 1 ? "fact" : "facts";
  process.stdout.write(`${facts.length} ${noun} proved by this tree\n`);
  if (facts.length === 0) return;
  const column = Math.max(...facts.map((fact) => fact.id.length)) + 2;
  for (const fact of facts) process.stdout.write(`${fact.id.padEnd(column)}${fact.evidence.join(", ")}\n`);
}

/** Exit 0 always when the tree was read: the profile is a report, not a gate. Exit 2
 *  when the arguments do not fit. */
export function detectMain(args: readonly string[], options: { readonly json: boolean }): number {
  if (args.length > 0) {
    process.stderr.write(`${verbUsage("detect")}\n`);
    return 2;
  }
  // Any tree can be read, governed or not: the detector is how a repository is found
  // out, so a folder without a declaration above it is read as it stands.
  const root = repoRoot() ?? process.cwd();
  const facts = detectFacts(root);
  if (options.json) process.stdout.write(`${JSON.stringify(detectDocument(facts), null, 2)}\n`);
  else writeHuman(facts);
  return 0;
}
