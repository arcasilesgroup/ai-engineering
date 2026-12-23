// The dispatcher. One process per call (or one import in-process), the only way to
// run anything. A table event→guards, a verdict cache keyed on the fingerprint of
// one physical call, fail-closed on any guard crash — a guard that cannot decide
// denies, because denying everything on a surface is how you disable a whole
// product by installing it.

import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { repoRoot, isGoverned, governedRoots, adoptSession, sessionId, receiptsDir, loadLocalRules, home, INFINITARY_SURFACE } from "../env.ts";
import { GROK_SURFACE, isGrokPayload, normalise, deduplicable, fingerprint, loopExact } from "../payload.ts";
import { readNoFollowFile, writeNoFollowFile } from "../shared-project-fs.ts";
import type { Payload } from "../payload.ts";
import { deny, allow, allowRewrite, review, reviewReplacing, readRootOverrides, overrideActive, overrideProblem, type Dialect, type Override, type RootOverrides } from "./dialect.ts";
import { runNoVerify } from "../guards/no-verify.ts";
import type { GuardResult, ToolResultReplacement } from "../guards/result.ts";
import { runNoStash } from "../guards/no-stash.ts";
import { leaseMinutes, readLease, releaseLease, runLease } from "../guards/lease.ts";
import { runSelfProtect } from "../guards/self-protect.ts";
import { policyModeFor, runPolicy } from "../guards/policy.ts";
import { runInjection } from "../guards/injection.ts";
import { runSpokenSecret, runSpokenSecretResult } from "../guards/spoken-secret.ts";
import { runLoopGuardForRoots } from "../guards/loop.ts";
import { checkpointMarkerOwners, runCheckpointGuard } from "../guards/checkpoint.ts";
import { isTestCommand, rewrite } from "../guards/wrap.ts";
import { writeReceipt, upsertDenyLedger, retainReceipts, type Receipt, type OverrideUse } from "../receipts.ts";
import { refreshInBackground, sessionStartContext } from "../notice.ts";
import { closeLane, lanes, laneSummary } from "../git/lanes.ts";
import { isolatedGit } from "../git/run.ts";

export type GuardName = "self-protect" | "no-verify" | "no-stash" | "policy" | "injection" | "loop" | "wrap" | "spoken-secret" | "checkpoint" | "lease";

type GuardRow = { name: GuardName; matcher: RegExp };
/** One root's refusal of a call; each root's denial is excused only by its own override. */
type GuardDenial = { reason: string; crashed?: boolean; root: string | null };
type GuardOutcome = { deny: true; denials: GuardDenial[]; rewriteTo?: string } | { deny: false; review: true; reason: string; rule: { id: string; name: string; risk: number }; replacement?: ToolResultReplacement } | undefined;

