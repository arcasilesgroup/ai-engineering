// The dispatcher. One process per call (or one import in-process), the only way to run
// anything: a table event→guards and a verdict cache keyed on the fingerprint of one physical
// call. An action is refused only when a guard recognises what it must not do. A guard that
// crashes, or a payload nobody can read, is a note: the action runs and the receipt says so.

import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { repoRoot, isGoverned, governedRoots, adoptSession, sessionId, receiptsDir, loadLocalRules, home } from "../env.ts";
import { GROK_SURFACE, isGrokPayload, normalise, deduplicable, fingerprint, callKey } from "../payload.ts";
import { readNoFollowFile, writeNoFollowFile } from "../shared-project-fs.ts";
import type { Payload } from "../payload.ts";
import { deny, allow, allowRewrite, review, reviewReplacing, readRootOverrides, overrideActive, overrideProblem, type Dialect, type Override, type RootOverrides } from "./dialect.ts";
import { runNoVerify } from "../guards/no-verify.ts";
import { isNote, noted, type GuardNote, type GuardResult, type NotedRule, type ToolResultReplacement } from "../guards/result.ts";
import { leaseMinutes, readLease, recordLease, releaseLease } from "../guards/lease.ts";
import { runMainBranch } from "../guards/main-branch.ts";
import { runInjection } from "../guards/injection.ts";
import { runSpokenSecret, runSpokenSecretResult } from "../guards/spoken-secret.ts";
import { runStopChecks } from "../guards/stop-checks.ts";
import { isTestCommand, rewrite } from "../guards/wrap.ts";
import { writeReceipt, upsertDenyLedger, retainReceipts, isSyntheticProbe, type Receipt, type OverrideUse } from "../receipts.ts";
import { refreshInBackground, sessionStartContext } from "../notice.ts";
import { closeLane, lanes, laneSummary } from "../git/lanes.ts";
import { isolatedGit } from "../git/run.ts";

export type GuardName = "no-verify" | "main-branch" | "injection" | "spoken-secret" | "stop-checks" | "wrap";

type GuardRow = { name: GuardName; matcher: RegExp };
/** One root's refusal of a call; each root's denial is excused only by its own override. */
type GuardDenial = { reason: string; root: string | null };
type GuardOutcome = { deny: true; denials: GuardDenial[] } | { rewriteTo: string } | GuardNote | undefined;

export type ChainContext = {
  repoRoot: string | null;
  /** The governed roots around the call, innermost first: the chosen root and each governed
   *  ancestor above it. Every root's guards, local rules and overrides hold, so a
   *  nested root may tighten what its ancestor enforces, never relax it. */
  roots: string[];
  /** Every `[[guard.off]]` entry of every root; a root's own entries excuse only that
   *  root's denials. */
  overrides: RootOverrides[];
};

/** event -> [(guard, tool matcher)]. Adding an entry point means adding a row here,
 *  and this table is what emits: there is no way to add a hook without instrumentation. */
export const TABLE: Record<string, GuardRow[]> = {
  PreToolUse: [
    { name: "no-verify", matcher: /^(Bash|PowerShell|shell|command|Edit|Write|MultiEdit|NotebookEdit)$/ },
    { name: "main-branch", matcher: /^(Bash|PowerShell|shell|command)$/ },
    { name: "injection", matcher: /^(Read|NotebookRead|ReadFile|Bash|PowerShell|shell|command)$/ },
    { name: "spoken-secret", matcher: /^(Bash|PowerShell|shell|command|Read|ReadFile|Grep|Edit|Write|MultiEdit|NotebookEdit)$/ },
    { name: "wrap", matcher: /^(Bash|PowerShell|shell|command)$/ },
  ],
  Stop: [{ name: "stop-checks", matcher: /^$/ }],
  PostToolUse: [
    { name: "injection", matcher: /^(WebFetch|Fetch|WebSearch|mcp__.*|tool_result)$/ },
    { name: "spoken-secret", matcher: /^(Bash|PowerShell|shell|command|Read|NotebookRead|ReadFile|WebFetch|Fetch|mcp__.*)$/ },
  ],
  // The prompt arm: fires before the user's text enters the transcript. A prompt
  // payload carries no tool at all, and normalise leaves tool_name as "" — the empty
  // name IS this event's signature. Anchored like every row (TABLE invariant test).
  UserPromptSubmit: [{ name: "spoken-secret", matcher: /^$/ }],
  // No guard: a session start only tells the agent what the version cache and the lock
  // say (sessionStartContext). It never denies, and chainMain answers it before runChain.
  SessionStart: [],
  // No guard either: the ending session frees the folder it holds (lease.ts).
  SessionEnd: [],
};

