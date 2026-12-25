// ai-eng chain — the entry point scripts/chain-bundle.ts bundles for in-process plugin hosts
// (OMP/OpenCode). Exposes chain(event, payload, opts): the guard chain, never process.exit
// inside the host — a deny returns the verdict to the caller (inProcess: true). These hosts
// refuse a call whose hook throws, so a chain that breaks answers with its note instead.
import { failedOutcome, runChain } from "../src/chain/mod.ts";

export { runChain };

export function chain(event: string, payload: Record<string, unknown>, opts: { surface?: string } = {}) {
  try {
    return runChain(payload, event, { ...opts, inProcess: true });
  } catch (error) {
    return failedOutcome(error);
  }
}