export type ChainContext = {
  repoRoot: string | null;
  /** The governed roots around the call, innermost first: the chosen root and each governed
   *  ancestor above it. Every root's guards, policy, local rules and overrides hold, so a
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
    { name: "self-protect", matcher: /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|shell|command)$/ },
    { name: "no-verify", matcher: /^(Bash|PowerShell|shell|command|Edit|Write|MultiEdit|NotebookEdit)$/ },
    { name: "no-stash", matcher: /^(Bash|PowerShell|shell|command)$/ },
    { name: "policy", matcher: /^(Bash|PowerShell|shell|command)$/ },
    { name: "injection", matcher: /^(Read|NotebookRead|ReadFile|Bash|PowerShell|shell|command)$/ },
    { name: "loop", matcher: /^.*$/ },
    { name: "checkpoint", matcher: /^(Write|Edit|MultiEdit|NotebookEdit|Task|Agent|Bash|PowerShell|shell|command)$/ },
    { name: "lease", matcher: /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|shell|command)$/ },
    { name: "spoken-secret", matcher: /^(Bash|PowerShell|shell|command|Read|ReadFile|Grep|Edit|Write|MultiEdit|NotebookEdit)$/ },
    { name: "wrap", matcher: /^(Bash|PowerShell|shell|command)$/ },
  ],
  Stop: [{ name: "checkpoint", matcher: /^$/ }],
  PostToolUse: [
    { name: "injection", matcher: /^(WebFetch|Fetch|WebSearch|mcp__.*|tool_result)$/ },
    { name: "spoken-secret", matcher: /^(Bash|PowerShell|shell|command|Read|NotebookRead|ReadFile|WebFetch|Fetch|mcp__.*)$/ },
    { name: "loop", matcher: /^.*$/ },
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
const UNREADABLE_PAYLOAD = "BLOCKED: the hook payload could not be read, so nothing here can say whether this action is safe.";

export type ChainOptions = {
  surface?: string;
  /** The host's denial vocabulary. Absent = claude, the surface that has
   *  run since second zero. */
  dialect?: Dialect;
  /** In-process mode returns outcomes instead of exiting (OMP/OpenCode plugins). */
  inProcess?: boolean;
  /** The host has no judge of ours (`can.deny` "host-only"): its payload names no tool we
   *  mapped, and it reads a non-zero exit as a deny on EVERY call. A payload the chain
   *  cannot read is therefore allowed with a reason instead of denied — a hook that
   *  cannot judge must not lock a person out of their editor (docs/surface-capability-matrix.md). A surface we can
   *  govern keeps the fail-closed boundary. */
  hasNoJudge?: boolean;
  /** Judge as if overrides.toml were empty: doctor's probe asks whether the guard itself
   *  still denies, and a person's written exception is not the guard failing. */
  ignoreOverrides?: boolean;
};

export type ChainOutcome =
  | { action: "allow"; guards: string[]; receiptId: string | null }
  | { action: "deny"; by: string; reason: string; guards: string[]; receiptId: string | null }
  | { action: "rewrite"; command: string; guards: string[]; receiptId: string | null }
  | { action: "review"; by: string; reason: string; rule: { id: string; name: string; risk: number }; guards: string[]; receiptId: string | null; replacement?: ToolResultReplacement };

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
  /** The guard did not decide: it crashed. A crash denies, and no entry excuses a crash. */
  crashed?: boolean;
  /** The governed root whose guard denied: only that root's own override excuses it. */
  root?: string | null;
  /** The guard that spoke, absent in an entry written before reviews were cached: the
   *  replay names the chain rather than printing `undefined` as a guard. */
  review?: { by?: string; reason: string; rule: { id: string; name: string; risk: number } };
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

