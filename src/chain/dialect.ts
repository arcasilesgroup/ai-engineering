// One denial protocol per surface family: a denial travels as JSON on stdout, plus a
// status where the host reads one. A denial whose text never arrives reads as
// permission — so the envelope is written and flushed deliberately before exit.
//
// Per host, per the installed versions' docs:
// - claude: exit 2 + the reason on stderr, and NOTHING on stdout. Claude Code still
//   parses stdout JSON on exit 2, and `continue: false` there "stops Claude entirely"
//   (code.claude.com/docs/en/hooks): every denial ended the turn instead of handing the
//   agent the reason, and on Stop it ended the turn the failed check meant to keep
//   going. Exit 2 alone blocks the tool, the prompt, or the stop, per event. On
//   PostToolUse the tool already ran: the reason reaches the agent as feedback, the
//   containment the injection guard asks for, without ending the session.
// - codex: stdout {"hookSpecificOutput":{...,"permissionDecision":"deny"}}, exit 0.
//   A non-zero exit is NOT the contract, and `continue: false` is on Codex's
//   unsupported list — "hook fails, tool proceeds". The wrong envelope fail-opens.
// - cursor: stdout {"permission":"deny",...}, exit 0. Stop instead uses
//   {"followup_message":...}; a non-zero exit is a hook ERROR, not a denial
//   (3.12+ validators, cursor.com/docs/hooks).
// - copilot: stdout {"permissionDecision":"deny","permissionDecisionReason"}, exit 0;
//   exit 2 also denies, but the JSON is the contract that carries the reason.
// - infinitary: Claude Code's protocol, except it never replaces a tool's output, so a
//   redaction must not be claimed there.
// - throw (OpenCode/Oh My Pi) is not here: those two hosts run the chain in-process
//   and their templates turn the outcome into throw/block themselves.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REDACTED_FILE_NOTE } from "../guards/spoken-secret.ts";

export type Dialect = "claude" | "codex" | "cursor" | "copilot" | "infinitary";

function writeJsonAndExit(decision: unknown, status: number): never {
  try {
    process.stdout.write(`${JSON.stringify(decision)}\n`);
  } catch {
    // The stdout write failing must not turn the denial into permission: a closed
    // stdout rewrites exit status 2 into 120 at interpreter shutdown.
    process.exit(2);
  }
  process.exit(status);
}

export function deny(guard: string, message: string, dialect: Dialect = "claude", event = "PreToolUse"): never {
  const text = `[ai-eng] ${guard}: ${message}`;
  process.stderr.write(`${noteText(guard, message)}\n`);
  if (dialect === "codex") {
    writeJsonAndExit({ hookSpecificOutput: { hookEventName: event, permissionDecision: "deny", permissionDecisionReason: text } }, 0);
  }
  if (dialect === "cursor") {
    if (event === "Stop") writeJsonAndExit({ followup_message: text }, 0);
    writeJsonAndExit({ permission: "deny", user_message: text, agent_message: text }, 0);
  }
  if (dialect === "copilot") {
    writeJsonAndExit({ permissionDecision: "deny", permissionDecisionReason: text }, 0);
  }
  process.exit(2);
}

type SpokenNote = { by: string; reason: string };

const noteText = (guard: string, message: string): string => `[ai-eng] ${guard}: ${message}`.replace(/[\r\n]/g, " ");

/** The allowed-rewrite envelope (wrap): same per-host split as deny — Cursor reads
 *  `updated_input`, Copilot `modifiedArgs`, Codex a nested `updatedInput`. A note about the
 *  same call goes to stderr: the rewrite's envelope has no field every host reads. */
export function allowRewrite(command: string, dialect: Dialect = "claude", event = "PreToolUse", note?: SpokenNote): never {
  if (note !== undefined) process.stderr.write(`${noteText(note.by, note.reason)}\n`);
  if (dialect === "codex") {
    writeJsonAndExit({ hookSpecificOutput: { hookEventName: event, permissionDecision: "allow", updatedInput: { command } } }, 0);
  }
  if (dialect === "cursor") {
    writeJsonAndExit({ permission: "allow", updated_input: { command } }, 0);
  }
  if (dialect === "copilot") {
    writeJsonAndExit({ permissionDecision: "allow", modifiedArgs: { command } }, 0);
  }
  writeJsonAndExit({ permission: "allow", updatedInput: { command } }, 0);
}

