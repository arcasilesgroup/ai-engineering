// The person's policy files: how they told their agents to work. An agent reads them and
// proposes changes; only the person writes them.

import { join } from "node:path";
import { realDestination } from "./real-path.ts";

/** Infinitary keeps its policies in its `knowledge` folder; these are its places under the
 *  home folder on macOS, Linux and Windows. */
const INFINITARY_KNOWLEDGE = [
  "Library/Application Support/infinitary/knowledge",
  ".config/infinitary/knowledge",
  "AppData/Roaming/infinitary/knowledge",
] as const;

/** The preferences file of an orchestrator home (plan v6: `memory/captain.md`). */
const PREFERENCES_FILE = String.raw`\.arcasiles/(?:homes/[^/]+/)?memory/captain\.md`;

const POLICY_FILE = new RegExp(
  String.raw`(?:^|/)(?:(?:${INFINITARY_KNOWLEDGE.map((folder) => folder.replaceAll(".", "\\.")).join("|")})(?=/|$)|${PREFERENCES_FILE}$)`,
  "i",
);

/** Whether a `/`-separated path is a policy file, or sits in the policy folder. */
export function isPolicyFile(path: string): boolean {
  return POLICY_FILE.test(path);
}

/** Whether removing or moving the landed `path` takes a policy file with it. */
export function holdsPolicyFiles(path: string, home: string): boolean {
  return [...INFINITARY_KNOWLEDGE, ".arcasiles/memory/captain.md"]
    .map((place) => realDestination(join(home, place)))
    .some((place) => place === path || place.startsWith(join(path, "/")));
}

export function policyFileReason(target: string): string {
  return `${target} holds your policy, which says how your agents work, and an agent does not write it. Propose the change instead: show the person the new wording, and they apply it.`;
}