/** Run the chain over a normalized payload. A crash inside a guard is a DENY, not a pass. */
export function runChain(rawPayload: Record<string, unknown>, event: string, options: ChainOptions = {}): ChainOutcome {
  const started = Date.now();
  // One resolution, used by the gate AND by everything below it: the repo the call
  // belongs to. A gate decided on one root while the receipt resolves from another is how
  // a foreign repo gets written to anyway.
  const callCwd = hostCwd(rawPayload) ?? process.cwd();
  const root = repoRoot(callCwd);
  // THE gate, first — before the payload is read and before anything is written.
  // A repo that never declared itself in config.toml gets allow and nothing else:
  // no guards, no receipt, no receipts/ directory invented in a stranger's clone.
  // This is the one fail-open in the system, and it is bounded to one question,
  // asked in one place. Everything below assumes a repo that asked for policy.
  if (root === null || !isGoverned(root)) return { action: "allow", guards: [], receiptId: null };
  const roots = governedRoots(root);
  if (rawPayload === null || Array.isArray(rawPayload) || typeof rawPayload !== "object") {
    return denyOutcome("chain", UNREADABLE_PAYLOAD, [], event, options, started, root, "unknown");
  }
  // The payload boundary is fail-closed like every guard: an object that throws while
  // being read (an in-process host can hand us one) must deny, never escape as an
  // uncaught exception — a crashing hook is a hook that lets the call through.
  let payload: Payload;
  try {
    payload = normalise(rawPayload, options.surface, event);
  } catch (error) {
    if (options.hasNoJudge === true) return allowUnjudged(options);
    // normalise refuses on purpose (an unmeasured tool, an ambiguous patch) with a TypeError
    // that says which; anything else is a payload that could not be read at all.
    const why = error instanceof TypeError && error.message ? `BLOCKED: ${error.message} Nothing here can say whether this action is safe, so it was not run.` : UNREADABLE_PAYLOAD;
    return denyOutcome("chain", why, [], event, options, started, root, "unknown");
  }
  adoptSession(payload.session_id);
  payload._event = event;
  // Where a second hook of ours also judges the call (Claude Code's beside Infinitary's,
  // Cursor's beside Grok Build's once a person switches its entries on), one loop book would
  // count every call twice.
  payload._loop_book = options.surface === INFINITARY_SURFACE || options.surface === GROK_SURFACE ? `${options.surface}\0` : "";
  if (typeof payload["cwd"] !== "string" || payload["cwd"].length === 0) payload["cwd"] = callCwd;
  const tool = payload.tool_name;
  if (event === "PreToolUse" && (typeof tool !== "string" || tool.trim().length === 0)) {
    if (options.hasNoJudge === true) return allowUnjudged(options);
    return denyOutcome(
      "chain",
      "BLOCKED: PreToolUse payload has no tool name, so it cannot be evaluated safely.",
      [],
      event,
      options,
      started,
      root,
      "unknown",
    );
  }
  // Phase 1: the injection guard reads each root's own local rules; judgeGuard attaches
  // them per root so a denial is attributed to the root that declared the rule.
  // A BigInt or a cycle in an in-process tool_input makes JSON.stringify throw: a payload
  // that cannot be fingerprinted cannot be judged, so it denies like any unreadable one.
  let fp: string;
  try {
    fp = fingerprint(payload);
  } catch {
    return denyOutcome("chain", UNREADABLE_PAYLOAD, [], event, options, started, root, "unknown");
  }

  const ctx: ChainContext = {
    repoRoot: root,
    roots,
    overrides: options.ignoreOverrides === true ? [] : readRootOverrides(roots),
  };

  // Same call, same answer: no guard decides the same call twice. The file sits
  // beside the loop window, under the machine home and outside the repo: a checkout
  // the governed party can write must not be able to store its own allow. The
  // filename is DERIVED, never the raw session id: a host-supplied string with a
  // slash or `..` in it would put this write outside the cache directory.
  const dedup = deduplicable(payload) && event === "PreToolUse";
  const cacheFile = join(home(root), "cache", "verdicts", `${createHash("sha256").update(payload.session_id ?? "proc").digest("hex").slice(0, 32)}.json`);
  if (dedup) {
    const verdict = cachedVerdict(cacheFile, fp);
    if (verdict !== null) {
      if (verdict.deny) {
        // The record says what the guard decided before a person wrote the exception. When
        // the root that denied holds an active exception now, the call is judged live
        // instead: every guard the live path runs still decides it, so a later denial is
        // never replayed as an allow.
        const denial: GuardDenial = { reason: verdict.message ?? "denied", crashed: verdict.crashed === true, root: verdict.root ?? root };
        if (excusingEntry(verdict.by as GuardName, payload, ctx, denial) === null) {
          const by = verdict.by ?? "chain";
          return denyOutcome(by, denialReason(by, denial.reason, denial.root, ctx), [], event, options, started, root, tool);
        }
      } else if (verdict.review !== undefined) {
        return { action: "review", by: verdict.review.by ?? "chain", reason: verdict.review.reason, rule: verdict.review.rule, guards: [], receiptId: null };
      } else {
        return { action: "allow", guards: [], receiptId: null };
      }
    }
  }

  const ran: string[] = [];
  let reviewResult: { by: string; reason: string; rule: { id: string; name: string; risk: number }; replacement?: ToolResultReplacement } | undefined;
  // The denials a person's written exception let through, each on the receipt.
  const excused: OverrideUse[] = [];
  for (const row of selected(event, tool)) {
    ran.push(row.name);
    const outcome = dispatchGuard(row.name, payload, ctx);
    if (outcome !== undefined && outcome.deny === true) {
      // A rewrite must never be cached as a hard denial: the verdict-cache shape only
      // knows deny/allow, and a replayed rewrite entry would flip the second delivery
      // of the same physical call from rewrite to deny (audit run-1). Uncached, the
      // redelivery simply re-runs the guards and rewrites again. The cache keeps the
      // guard's own words: the entry clause is composed on every path that speaks.
      if (outcome.rewriteTo !== undefined) {
        return rewriteOutcome(outcome.rewriteTo, ran, event, options, started, root, excused);
      }
      const ruled = outcome.denials.map((denial) => ({ denial, entry: excusingEntry(row.name, payload, ctx, denial) }));
      const blocking = ruled.find(({ entry }) => entry === null);
      if (blocking !== undefined) {
        if (dedup) rememberVerdict(cacheFile, fp, { deny: true, by: row.name, message: blocking.denial.reason, crashed: blocking.denial.crashed === true, root: blocking.denial.root });
        return denyOutcome(row.name, denialReason(row.name, blocking.denial.reason, blocking.denial.root, ctx), ran, event, options, started, root, tool, loopExact(payload));
      }
      for (const { entry } of ruled) {
        if (entry !== null && !excused.some((use) => use.key === entry.name)) {
          excused.push({ key: entry.name, reason: entry.reason, until: entry.until ?? "" });
        }
      }
      continue;
    }
    // A review does not block. Later reviews join the same line, and a replacement
    // from any of them is kept: the first review must not hide a credential.
    if (outcome !== undefined && outcome.deny === false && "review" in outcome) {
      const replacement = reviewResult?.replacement ?? outcome.replacement;
      reviewResult = {
        by: reviewResult?.by ?? row.name,
        reason: reviewResult === undefined ? outcome.reason : `${reviewResult.reason} ${outcome.reason}`,
        rule: reviewResult?.rule ?? outcome.rule,
        ...(replacement !== undefined ? { replacement } : {}),
      };
    }
  }

  // An allow an exception granted is never cached: once its `until` passes, the same call
  // must meet the guard again instead of replaying a permission that has ended.
  if (dedup && excused.length === 0) {
    rememberVerdict(cacheFile, fp, reviewResult !== undefined ? { deny: false, review: reviewResult } : { deny: false });
  }
  const receipt = recordReceipt({
    event,
    surface: options.surface ?? "unknown",
    tool,
    guards: { ran, denied_by: null },
    latency_ms: Math.max(1, Date.now() - started),
    outcome: "allow",
    session_id: sessionId(),
    ...(excused.length > 0 ? { override: excused } : {}),
  }, root);
  // Phase 1: if a local rule triggered review (not block), still allow the call. The
  // host's own channel carries the note (the plugin templates and the cursor envelope), so
  // the verdict names the guard and the rule it came from; the call itself proceeds.
  if (reviewResult !== undefined) {
    return {
      action: "review",
      by: reviewResult.by,
      reason: reviewResult.reason,
      rule: reviewResult.rule,
      guards: ran,
      receiptId: receipt?.operation_id ?? null,
      ...(reviewResult.replacement !== undefined ? { replacement: reviewResult.replacement } : {}),
    };
  }
  return { action: "allow", guards: ran, receiptId: receipt?.operation_id ?? null };
}