/** The allowed-call envelope — silence, except where the host's own contract says
 *  otherwise. Cursor blocks on an answer it cannot parse, and a hook file written by an
 *  earlier release declares `failClosed: true`, where an EMPTY stdout is refused too.
 *  Codex documents silence with exit 0 as success, and Claude, Pi and the in-process
 *  hosts never read stdout for an allow — so they get nothing there, on purpose. The note a
 *  review carries is not delivered here: `review` below speaks it, on stderr and on the
 *  channel each host actually renders. */
export function allow(dialect: Dialect = "claude"): void {
  if (dialect !== "cursor") return;
  process.stdout.write(`${JSON.stringify({ permission: "allow" })}\n`);
}

/** The annotated-allow envelope (review): the action runs, and the one-line note goes to
 *  stderr and to the field each host hands its model. It is never a permission: Copilot reads
 *  `permissionDecision: "allow"` as the answer to its own prompt and Codex documents it for a
 *  rewrite only, so a note about a call nobody checked must not carry it. */
export function review(guard: string, message: string, dialect: Dialect = "claude", event = "PreToolUse"): void {
  const text = noteText(guard, message);
  process.stderr.write(`${text}\n`);
  // No host's Stop answer has a field for a note, and an unknown one is a hook error there.
  if (event === "Stop") return allow(dialect);
  const isAfterTool = event === "PostToolUse";
  if (dialect === "cursor") {
    process.stdout.write(`${JSON.stringify({ permission: "allow", agent_message: text, ...(isAfterTool ? { additional_context: text } : {}) })}\n`);
    return;
  }
  // Before a call Copilot has no field for a note alone; stderr carries it.
  if (dialect === "copilot" && !isAfterTool) return;
  process.stdout.write(`${JSON.stringify(dialect === "copilot" ? { additionalContext: text } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } })}\n`);
}

/** A review that also replaces the tool output, only on hosts whose PostToolUse contract
 *  says the hook may change it. Codex parses `updatedMCPToolOutput` and then fails the hook
 *  open, Infinitary replaces nothing, and Cursor may replace an MCP result only: they get
 *  the note, without the words that promise a replacement. */
