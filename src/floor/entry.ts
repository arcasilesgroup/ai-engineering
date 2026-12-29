// Entry for `ai-eng git <hook>` — the floor the shims exec into.
// commit-msg needs the receipt for its trailer; the other hooks stay dry and fast.

import { repoRoot, isGoverned, governedRoots, receiptsDir } from "../env.ts";
import { FLOOR_HOOKS } from "./hooks.ts";
import { preCommit, commitMsg, prePush } from "./index.ts";
import { createHash } from "node:crypto";
import { commitSha, headCommit, overridesUsedAt, receiptId, writeReceipt, type OverrideUse } from "../receipts.ts";
import { readRootOverrides, overrideActive } from "../chain/dialect.ts";

/** The exceptions this commit travelled under: an entry `overrides.toml` (in this root or a
 *  governed ancestor) grants right now and a receipt says excused a denial while HEAD stood
 *  at one of the commits this one stands on. The receipts name which guard was used, never
 *  what it promised — the key, reason and `until` are read from the file a person wrote, so
 *  a forged or edited receipt cannot put a date nobody granted into git history (T19). */
function overridesInForce(root: string, standsOn: Array<string | null>): OverrideUse[] {
  const entries = readRootOverrides(governedRoots(root)).flatMap((rootOverrides) => rootOverrides.entries);
  const dir = receiptsDir(root);
  const inForce = new Map<string, OverrideUse>();
  for (const commit of standsOn) {
    for (const use of overridesUsedAt(dir, commit)) {
      const entry = overrideActive(entries, use.key);
      if (entry !== null) inForce.set(entry.name, { key: entry.name, reason: entry.reason, until: entry.until ?? "" });
    }
  }
  return [...inForce.values()];
}

/** The commits the one being written stands on: HEAD, and HEAD's parent when there is one.
 *  A use recorded at HEAD is one made since the last commit, so it always travels; HEAD's
 *  parent is what an amend replaces, so an amended commit keeps the trailer it was given.
 *  Nothing git offers tells an amend from a new commit, and over-reporting a use never
 *  hides one: the worst case is a new commit repeating the previous commit's line once.
 *  Null when there is no commit: a first commit, or HEAD's parent before one exists. */
function trailerParents(root: string): Array<string | null> {
  const head = headCommit(root);
  const parent = commitSha(root, "HEAD~1");
  return parent === head ? [head] : [parent, head];
}

function writeHookOutput(result: { ok: boolean; lines: string[] }): void {
  if (result.lines.length === 0) return;
  const output = result.lines.join("\n").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const outputLines = output.split("\n");
  const limitedLines = outputLines.length <= 3
    ? outputLines
    : [...outputLines.slice(0, 2), outputLines.slice(2).join(" | ")];
  for (const line of limitedLines) process.stderr.write(`${line}\n`);
}

export async function floor(hook: string, msgFile?: string): Promise<number> {
  const root = repoRoot();
  // The same gate as the chain, for the same reason: a repo that never declared
  // itself is not ours to judge, and the shims run in every clone now — a foreign
  // repo's commit must pass in silence, not pay for policy nobody asked for (G5).
  if (root === null || !isGoverned(root)) return 0;
  if (hook === "pre-commit") {
    const t0 = Date.now();
    const result = preCommit(root);
    writeReceipt({
      event: "git-pre-commit",
      surface: "git",
      tool: "pre-commit",
      guards: { ran: ["floor"], denied_by: result.ok ? null : "floor" },
      latency_ms: Date.now() - t0,
      outcome: result.ok ? "allow" : "deny",
      ...(result.ok && result.override !== undefined ? { override: [result.override] } : {}),
    }, root);
    if (!result.ok) {
      writeHookOutput({
        ...result,
        lines: [...result.lines, "[git floor] pre-commit: BLOCKED — what the hooks would say is what needs fixing."],
      });
      return 1;
    }
    writeHookOutput(result);
    return 0;
  }
  if (hook === "commit-msg") {
    if (!msgFile) {
      process.stderr.write("usage: ai-eng git commit-msg <msgfile>\n");
      return 2;
    }
    // The exceptions this commit was made under: the ones a receipt says excused a denial
    // while HEAD stood at one of the commits this one stands on, read back from
    // overrides.toml so the trailer names what the person wrote. An entry that merely sits
    // in the file stamps nothing (T19).
    const overrides = overridesInForce(root, trailerParents(root));
    const started = Date.now();
    // Write the receipt only once the message is allowed to land. A wording warning still
    // lands, so it stamps a receipt. A refusal (an unreadable file, a malformed trailer)
    // returns first and never logs a false allow.
    const mintReceiptId = (): string => {
      const receipt = writeReceipt({
        event: "git-commit-msg",
        surface: "git",
        tool: "commit-msg",
        guards: { ran: ["floor"], denied_by: null },
        latency_ms: Math.max(1, Date.now() - started),
        outcome: "allow",
      }, root);
      return receipt === null
        ? createHash("sha256").update(`${new Date().toISOString()}:floor`).digest("hex").slice(0, 8)
        : receiptId(receipt);
    };
    const result = commitMsg(msgFile, mintReceiptId, overrides);
    writeHookOutput(result);
    return result.ok ? 0 : 1;
  }
  if (hook === "pre-push") {
    const result = prePush(root);
    writeHookOutput(result);
    return result.ok ? 0 : 1;
  }
  process.stderr.write(`usage: ai-eng git ${FLOOR_HOOKS.join("|")}\n`);
  return 2;
}
