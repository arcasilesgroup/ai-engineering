// The same call repeated, or the same tool failing over and over with the arguments
// tweaked each time. Window 6 / repeats 3 / failures 5, thresholds in config.toml.
// The only bypass is a written override, which the chain applies after this guard
// denies — never a recipe printed to the model that may be obeying injected text.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Payload } from "../payload.ts";
import { isReadOrControl, loopExact, loopSignature } from "../payload.ts";
import { guardLimits, home, printable, sessionId } from "../env.ts";
import type { GuardResult } from "./result.ts";

const SIGNATURES_KEPT = 20; // distinct failing signatures remembered per session

// ponytail: a host that registers the chain more than once (Copilot runs the repo carrier
// and the machine carriers for one call) delivers the same call within one hook round,
// with no tool_use_id to tell it apart, but with the call's own timestamp. A genuine repeat
// needs a model turn in between, so the same call stamped inside this window is the same
// call. Ceiling: two identical calls in one parallel batch count once; that is not a loop.
const SAME_CALL_MS = 3_000;

type LoopState = {
  recent: string[];
  failures: Record<string, number>;
  denials: Record<string, number>;
  /** When each call was last counted, and the denial it got, so a re-delivery replays it. */
  delivered: Record<string, { at: number; reason?: string; denials?: LoopDenial[] }>;
  /** Last observed result digest per exact call: a repeated read whose output changed is
   *  progress (e.g. an orchestrator polling status), never a stuck loop. */
  results: Record<string, string>;
};

type Limits = ReturnType<typeof guardLimits>;
type LimitScope = { root: string | null; limits: Limits };
type LoopDenial = { root: string | null; reason: string };

function resultDigest(response: unknown): string {
  // A tool's own payload can hold a BigInt, which JSON.stringify refuses. The digest is a
  // loop-detection detail: an odd shape in a response must not become a false deny, so the
  // number is written as its digits instead of throwing the guard up past the chain.
  const text = typeof response === "string" ? response : JSON.stringify(response ?? "", (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value));
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** Where the loop state lives: `repoRoot` is the root the chain resolved for the call, so
 *  the machine home this path hangs off follows the call and not the process's cwd. */
function stateFile(payload: Payload, repoRoot?: string | null): string {
  // The session id is host-supplied (or the AI_ENG_SESSION environment), so the filename
  // is DERIVED, never the raw value: a session id of `../../../.claude/settings` would
  // otherwise make the first guarded call of the session overwrite a file in the user's
  // home — their editor settings, or the machine carrier itself.
  const book = (payload._loop_book ?? "") + sessionId();
  return join(home(repoRoot), "cache", "loop", `${createHash("sha256").update(book).digest("hex").slice(0, 32)}.json`);
}

function loadState(file: string): LoopState {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<LoopState>;
    return {
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
      failures: parsed.failures ?? {},
      denials: parsed.denials ?? {},
      delivered: parsed.delivered ?? {},
      results: parsed.results ?? {},
    };
  } catch {
    return { recent: [], failures: {}, denials: {}, delivered: {}, results: {} };
  }
}

/** When the host says the call happened (Copilot sends epoch ms, its VS Code shape an ISO
 *  string), or null: a host that stamps nothing never re-delivers, so it is never deduped. */
function callTime(payload: Payload): number | null {
  const stamp = payload["timestamp"];
  if (typeof stamp === "number" && Number.isFinite(stamp)) return stamp;
  if (typeof stamp === "string" && Number.isFinite(Date.parse(stamp))) return Date.parse(stamp);
  return null;
}

function saveState(file: string, state: LoopState): void {
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(state));
  } catch {
    /* state must never break the chain */
  }
}

/** Authoritative failure fields only. Scanning output for the word "error" makes a
 *  guard fire on a passing test suite that prints one. */
function failed(payload: Payload): boolean {
  let response = payload.tool_response;
  if (typeof response === "string") {
    try {
      const parsed = JSON.parse(response) as unknown;
      if (parsed !== null && typeof parsed === "object") response = parsed;
    } catch {
      return false;
    }
  }
  if (response !== null && typeof response === "object") {
    const record = response as Record<string, unknown>;
    return Boolean(record["is_error"] || record["isError"]);
  }
  return false;
}

export function runLoopGuard(payload: Payload, repoRoot?: string | null): GuardResult {
  const verdicts = judgeLoop(payload, [{ root: null, limits: guardLimits(repoRoot) }], repoRoot);
  return verdicts[0] === undefined ? undefined : { deny: true, reason: verdicts[0].reason };
}

/** Judge the loop over every governed root: each root's own config supplies its limits
 *  against one shared state, so a denial belongs only to the roots whose thresholds were
 *  crossed and a nested root's looser limits never relax an ancestor's. */
export function runLoopGuardForRoots(
  payload: Payload,
  roots: string[],
  repoRoot?: string | null,
): Array<{ root: string; reason: string }> {
  return judgeLoop(
    payload,
    roots.map((root) => ({ root, limits: guardLimits(root) })),
    repoRoot,
  ).flatMap(({ root, reason }) => (root === null ? [] : [{ root, reason }]));
}

