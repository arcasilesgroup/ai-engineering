// Which session last worked in a folder. Nothing is refused for it: two sessions in one
// checkout is each task's own business. The record is what keeps the session start from
// closing a landed lane's folder while another session still works there (src/chain/mod.ts).
//
// The lease lives in the folder's own git directory (`.git/`, or a worktree's gitdir), so
// it is never committed and each worktree has its own. It lapses after `[work] lease_minutes`
// (15) without a call; SessionEnd ends it at once where the host sends one, and `ai-eng work
// release` ends it by hand.

import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadConfig } from "../env.ts";
import type { Payload } from "../payload.ts";
import { pathFrom, readSteps } from "./shell-steps.ts";

export type Lease = { session: string; ts: number };

/** The folder's own git directory: `.git` itself, or the path a worktree's `.git` file names. */
export function gitDirOf(root: string): string | null {
  const dotGit = join(root, ".git");
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim();
    return pointer === undefined ? null : resolve(root, pointer);
  } catch {
    return null;
  }
}

function leasePath(root: string): string | null {
  const gitDir = gitDirOf(root);
  return gitDir === null ? null : join(gitDir, "ai-eng", "lease.json");
}

export function readLease(root: string): Lease | null {
  const path = leasePath(root);
  if (path === null || !existsSync(path)) return null;
  try {
    const lease = JSON.parse(readFileSync(path, "utf8")) as Partial<Lease>;
    return typeof lease.session === "string" && typeof lease.ts === "number" ? { session: lease.session, ts: lease.ts } : null;
  } catch {
    return null;
  }
}

function writeLease(root: string, lease: Lease): void {
  const path = leasePath(root);
  if (path === null) return;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(lease));
  } catch {
    /* a lease that cannot be written protects nothing, and must not stop the work */
  }
}

/** Frees the folder: by hand, or at the end of the session that holds it. */
export function releaseLease(root: string, session?: string): boolean {
  const lease = readLease(root);
  if (lease === null || (session !== undefined && lease.session !== session)) return false;
  const path = leasePath(root);
  if (path !== null) rmSync(path, { force: true });
  return true;
}

export function leaseMinutes(root: string): number {
  const value = loadConfig(root)["work"]?.["lease_minutes"];
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 15;
}

/** The checkout a path lies in: the nearest folder at or above it that holds a `.git`. */
function checkoutOf(path: string): string | null {
  let dir = resolve(path);
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The repository's shared git directory: `.git` itself, or what a worktree's gitdir names. */
function commonDirOf(checkout: string): string | null {
  const gitDir = gitDirOf(checkout);
  if (gitDir === null) return null;
  let common = gitDir; // no commondir file: this is the main checkout's own .git
  try {
    common = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim());
  } catch {
    /* the main checkout */
  }
  // git writes a worktree's pointer as a real path (/private/var on macOS, the long
  // C:\Users\<user> on Windows) while the root may arrive through a link (/var) or an
  // 8.3 short name (RUNNER~1): compare where they really are. Only the native call expands
  // a short name.
  try {
    return realpathSync.native(common);
  } catch {
    return common;
  }
}

/** The folders a call works in: each folder its shell line enters, and the folder of the file
 *  it edits. */
function foldersOf(payload: Payload, cwd: string): string[] {
  const { command, file_path, notebook_path, path } = payload.tool_input;
  if (typeof command === "string") return readSteps(command, cwd).steps.flatMap(({ folder }) => folder ?? []);
  const file = [file_path, notebook_path, path].find((value) => typeof value === "string" && value.length > 0);
  const target = typeof file === "string" ? pathFrom(cwd, file) : null;
  return target === null ? [] : [dirname(target)];
}

/** Records this session as the last one at work in each checkout of the repository the call
 *  works in. A temp folder or another repository is nobody's lane. */
export function recordLease(payload: Payload, root: string, now: number = Date.now()): void {
  const session = typeof payload.session_id === "string" ? payload.session_id.trim() : "";
  if (session === "") return;
  const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? resolve(payload["cwd"]) : resolve(root);
  const repository = commonDirOf(root);
  const checkouts = new Set([...new Set(foldersOf(payload, cwd))].flatMap((folder) => checkoutOf(folder) ?? []));
  for (const checkout of checkouts) {
    if (repository !== null && commonDirOf(checkout) === repository) writeLease(checkout, { session, ts: now });
  }
}
