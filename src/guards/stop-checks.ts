// The checks at the end of a turn (src/stages/stop.ts), handed back to the agent that made
// the change: a failed check returns to the same agent, which fixes it before it finishes. It
// stops nobody for good: after MAX_STOP_REFUSALS of the same finding the turn ends with a warning.

import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, unlinkSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { isGrokPayload, type Payload } from "../payload.ts";
import { readNoFollowFile, writeNoFollowFile } from "../shared-project-fs.ts";
import { runStopStage } from "../stages/stop.ts";
import type { GuardResult } from "./result.ts";

const MAX_STOP_REFUSALS = 3;

/** This session's note of one kind, under the repository's own cache. */
function sessionFile(root: string, sessionId: unknown, extension: string): string {
  const session = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : "unknown";
  return join(root, ".ai-engineering", "cache", "stop-checks", `${createHash("sha256").update(session).digest("hex")}.${extension}`);
}

/** Creates the folder one part at a time, so no part can be a link that leads elsewhere. */
function ensureRealFolder(folder: string, root: string): void {
  let current = root;
  for (const part of relative(root, folder).split(sep)) {
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat === undefined) mkdirSync(current);
    else if (!stat.isDirectory()) throw new Error(`${current} is not a real directory`);
  }
}

/** What the file holds, or "" when it is not there. A link in its place throws. */
function readSessionFile(path: string, root: string): string {
  ensureRealFolder(dirname(path), root);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return "";
  if (!stat.isFile()) throw new Error(`${path} is not a regular file`);
  return readNoFollowFile(path) ?? "";
}

/** How many consecutive Stops this session was refused for `reason`, this one included. The
 *  file holds the count, a newline, and the reason; another reason starts again at one. */
function countRefusal(root: string, sessionId: unknown, reason: string): number {
  const path = sessionFile(root, sessionId, "txt");
  const stored = readSessionFile(path, root);
  const newline = stored.indexOf("\n");
  const previous = Number(stored.slice(0, newline));
  const isRepeat = newline > 0 && stored.slice(newline + 1) === reason && Number.isSafeInteger(previous) && previous > 0;
  const count = isRepeat ? previous + 1 : 1;
  writeNoFollowFile(path, `${count}\n${reason}`);
  return count;
}

function forgetRefusals(root: string, sessionId: unknown): void {
  try {
    unlinkSync(sessionFile(root, sessionId, "txt"));
  } catch {
    // No earlier refusal to forget.
  }
}

/** Says a line once per session, on stderr. A line that cannot be remembered is still said. */
function warnOnce(root: string, sessionId: unknown, line: string): void {
  const path = sessionFile(root, sessionId, "warned");
  try {
    const said = readSessionFile(path, root);
    if (said.split("\n").includes(line)) return;
    writeNoFollowFile(path, `${said}${line}\n`);
  } catch {
    // Said below, unremembered.
  }
  process.stderr.write(`${line}\n`);
}

/** Whether nobody is left to continue the turn: a person stopped it, the agent asked them
 *  something, or Grok Build is closing the session and gives the hook 1.5 s to answer. */
function isTurnOver(payload: Payload): boolean {
  const reason = payload.stop_reason;
  if (reason === "user_interrupt" || reason === "ask_user_question") return true;
  return isGrokPayload(payload) && (reason === "shutdown" || reason === "channel_closed");
}

export function runStopChecks(payload: Payload, repoRoot: string | null): GuardResult {
  if (repoRoot === null || isTurnOver(payload)) return undefined;
  const { problems, skipped } = runStopStage(repoRoot);
  for (const notice of skipped) warnOnce(repoRoot, payload.session_id, `[ai-eng] stop-checks: ${notice}`);
  if (problems.length === 0) {
    forgetRefusals(repoRoot, payload.session_id);
    return undefined;
  }
  const reason = problems.join("; ");
  let refusals: number;
  try {
    refusals = countRefusal(repoRoot, payload.session_id, reason);
  } catch (error) {
    // Without a count the same finding could hold the turn forever, so it is only said.
    warnOnce(repoRoot, payload.session_id, `[ai-eng] stop-checks: warning: ${reason} (not returned to the agent: ${error instanceof Error ? error.message : String(error)})`);
    return undefined;
  }
  if (refusals > MAX_STOP_REFUSALS) {
    warnOnce(repoRoot, payload.session_id, `[ai-eng] stop-checks: warning: the turn ended after ${MAX_STOP_REFUSALS} refusals with this still open: ${reason}`);
    return undefined;
  }
  return { deny: true, reason: `the checks at the end of this turn failed: ${reason}. Fix this before you finish.` };
}
