// `ai-eng work` — the lane board, and the three doors out of it. `tidy` removes only what
// is provably landed, `park` marks a branch with a reason (and a date), `drop` keeps the
// tip in refs/archive/ before the branch goes. Every write is a compare-and-swap on the
// tip the board saw, never --force, and a folder with uncommitted work is never removed.

import { styleText } from "node:util";
import { repoRoot } from "../env.ts";
import { archiveTip, closeLane, lanes, PARK_KEY, type Board, type Lane, type LaneState } from "../git/lanes.ts";
import { isolatedGit, type GitResult } from "../git/run.ts";
import { worktreeStatus } from "../git/worktree.ts";
import { readLease, releaseLease } from "../guards/lease.ts";
import { verbUsage } from "../shared-verbs.ts";
import { MARKS } from "../theme.ts";
import { spinner } from "../ui.ts";

const USAGE = verbUsage("work");

const ORDER: LaneState[] = ["active", "ready", "parked", "landed", "orphan", "ghost"];

/** Decision colour, from the same four marks the file rows use. `active` stays the terminal default. */
const STATE_MARK: Record<LaneState, keyof typeof MARKS | null> = {
  active: null,
  ready: "ok",
  parked: "info",
  orphan: "warn",
  landed: "muted",
  ghost: "muted",
};

function paintState(state: LaneState): string {
  const padded = state.padEnd(7);
  const mark = STATE_MARK[state];
  return mark === null ? padded : styleText(MARKS[mark], padded);
}

function okLine(text: string): string {
  return styleText(MARKS.ok, `✓ ${text}`);
}

function mutedLine(text: string): string {
  return styleText(MARKS.muted, `· ${text}`);
}

function readBoard(root: string, isJson: boolean): Board {
  if (isJson) return lanes(root, { refresh: true });
  const spin = spinner();
  spin.start("Reading lanes");
  try {
    return lanes(root, { refresh: true });
  } finally {
    spin.stop();
  }
}