function judgeLoop(payload: Payload, scoped: LimitScope[], repoRoot?: string | null): LoopDenial[] {
  // Reading the same file or reporting progress twice is not a stuck loop; acting twice is.
  if (isReadOrControl(payload.tool_name)) return [];
  const file = stateFile(payload, repoRoot);
  const state = loadState(file);
  const sig = loopSignature(payload);

  if (payload._event !== "PreToolUse") {
    if (failed(payload)) {
      // Reinserted so a still-failing signature moves to the end and the trim drops
      // the ones nothing has touched. Bounded by the call window instead, five
      // failures inside six calls would be a threshold the failure arm can never
      // reach once anything else happens.
      state.failures[sig] = (state.failures[sig] ?? 0) + 1;
      const entries = Object.entries(state.failures);
      state.failures = Object.fromEntries(entries.slice(-SIGNATURES_KEPT));
    } else {
      delete state.failures[sig];
    }
    if (payload.tool_response !== undefined) {
      const call = loopExact(payload);
      const digest = resultDigest(payload.tool_response);
      const previous = state.results[call];
      if (previous !== undefined && previous !== digest) {
        // Observed state progressed: forgive earlier repeats of this exact call while
        // keeping the latest occurrence so a newly stalled loop is still caught.
        let keptLatest = false;
        const pruned: string[] = [];
        for (let i = state.recent.length - 1; i >= 0; i--) {
          const entry = state.recent[i]!;
          if (entry === call) {
            if (!keptLatest) {
              pruned.push(entry);
              keptLatest = true;
            }
          } else {
            pruned.push(entry);
          }
        }
        state.recent = pruned.reverse();
        for (const key of Object.keys(state.denials)) {
          if (key === call || key.endsWith(`\u0000${call}`)) delete state.denials[key];
        }
      }
      delete state.results[call];
      state.results[call] = digest;
      state.results = Object.fromEntries(Object.entries(state.results).slice(-SIGNATURES_KEPT));
    }
    saveState(file, state);
    return [];
  }

  const call = loopExact(payload);
  const at = callTime(payload);
  const previous = state.delivered[call];
  // The same call delivered again by another registration: it was already counted, so it
  // gets the answer the first delivery got instead of counting as a second attempt.
  if (at !== null && previous !== undefined && Math.abs(at - previous.at) <= SAME_CALL_MS) {
    if (previous.denials !== undefined) return previous.denials.filter((entry) => scoped.some(({ root }) => root === entry.root));
    return previous.reason === undefined ? [] : scoped.map(({ root }) => ({ root, reason: previous.reason! }));
  }
  const verdicts = judgeCall(state, call, payload, sig, scoped);
  if (at !== null) {
    state.delivered[call] = {
      at,
      ...(verdicts.length > 0 ? { reason: verdicts[0]!.reason, denials: verdicts } : {}),
    };
    state.delivered = Object.fromEntries(Object.entries(state.delivered).slice(-SIGNATURES_KEPT));
  }
  saveState(file, state);
  return verdicts;
}

function judgeCall(state: LoopState, call: string, payload: Payload, sig: string, scoped: LimitScope[]): LoopDenial[] {
  const maxWindow = Math.max(...scoped.map(({ limits }) => limits.window));
  state.recent = [...state.recent, call].slice(-maxWindow);
  const failureCount = state.failures[sig] ?? 0;
  const crossed = scoped.map(({ root, limits }) => ({
    root,
    limits,
    seen: state.recent.slice(-limits.window).filter((entry) => entry === call).length,
  })).map((entry) => ({ ...entry, repeats: entry.seen >= entry.limits.repeats }));
  let deniedAny = false;
  const verdicts: LoopDenial[] = [];
  for (const { root, limits, seen, repeats } of crossed) {
    if (repeats) {
      // A repetition count per window and per root, carried in the state so the third
      // identical denial escalates (rule 12: the same judgement resolved the same way three
      // times) instead of restating the verdict, and one root's waived early denials do not
      // inflate another root's count.
      const key = root === null ? call : `${root}\u0000${call}`;
      const denials = Math.min((state.denials[key] ?? 0) + 1, limits.window);
      state.denials[key] = denials;
      deniedAny = true;
      if (denials >= 3) {
        const who = printable(loopSignature(payload));
        verdicts.push({
          root,
          reason: `${who} — this exact call has been denied ${denials} times in the last ${limits.window}. The loop is bounded; retrying returns what it returned before. Hand it to a person: an override in .ai-engineering/overrides.toml is the only way through, with reason + until.`,
        });
      } else {
        verdicts.push({
          root,
          reason: `this exact call has been made ${seen} times in the last ${limits.window}. Repeating it will return what it returned before. Say what you expected and what you got, and change the approach — or ask.`,
        });
      }
      continue;
    }
    if (failureCount >= limits.failures) {
      verdicts.push({
        root,
        reason: `${printable(sig)} has failed ${failureCount} times in a row with the arguments tweaked each time. Stop and say what is failing; retrying past this point is guessing, and it is being paid for by the person waiting.`,
      });
    }
  }
  if (deniedAny) {
    const denialEntries = Object.entries(state.denials);
    state.denials = Object.fromEntries(denialEntries.slice(-maxWindow * scoped.length));
  }
  return verdicts;
}