/** Write the chain's receipt, then let retention run (its daily claim makes every
 *  call after the backlog is clear a single failed create). The git floor never calls this. */
function recordReceipt(receipt: Omit<Receipt, "schema" | "operation_id" | "ts">, root: string): Receipt | null {
  const written = writeReceipt(receipt, root);
  if (written) retainReceipts(root);
  return written;
}

/** What `ai-eng wrap` asks before it runs anything, so the wrapper can never run a command
 *  the guards did not see: the guards that judge what a command DOES, in the governed
 *  root of the directory it runs in. Loop keeps its per-call count on the original call;
 *  replaying it would count one call twice. */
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
  for (const name of ["self-protect", "no-verify", "no-stash", "policy", "injection", "checkpoint", "spoken-secret"] as const) {
    const outcome = dispatchGuard(name, payload, ctx);
    if (outcome === undefined || outcome.deny !== true || outcome.rewriteTo !== undefined) continue;
    const blocking = outcome.denials.find((denial) => excusingEntry(name, payload, ctx, denial) === null);
    if (blocking !== undefined) return blocking.reason;
  }
  return null;
}

function rootEntries(ctx: ChainContext, root: string | null): Override[] {
  if (root === null) return [];
  return ctx.overrides.find((candidate) => candidate.root === root)?.entries ?? [];
}