/** The uncommitted paths, named: the first three and how many more. */
function pending(paths: string[]): string {
  const shown = paths.slice(0, 3).join(", ");
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

/** What git said, message first: a refusal explains itself on stderr. */
function said(done: GitResult): string {
  return `${done.stdout}${done.stderr}`.trim();
}

export function renderBoard(board: Board): string {
  const count = (state: LaneState): number => board.lanes.filter((lane) => lane.state === state).length;
  const totals = ORDER.filter((state) => count(state) > 0).map((state) => `${count(state)} ${state}`);
  const lines = [`${board.repo} · base ${board.base ?? "(none named)"} · ${totals.length > 0 ? totals.join(" · ") : "no lanes"}`, ""];
  const width = Math.max(0, ...board.lanes.map((lane) => lane.name.length));
  for (const state of ORDER) {
    for (const lane of board.lanes.filter((entry) => entry.state === state)) {
      const age = lane.ageDays === null ? "" : `${lane.ageDays} d  `;
      lines.push(`${paintState(state)}  ${lane.name.padEnd(width)}  ${age}${lane.detail}`);
    }
  }
  if (board.lanes.length > 0) lines.push("");
  lines.push(`active lanes: ${count("active")}/${board.maxActive}`);
  if (board.forgeNote !== null) lines.push(`forge: ${board.forgeNote}`);
  const next = nextStep(board);
  if (next !== null) lines.push(next);
  return `${lines.join("\n")}\n`;
}

function nextStep(board: Board): string | null {
  if (board.lanes.some((lane) => lane.state === "landed" || lane.state === "ghost")) return "next: ai-eng work tidy — removes what has landed and the ghost worktrees";
  if (board.lanes.some((lane) => lane.state === "orphan")) return "next: decide each orphan — land it (open a PR), park it with a reason, or drop it";
  return null;
}

/** Remove one landed lane: its worktree when clean, then its branch only if its tip is
 *  still the one the board saw. The checked-out branch of this checkout stays. */
function tidyLane(root: string, lane: Lane, current: string | null): string {
  const closing = closeLane(root, lane, current);
  return closing.isClosed ? okLine(closing.text) : mutedLine(closing.text);
}

/** The base checked out here, clean and behind its upstream: brought up to it, fast-forward
 *  only. Anything else (another branch, local changes, a diverged base) is left as it is. */
function advanceBase(root: string, base: string | null, current: string | null): string | null {
  if (base === null || current !== base) return null;
  // Untracked files never stop a fast-forward (git refuses on its own if one would be overwritten).
  const status = isolatedGit(root, ["status", "--porcelain", "--untracked-files=no"]);
  if (status.status !== 0 || status.stdout.trim() !== "") return null;
  const behind = Number(isolatedGit(root, ["rev-list", "--count", "HEAD..@{upstream}"]).stdout);
  if (!Number.isInteger(behind) || behind <= 0) return null;
  const moved = isolatedGit(root, ["merge", "--ff-only", "--quiet", "@{upstream}"]);
  return moved.status === 0 ? okLine(`${base} fast-forwarded ${behind} commit${behind === 1 ? "" : "s"}`) : mutedLine(`${base} not fast-forwarded — ${said(moved)}`);
}

function tidy(root: string): number {
  const board = readBoard(root, false);
  const current = isolatedGit(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim() || null;
  const lines = board.lanes.filter((lane) => lane.state === "landed").map((lane) => tidyLane(root, lane, current));
  if (board.lanes.some((lane) => lane.state === "ghost")) {
    const pruned = isolatedGit(root, ["worktree", "prune"]);
    lines.push(pruned.status === 0 ? okLine("ghost worktrees pruned") : mutedLine(`ghost worktrees kept — git worktree prune: ${said(pruned)}`));
  }
  const advanced = advanceBase(root, board.base, current);
  if (advanced !== null) lines.push(advanced);
  if (lines.length === 0) lines.push("nothing has landed — nothing to tidy");
  if (board.forgeNote !== null) lines.push(`forge: ${board.forgeNote}`);
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

function branchTip(root: string, branch: string): string | null {
  const tip = isolatedGit(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`]);
  return tip.status === 0 && tip.stdout.trim() !== "" ? tip.stdout.trim() : null;
}

function park(root: string, branch: string, reason: string, until: string | undefined): number {
  if (branchTip(root, branch) === null) return fail(`there is no branch ${branch}`);
  if (reason.trim() === "" || reason.includes("|")) return fail("park needs a reason, without |: ai-eng work park <branch> \"waiting for the API\"");
  if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return fail(`--until takes a date as YYYY-MM-DD, not "${until}"`);
  const lane = lanes(root, { refresh: false }).lanes.find((entry) => entry.name === branch);
  // Parking is a decision about committed work: what is uncommitted would sit in a folder
  // nobody watches. Commit it on the branch first; stash is never the answer.
  if (lane?.path) {
    const status = worktreeStatus(lane.path);
    if (status.paths.length > 0) return fail(`${branch} has uncommitted work in ${lane.path} (${pending(status.paths)}) — commit it on the branch (git commit -m "wip: …"), then park`);
  }
  const value = until === undefined ? reason.trim() : `${reason.trim()}|${until}`;
  const set = isolatedGit(root, ["config", `branch.${branch}.${PARK_KEY}`, value]);
  if (set.status !== 0) return fail(`could not record the park: ${said(set)}`);
  process.stdout.write(`${okLine(`${branch} parked — ${reason.trim()}${until === undefined ? "" : ` · until ${until}`}`)}\n`);
  return 0;
}

function resume(root: string, branch: string): number {
  if (branchTip(root, branch) === null) return fail(`there is no branch ${branch}`);
  isolatedGit(root, ["config", "--unset", `branch.${branch}.${PARK_KEY}`]);
  process.stdout.write(`${okLine(`${branch} is active again`)}\n`);
  return 0;
}

/** Drop: the tip goes to refs/archive/<branch> (created, never overwritten), then the
 *  folder if clean, then the branch if it still points at that tip. */
function drop(root: string, branch: string): number {
  const tip = branchTip(root, branch);
  if (tip === null) return fail(`there is no branch ${branch}`);
  const current = isolatedGit(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim();
  if (current === branch) return fail(`${branch} is checked out here — switch to the base first`);
  const lane = lanes(root, { refresh: false }).lanes.find((entry) => entry.name === branch);
  if (lane?.path) {
    const status = worktreeStatus(lane.path);
    if (status.detail !== undefined) return fail(`${lane.path} could not be read (${status.detail}) — nothing was dropped`);
    if (status.paths.length > 0) return fail(`${branch} has uncommitted work in ${lane.path} (${pending(status.paths)}) — commit it on the branch first, then drop`);
  }
  const archive = archiveTip(root, branch, tip);
  if (archive === null) return fail(`could not archive ${branch} under refs/archive/${branch}`);
  if (lane?.path) {
    const removed = isolatedGit(root, ["worktree", "remove", lane.path]);
    if (removed.status !== 0) return fail(`archived at ${archive}, but git worktree remove refused: ${said(removed)}`);
  }
  const deleted = isolatedGit(root, ["update-ref", "-d", `refs/heads/${branch}`, tip]);
  if (deleted.status !== 0) return fail(`archived at ${archive}, but ${branch} moved meanwhile — kept`);
  isolatedGit(root, ["config", "--remove-section", `branch.${branch}`]);
  process.stdout.write(`${okLine(`${branch} dropped — kept at ${archive}; bring it back with: git branch ${branch} ${archive}`)}\n`);
  return 0;
}

function fail(message: string): number {
  process.stderr.write(`work: ${message}\n`);
  return 2;
}

export function workMain(args: string[], flags: { json?: boolean; until?: string }): number {
  const root = repoRoot();
  if (root === null) return fail("not inside a git repository");
  const [action, branch, ...rest] = args;
  switch (action) {
    case undefined: {
      const board = readBoard(root, flags.json === true);
      process.stdout.write(flags.json === true ? `${JSON.stringify(board, null, 2)}\n` : renderBoard(board));
      return 0;
    }
    case "tidy":
      return branch === undefined ? tidy(root) : fail(USAGE.trim());
    case "park":
      return branch === undefined || rest.length !== 1 ? fail(USAGE.trim()) : park(root, branch, rest[0] ?? "", flags.until);
    case "resume":
      return branch === undefined || rest.length > 0 ? fail(USAGE.trim()) : resume(root, branch);
    case "drop":
      return branch === undefined || rest.length > 0 ? fail(USAGE.trim()) : drop(root, branch);
    case "release": {
      if (branch !== undefined) return fail(USAGE.trim());
      const held = readLease(root);
      if (held === null) {
        process.stdout.write(`nothing to release — no session holds ${root}\n`);
        return 0;
      }
      releaseLease(root);
      process.stdout.write(`${okLine(`${root} released — it was held by session ${held.session.slice(0, 8)}; the next session to work here is recorded`)}\n`);
      return 0;
    }
    default:
      return fail(USAGE.trim());
  }
}
