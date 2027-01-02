// A force push replaces what the server holds, so on the main branch it can erase other
// people's merged work. Feature branches stay free to force push: a rebase needs it.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Payload } from "../payload.ts";
import { noted, type GuardResult } from "./result.ts";
import { GIT_VALUE_OPTIONS, pathFrom, readSteps, type ShellStep } from "./shell-steps.ts";

const MAIN_BRANCHES = new Set(["main", "master"]);
/** git accepts any unique prefix of a long option: `--force-w` is `--force-with-lease`,
 *  `--mirr` is `--mirror`, and `--no-mirr` cancels it. `shortest` is the shortest prefix
 *  no other push option shares, so `--al` is `--all` while `--a`, which `--atomic` also
 *  starts with, is not read as one. Returns whether the option is switched on, or null
 *  when `arg` is not that option. */
function longOption(arg: string, option: string, shortest: string): boolean | null {
  const equals = arg.indexOf("=");
  const name = equals < 0 ? arg : arg.slice(0, equals);
  const isNegated = name.startsWith("--no-");
  const written = isNegated ? `--${name.slice("--no-".length)}` : name;
  return written.length >= shortest.length && option.startsWith(written) ? !isNegated : null;
}

export const FORCE_PUSH_REASON =
  "this force push would erase what others merged into the main branch. Push a branch of your own and open a pull request instead.";
const UNREADABLE_BRANCH_NOTE =
  "nothing here can tell which branch this force push lands on, because the line only computes it when it runs. Write the branch name out next time.";

type Finding = "main" | "unreadable" | null;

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

/** `gitDir` is the repository `--git-dir` names, which the folder then says nothing about.
 *  Either is null when the line does not show it. */
type GitCall = { readonly subcommand: string; readonly args: readonly string[]; readonly folder: string | null; readonly gitDir: string | null | undefined };

function gitCall({ name, args, folder }: ShellStep): GitCall | null {
  if (name !== "git") return null;
  let gitDir: string | null | undefined;
  let index = 0;
  while (index < args.length && args[index]!.startsWith("-")) {
    if (args[index] === "--git-dir") gitDir = pathFrom(folder, args[index + 1] ?? "");
    if (args[index]!.startsWith("--git-dir=")) gitDir = pathFrom(folder, args[index]!.slice("--git-dir=".length));
    index += GIT_VALUE_OPTIONS.has(args[index]!) ? 2 : 1;
  }
  const subcommand = args[index];
  return subcommand === undefined ? null : { subcommand, args: args.slice(index + 1), folder, gitDir };
}

type Push = { readonly isForced: boolean; readonly isEveryBranch: boolean; readonly isTagsOnly: boolean; readonly refspecs: readonly string[] };

function readPush(args: readonly string[]): Push {
  const operands: string[] = [];
  // Each switch is git's own, so `--no-force` cancels `-f` but not a lease, and a
  // `--no-mirr` cancels a mirror but not a force given beside it.
  let isForce = false;
  let isLease = false;
  let isMirror = false;
  let isAll = false;
  let hasRepositoryOption = false;
  let hasTags = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    const lease = longOption(arg, "--force-with-lease", "--force-w");
    const mirror = longOption(arg, "--mirror", "--m");
    const all = longOption(arg, "--all", "--al") ?? longOption(arg, "--branches", "--b");
    const tags = longOption(arg, "--tags", "--ta");
    // Options that take the next word, which is then no remote and no branch.
    const takesValue =
      arg === "-o" ||
      longOption(arg, "--push-option", "--pu") === true ||
      longOption(arg, "--receive-pack", "--rece") === true ||
      longOption(arg, "--exec", "--e") === true;
    if (takesValue) {
      if (!arg.includes("=")) index++;
    } else if (lease !== null) isLease = lease;
    // `--force` cannot be shortened: `--forc` is ambiguous to git, so only the full
    // spelling and its negation switch the force itself.
    else if (arg === "--force" || arg === "--no-force") isForce = arg === "--force";
    else if (/^-[A-Za-z]*f[A-Za-z]*$/.test(arg)) isForce = true;
    else if (mirror !== null) isMirror = mirror;
    else if (all !== null) isAll = all;
    else if (tags !== null) hasTags = tags;
    else if (longOption(arg, "--repo", "--rep") === true) {
      hasRepositoryOption = true;
      if (!arg.includes("=")) index++;
    } else if (!arg.startsWith("-")) operands.push(arg);
  }
  // The first operand is the remote, unless `--repo` already named it.
  const refspecs = hasRepositoryOption ? operands : operands.slice(1);
  return {
    isForced: isForce || isLease || isMirror,
    isEveryBranch: isMirror || isAll,
    isTagsOnly: hasTags && refspecs.length === 0,
    refspecs,
  };
}

