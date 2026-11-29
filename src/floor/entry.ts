// Entry for `ai-eng git <hook>` — the floor the 3-line shims exec into.
// commit-msg needs the receipt for its trailer; pre-commit/pre-push stay dry and fast.

import { repoRoot, isGoverned, receiptsDir } from "../env.ts";
import { preCommit, commitMsg, prePush } from "./index.ts";
import { createHash } from "node:crypto";
import { commitSha, headCommit, overridesUsedAt, receiptId, writeReceipt, type OverrideUse } from "../receipts.ts";
import { readOverrides, overrideActive } from "../chain/dialect.ts";
import { isolatedGit } from "../git/run.ts";

/** The exceptions this commit travelled under: an entry `overrides.toml` grants right now
 *  and a receipt says excused a denial while HEAD stood at the commit's parent. The receipts
 *  name which guard was used, never what it promised — the key, reason and `until` are read
 *  from the file a person wrote, so a forged or edited receipt cannot put a date nobody
 *  granted into git history (T19). */
function overridesInForce(root: string, parent: string | null): OverrideUse[] {
  const entries = readOverrides(root);
  const inForce: OverrideUse[] = [];
  for (const use of overridesUsedAt(receiptsDir(root), parent)) {
    const entry = overrideActive(entries, use.key);
    if (entry !== null) inForce.push({ key: entry.name, reason: entry.reason, until: entry.until ?? "" });
  }
  return inForce;
}

/** The commit the one being written sits on: HEAD for a new commit, or — when the commit
 *  brings no new tree, which is what an amend brings — HEAD's own parent, so an amended
 *  commit keeps the trailer it was given. Null when there is none: a first commit, or the
 *  amend of a root commit. */
function trailerParent(root: string): string | null {
  const isAmend = isolatedGit(root, ["diff-index", "--quiet", "HEAD", "--"]).status === 0;
  return isAmend ? commitSha(root, "HEAD~1") : headCommit(root);
}

function writeHookOutput(result: { ok: boolean; lines: string[] }): void {
  if (result.ok || result.lines.length === 0) return;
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
    });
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
    // while HEAD stood where this commit's parent stands, read back from overrides.toml so
    // the trailer names what the person wrote. An entry that merely sits in the file stamps
    // nothing (T19).
    const overrides = overridesInForce(root, trailerParent(root));
    const started = Date.now();
    // Write the receipt only once the message passes validation, so the trailer names
    // a real on-disk receipt and rejected commit messages never log a false allow.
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
  process.stderr.write("usage: ai-eng git pre-commit|commit-msg|pre-push\n");
  return 2;
}
