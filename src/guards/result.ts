// What a guard answers the chain with. One declaration, so a new member of the
// union lands in every guard's signature at once instead of drifting per file.

import type { LocalRule } from "./local-rules.ts";

/** Refuse with the reason the model reads, allow without a word, or — as the injection
 *  guard does when a local rule matches — allow while naming the rule it matched. */
export type GuardResult =
  | { deny: true; reason: string }
  | { deny: false }
  | { review: true; deny: false; reason: string; rule: LocalRule }
  | undefined;
