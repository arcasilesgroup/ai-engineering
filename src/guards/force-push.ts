// A force push replaces what the server holds, so on the main branch it can erase other
// people's merged work. Feature branches stay free to force push: a rebase needs it.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { shellSteps, type ShellStep } from "./command-writes.ts";
import { SUBSTITUTION } from "./shell.ts";

const MAIN_BRANCHES = new Set(["main", "master"]);
/** git's own options, before the subcommand, that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
/** `git push` options that take the next word, which is then no remote and no branch. */
const PUSH_VALUE_OPTIONS = new Set(["-o", "--push-option", "--receive-pack", "--exec"]);
/** The substitutions that spell "the branch I am on". */
const CURRENT_BRANCH_QUERY = /^git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)$/;

export const FORCE_PUSH_REASON =
  "a force push to the main branch erases what others merged there. Push to a branch of your own and open a pull request; a person rewrites main, outside the agent session.";
const UNREADABLE_BRANCH_REASON =
  "this force push names a branch computed at run time, which could be main. Write the branch name out.";

/** The branch a git folder has checked out, read from git's own HEAD file. */
function headBranch(gitFolder: string): string | null {
  return /^ref:\s*refs\/heads\/(.+)$/m.exec(readFileSync(join(gitFolder, "HEAD"), "utf8"))?.[1]?.trim() ?? null;
}

/** The branch checked out in the repository around `folder`. */
function checkedOutBranch(folder: string): string | null {
  for (let current = folder; ; current = dirname(current)) {
    const dotGit = join(current, ".git");
    try {
      const gitFolder = statSync(dotGit).isDirectory()
        ? dotGit
        : resolve(current, /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim() ?? "");
      return headBranch(gitFolder);
    } catch {
      if (dirname(current) === current) return null;
    }
  }
}

/** `gitDir` is the repository `--git-dir` names, which the folder then says nothing about. */
type GitCall = { readonly subcommand: string; readonly args: readonly string[]; readonly folder: string; readonly gitDir: string | undefined };

function gitCall({ name, args, folders }: ShellStep): GitCall | null {
  if (name !== "git") return null;
  let folder = folders.at(-1)!;
  let gitDir: string | undefined;
  let index = 0;
  while (index < args.length && args[index]!.startsWith("-")) {
    if (args[index] === "-C") folder = resolve(folder, args[index + 1] ?? "");
    if (args[index] === "--git-dir") gitDir = resolve(folder, args[index + 1] ?? "");
    if (args[index]!.startsWith("--git-dir=")) gitDir = resolve(folder, args[index]!.slice("--git-dir=".length));
    index += GIT_VALUE_OPTIONS.has(args[index]!) ? 2 : 1;
  }
  const subcommand = args[index];
  return subcommand === undefined ? null : { subcommand, args: args.slice(index + 1), folder, gitDir };
}

type Push = { readonly isForced: boolean; readonly isEveryBranch: boolean; readonly isTagsOnly: boolean; readonly refspecs: readonly string[] };

function readPush(args: readonly string[]): Push {
  const operands: string[] = [];
  let isForced = false;
  let isEveryBranch = false;
  let hasRepositoryOption = false;
  let hasTags = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (PUSH_VALUE_OPTIONS.has(arg)) index++;
    else if (/^--force(?:$|-with-lease)/.test(arg) || /^-[A-Za-z]*f[A-Za-z]*$/.test(arg)) isForced = true;
    else if (arg === "--mirror") isForced = isEveryBranch = true;
    else if (arg === "--all" || arg === "--branches") isEveryBranch = true;
    else if (arg === "--tags") hasTags = true;
    else if (arg === "--repo" || arg.startsWith("--repo=")) {
      hasRepositoryOption = true;
      if (arg === "--repo") index++;
    } else if (!arg.startsWith("-")) operands.push(arg);
  }
  // The first operand is the remote, unless `--repo` already named it.
  const refspecs = hasRepositoryOption ? operands : operands.slice(1);
  return { isForced, isEveryBranch, isTagsOnly: hasTags && refspecs.length === 0, refspecs };
}

