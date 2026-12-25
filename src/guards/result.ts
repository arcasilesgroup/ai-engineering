// What a guard answers the chain with. One declaration, so a new member of the
// union lands in every guard's signature at once instead of drifting per file.

import type { LocalRule } from "./local-rules.ts";

/** A tool result with the credential spans already replaced. `text` is what a host
 *  that only accepts a string should show. `value` keeps the shape the tool returned.
 *  `mcp` is true when the tool name is an MCP tool, the only Cursor result a hook may replace. */
export type ToolResultReplacement = { value: unknown; text: string; mcp: boolean };

/** Which rule spoke. A declared local rule carries more fields; these are the ones reported. */
export type NotedRule = Pick<LocalRule, "id" | "name" | "risk">;

/** The action runs, and the task keeps this one line about it. `replacement` is set only
 *  when the note is about a credential the guard redacted from a tool result. */
export type GuardNote = { review: true; deny: false; reason: string; rule: NotedRule; replacement?: ToolResultReplacement };

/** Refuse with the reason the model reads, allow without a word, or allow with a note. */
export type GuardResult = { deny: true; reason: string } | { deny: false } | GuardNote | undefined;

/** A note under a rule the product owns; a person's own rules carry their own name. */
export function noted(id: string, reason: string): GuardNote {
  return { review: true, deny: false, reason, rule: { id, name: id.replaceAll("-", " "), risk: 0.3 } };
}

export function isNote(result: GuardResult): result is GuardNote {
  return result !== undefined && !result.deny && "review" in result;
}
