// What a guard answers the chain with. One declaration, so a new member of the
// union lands in every guard's signature at once instead of drifting per file.

import type { LocalRule } from "./local-rules.ts";

/** A tool result with the credential spans already replaced. `text` is what a host
 *  that only accepts a string should show. `value` keeps the shape the tool returned.
 *  `mcp` is true when the tool name is an MCP tool, the only Cursor result a hook may replace. */
export type ToolResultReplacement = { value: unknown; text: string; mcp: boolean };

/** Refuse with the reason the model reads, allow without a word, or — as the injection
 *  guard does when a local rule matches — allow while naming the rule it matched.
 *  `replacement` is set only when the review redacted a tool result. */
export type GuardResult =
  | { deny: true; reason: string }
  | { deny: false }
  | { review: true; deny: false; reason: string; rule: LocalRule; replacement?: ToolResultReplacement }
  | undefined;