/** The written exception that excuses this root's denial, or null. A crash is no judgement
 *  to override: `BLOCKED: the guard could not decide` stands whatever the file says. Each
 *  root's denial answers only to that root's own override, so a nested root may waive its
 *  own extra strictness and never a denial its ancestor produced. A self-protect exception
 *  is narrower than its guard: the call is judged again with only the files no exception
 *  reaches, so a write to overrides.toml still denies. */
function excusingEntry(name: GuardName, payload: Payload, ctx: ChainContext, denial: GuardDenial): Override | null {
  if (denial.crashed === true || denial.root === null) return null;
  const entry = overrideActive(rootEntries(ctx, denial.root), name);
  if (entry === null || name !== "self-protect") return entry;
  try {
    return runSelfProtect(payload, denial.root, true)?.deny === true ? null : entry;
  } catch {
    return null; // a guard that cannot decide denies, override or not
  }
}

/** The words a denial reaches a person with: the guard's own, which root denied, and why
 *  the entry overrides.toml holds for that guard excuses nothing — so a refused entry is
 *  said by the call that needed it, on the first delivery and on a replay, not only by doctor. */
function denialReason(guard: string, reason: string, denialRoot: string | null, ctx: ChainContext): string {
  const entries = rootEntries(ctx, denialRoot);
  if (overrideActive(entries, guard) !== null) return reason;
  const entry = entries.find((row) => row.name === guard);
  const refused = entry === undefined ? null : overrideProblem(entry);
  const clause = refused === null ? "" : ` (the "${guard}" entry in .ai-engineering/overrides.toml excuses nothing: ${refused})`;
  const from = denialRoot !== null && denialRoot !== ctx.repoRoot ? ` Denied by the governed root ${denialRoot}.` : "";
  return `${reason}${clause}${from}`;
}

/** Guards whose verdict depends on the governed root: every root around the call holds
 *  its own, so they are judged for each of them and every denial is attached to its root. */
const ROOT_SCOPED: ReadonlySet<GuardName> = new Set(["self-protect", "no-verify", "policy", "injection", "checkpoint", "lease"]);

