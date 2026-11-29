// `ai-eng contract suggest` — the AGENTS.md lines the guards' own refusals argue for.
// Read-only: it prints, and adding a line stays the person's edit. A receipt holds the
// guard and the tool that refused, never the command or the prompt, so a suggestion names
// those two and cites receipt ids; nothing else from a receipt is ever printed.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { receiptsDir, repoRoot } from "../env.ts";
import { readReceipts, type Receipt } from "../receipts.ts";
import { verbUsage } from "../shared-verbs.ts";

const USAGE = verbUsage("contract");

const MAX_SUGGESTIONS = 5;
/** One session repeating itself is a habit of that session; two is a pattern of the repo. */
const MIN_SESSIONS = 2;
/** Receipt files are repo-controlled and the suggestion is text a person pastes into
 *  AGENTS.md, so a guard or tool name outside this alphabet is dropped, never printed. */
const SAFE_NAME = /^[A-Za-z0-9_.-]{1,40}$/;
const RECEIPT_ID = /^[0-9a-f]{8}$/;

type Cause = { guard: string; tool: string; sessions: Map<string, { ts: string; id: string }> };

/** The surface sends a session id; a receipt without one, or with the id this process
 *  minted for itself (`proc-…`) or doctor's probe, names no real session. */
function isRealSession(id: unknown): id is string {
  return typeof id === "string" && id !== "" && !id.startsWith("proc-") && !id.startsWith("doctor-");
}

/** The fields a suggestion may use, each checked for shape; null for a receipt that is not
 *  a real session's refusal by an agent, or whose fields are not safe to print. */
function agentDenial(receipt: Receipt): { guard: string; tool: string; id: string; session: string; ts: string } | null {
  if (typeof receipt !== "object" || receipt === null || receipt.outcome !== "deny") return null;
  // A false positive is a guard bug, not agent behaviour: no rule for the agent fixes it.
  if (receipt.false_positive === true || !isRealSession(receipt.session_id)) return null;
  const guard = receipt.guards?.denied_by ?? "chain";
  const { tool, operation_id: id, ts } = receipt;
  if (typeof guard !== "string" || !SAFE_NAME.test(guard) || typeof tool !== "string" || !SAFE_NAME.test(tool)) return null;
  if (typeof id !== "string" || !RECEIPT_ID.test(id) || typeof ts !== "string") return null;
  return { guard, tool, id, session: receipt.session_id, ts };
}

function causesOf(dir: string): Cause[] {
  const causes = new Map<string, Cause>();
  for (const receipt of readReceipts(dir)) {
    const denial = agentDenial(receipt);
    if (denial === null) continue;
    const key = `${denial.guard} ${denial.tool}`;
    const cause = causes.get(key) ?? { guard: denial.guard, tool: denial.tool, sessions: new Map() };
    const seen = cause.sessions.get(denial.session);
    // One reference per session: its earliest refusal.
    if (seen === undefined || denial.ts < seen.ts) cause.sessions.set(denial.session, { ts: denial.ts, id: denial.id });
    causes.set(key, cause);
  }
  return [...causes.values()];
}

const ruleFor = (cause: Cause): string =>
  `- The \`${cause.guard}\` guard refuses \`${cause.tool}\` calls here: read its refusal before retrying, and change the call instead of repeating it.`;

function suggest(root: string): number {
  const dir = receiptsDir(root);
  if (dir === null) {
    process.stdout.write("0 suggestions — this repo is not governed, so no guard has written a receipt to read; `ai-eng init` governs it\n");
    return 0;
  }
  const agentsMd = (() => {
    try {
      return readFileSync(join(root, "AGENTS.md"), "utf8");
    } catch {
      return "";
    }
  })();
  const suggestions = causesOf(dir)
    .filter((cause) => cause.sessions.size >= MIN_SESSIONS && !agentsMd.includes(ruleFor(cause)))
    .sort((a, b) => b.sessions.size - a.sessions.size || `${a.guard} ${a.tool}`.localeCompare(`${b.guard} ${b.tool}`))
    .slice(0, MAX_SUGGESTIONS);
  if (suggestions.length === 0) {
    process.stdout.write(`0 suggestions — a cause needs the same refusal in at least ${MIN_SESSIONS} sessions\n`);
    return 0;
  }
  const lines = [`${suggestions.length} suggestion${suggestions.length === 1 ? "" : "s"}`, ""];
  suggestions.forEach((cause, index) => {
    const ids = [...cause.sessions.values()].map((entry) => entry.id).sort((left, right) => left.localeCompare(right));
    lines.push(`${index + 1}. \`${cause.guard}\` refused \`${cause.tool}\` in ${cause.sessions.size} sessions`, `   receipts: ${ids.join(" ")}`, "   add to AGENTS.md:", `   ${ruleFor(cause)}`, "");
  });
  lines.push("nothing was written: add a line yourself if you agree with it");
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

export function contractMain(args: string[]): number {
  if (args.length !== 1 || args[0] !== "suggest") {
    process.stderr.write(`contract: ${USAGE}\n`);
    return 2;
  }
  const root = repoRoot();
  if (root === null) {
    process.stderr.write("contract: not inside a git repository\n");
    return 2;
  }
  return suggest(root);
}