function currentBranch({ folder, gitDir }: GitCall): string | null {
  if (gitDir === undefined) return checkedOutBranch(folder);
  try {
    return headBranch(gitDir);
  } catch {
    return null;
  }
}

/** The branch a refspec writes on the server, or null when it cannot be read. */
function destinationOf(refspec: string, current: () => string | null): string | null {
  const spec = refspec.replace(/^\+/, "");
  const colon = spec.indexOf(":");
  const written = colon < 0 ? spec : spec.slice(colon + 1);
  if (/[$`*]/.test(written) || written.includes(SUBSTITUTION)) return null;
  const branch = written === "HEAD" || written === "@" ? current() : written;
  return branch?.replace(/^(?:refs\/)?heads\//, "") ?? null;
}

function denialOf(call: GitCall, current: () => string | null, substitutions: readonly string[]): string | null {
  const push = readPush(call.args);
  const isForced = push.isForced || push.refspecs.some((refspec) => refspec.startsWith("+"));
  if (!isForced || push.isTagsOnly) return null;
  if (push.isEveryBranch) return FORCE_PUSH_REASON;
  if (push.refspecs.length === 0) return MAIN_BRANCHES.has(current() ?? "") ? FORCE_PUSH_REASON : null;
  // `:` alone pushes every branch both sides have, main among them.
  if (push.refspecs.some((refspec) => refspec.replace(/^\+/, "") === ":")) return FORCE_PUSH_REASON;
  // A word that is only a substitution asking git for the current branch reads as HEAD, when
  // every substitution of the command asks that: which one filled which word is not known.
  const isAskingForCurrentBranch = substitutions.length > 0 && substitutions.every((text) => CURRENT_BRANCH_QUERY.test(text.trim()));
  for (const refspec of push.refspecs) {
    if (!push.isForced && !refspec.startsWith("+")) continue;
    const branch = destinationOf(isAskingForCurrentBranch && refspec.includes(SUBSTITUTION) ? "HEAD" : refspec, current);
    if (branch === null) return UNREADABLE_BRANCH_REASON;
    if (MAIN_BRANCHES.has(branch.toLowerCase())) return FORCE_PUSH_REASON;
  }
  return null;
}

/** The branch a `git switch` or `git checkout` moves to, or null when it moves to none. */
function branchSwitchedTo({ subcommand, args, folder }: GitCall): string | null {
  const creation = args.findIndex((arg) => /^(?:-[bBcC]|--orphan)$/.test(arg));
  if (creation >= 0) return args[creation + 1] ?? null;
  const [branch, ...others] = args.filter((arg) => !arg.startsWith("-"));
  if (branch === undefined || others.length > 0) return null;
  if (subcommand === "switch" || MAIN_BRANCHES.has(branch)) return branch;
  // `git checkout <file>` only restores that file.
  return args.includes("--") || existsSync(resolve(folder, branch)) ? null : branch;
}

/** Why this shell line may not run, or null when it force pushes nothing onto main. */
export function mainForcePushReason(line: string, cwd: string): string | null {
  // The branch a `git switch` earlier in the line moves each repository to, before git records it.
  const switchedTo = new Map<string, string>();
  for (const step of shellSteps(line, cwd)) {
    const call = gitCall(step);
    if (call === null) continue;
    const repository = call.gitDir ?? call.folder;
    if (call.subcommand === "switch" || call.subcommand === "checkout") {
      const branch = branchSwitchedTo(call);
      if (branch !== null) switchedTo.set(repository, branch);
    }
    if (call.subcommand !== "push") continue;
    const reason = denialOf(call, () => switchedTo.get(repository) ?? currentBranch(call), step.command.segment.substitutions);
    if (reason !== null) return reason;
  }
  return null;
}