function dispatchGuard(name: GuardName, payload: Payload, ctx: ChainContext): GuardOutcome {
  try {
    if (name === "wrap") {
      if (payload._event !== "PreToolUse") return undefined;
      const command = payload.tool_input["command"];
      if (typeof command !== "string") return undefined;
      const decision = isTestCommand(command);
      if (!decision.wrap) return undefined;
      return { deny: true, denials: [{ reason: `wrap: ${decision.runner}`, root: ctx.repoRoot }], rewriteTo: rewrite(command) };
    }
    // self-protect, no-verify, injection and loop answer in one shape.
    // injection can also return { review: true, ... } — handled below.
    if (name === "loop") {
      // The loop state is shared while each governed root sets its own limits: the state
      // records the call once, and a denial belongs only to the roots whose thresholds were crossed.
      // `ctx.repoRoot` is the root the call resolved, which bounds the machine home the
      // shared state lives under.
      const denials = runLoopGuardForRoots(payload, ctx.roots, ctx.repoRoot);
      return denials.length > 0 ? { deny: true, denials } : undefined;
    }
    if (!ROOT_SCOPED.has(name)) {
      // A root-independent guard judges the call once and every governed root owns the
      // refusal: each must hold its own exception to excuse it.
      const result = judgeGuard(name, payload, ctx.repoRoot);
      if (result?.deny === true) return { deny: true, denials: ctx.roots.map((root) => ({ reason: result.reason, root })) };
      if (result !== undefined && result.deny === false && "review" in result && result.review) {
        return {
          deny: false,
          review: true,
          reason: result.reason,
          rule: result.rule,
          ...(result.replacement !== undefined ? { replacement: result.replacement } : {}),
        };
      }
      return undefined;
    }
    let roots = ctx.roots;
    if (name === "checkpoint" && (payload.tool_name === "Task" || payload.tool_name === "Agent")) {
      // A Task/Agent marker is judged only by the roots that hold the checkpoint it names:
      // an ancestor that never had that slug cannot answer for the nested root's plan.
      const owners = checkpointMarkerOwners(payload, ctx.roots);
      if (owners !== null && owners.length > 0) roots = owners;
    }
    const denials: GuardDenial[] = [];
    let reviewOutcome: GuardResult;
    for (const root of roots) {
      const result = judgeGuard(name, payload, root);
      if (result?.deny === true) {
        denials.push({ reason: result.reason, root });
        continue;
      }
      if (reviewOutcome === undefined && result !== undefined && result.deny === false && "review" in result && result.review) {
        reviewOutcome = result;
      }
    }
    if (denials.length > 0) return { deny: true, denials };
    if (reviewOutcome !== undefined && !reviewOutcome.deny && "review" in reviewOutcome) {
      return {
        deny: false,
        review: true,
        reason: reviewOutcome.reason,
        rule: reviewOutcome.rule,
        ...(reviewOutcome.replacement !== undefined ? { replacement: reviewOutcome.replacement } : {}),
      };
    }
    return undefined;
  } catch {
    // A guard that crashed is a guard that denies. The message says what a person
    // must do, never what the model could exploit.
    return {
      deny: true,
      denials: [{ reason: `BLOCKED: the ${name} guard could not decide (internal error), so nothing here can say whether the action is safe. Fix the guard.`, crashed: true, root: ctx.repoRoot }],
    };
  }
}

function judgeGuard(name: GuardName, payload: Payload, root: string | null): GuardResult {
  switch (name) {
    case "self-protect":
      return runSelfProtect(payload, root);
    case "no-verify":
      return runNoVerify(payload, root);
    case "no-stash":
      return runNoStash(payload);
    case "lease":
      return runLease(payload, root);
    case "policy": {
      const command = payload.tool_input["command"];
      if (typeof command !== "string" || command.length === 0) return undefined;
      const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : process.cwd();
      return runPolicy(command, cwd, policyModeFor(root));
    }
    case "injection":
      return runInjection({ ...payload, localRules: loadLocalRules(root) }, root);
    case "spoken-secret":
      return payload._event === "PostToolUse" ? runSpokenSecretResult(payload) : runSpokenSecret(payload);
    case "checkpoint":
      return runCheckpointGuard(payload, root);
    default:
      return undefined;
  }
}

/** A call this chain cannot read on a host with no judge of ours: allowed, with the reason
 *  on stderr so the failure is legible. Denying it would deny every tool call of a person
 *  who enabled the surface, because the host reads a non-zero exit as a deny — and there
 *  is no judgement being lost, because no mapping of ours reads that host's payload. */
