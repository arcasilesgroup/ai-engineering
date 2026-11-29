// What a guard answers the chain with. One declaration, so a new member of the
// union lands in every guard's signature at once instead of drifting per file.

import type { LocalRule } from "./local-rules.ts";

/** Refuse with the reason the model reads, allow, or have nothing to say. */
export type GuardResult = { deny: true; reason: string } | { deny: false } | undefined;

/** Injection can also allow a call while telling the model which local rule it matched. */
export type ReviewResult = { review: true; deny: false; reason: string; rule: LocalRule };

/** Injection's answer: the shared verdict, plus the review announcement no other guard makes. */
export type InjectionGuardResult = GuardResult | ReviewResult;