const HOT_PATH_BUDGET_MS = 200;
const UNREADABLE_PAYLOAD = "the hook payload could not be read";
/** The tools that change files or run commands: where they work is what a lease records. */
const WORK_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|shell|command)$/;

export type ChainOptions = {
  surface?: string;
  /** The host's denial vocabulary. Absent = claude, the surface that has
   *  run since second zero. */
  dialect?: Dialect;
  /** In-process mode returns outcomes instead of exiting (OMP/OpenCode plugins). */
  inProcess?: boolean;
  /** The host has no judge of ours (`can.deny` "host-only"): it reads any text on stdout as
   *  a decision, so a note about a call the chain cannot read goes to stderr alone
   *  (docs/surface-capability-matrix.md). */
  hasNoJudge?: boolean;
  /** Judge as if overrides.toml were empty: doctor's probe asks whether the guard itself
   *  still denies, and a person's written exception is not the guard failing. */
  ignoreOverrides?: boolean;
};

export type ChainOutcome =
  | { action: "allow"; guards: string[]; receiptId: string | null }
  | { action: "deny"; by: string; reason: string; guards: string[]; receiptId: string | null }
  | { action: "rewrite"; command: string; guards: string[]; receiptId: string | null }
  | { action: "review"; by: string; reason: string; rule: NotedRule; guards: string[]; receiptId: string | null; replacement?: ToolResultReplacement };

type EventName = keyof typeof TABLE;

function selected(event: string, tool: string): GuardRow[] {
  // The TABLE keys are fixed; the event arrives from the hook payload, not from
  // user-controlled text that could influence which regex runs.
  if (!(event in TABLE)) return [];
  const key: EventName = event;
  // snyk ignore reason: all matchers are hardcoded RegExp literals (TABLE above);
  // `tool` is the value being tested, not the pattern. The matchers are simple
  // alternations (^(A|B|C)$) that cannot cause catastrophic backtracking.
  return TABLE[key]!.filter((row) => row.matcher.test(tool));
}

type Verdict = {
  deny: boolean;
  by?: string;
  message?: string;
  /** The governed root whose guard denied: only that root's own override excuses it. */
  root?: string | null;
  /** The guard that spoke, absent in an entry written before reviews were cached: the
   *  replay names the chain rather than printing `undefined` as a guard. */
  review?: { by?: string; reason: string; rule: NotedRule };
};

/** Verdict cache keyed on the fingerprint of one physical call: a second delivery of
 *  the same call gets the guard's own words instead of re-running every guard. */
function cachedVerdict(file: string, fp: string): Verdict | null {
  try {
    const raw = readNoFollowFile(file);
    if (raw === null) return null;
    const book = JSON.parse(raw) as Record<string, Verdict>;
    const entry = book[fp];
    if (!entry || typeof entry.deny !== "boolean") return null;
    if (entry.deny && !(typeof entry.by === "string" && typeof entry.message === "string")) return null;
    return entry;
  } catch {
    return null;
  }
}

function rememberVerdict(file: string, fp: string, verdict: Verdict): void {
  try {
    let book: Record<string, Verdict> = {};
    try {
      const raw = readNoFollowFile(file);
      if (raw !== null) book = JSON.parse(raw) as Record<string, Verdict>;
    } catch {
      /* first entry, or a book that is not JSON */
    }
    // The directory does not exist until the first verdict lands: without this the write
    // threw ENOENT into the catch below and the cache silently never worked at all.
    mkdirSync(dirname(file), { recursive: true });
    book[fp] = verdict;
    const trimmed: Record<string, Verdict> = {};
    for (const key of Object.keys(book).slice(-500)) trimmed[key] = book[key]!;
    writeNoFollowFile(file, JSON.stringify(trimmed));
  } catch {
    /* state must never break the chain */
  }
}