function allowUnjudged(options: ChainOptions): ChainOutcome {
  if (options.inProcess !== true) {
    process.stderr.write(`[ai-eng] chain: ${options.surface ?? "this surface"} has no tool mapping of ours, so this call was allowed rather than denied.\n`);
  }
  return { action: "allow", guards: [], receiptId: null };
}

function denyOutcome(
  by: string,
  reason: string,
  ran: string[],
  event: string,
  options: ChainOptions,
  started: number,
  root: string,
  tool: string,
  loopKey?: string,
): ChainOutcome {
  const latency = Math.max(1, Date.now() - started);
  // The cross-session ledger ticks once per real denial — here, never on a cached
  // replay of the same physical call, which would count one denial twice. The upsert
  // returns how many times this exact call was denied BEFORE this one; a repeat gets
  // one clause on the human-facing message. It never touches the verdict, and the
  // helper swallows every write failure for the same reason.
  if (loopKey !== undefined) {
    const repeats = upsertDenyLedger(receiptsDir(root), loopKey);
    if (repeats > 0) reason += ` · this exact call has been denied ${repeats} times before`;
  }
  const receipt = recordReceipt({
    event,
    surface: options.surface ?? "unknown",
    tool,
    guards: { ran, denied_by: by },
    latency_ms: latency,
    outcome: "deny",
    session_id: sessionId(),
  }, root);
  if (latency > HOT_PATH_BUDGET_MS) {
    process.stderr.write(`[ai-eng] chain: hot path over ${HOT_PATH_BUDGET_MS} ms (${latency} ms)\n`);
  }
  const outcome: ChainOutcome = { action: "deny", by, reason, guards: ran, receiptId: receipt?.operation_id ?? null };
  if (options.inProcess) return outcome;
  deny(by, reason, options.dialect ?? "claude", event);
}

function rewriteOutcome(
  command: string,
  ran: string[],
  event: string,
  options: ChainOptions,
  started: number,
  root: string,
  excused: OverrideUse[],
): ChainOutcome {
  const latency = Math.max(1, Date.now() - started);
  const receipt = recordReceipt({
    event,
    surface: options.surface ?? "unknown",
    tool: "Bash",
    guards: { ran, denied_by: null },
    latency_ms: latency,
    outcome: "allow",
    session_id: sessionId(),
    ...(excused.length > 0 ? { override: excused } : {}),
  }, root);
  const outcome: ChainOutcome = { action: "rewrite", command, guards: ran, receiptId: receipt?.operation_id ?? null };
  if (options.inProcess) return outcome;
  allowRewrite(command, options.dialect ?? "claude", event);
}

/** stdio entry used by `ai-eng chain <event>`: stdin payload → verdict on stdout. */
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
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
    if (body === null || Array.isArray(body) || typeof body !== "object") throw new Error("not an object");
  } catch {
    // Same boundary as runChain's: a host with no judge of ours is never denied a call the
    // chain could not read, because its own contract turns one non-zero exit into a lockout.
    if (options.hasNoJudge === true) {
      allowUnjudged(options);
      process.exit(0);
    }
    deny("chain", UNREADABLE_PAYLOAD, options.dialect ?? "claude", event);
  }
  if (isGrokPayload(body)) options = { ...options, surface: GROK_SURFACE, dialect: "claude" };
  const outcome = runChain(body, event, options);
  // An allow is a verdict too, and one host reads an empty answer as a refusal. A review
  // rides the annotation channel, which names the guard that spoke instead of assuming
  // injection: a note no host renders is not a verdict.
  if (outcome.action === "allow") allow(options.dialect ?? "claude");
  else if (outcome.action === "review" && outcome.replacement !== undefined) {
    reviewReplacing(outcome.by, outcome.reason, options.dialect ?? "claude", event, outcome.replacement);
  } else if (outcome.action === "review") review(outcome.by, outcome.reason, options.dialect ?? "claude", event);
  process.exit(0);
}