function currentBranch({ folder, gitDir }: GitCall): string | null {
  if (gitDir === undefined) return folder === null ? null : checkedOutBranch(folder);
  try {
    return gitDir === null ? null : headBranch(gitDir);
  } catch {
    return null;
  }
}

/** Whether a branch name, or a pattern of them such as `*`, covers the main branch. */
function coversMain(branch: string): boolean {
  const [start = "", end] = branch.toLowerCase().split("*", 2);
  if (end === undefined) return MAIN_BRANCHES.has(start);
  return [...MAIN_BRANCHES].some((main) => main.startsWith(start) && main.endsWith(end));
}

/** Where one forced refspec lands, by what it writes on the server. */
function refspecFinding(refspec: string, current: () => string | null): Finding {
  const spec = refspec.replace(/^\+/, "");
  // `:` alone pushes every branch both sides have, main among them.
  if (spec === ":") return "main";
  const colon = spec.indexOf(":");
  const written = colon < 0 ? spec : spec.slice(colon + 1);
  const branch = written === "HEAD" || written === "@" ? current() : written;
  if (branch === null || /[$`]/.test(branch)) return "unreadable";
  return coversMain(branch.replace(/^(?:refs\/)?heads\//, "")) ? "main" : null;
}

function pushFinding(call: GitCall, current: () => string | null): Finding {
  const push = readPush(call.args);
  const forced = push.refspecs.filter((refspec) => push.isForced || refspec.startsWith("+"));
  if (push.isTagsOnly || (!push.isForced && forced.length === 0)) return null;
  if (push.isEveryBranch) return "main";
  const findings = (push.refspecs.length === 0 ? ["HEAD"] : forced).map((refspec) => refspecFinding(refspec, current));
  if (findings.includes("main")) return "main";
  return findings.includes("unreadable") ? "unreadable" : null;
}

/** The branch a `git switch` or `git checkout` moves to, `-` for the one before, or null when
 *  it moves to none. */
function branchSwitchedTo({ subcommand, args, folder }: GitCall): string | null {
  const creation = args.findIndex((arg) => /^(?:-[bBcC]|--orphan|--(?:force-)?create)$/.test(arg));
  if (creation >= 0) return args[creation + 1] ?? null;
  const [branch, ...others] = args.filter((arg) => arg === "-" || !arg.startsWith("-"));
  if (branch === undefined || others.length > 0) return null;
  if (branch === "@{-1}") return "-";
  if (subcommand === "switch" || branch === "-" || MAIN_BRANCHES.has(branch)) return branch;
  // `git checkout <file>` only restores that file.
  return args.includes("--") || (folder !== null && existsSync(resolve(folder, branch))) ? null : branch;
}

/** The branch a repository is on and the one before it, null when the line does not show it. */
type Branches = { readonly current: string | null; readonly previous: string | null };

/** Whether this shell line force pushes onto main. */
function lineFinding(line: string, cwd: string): Finding {
  // Where each `git switch` earlier in the line leaves its repository, before git records it.
  const switched = new Map<string | null, Branches>();
  let finding: Finding = null;
  for (const step of readSteps(line, cwd).steps) {
    const call = gitCall(step);
    if (call === null) continue;
    const repository = call.gitDir === undefined ? call.folder : call.gitDir;
    const branches = (): Branches => switched.get(repository) ?? { current: currentBranch(call), previous: null };
    if (call.subcommand === "switch" || call.subcommand === "checkout") {
      const branch = branchSwitchedTo(call);
      if (branch === null) continue;
      const { current, previous } = branches();
      switched.set(repository, { current: branch === "-" ? previous : branch, previous: current });
    }
    if (call.subcommand !== "push") continue;
    finding = pushFinding(call, () => branches().current) ?? finding;
    if (finding === "main") return finding;
  }
  return finding;
}

export function runMainBranch(payload: Payload): GuardResult {
  const command = payload.tool_input["command"];
  if (typeof command !== "string") return undefined;
  const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : process.cwd();
  const finding = lineFinding(command, cwd);
  if (finding === "main") return { deny: true, reason: FORCE_PUSH_REASON };
  return finding === "unreadable" ? noted("unreadable-force-push", UNREADABLE_BRANCH_NOTE) : undefined;
}