/** The workspace directory the host says this call belongs to, when it says one. pi and
 *  OMP send `cwd` (measured on omp 18.1.17: ctx.cwd is the workspace root), and Claude
 *  Code sends it at the top level too. The gate resolves the repo from THIS when it is
 *  there: a host process that chdir'd is not the workspace, and the payload is what the
 *  host knows for sure. */
function hostCwd(raw: unknown): string | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  for (const key of ["cwd", "workspaceRoot", "workspacePath"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

/** Several notes on one call read as one line. The first names the rule, and a credential
 *  any of them redacted stays redacted. */
type CallNote = { by: string; rules: string[]; reason: string; rule: NotedRule; replacement?: ToolResultReplacement };

function joinNote(earlier: CallNote | undefined, by: string, note: GuardNote): CallNote {
  if (earlier === undefined) {
    return { by, rules: [note.rule.id], reason: note.reason, rule: note.rule, ...(note.replacement === undefined ? {} : { replacement: note.replacement }) };
  }
  const replacement = earlier.replacement ?? note.replacement;
  return { ...earlier, rules: [...earlier.rules, note.rule.id], reason: `${earlier.reason} ${note.reason}`, ...(replacement === undefined ? {} : { replacement }) };
}

/** One call on its way through the chain: what its receipt and its answer both need. */
type CallRecord = { event: string; tool: string; root: string; options: ChainOptions; started: number; ran: string[] };

/** Run the chain over a normalized payload. */
export function runChain(rawPayload: unknown, event: string, options: ChainOptions = {}): ChainOutcome {
  // One resolution, used by the gate AND by everything below it: the repo the call
  // belongs to. A gate decided on one root while the receipt resolves from another is how
  // a foreign repo gets written to anyway.
  const callCwd = hostCwd(rawPayload) ?? process.cwd();
  const root = repoRoot(callCwd);
  // THE gate, first — before the payload is read and before anything is written.
  // A repo that never declared itself in config.toml gets allow and nothing else:
  // no guards, no receipt, no receipts/ directory invented in a stranger's clone.
  if (root === null || !isGoverned(root)) return { action: "allow", guards: [], receiptId: null };
  const call: CallRecord = { event, tool: "unknown", root, options, started: Date.now(), ran: [] };
  if (rawPayload === null || Array.isArray(rawPayload) || typeof rawPayload !== "object") return unreadableOutcome(call, UNREADABLE_PAYLOAD);
  let payload: Payload;
  let fp: string;
  try {
    payload = normalise(rawPayload as Record<string, unknown>, options.surface, event);
    fp = fingerprint(payload);
  } catch (error) {
    // normalise names what it cannot read with a TypeError, and so does JSON for the BigInt
    // or the cycle an in-process host can hand us; anything else is the payload's own crash.
    return unreadableOutcome(call, error instanceof TypeError && error.message ? error.message : UNREADABLE_PAYLOAD);
  }
  adoptSession(payload.session_id);
  payload._event = event;
  if (typeof payload["cwd"] !== "string" || payload["cwd"].length === 0) payload["cwd"] = callCwd;
  if (event === "PreToolUse" && (typeof payload.tool_name !== "string" || payload.tool_name.trim().length === 0)) {
    return unreadableOutcome(call, "the hook payload names no tool");
  }
  call.tool = payload.tool_name;
  const roots = governedRoots(root);
  if (event === "PreToolUse" && WORK_TOOLS.test(call.tool)) recordWork(payload, roots);
  return judgeCall(payload, fp, call, { repoRoot: root, roots, overrides: options.ignoreOverrides === true ? [] : readRootOverrides(roots) });
}

function judgeCall(payload: Payload, fp: string, call: CallRecord, ctx: ChainContext): ChainOutcome {
  // Same call, same answer: no guard decides the same call twice. The file sits under the
  // machine home and outside the repo: a checkout the governed party can write must not be
  // able to store its own allow. The filename is DERIVED, never the raw session id: a
  // host-supplied string with a slash or `..` in it would put this write outside the cache.
  const dedup = deduplicable(payload) && call.event === "PreToolUse";
  const cacheFile = join(home(call.root), "cache", "verdicts", `${createHash("sha256").update(payload.session_id ?? "proc").digest("hex").slice(0, 32)}.json`);
  const replayed = dedup ? replayedOutcome(cachedVerdict(cacheFile, fp), call, ctx) : null;
  if (replayed !== null) return replayed;

  let note: CallNote | undefined;
  // The denials a person's written exception let through, each on the receipt.
  const excused: OverrideUse[] = [];
  for (const row of selected(call.event, call.tool)) {
    call.ran.push(row.name);
    const outcome = dispatchGuard(row.name, payload, ctx);
    if (outcome === undefined) continue;
    // Never cached: a replayed rewrite entry would flip the second delivery of the same
    // physical call from rewrite to deny. Uncached, it simply rewrites again.
    if ("rewriteTo" in outcome) return rewriteOutcome(outcome.rewriteTo, call, excused, note);
    if (!outcome.deny) {
      note = joinNote(note, row.name, outcome);
      continue;
    }
    const ruled = outcome.denials.map((denial) => ({ denial, entry: overrideActive(rootEntries(ctx, denial.root), row.name) }));
    const blocking = ruled.find(({ entry }) => entry === null)?.denial;
    if (blocking !== undefined) {
      // The cache keeps the guard's own words: the entry clause is composed when it speaks.
      if (dedup) rememberVerdict(cacheFile, fp, { deny: true, by: row.name, message: blocking.reason, root: blocking.root });
      return denyOutcome(row.name, denialReason(row.name, blocking.reason, blocking.root, ctx), call, callKey(payload));
    }
    for (const { entry } of ruled) {
      if (entry !== null && !excused.some((use) => use.key === entry.name)) {
        excused.push({ key: entry.name, reason: entry.reason, until: entry.until ?? "" });
      }
    }
  }

  // An allow an exception granted is never cached: once its `until` passes, the same call
  // must meet the guard again. Nor is a crash: the next delivery may be judged.
  if (dedup && excused.length === 0 && note?.rules.includes(GUARD_FAILED) !== true) {
    rememberVerdict(cacheFile, fp, note === undefined ? { deny: false } : { deny: false, review: { by: note.by, reason: note.reason, rule: note.rule } });
  }
  return allowOutcome(call, note, excused);
}

/** The answer a call already got, or null when it must be judged live. A replay leaves no
 *  receipt: one refused action is counted once, however many hooks of ours saw it. */
function replayedOutcome(verdict: Verdict | null, call: CallRecord, ctx: ChainContext): ChainOutcome | null {
  if (verdict === null) return null;
  if (!verdict.deny) {
    if (verdict.review === undefined) return { action: "allow", guards: [], receiptId: null };
    return { action: "review", by: verdict.review.by ?? "chain", reason: verdict.review.reason, rule: verdict.review.rule, guards: [], receiptId: null };
  }
  // The record says what the guard decided before a person wrote the exception. When the
  // root that denied holds an active exception now, the call is judged live instead, so a
  // guard further down the table still decides it.
  const by = verdict.by ?? "chain";
  const denialRoot = verdict.root ?? call.root;
  if (overrideActive(rootEntries(ctx, denialRoot), by) !== null) return null;
  const outcome: ChainOutcome = { action: "deny", by, reason: denialReason(by, verdict.message ?? "denied", denialRoot, ctx), guards: [], receiptId: null };
  return speakDenial(outcome, call);
}

/** The action runs. With a note, the host's own channel carries it: the plugin templates and
 *  each dialect's envelope name the guard and the rule it came from. */
function allowOutcome(call: CallRecord, note?: CallNote, excused: OverrideUse[] = []): ChainOutcome {
  const receiptId = recordCall(call, "allow", { denied_by: null, ...(note === undefined ? {} : { noted: note.rules }) }, excused);
  if (note === undefined) return { action: "allow", guards: call.ran, receiptId };
  const { by, reason, rule, replacement } = note;
  return { action: "review", by, reason, rule, guards: call.ran, receiptId, ...(replacement === undefined ? {} : { replacement }) };
}

/** A call the chain cannot read. Nothing was recognised in it, so it runs, and the note says
 *  that nobody checked it. */
function unreadableOutcome(call: CallRecord, why: string): ChainOutcome {
  return allowOutcome(call, joinNote(undefined, "chain", noted("unreadable-payload", `${sentenceEnd(why)} This action ran unchecked.`)));
}

const sentenceEnd = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

/** Which session works where (lease.ts). A record that cannot be written stops nothing. */
function recordWork(payload: Payload, roots: readonly string[]): void {
  try {
    for (const root of roots) recordLease(payload, root);
  } catch {
    /* the lease only keeps a folder from being tidied; the action does not wait for it */
  }
}

const latencyOf = (call: CallRecord): number => Math.max(1, Date.now() - call.started);

/** Write the chain's receipt, then let retention run (its daily claim makes every
 *  call after the backlog is clear a single failed create). The git floor never calls this. */
function recordCall(call: CallRecord, outcome: "allow" | "deny", verdict: Omit<Receipt["guards"], "ran">, excused: OverrideUse[] = [], latency = latencyOf(call)): string | null {
  const written = writeReceipt({
    event: call.event,
    surface: call.options.surface ?? "unknown",
    tool: call.tool,
    guards: { ran: call.ran, ...verdict },
    latency_ms: latency,
    outcome,
    session_id: sessionId(),
    ...(excused.length > 0 ? { override: excused } : {}),
  }, call.root);
  if (written === null) return null;
  retainReceipts(call.root);
  return written.operation_id;
}

/** What `ai-eng wrap` asks before it runs anything, so the wrapper can never run a command
 *  the guards did not see: the guards that judge what a command DOES, in the governed
 *  root of the directory it runs in. */
export function judgeWrappedCommand(command: string, cwd: string): string | null {
  const root = repoRoot(cwd);
  // The chain only rewrites inside a governed repo, so a wrap anywhere else was not ours:
  // run from outside, it would be a way to reach the governed repo with nothing judging.
  if (root === null || !isGoverned(root)) return "ai-eng wrap only runs inside the governed repository that rewrote the command";
  const roots = governedRoots(root);
  const payload = normalise({ tool_name: "Bash", tool_input: { command }, cwd });
  payload._event = "PreToolUse";
  // The same exceptions as the call that was rewritten: without them, a command an
  // override let through would be refused again by its own wrapper.
  const ctx: ChainContext = { repoRoot: root, roots, overrides: readRootOverrides(roots) };
  for (const name of ["no-verify", "main-branch", "injection", "spoken-secret"] as const) {
    const outcome = dispatchGuard(name, payload, ctx);
    if (outcome === undefined || !("denials" in outcome)) continue;
    const blocking = outcome.denials.find((denial) => overrideActive(rootEntries(ctx, denial.root), name) === null);
    if (blocking !== undefined) return blocking.reason;
  }
  return null;
}

/** What the root's own overrides.toml holds. Each root's denial answers only to that root's
 *  file, so a nested root may waive its own extra strictness and never a denial its ancestor
 *  produced. */
function rootEntries(ctx: ChainContext, root: string | null): Override[] {
  if (root === null) return [];
  return ctx.overrides.find((candidate) => candidate.root === root)?.entries ?? [];
}

/** The words a denial reaches a person with: the guard's own, which root denied, and why
 *  the entry overrides.toml holds for that guard excuses nothing — so a refused entry is
 *  said by the call that needed it, on the first delivery and on a replay, not only by doctor. */
function denialReason(guard: string, reason: string, denialRoot: string | null, ctx: ChainContext): string {
  const entry = rootEntries(ctx, denialRoot).find((row) => row.name === guard);
  const refused = entry === undefined ? null : overrideProblem(entry);
  const clause = refused === null ? "" : ` (the "${guard}" entry in .ai-engineering/overrides.toml excuses nothing: ${refused})`;
  const from = denialRoot !== null && denialRoot !== ctx.repoRoot ? ` Denied by the governed root ${denialRoot}.` : "";
  return `${reason}${clause}${from}`;
}

/** Guards whose verdict depends on the governed root: every root around the call holds
 *  its own, so they are judged for each of them and every denial is attached to its root. */
const ROOT_SCOPED: ReadonlySet<GuardName> = new Set(["no-verify", "injection", "stop-checks"]);

const GUARD_FAILED = "guard-failed";

function dispatchGuard(name: GuardName, payload: Payload, ctx: ChainContext): GuardOutcome {
  if (name === "wrap") return orNote(name, () => wrapOutcome(payload));
  const judge = (root: string | null): GuardResult => orNote(name, () => judgeGuard(name, payload, root));
  if (ROOT_SCOPED.has(name)) return outcomeOfRoots(ctx.roots.map((root) => ({ root, result: judge(root) })));
  // A root-independent guard judges the call once and every governed root owns the
  // refusal: each must hold its own exception to excuse it.
  const result = judge(ctx.repoRoot);
  return outcomeOfRoots(ctx.roots.map((root) => ({ root, result })));
}

/** A guard that crashed recognised nothing: its note joins the others and the action runs. */
function orNote<Answer>(name: GuardName, judge: () => Answer): Answer | GuardNote {
  try {
    return judge();
  } catch {
    return noted(GUARD_FAILED, `the ${name} check failed with an internal error, so this action ran without it. Run \`ai-eng doctor\` and report what it says.`);
  }
}

function wrapOutcome(payload: Payload): GuardOutcome {
  const command = payload.tool_input["command"];
  if (typeof command !== "string" || !isTestCommand(command).wrap) return undefined;
  return { rewriteTo: rewrite(command) };
}

/** Every root's refusal, or the first root's note: a rule two roots share is said once. */
function outcomeOfRoots(judged: { root: string; result: GuardResult }[]): GuardOutcome {
  const denials = judged.flatMap(({ root, result }) => (result?.deny === true ? [{ reason: result.reason, root }] : []));
  if (denials.length > 0) return { deny: true, denials };
  return judged.map(({ result }) => result).find(isNote);
}

function judgeGuard(name: GuardName, payload: Payload, root: string | null): GuardResult {
  switch (name) {
    case "no-verify":
      return runNoVerify(payload, root);
    case "main-branch":
      return runMainBranch(payload);
    case "injection":
      return runInjection({ ...payload, localRules: loadLocalRules(root) });
    case "spoken-secret":
      return payload._event === "PostToolUse" ? runSpokenSecretResult(payload) : runSpokenSecret(payload);
    case "stop-checks":
      return runStopChecks(payload, root);
    default:
      return undefined;
  }
}

function denyOutcome(by: string, guardReason: string, call: CallRecord, key: string): ChainOutcome {
  // The cross-session ledger ticks once per real denial, never on a replay of the same
  // physical call. The upsert returns how many times this exact call was denied BEFORE this
  // one; a repeat gets one clause on the message. It never touches the verdict. The call
  // doctor makes to test the chain is the same at every run, and nobody repeated it.
  const repeats = isSyntheticProbe({ session_id: sessionId() }) ? 0 : upsertDenyLedger(receiptsDir(call.root), key);
  const reason = repeats > 0 ? `${guardReason} · this exact call has been denied ${repeats} times before` : guardReason;
  const latency = latencyOf(call);
  const receiptId = recordCall(call, "deny", { denied_by: by }, [], latency);
  if (latency > HOT_PATH_BUDGET_MS) {
    process.stderr.write(`[ai-eng] chain: hot path over ${HOT_PATH_BUDGET_MS} ms (${latency} ms)\n`);
  }
  return speakDenial({ action: "deny", by, reason, guards: call.ran, receiptId }, call);
}

/** In-process hosts read the outcome; every other host reads its own envelope and the exit. */
function speakDenial(outcome: Extract<ChainOutcome, { action: "deny" }>, call: CallRecord): ChainOutcome {
  if (call.options.inProcess === true) return outcome;
  deny(outcome.by, outcome.reason, call.options.dialect ?? "claude", call.event);
}

function rewriteOutcome(command: string, call: CallRecord, excused: OverrideUse[], note: CallNote | undefined): ChainOutcome {
  const receiptId = recordCall(call, "allow", { denied_by: null, ...(note === undefined ? {} : { noted: note.rules }) }, excused);
  if (call.options.inProcess === true) return { action: "rewrite", command, guards: call.ran, receiptId };
  allowRewrite(command, call.options.dialect ?? "claude", call.event, note);
}

/** The lanes that need a decision, in one line — from git and the cached forge answer,
 *  never the network. A lane whose landing is proven is closed first, without asking (D-015):
 *  its tip goes to refs/archive, and a folder with uncommitted work, the branch checked out
 *  here, or a folder another session is writing in is left alone. A board that cannot be
 *  read says nothing: this event never blocks. */
function laneLine(root: string, session: string): string | null {
  try {
    const board = lanes(root, { refresh: false });
    const current = isolatedGit(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim() || null;
    const minutes = leaseMinutes(root);
    const isHeldElsewhere = (path: string): boolean => {
      const lease = readLease(path);
      return lease !== null && lease.session !== session && Date.now() - lease.ts < minutes * 60_000;
    };
    const closed = board.lanes
      .filter((lane) => lane.state === "landed")
      .filter((lane) => closeLane(root, lane, current, isHeldElsewhere).isClosed)
      .map((lane) => lane.name);
    const open = { ...board, lanes: board.lanes.filter((lane) => !closed.includes(lane.name)) };
    const closedLine = closed.length === 0
      ? null
      : `lanes: closed ${closed.join(", ")} (landed; each tip kept in refs/archive/<branch>, back with git branch <branch> refs/archive/<branch>)`;
    return [closedLine, laneSummary(open)].filter((line) => line !== null).join("\n") || null;
  } catch {
    return null;
  }
}

/** SessionStart: information only. In a governed repo, the version lines go to the
 *  agent as additionalContext — the JSON shape Claude Code and Codex both read (Codex
 *  rejects plain text). Anything unreadable is silence: this event never blocks. */
export function sessionStart(raw: string): void {
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* no payload: resolve the repo from the cwd */
  }
  const root = repoRoot(hostCwd(body));
  if (root === null || !isGoverned(root)) return;
  const session = body !== null && typeof body === "object" && typeof (body as Record<string, unknown>)["session_id"] === "string"
    ? String((body as Record<string, unknown>)["session_id"])
    : "";
  const context = [sessionStartContext(root, refreshInBackground), laneLine(root, session)].filter((line) => line !== null).join("\n");
  if (context === "") return;
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } })}\n`);
}

/** SessionEnd: the session that holds this folder lets it go now, instead of in fifteen
 *  minutes. Only its own lease: another session's is never released from here. */
export function sessionEnd(raw: string): void {
  let body: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    return;
  }
  const session = typeof body["session_id"] === "string" ? body["session_id"] : "";
  const root = repoRoot(hostCwd(body));
  if (root === null || session === "" || !isGoverned(root)) return;
  for (const governedRoot of governedRoots(root)) releaseLease(governedRoot, session);
}

/** stdio entry used by `ai-eng chain <event>`: stdin payload → verdict on stdout. */
export function chainMain(event: string, raw: string, options: ChainOptions = {}): void {
  if (event === "SessionStart") {
    sessionStart(raw);
    process.exit(0);
  }
  if (event === "SessionEnd") {
    sessionEnd(raw);
    process.exit(0);
  }
  if (!raw.trim()) process.exit(0); // nothing was decided, so there is nothing to judge
  const body = parsedJson(raw);
  const isGrok = body !== null && typeof body === "object" && isGrokPayload(body as Record<string, unknown>);
  const host: ChainOptions = isGrok ? { ...options, surface: GROK_SURFACE, dialect: "claude" } : options;
  speakAllowed(runChain(body, event, host), event, host);
  process.exit(0);
}

/** A crash outside every guard: the action runs, and the note says nobody checked it. */
export function failedOutcome(error: unknown): ChainOutcome {
  const why = error instanceof Error ? error.message : String(error);
  const { reason, rule } = noted(GUARD_FAILED, `ai-eng failed (${why}), so this action ran unchecked. Run \`npx ai-engineering@latest update\`.`);
  return { action: "review", by: "chain", reason, rule, guards: [], receiptId: null };
}

function parsedJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** An allow is a verdict too, and one host reads an empty answer as a refusal. A note rides
 *  the annotation channel, which names the guard that spoke. */
export function speakAllowed(outcome: ChainOutcome, event: string, options: ChainOptions): void {
  const dialect = options.dialect ?? "claude";
  if (outcome.action === "allow") return allow(dialect);
  if (outcome.action !== "review") return;
  if (options.hasNoJudge === true) process.stderr.write(`[ai-eng] ${outcome.by}: ${outcome.reason}\n`);
  else if (outcome.replacement !== undefined) reviewReplacing(outcome.by, outcome.reason, dialect, event, outcome.replacement);
  else review(outcome.by, outcome.reason, dialect, event);
}
