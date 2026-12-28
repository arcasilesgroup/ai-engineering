// src/git/context.ts — which branch does this repository's work merge into.
// The order is: `[git] base` in config.toml, then the default branch of the current branch's
// upstream remote (or origin) read from local refs, else nothing. This module does not touch
// the network.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isolatedGit } from "./run.ts";

/** A base and the remote whose HEAD named it; a base from config.toml names no remote. */
type NamedBase = { base: string; remote: string | null };

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";
const FALLBACK_REMOTE = "origin";

/** The realpathed toplevel of the checkout or linked worktree holding cwd; throws outside one. */
function toplevel(cwd: string): string {
  const done = isolatedGit(cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  const [path = ""] = done.stdout.split("\n");
  if (done.status === 0 && path !== "") return realpathSync.native(path);
  const reason = done.stderr.trim() === "" ? "" : ` (${done.stderr.trim()})`;
  throw new Error(`not inside a Git working tree: ${cwd}${reason}; run from inside the repository or one of its worktrees`);
}

/** The checked-out branch, or null for a detached HEAD; anything else fails closed. */
function currentBranch(root: string): string | null {
  const done = isolatedGit(root, ["symbolic-ref", "--quiet", "HEAD"]);
  const ref = done.stdout.trim();
  if (done.status === 0 && ref.startsWith(HEADS)) return ref.slice(HEADS.length);
  // --quiet makes a detached HEAD the one silent failure; every other answer is unexpected.
  if (done.status === 1 && done.stdout === "" && done.stderr === "") return null;
  const reason = done.stderr.trim() || ref || `git exited ${done.status}`;
  throw new Error(`cannot read the current branch in ${root}: ${reason}; check HEAD with \`git -C ${root} symbolic-ref HEAD\``);
}

/** A base name must be a plain branch name, so it can never smuggle an option or a revision expression into a later command. */
function requireBranchName(root: string, name: string, origin: string, fix: string): string {
  const done = isolatedGit(root, ["check-ref-format", "--branch", name]);
  if (done.status === 0 && done.stdout.trim() === name) return name;
  throw new Error(`${origin} is not a valid branch name: ${JSON.stringify(name)}; ${fix}`);
}

/** The parsed config.toml, or undefined when there is none. loadConfig reads a file it
 *  cannot parse as {}, which would silently drop a declared base: this read throws (LEARNINGS R8). */
function readConfig(path: string): unknown {
  if (!existsSync(path)) return undefined;
  try {
    return Bun.TOML.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`cannot read ${path} (${error instanceof Error ? error.message : String(error)}): fix the TOML so it parses, or remove the file`);
  }
}

/** `[git] base`, or undefined when config.toml or the key is absent; a file that exists but cannot be read throws (LEARNINGS R8). */
function configuredBase(root: string): string | undefined {
  const path = join(root, ".ai-engineering", "config.toml");
  const config = readConfig(path);
  const section = typeof config === "object" && config !== null && "git" in config ? config.git : undefined;
  if (section === undefined) return undefined;
  if (typeof section !== "object" || section === null || Array.isArray(section)) {
    throw new Error(`git in ${path} must be a [git] table; write the base as [git] base = "<branch>"`);
  }
  const value = "base" in section ? section.base : undefined;
  if (value === undefined) return undefined;
  const fix = `set [git] base to a branch name in ${path}`;
  if (typeof value !== "string") throw new Error(`[git] base in ${path} must be a string; ${fix}`);
  return requireBranchName(root, localBranchName(root, value, path), `[git] base in ${path}`, fix);
}

/** The local branch a configured base names: `<remote>/<branch>`, `refs/heads/<branch>`
 *  and `refs/remotes/<remote>/<branch>` all mean `<branch>`, so the pre-push guard
 *  protects the branch a push actually targets. A leading segment is taken as a remote only when such a
 *  remote is configured; a remote-tracking ref of an unknown remote names no branch. */