export function reviewReplacing(
  guard: string,
  message: string,
  dialect: Dialect = "claude",
  event = "PostToolUse",
  replacement: { value: unknown; text: string; mcp: boolean },
): void {
  const canReplace = dialect === "claude" || dialect === "copilot" || (dialect === "cursor" && replacement.mcp);
  if (!canReplace) return review(guard, message.replace(` ${REDACTED_FILE_NOTE}`, ""), dialect, event);
  const text = noteText(guard, message);
  process.stderr.write(`${text}\n`);
  if (dialect === "cursor") {
    process.stdout.write(`${JSON.stringify({ permission: "allow", agent_message: text, additional_context: text, updated_mcp_tool_output: replacement.value })}\n`);
    return;
  }
  if (dialect === "copilot") {
    process.stdout.write(`${JSON.stringify({
      additionalContext: text,
      modifiedResult: { resultType: "success", textResultForLlm: replacement.text },
    })}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: { hookEventName: event, additionalContext: text, updatedToolOutput: replacement.value },
  })}\n`);
}

export type Override = { name: string; reason: string; until?: string };

export type RootOverrides = { root: string; entries: Override[] };

/** Every governed root's `[[guard.off]]` entries, innermost first, read once per call. */
export function readRootOverrides(roots: string[]): RootOverrides[] {
  return roots.map((root) => ({ root, entries: readOverrides(root) }));
}

/** The exception key of every guard that can deny: the guard's own name. `wrap` rewrites
 *  and never denies; the added-line hygiene scan is the only part of the git floor an
 *  exception reaches, and the secret scan, the DECISIONS.md gate and the push rules stay
 *  out of reach. A key outside this list, a wildcard included, excuses nothing. */
export const OVERRIDE_KEYS: readonly string[] = ["no-verify", "main-branch", "injection", "spoken-secret", "stop-checks"];

/** Rules earlier releases refused for. An entry that switches one off is dead text. */
const RETIRED_KEYS: readonly string[] = ["self-protect", "no-stash", "policy", "loop", "checkpoint", "lease"];

/** An exception is time-bound: its `until` is at most this many days after today. */
export const MAX_OVERRIDE_DAYS = 30;

/** Every `[[guard.off]]` entry: the one reader of the only mechanism that turns a guard
 *  off. Whether an entry counts is `overrideProblem`'s question, so doctor can name the
 *  ones the chain refuses.
 *  `[[guard.off]]` parses to `{ guard: { off: [...] } }`: a TOML dotted key nests,
 *  it never survives as the literal `"guard.off"`. Reading the literal yields `[]`
 *  for every file and leaves the switch dead. */
export function readOverrides(repoRoot: string | null): Override[] {
  if (!repoRoot) return [];
  try {
    const path = join(repoRoot, ".ai-engineering", "overrides.toml");
    const doc = Bun.TOML.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const guard = doc["guard"];
    const offs = guard && typeof guard === "object" && !Array.isArray(guard)
      ? (guard as Record<string, unknown>)["off"]
      : undefined;
    if (!Array.isArray(offs)) return [];
    const out: Override[] = [];
    for (const entry of offs) {
      if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>)["name"] === "string") {
        const e = entry as Record<string, unknown>;
        const next: Override = { name: String(e["name"]), reason: typeof e["reason"] === "string" ? e["reason"] : "" };
        if (typeof e["until"] === "string") next.until = e["until"];
        out.push(next);
      }
    }
    return out;
  } catch {
    return [];
  }
}

const DAY_MS = 86_400_000;

/** Whole days until an override expires. `null` means it carries no usable `until`
 *  — which is itself a finding, not a neutral value: an override owes a reason and a date.
 *  `0` = today. Negative ⇒ already expired: the guard is live again and the entry is dead
 *  config the human still has to delete. */
export function overrideDaysLeft(entry: Override, now: number = Date.now()): number | null {
  if (!entry.until || entry.until.length < 10) return null;
  const deadline = Date.parse(`${entry.until.slice(0, 10)}T23:59:59Z`);
  if (!Number.isFinite(deadline)) return null;
  const ms = deadline - now;
  if (ms >= DAY_MS) return Math.ceil(ms / DAY_MS);
  if (ms >= 0) return 0;
  return -Math.ceil(-ms / DAY_MS);
}

/** Why the chain refuses this entry, or null when it excuses its guard right now. Every
 *  rule fails closed: an exception that is not explicit, explained and dated is no
 *  exception at all. */
export function overrideProblem(entry: Override, now: number = Date.now()): string | null {
  if (entry.name.includes("*")) return "a wildcard key excuses nothing — name one guard";
  if (RETIRED_KEYS.includes(entry.name)) return `"${entry.name}" stops nothing any more — remove this entry`;
  if (!OVERRIDE_KEYS.includes(entry.name)) return `"${entry.name}" is no guard key — use one of ${OVERRIDE_KEYS.join(", ")}`;
  if (entry.reason.trim().length === 0) return "no reason — add a reason";
  const days = overrideDaysLeft(entry, now);
  if (days === null) return "no until date — add an until";
  if (days < 0) return `expired ${String(entry.until).slice(0, 10)} — remove it`;
  // Counted in calendar days from today (UTC), the unit a person writes the date in.
  const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  const span = (Date.parse(`${String(entry.until).slice(0, 10)}T00:00:00Z`) - today) / DAY_MS;
  if (span > MAX_OVERRIDE_DAYS) return `until is more than ${MAX_OVERRIDE_DAYS} days out — pick a nearer date`;
  return null;
}

/** The entry that excuses `guard` right now, or null. */
export function overrideActive(overrides: Override[], guard: string, now: number = Date.now()): Override | null {
  return overrides.find((entry) => entry.name === guard && overrideProblem(entry, now) === null) ?? null;
}