function localBranchName(root: string, value: string, path: string): string {
  if (value.startsWith(HEADS)) return value.slice(HEADS.length);
  const isRemoteRef = value.startsWith(REMOTES);
  const name = isRemoteRef ? value.slice(REMOTES.length) : value;
  const listed = isolatedGit(root, ["remote"]);
  if (listed.status !== 0) {
    throw new Error(`cannot list the remotes of ${root} to read [git] base in ${path}: ${listed.stderr.trim()}; check them with \`git -C ${root} remote -v\``);
  }
  // Remote names may contain "/": the longest configured remote that prefixes the name wins.
  const remote = listed.stdout.split("\n")
    .filter((candidate) => candidate !== "" && name.startsWith(`${candidate}/`))
    .sort((left, right) => right.length - left.length)[0];
  if (remote !== undefined) return name.slice(remote.length + 1);
  if (isRemoteRef) throw new Error(`[git] base in ${path} is ${JSON.stringify(value)}, but no remote named by it is configured; set [git] base to the local branch name`);
  return name;
}

/** The current branch's upstream remote, else origin (also for a detached HEAD). */
function baseRemote(root: string, branch: string | null): string {
  if (branch === null) return FALLBACK_REMOTE;
  // for-each-ref matches by prefix, so the exact ref is picked from its own output.
  const done = isolatedGit(root, ["for-each-ref", "--format=%(refname)%00%(upstream:remotename)", `${HEADS}${branch}`]);
  if (done.status !== 0) {
    throw new Error(`cannot read the upstream of ${branch} in ${root}: ${done.stderr.trim()}; check it with \`git -C ${root} for-each-ref refs/heads/${branch}\``);
  }
  for (const line of done.stdout.split("\n")) {
    const [refname, remote] = line.split("\0");
    // "." is a local upstream: there is no remote default branch to read from it.
    if (refname === `${HEADS}${branch}` && remote !== undefined && remote !== "" && remote !== ".") return remote;
  }
  return FALLBACK_REMOTE;
}

/** The branch refs/remotes/<remote>/HEAD points at, read from local refs; null when absent or dangling. */
function remoteDefault(root: string, remote: string): string | null {
  const prefix = `refs/remotes/${remote}/`;
  const done = isolatedGit(root, ["symbolic-ref", "--quiet", `${prefix}HEAD`]);
  const target = done.stdout.trim();
  if (done.status !== 0 || !target.startsWith(prefix) || target === `${prefix}HEAD`) return null;
  const resolves = isolatedGit(root, ["rev-parse", "--verify", "--quiet", `${target}^{commit}`]);
  return resolves.status === 0 ? target.slice(prefix.length) : null;
}

function detectBase(root: string, branch: string | null): NamedBase | null {
  const fromConfig = configuredBase(root);
  if (fromConfig !== undefined) return { base: fromConfig, remote: null };
  const remote = baseRemote(root, branch);
  const fromRemote = remoteDefault(root, remote);
  return fromRemote === null ? null : { base: fromRemote, remote };
}

/** The base the repository names — config or the remote default — even when it is the
 *  branch cwd has checked out; null when nothing names one. The pre-push guard needs this:
 *  the checkout sitting on its base still has that base, and a checked-out branch alone
 *  never stands in for one (LEARNINGS R4, R36). */
export function namedBase(cwd: string): string | null {
  const root = toplevel(cwd);
  return detectBase(root, currentBranch(root))?.base ?? null;
}

/** Where the remote keeps the named base, as this clone last fetched it: the line a new
 *  branch's push is measured from, since what the remote already has under its base is
 *  not outgoing. The remote is the one that named the base, or, for a configured base,
 *  the current branch's upstream remote (origin otherwise) — the same rule as detection.
 *  `commit` is null when that ref is not in this clone: nothing here can say what the
 *  remote has, and the caller must not guess. Null when no base is named at all. */
export function namedBaseTrackingRef(cwd: string): { base: string; ref: string; commit: string | null } | null {
  const root = toplevel(cwd);
  const branch = currentBranch(root);
  const detected = detectBase(root, branch);
  if (detected === null) return null;
  const ref = `${REMOTES}${detected.remote ?? baseRemote(root, branch)}/${detected.base}`;
  const resolved = isolatedGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return { base: detected.base, ref, commit: resolved.status === 0 ? resolved.stdout.trim() : null };
}
