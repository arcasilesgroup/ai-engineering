// Writes against the four things that govern the agent, and nothing else: the files the
// chain itself reads (config.toml, overrides.toml, ai-eng.lock, arch.rules.json), the git
// floor, spec.html once its sha256 is pinned in the lock (reopening an approved contract
// costs a human), and the machine-side canon and carriers.
//
// Everything else under .ai-engineering/ is the session's to write — the fence protects
// the machinery, not the session's own evidence. The slots (brainstorm/spec/plan/recap
// die at `spec close` and the session is their only writer) and the artifacts the
// canon's own nodes promise (ai-research writes research/NNN-{name}.html, ai-security
// writes security/run-N/, ai-design writes design/direction.html) all have to pass, and
// a guard that stops a session writing what its skill told it to write protects nothing
// and breaks the loop it governs. What stays protected is the machinery a session could
// use to unpin, unhook or re-date itself.

import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import type { Payload } from "../payload.ts";
import { embeddedPatchPaths } from "../payload.ts";
import { governedAncestors, home, machineBase, repoRoot as effectiveRepoRoot } from "../env.ts";
import surfacesJson from "../surfaces/surfaces.json";
import { applySegmentAssignments, applySegmentMutations, COMMAND_PREFIXES, commandOf, createVariableScope, findRedirect, GLOB_CHARS, isWindowsPathWord, jsonToolOperands, normalizeRedirects, readCommands, readsOperandsOnly, resolveSubstitutions, substituteVariables, variablesForSegment, withWords, writesLongOutput, type ShellCommand } from "./shell.ts";
import type { GuardResult } from "./result.ts";

/** A command whose first word is one of these writes wherever its arguments point.
 *  `sed` joins them only with -i. The list may over-deny: that is a person told to
 *  use the edit tool, never a write nobody saw. */
const WRITERS: Record<string, true> = {
  rm: true, mv: true, cp: true, install: true, truncate: true, dd: true, tee: true,
  chmod: true, chown: true, ln: true, python: true, python3: true, perl: true,
  ruby: true, node: true, sh: true, bash: true, zsh: true, bun: true,
};

/** A path-shaped token with at least one `/` and no leading `/` — the form the
 *  absolute-path rewrite cannot see, and therefore the form that evaded it. */
const RELATIVE_PATH = /(^|[\s"'=<>|;&(])((?:\.\.?\/)?[\w.@+-]+(?:\/[\w.@+-]+)+)/g;

export type ProtectedPaths = {
  literals: string[]; // substring-matched against commands and resolved paths
  specPinned: boolean; // spec.html approved (sha256 in lock) → protected
  /** Matched as the LAST segment only: the protected directory itself, never a child of
   *  it. `rm -rf .ai-engineering` names it and nothing else; `.ai-engineering/research/…`
   *  inside it is the session's own material. */
  terminal: string[];
  /** Governance files matched by name wherever they sit; narrower under a self-protect
   *  exception (see protectedPaths). Absent = the full list. */
  governanceFile?: RegExp;
};

/** The binary's own file names: ai-eng under any of these is ai-eng, wherever it sits. */
const AI_ENG_COMMANDS = new Set(["ai-eng", "ai-eng.js", "ai-eng.cmd", "ai-eng.exe"]);
/** The npm package, or its folder. The word is ai-eng only where a runtime or a package
 *  runner starts it (`npx ai-engineering@3 uninstall`, `bun node_modules/ai-engineering`):
 *  anywhere else it is the repo slug, a checkout folder, or what `npm view` looks up. */
const AI_ENG_PACKAGE = /^ai-engineering(?:@.*)?$/;
const RUNTIMES = new Set(["bun", "node", "npx", "bunx", "pnpx"]);
const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn"]);
/** Verbs that copy, move or link a tree: what lets the package folder run under another name. */
const COPIERS = new Set(["cp", "mv", "ln", "rsync", "tar", "ditto", "install", "zip", "pax", "scp", "copy-item", "cpi", "move-item", "mi", "rename-item", "rni"]);
/** Words that run the next word as the program (`find -exec sudo cp …`) are the reader's
 *  own prefix table; a package runner starts the program its arguments name. */
const CLI_WRAPPERS = new Set([...COMMAND_PREFIXES, ...PACKAGE_MANAGERS, "bunx", "npx", "pnpx", "script"]);

function commandName(word: string): string {
  const unquoted = word.replace(/['"]/g, "").replace(/^[()]+|[()]+$/g, "");
  const isQuoted = /^['"].*['"]$/.test(word);
  const redirect = isQuoted ? null : findRedirect(unquoted);
  const withoutRedirect = redirect === null ? unquoted : unquoted.slice(0, redirect.index);
  const isWindowsPath = /^(?:[A-Za-z]:|\.{1,2})\\/.test(withoutRedirect);
  const normalized = isWindowsPath || withoutRedirect.includes("/")
    ? withoutRedirect.replace(/\\/g, "/")
    : withoutRedirect.replace(/\\(.)/g, "$1");
  return basename(normalized);
}

function isCliEntrypoint(word: string): boolean {
  const name = commandName(word);
  return ["cli.ts", "cli.js"].includes(name) || AI_ENG_COMMANDS.has(name) || AI_ENG_PACKAGE.test(name);
}

/** True when a word in `before` would start the entrypoint that follows: a runtime, a
 *  package runner, or `npm|pnpm|yarn exec|x|dlx`. */
function startsEntrypoint(before: string[]): boolean {
  const names = before.map(commandName);
  return names.some((name) => RUNTIMES.has(name)) || (names.some((name) => PACKAGE_MANAGERS.has(name)) && names.some((name) => ["exec", "x", "dlx"].includes(name)));
}

/** A verb word anywhere in the arguments counts: flags and their values are not parsed,
 *  because `-y`, `--color`, `--` and unknown value flags all shift a positional reading.
 *  The words come from the command model, which already dropped every redirection. */
function restrictedAiEngArgs(words: string[]): boolean {
  const has = (word: string): boolean => words.includes(word);
  return has("uninstall") || has("wrap")
    || (has("config") && words.some((word) => /^--remove(?:=|$)/.test(word)));
}

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "mksh", "ash", "fish", "csh", "tcsh", "pwsh", "powershell"]);
const INTERPRETERS = new Set([...SHELLS, "python", "python3", "node", "perl", "ruby", "bun", "deno", "php"]);
const STDIN_FILES = new Set(["-", "/dev/stdin", "/dev/fd/0", "/proc/self/fd/0"]);
const NON_SHELL_INLINE = /^(?:-[A-Za-z]*[ceEp][A-Za-z]*|--(?:eval|print|command)(?:=.*)?)$/;

function inlineCodeFlag(name: string): RegExp {
  return SHELLS.has(name) ? /^-[A-Za-z]*c[A-Za-z]*$/ : NON_SHELL_INLINE;
}

const INFO_FLAGS = /^(?:--version|--help|-V|-v|-h)$/;

/** True when an interpreter would read its program from stdin: no script and no inline
 *  program (`-c` in any short-option cluster for a shell, `-c`/`-e`/`-p`/`--eval` for the others). */
function readsProgramFromStdin(name: string, args: string[]): boolean {
  const inline = inlineCodeFlag(name);
  if (args.some((arg) => INFO_FLAGS.test(arg) || inline.test(arg))) return false;
  return !args.some((arg) => !arg.startsWith("-"));
}

/** A URL with a scheme other than file: its path lives on a server, never on this disk.
 *  A file:// URL is a path and is judged as one. */
const NETWORK_URL = /^(?!file:)[a-z][a-z\d+.-]*:\/\//i;

/** Interpreters that run a script file. Running a governed script (a shipped skill's) reads
 *  it; what the script then writes is the one class only an OS sandbox closes. */
const SCRIPT_RUNNERS = new Set(["node", "bun", "deno", "python", "python3"]);
const INLINE_PROGRAM = /^(?:-[A-Za-z]*[ceEpm][A-Za-z]*|--(?:eval|print|command)(?:=.*)?)$/;
// A script by its name: `node .ai-engineering/ai-eng.lock` is not running a script.
const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?|py)["']?$/i;

/** Where in `args` the script an interpreter runs sits: its first non-flag argument (past
 *  `run` for bun and deno), or -1 when it runs inline code, a module, or no script file. */
function scriptOperand(name: string, args: readonly string[]): number {
  if (!SCRIPT_RUNNERS.has(name) || args.some((arg) => INLINE_PROGRAM.test(arg))) return -1;
  let index = args.findIndex((arg) => !arg.startsWith("-"));
  if ((name === "bun" || name === "deno") && args[index] === "run") {
    index = args.findIndex((arg, at) => at > index && !arg.startsWith("-"));
  }
  return index >= 0 && SCRIPT_FILE.test(args[index]!) ? index : -1;
}

/** The module `python -m <module>` runs, or null. */
function pythonModule(name: string, args: readonly string[]): string | null {
  const flag = args.indexOf("-m");
  return (name === "python" || name === "python3") && flag >= 0 ? args[flag + 1] ?? null : null;
}

/** The indexes in `args` that a command only reads although it is not a reader: the script
 *  an interpreter runs, the one file `python -m json.tool` reads, and the directory
 *  `python -m http.server` serves. */
function readOperands(name: string, args: readonly string[]): number[] {
  const script = scriptOperand(name, args);
  if (script >= 0) return [script];
  const jsonTool = jsonToolOperands([name, ...args]);
  if (jsonTool?.length === 1 && jsonTool[0] !== "-") return [args.lastIndexOf(jsonTool[0]!)];
  if (pythonModule(name, args) !== "http.server") return [];
  return args.flatMap((arg, index) => {
    if (arg.startsWith("--directory=")) return [index];
    return args[index - 1] === "--directory" || args[index - 1] === "-d" ? [index] : [];
  });
}

const GIT_READERS = new Set(["diff", "log", "show", "status", "blame", "ls-files", "cat-file", "grep", "check-ignore", "rev-parse", "shortlog", "describe"]);
/** git subcommands that record what is on disk without changing a byte of it. An agent may
 *  stage and commit governance files ai-eng wrote (the lock after `ai-eng update`): the
 *  guard's job is that the agent cannot WRITE them, and `git add -A` staged them anyway.
 *  checkout and restore stay writers: they overwrite the working tree. */
const GIT_RECORDERS = new Set(["add", "commit"]);
const FIND_ACTIONS = /^-(?:delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/;
/** Verbs that act on a whole tree: naming a directory that holds governance names it too. */
const TREE_WRITERS = new Set([
  "rm", "rmdir", "mv", "cp", "ln", "chmod", "chown", "chgrp", "rsync", "tar", "unzip", "ditto", "install", "find",
  "tee", "truncate", "dd", "split", "csplit", "touch", "remove-item", "ri", "del", "erase", "rd", "move-item", "mi", "copy-item", "cpi",
  "rename-item", "rni", "set-content", "sc", "add-content", "ac", "out-file", "clear-content", "new-item", "ni",
]);
/** Writers whose targets live in a file the guards never read. */
const DIFF_APPLIERS = new Set(["patch", "ed", "ex"]);
const GIT_TREE_WRITERS = new Set(["mv", "rm", "checkout", "restore", "clean"]);

/** Commands that only ever name the package, never run it as a bin. */
const NAMES_THE_PACKAGE = new Set(["git", "gh", "npm", "pnpm", "yarn"]);

/** Whether a glob word could expand to a governance-changing verb: `u*nstall` could,
 *  `*.md` could not. */
function couldSpellGovernanceVerb(word: string): boolean {
  if (!GLOB_CHARS.test(word)) return false;
  let pattern: RegExp;
  try {
    pattern = new RegExp(`^${globToRegexSource(word)}$`);
  } catch {
    return true; // a class this reading cannot compile (`[z-a]`): assume it could spell one
  }
  return ["uninstall", "wrap", "config"].some((verb) => pattern.test(verb));
}

/** A shell glob as regex source: `*` and `?` are wildcards, a closed `[…]` (or `[!…]`) is a
 *  class whose ranges keep their meaning, and anything else — an unclosed `[` included — is
 *  a literal character. */
function globToRegexSource(glob: string): string {
  const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
  let source = "";
  for (let at = 0; at < glob.length; at++) {
    const char = glob[at]!;
    const classEnd = char === "[" ? glob.indexOf("]", at + 2) : -1;
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else if (classEnd > at) {
      const body = glob.slice(at + 1, classEnd);
      const isNegated = body.startsWith("!");
      const members = (isNegated ? body.slice(1) : body).replace(/[\\^]/g, "\\$&");
      source += `[${isNegated ? "^" : ""}${members}]`;
      at = classEnd;
    } else source += escape(char);
  }
  return source;
}
/** Options whose value is a file the program writes. */
const OUTPUT_OPTION = /^(?:-o|-O|-out|--out|--output|--output-document|--outfile|--log-file)$/;
const ATTACHED_OUTPUT = /^(?:-o.|-O.|--out=|--output=|--output-document=|--outfile=|--log-file=|of=)/;
const MAX_GLOB_MATCHES = 2000;
const MAX_SHELL_DEPTH = 4;

/** `root` is the governed root a new repository must not appear below; `cwd` is where the
 *  command starts, null once it is a folder computed at run time. */
type ShellContext = { paths: ProtectedPaths; bases: string[]; isPowerShell: boolean; root: string | null; cwd: string | null };

/** Verbs that create every path they name, and verbs that create only their destination. */
const CREATES_EVERY_OPERAND = new Set(["mkdir", "md", "touch", "tee", "new-item", "ni"]);
const CREATES_DESTINATION = new Set(["cp", "mv", "ln", "install", "rsync", "ditto", "copy-item", "cpi", "move-item", "mi"]);

/** Verbs whose destination can be named with `-t DIR` / `-tDIR` / `--target-directory=DIR`
 *  instead of the last operand. */
const TAKES_TARGET_DIRECTORY = new Set(["cp", "mv", "ln", "install"]);
/** PowerShell item verbs name the destination with `-Destination DIR` or `-Destination:DIR`. */
const TAKES_PS_DESTINATION = new Set(["copy-item", "cpi", "move-item", "mi"]);
const TARGET_DIRECTORY_FLAG = /^(?:-[A-Za-z]*t|--target-directory)$/;
const PS_DESTINATION_FLAG = /^-(?:destination|dest)$/i;

function flaggedDestination(verb: string, args: string[]): string | undefined {
  if (TAKES_TARGET_DIRECTORY.has(verb)) {
    const at = args.findIndex((arg) => TARGET_DIRECTORY_FLAG.test(arg));
    if (at >= 0) return args[at + 1];
    for (const arg of args) {
      if (arg.startsWith("--target-directory=")) return arg.slice("--target-directory=".length);
      const attached = /^-[A-Za-z]*t(.+)$/.exec(arg);
      if (attached !== null) return attached[1];
    }
    return undefined;
  }
  if (!TAKES_PS_DESTINATION.has(verb)) return undefined;
  const at = args.findIndex((arg) => PS_DESTINATION_FLAG.test(arg));
  if (at >= 0) return args[at + 1];
  for (const arg of args) {
    const attached = /^-(?:destination|dest):(.+)$/i.exec(arg);
    if (attached !== null) return attached[1];
  }
  return undefined;
}

/** `install -d` and `install --directory` make a directory of every operand, like `mkdir`. */
function createsEveryOperand(verb: string, args: string[]): boolean {
  if (CREATES_EVERY_OPERAND.has(verb)) return true;
  return verb === "install" && args.some((arg) => arg === "--directory" || /^-[a-zA-Z]*d/.test(arg));
}

/** Value-taking options of the copy-like verbs: their next word is an option value, never a
 *  positional operand. */
const CREATED_PATH_VALUE_OPTIONS: Record<string, RegExp> = {
  cp: /^(?:-[A-Za-z]*[tS]|--(?:target-directory|suffix|sparse|reflink))$/,
  mv: /^(?:-[A-Za-z]*[tS]|--(?:target-directory|suffix))$/,
  ln: /^(?:-[A-Za-z]*[tS]|--(?:target-directory|suffix))$/,
  install: /^(?:-[A-Za-z]*[tSmog]|--(?:target-directory|suffix|mode|owner|group))$/,
  mkdir: /^(?:-[A-Za-z]*m|--(?:mode|context))$/,
  touch: /^(?:-[A-Za-z]*[trd]|--(?:date|reference|time))$/,
  rsync: /^(?:-[A-Za-z]*[eT]|--(?:rsh|exclude|include|exclude-from|include-from|files-from|filter|compare-dest|copy-dest|link-dest|temp-dir|partial-dir|backup-dir|suffix|log-file|log-file-format|password-file|port|timeout|contimeout|sockopts|chmod|usermap|groupmap|out-format|bwlimit|max-size|min-size|block-size|remote-option))$/,
  "copy-item": /^-(?:destination|filter|include|exclude|credential)$/i,
  cpi: /^-(?:destination|filter|include|exclude|credential)$/i,
  "move-item": /^-(?:destination|filter|include|exclude|credential)$/i,
  mi: /^-(?:destination|filter|include|exclude|credential)$/i,
};

function positionalOperands(verb: string, args: string[]): string[] {
  const valueOption = CREATED_PATH_VALUE_OPTIONS[verb];
  const operands: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--") {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (arg.startsWith("-")) {
      if (valueOption?.test(arg) === true) index++;
      continue;
    }
    operands.push(arg);
  }
  return operands;
}

/** The paths a creating verb brings into being: each operand of `mkdir` (or `install -d`),
 *  or the destination of `cp`, named as the last operand or by a flag, plus
 *  `destination/<source name>` when the destination is a folder already. */
function createdPaths(verb: string, args: string[], runDir: string | null): string[] {
  const operands = positionalOperands(verb, args);
  if (createsEveryOperand(verb, args)) return operands;
  if (!CREATES_DESTINATION.has(verb)) return [];
  const namedDirectory = flaggedDestination(verb, args);
  const destination = namedDirectory ?? operands.at(-1);
  if (destination === undefined || (namedDirectory === undefined && operands.length < 2)) return [];
  const sources = namedDirectory === undefined ? operands.slice(0, -1) : operands;
  const expandedSources = sources.flatMap((source) => expandBraces(expandTilde(source)));
  const paths: string[] = [];
  for (const form of expandBraces(expandTilde(destination))) {
    const destinationPath = isAbsolute(form) ? form : runDir === null ? null : resolve(runDir, form);
    const intoFolder = namedDirectory !== undefined || (destinationPath !== null && isDirectory(destinationPath));
    paths.push(form);
    if (intoFolder) for (const source of expandedSources) paths.push(join(form, basename(source)));
  }
  return paths;
}

/** The folder `cd` or `pushd` moves to, or undefined when it names none. */
function cdTarget(args: string[]): string | undefined {
  return args.find((arg) => !/^-[LPe@]*$/.test(arg) && arg !== "--");
}

function isDirectory(path: string): boolean {
  if (isNetworkPath(path)) return false;
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function gitSubcommand(args: string[]): { name: string; index: number } {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(arg)) index++;
    else if (!arg.startsWith("-")) return { name: arg, index };
  }
  return { name: "", index: args.length };
}

/** Options of the repository-creating subcommands that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set([
  "-b", "-B", "-c", "-o", "-u", "-j", "--branch", "--config", "--origin", "--upload-pack", "--jobs", "--depth", "--filter",
  "--template", "--separate-git-dir", "--reference", "--reference-if-able", "--initial-branch", "--object-format", "--name", "--reason",
  "--ref-format", "--shallow-since", "--shallow-exclude", "--server-option", "--bundle-uri", "--revision",
]);

/** The folders a git command turns into repositories: `init [dir]`, `clone url [dir]`,
 *  `worktree add path`, `submodule add url [path]`. A clone with no folder named lands in
 *  the URL's last segment, as git names it. A bare command (`--bare`, `--mirror`) writes
 *  HEAD and objects into the folder it names and creates no `.git`, so it is judged as
 *  naming that folder, never as creating `<folder>/.git`. */
function createdRepositories(args: string[]): string[] {
  const { name, index } = gitSubcommand(args);
  const operands = args.slice(index + 1).filter((arg, at, rest) => !arg.startsWith("-") && !GIT_VALUE_OPTIONS.has(rest[at - 1] ?? ""));
  const clonedInto = (url: string | undefined): string[] => (url === undefined ? [] : [basename(url.replace(/\/+$/, "").replace(/:/g, "/")).replace(/\.git$/, "")]);
  const directories = name === "init" ? [operands[0] ?? "."]
    : name === "clone" ? (operands[1] === undefined ? clonedInto(operands[0]) : [operands[1]])
    : name === "worktree" && operands[0] === "add" ? operands.slice(1, 2)
    : name === "submodule" && operands[0] === "add" ? (operands[2] === undefined ? clonedInto(operands[1]) : [operands[2]])
    : [];
  if (directories.length === 0) return [];
  const gitDirs = args.flatMap((arg, at) => {
    for (const flag of ["--git-dir", "--separate-git-dir"]) {
      if (arg === flag && args[at + 1] !== undefined) return [args[at + 1]!];
      if (arg.startsWith(`${flag}=`)) return [arg.slice(flag.length + 1)];
    }
    return [];
  });
  return [...directories, ...gitDirs];
}

/** Where each `git -C dir` value sits. Git runs from dir, as after `cd dir`: dir is a base
 *  for the paths after it, never a target of the subcommand. */
function gitWorkingDirIndexes(args: string[]): number[] {
  const end = gitSubcommand(args).index;
  return args.flatMap((_arg, index) => (index < end && args[index - 1] === "-C" ? [index] : []));
}

function isReader(verb: string, args: string[]): boolean {
  // `git diff --output=x` writes: a long output option is never a read, whatever runs.
  if (writesLongOutput(args)) return false;
  if (verb === "git") {
    const subcommand = gitSubcommand(args).name;
    return GIT_READERS.has(subcommand) || GIT_RECORDERS.has(subcommand);
  }
  if (verb === "find") return !args.some((arg) => FIND_ACTIONS.test(arg));
  // The reader table and the write-flag rule live in shell.ts, beside the command model.
  return readsOperandsOnly(verb, args);
}

function isTreeWriter(verb: string, args: string[]): boolean {
  if (verb === "git") return GIT_TREE_WRITERS.has(gitSubcommand(args).name);
  if (verb === "find") {
    // `-exec` hands every match to another program: anything but a reader may write it.
    return args.some((arg, index) => arg === "-delete"
      || (/^-(?:exec|execdir|ok|okdir)$/.test(arg) && !isReader(commandName(args[index + 1] ?? "").toLowerCase(), args.slice(index + 2))));
  }
  return TREE_WRITERS.has(verb) || (verb === "sed" && args.some((arg) => /^-[A-Za-z]*i/.test(arg)));
}

/** Path-shaped text inside one argument: `sed -n 'w .ai-engineering/config.toml'`,
 *  `node -e "fs.writeFileSync('.git/hooks/pre-commit', …)"`. */
const EMBEDDED_PATH = /(?:~|\.{1,2})?\/?[\w.@+-]*(?:\/[\w.@+-]+)+|\.ai-engineering\b[\w./-]*|\.git\b[\w./-]*/g;

/** A native path in the `/`-separated form the patterns here are written in: on Windows a
 *  resolved path separates with `\`, and `(?:^|/)\.git/hooks` would never see it. */
function slashed(path: string): string {
  return sep === "\\" ? path.replaceAll("\\", "/") : path;
}

/** Text read as path tokens. A drive-spelled Windows path keeps its separators here whatever
 *  host reads it: read as escapes, `C:\repo\.ai-engineering\brainstorm.html` ends at the
 *  fragment `.ai-engineering`, which resolves to this repo's governed directory and denies a
 *  child the session owns. The rule is the reader's own, the one that decoded the word. */
function pathScanText(text: string): string {
  return isWindowsPathWord(text) ? text.replaceAll("\\", "/") : slashed(text);
}

/** On Windows `//host/share` — the tail of every URL, `https://example.com/i.sh` — resolves
 *  to a UNC path, and opening one connects to that host over SMB: seconds per name, and the
 *  machine's NTLM credentials offered to whoever answers. A network path is judged by its
 *  text alone; it is never resolved. A device path (`\\?\`, `\\.\`, `\??\`) is local only
 *  when it names a drive letter: `\\?\UNC\`, `\\?\GLOBALROOT\Device\Mup\` and the rest of
 *  the device namespace can reach a share, so they count as network and are never opened. */
export function isNetworkPath(path: string, isWindows = sep === "\\"): boolean {
  if (!isWindows) return false;
  const native = path.replaceAll("/", "\\");
  const device = /^(?:\\\\[?.]|\\\?\?)\\/.exec(native);
  if (device !== null) return !/^[A-Za-z]:(?:\\|$)/.test(native.slice(device[0].length));
  return native.startsWith("\\\\");
}

/** realpathSync for a local path; a network path throws, so callers keep its text form. */
function localRealpath(path: string): string {
  if (isNetworkPath(path)) throw new Error(`${path} is a network path and is never opened`);
  return realpathSync(path);
}

function expandBraces(pattern: string, found: string[] = []): string[] {
  const group = /\{([^{}]*,[^{}]*)\}/.exec(pattern);
  if (group === null) {
    found.push(pattern);
    return found;
  }
  for (const option of group[1]!.split(",")) {
    if (found.length >= 64) break;
    expandBraces(pattern.slice(0, group.index) + option + pattern.slice(group.index + group[0].length), found);
  }
  return found;
}

/** The absolute paths one word can stand for, as the shell (or the program, for a quoted
 *  glob) would expand it from every base the command can run in. Null: too broad to read.
 *  A literal word (a quoted glob no program expands) stands only for its own text. */
function pathCandidates(word: string, bases: string[], isLiteral = false): string[] | null {
  const forms = [word];
  const equals = word.indexOf("=");
  if (equals > 0) forms.push(word.slice(equals + 1));
  // An attached short-option value: `-o.git/hooks/pre-commit`, `-C.ai-engineering`.
  const attached = /^-[A-Za-z](.+)$/.exec(word)?.[1];
  if (attached !== undefined) forms.push(attached);
  const found: string[] = [];
  for (const form of forms) {
    if (form.length === 0 || (form.startsWith("-") && !form.includes("/"))) continue;
    for (const pattern of isLiteral ? [expandTilde(form)] : expandBraces(expandTilde(form))) {
      for (const base of bases) {
        if (isLiteral || !GLOB_CHARS.test(pattern)) {
          found.push(resolve(base, pattern));
          continue;
        }
        const isRooted = isAbsolute(pattern);
        // A scan from a network directory would open it: too broad to read, so it denies.
        if (isNetworkPath(isRooted ? pattern : base)) return null;
        let count = 0;
        try {
          for (const match of new Bun.Glob(isRooted ? pattern.slice(1) : pattern).scanSync({ cwd: isRooted ? "/" : base, dot: true, absolute: true, onlyFiles: false })) {
            if (++count > MAX_GLOB_MATCHES) return null;
            found.push(match);
          }
        } catch {
          /* an unreadable directory matches nothing */
        }
      }
    }
  }
  return found;
}

function isAncestorOfProtected(paths: ProtectedPaths, candidate: string): boolean {
  let canonical = candidate;
  try {
    canonical = localRealpath(candidate);
  } catch {
    /* not there yet */
  }
  const protectedRoots = [...paths.literals, ...paths.terminal.filter((path) => isAbsolute(path))];
  return protectedRoots.some((root) => {
    let real = root;
    try {
      real = realpathSync(root);
    } catch {
      /* keep */
    }
    // A string prefix, not only a parent directory: `split -a1 x .ai-engineering/config.tom`
    // writes `config.toml` as its twelfth chunk.
    return [root, real].some((form) => [candidate, canonical].some((path) => form.toLowerCase().startsWith(path.toLowerCase())));
  });
}

/** Targets that discard or duplicate output rather than creating an executable file on disk. */
const NON_FILE_TARGETS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/tty", "/dev/fd/1", "/dev/fd/2"]);
function hasRealWriteTarget(targets: readonly string[]): boolean {
  return targets.some((target) => !NON_FILE_TARGETS.has(target));
}

/** Readers whose output carries raw file bytes (so redirecting them to a file can copy a
 *  binary under another name). Search/metadata tools (`grep`, `ls`, `stat`, `wc`) never
 *  emit executable binary bytes. */
const BINARY_BYTE_READERS = new Set([
  "cat", "dd", "head", "tail", "tee", "base64", "xxd", "od", "strings",
  "gzip", "zcat", "bzcat", "xzcat", "tac", "nl", "fold", "fmt",
]);

function loopVariableValues(value: string, loopVariables: Map<string, string[]>): string[] {
  const expanded: string[] = [];
  for (const match of value.matchAll(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g)) {
    const name = match[1] ?? match[2] ?? "";
    const items = loopVariables.get(name);
    if (items === undefined) continue;
    for (const item of items) expanded.push(value.replace(match[0], item));
  }
  return expanded;
}

// ponytail: reads the shell the way bash does, segment by segment, and refuses what it
// cannot read (decode → shell, curl | sh, <(…), eval, a computed verb or target) or what
// names a governed path from a verb that is not a known reader. A general-purpose
// interpreter handed an opaque program still runs it: only an OS sandbox closes that class.
function judgeShell(command: string, context: ShellContext, depth = 0): string | null {
  if (depth > MAX_SHELL_DEPTH) return "it nests shells too deep to read";
  if (context.isPowerShell) {
    const unreadable = powerShellUnreadable(command);
    if (unreadable !== null) return unreadable;
  }
  if (/\b(?:pwsh|powershell)(?:\.exe)?\b/i.test(command) && POWERSHELL_ENCODED.test(command)) return "an encoded PowerShell command hides what it runs";
  // One parse of the line, the reader every guard shares: a guard never tokenises the
  // shell a second time, so it cannot read a construct the next guard reads differently.
  const commands = readCommands(command.replace(/\$\(\s*(?:which|command\s+-v)\s+([^)\s]+)\s*\)/g, "$1"));
  if (commands === null) return "its quoting cannot be read, so neither can what it runs";
  const scopes = createVariableScope([["HOME", machineBase()]]);
  const bases = [...context.bases];
  const parsed = commands.map((command) => {
    const { segment } = command;
    const variables = variablesForSegment(scopes, segment);
    // The substitution-resolved text is what the program receives; `original` keeps the
    // word as the line spelt it, which is what a computed verb or glob is judged on.
    const written = commandOf(segment, resolveSubstitutions(segment));
    const words = written.words.map((word) => ({ ...word, original: word.value, value: substituteVariables(word.value, variables) }));
    applySegmentAssignments(segment.text, variables, false, segment.isConditional);
    applySegmentMutations(segment.text, variables, false, segment.isConditional);
    const resolved = withWords(segment, words);
    const plain = resolved.plain.map((word) => word.value);
    // The name is read off the word as written: `r\m`, `.\rm` and `C:\tools\rm` all run rm,
    // and the escapes that make them rm are gone from `value`.
    const verb = { index: resolved.verbIndex, name: commandName(resolved.plain[resolved.verbIndex]?.original ?? "") };
    return {
      segment,
      words,
      plain,
      verbWord: resolved.plain[resolved.verbIndex],
      writeTargets: resolved.redirects.flatMap(({ operator, target }) => (operator.includes(">") && target !== null ? [target.value] : [])),
      // Here-strings: text the verb reads on stdin (`at now <<< '…'`).
      inputs: resolved.redirects.flatMap(({ operator, target }) => (operator === "<<<" && target !== null ? [target.value] : [])),
      verb,
      name: verb.name.toLowerCase(),
      args: plain.slice(verb.index + 1),
      argIsExpanded: resolved.isArgExpanded,
      gitDir: variables.get("GIT_DIR") ?? null,
    };
  });
  // Track `for <var> in <items...>` headers so non-reader body commands referencing `$var`
  // are still judged against the paths the loop iterates over.
  const loopVariables = new Map<string, string[]>();
  for (const { name, args } of parsed) {
    if (name === "for" && args.length >= 2 && /^[A-Za-z_]\w*$/.test(args[0]!) && args[1] === "in") {
      loopVariables.set(args[0]!, args.slice(2));
    }
  }
  // Every directory a `cd` in this command can land in is a base for the relative paths
  // after it; a directory computed at run time makes those paths unknowable.
  let hasUnknownBase = false;
  for (const { name, args } of parsed) {
    const targets = name === "git"
      ? gitWorkingDirIndexes(args).map((index) => args[index]!)
      : name === "cd" || name === "pushd" ? [cdTarget(args)] : [];
    for (const target of targets) {
      if (target === undefined || target === "-") continue;
      if (/[$`]/.test(target)) hasUnknownBase = true;
      else bases.push(...(pathCandidates(target, [...bases]) ?? []));
    }
  }
  // The folder each command runs in, tracked per shell scope: a `cd` inside a subshell is
  // gone when the subshell closes, while a top-level `cd` moves the commands after it. A
  // `pushd` keeps the folder it left on a stack for the matching `popd`. `cd` with no
  // operand and `cd -` name no folder this reader can know.
  const expandPwd = (word: string, dir: string | null): string => word.replace(/\$\{PWD\}|\$PWD(?![\w])/g, dir ?? "$PWD");
  const scopeParent = new Map<number, number>();
  for (const { segment } of parsed) scopeParent.set(segment.scope, segment.parentScope);
  type DirWorld = { dir: string | null; stack: Array<string | null> };
  const dirByScope = new Map<number, DirWorld[]>([[0, [{ dir: context.cwd, stack: [] }]]]);
  const worldsOfScope = (scopeId: number): DirWorld[] => {
    const seen = new Set<number>();
    let current = scopeId;
    for (;;) {
      const worlds = dirByScope.get(current);
      if (worlds !== undefined) return worlds.map((world) => ({ dir: world.dir, stack: [...world.stack] }));
      if (current === 0) return [{ dir: context.cwd, stack: [] }];
      const parent = scopeParent.get(current);
      current = parent === undefined ? 0 : parent;
      if (seen.has(current)) return [{ dir: context.cwd, stack: [] }];
      seen.add(current);
    }
  };
  const uniqueWorlds = (worlds: DirWorld[]): DirWorld[] => {
    const seen = new Set<string>();
    const out: DirWorld[] = [];
    for (const world of worlds) {
      const key = `${world.dir === null ? "\u0000" : world.dir}\u0001${JSON.stringify(world.stack)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(world);
    }
    return out;
  };
  const runDirs = parsed.map(({ segment, name, args }) => {
    const scope = segment.scope;
    const worlds = uniqueWorlds(worldsOfScope(scope));
    dirByScope.set(scope, worlds);
    const dirs = [...new Set(worlds.map((world) => world.dir))];
    if (name === "cd" || name === "pushd" || name === "popd") {
      const target = cdTarget(args);
      const moved = worlds.map((world) => {
        if (name === "popd") {
          const stack = [...world.stack];
          const popped = stack.length > 0 ? stack.pop() ?? null : world.dir;
          return { dir: popped, stack };
        }
        const cdWord = target === undefined || target === "-" || /^[+-]/.test(target) ? null : expandPwd(expandTilde(target), world.dir);
        const movedTo = cdWord === null || /[$`]/.test(cdWord) ? null : isAbsolute(cdWord) ? resolve(cdWord) : world.dir === null ? null : resolve(world.dir, cdWord);
        return name === "pushd" ? { dir: movedTo, stack: [...world.stack, world.dir] } : { dir: movedTo, stack: world.stack };
      });
      dirByScope.set(scope, uniqueWorlds(segment.isConditional ? [...worlds, ...moved] : moved));
    }
    return dirs;
  });
  const nestedRepositoryDenial = (word: string, runDir: string | null, pwdDir: string | null = runDir): string | null => {
    if (context.root === null) return null;
    for (const form of expandBraces(expandTilde(word))) {
      const withPwd = expandPwd(form, pwdDir);
      if (/[$`]/.test(withPwd) || GLOB_CHARS.test(withPwd)) continue;
      const target = isAbsolute(withPwd) ? resolve(withPwd) : runDir === null ? null : resolve(runDir, withPwd);
      if (target === null) continue;
      const created = createdNestedRepository(context.root, target);
      if (created !== null) return `it ${nestedRepositoryReason(created)}`;
    }
    return null;
  };
  const names = (word: string, includesCheckpoints = true, isLiteral = false): string | null => {
    const candidates = pathCandidates(word, bases, isLiteral);
    if (candidates === null) return word;
    const hit = candidates.find((candidate) => offendingTarget(context.paths, candidate, bases) !== null || (includesCheckpoints && CHECKPOINT_FILE.test(slashed(candidate))));
    return hit ?? (isLiteral ? null : globNamesProtected(word, bases, context.paths));
  };
  const isRelative = (word: string): boolean => !isAbsolute(expandTilde(word)) && !word.startsWith("-");
  for (const [segmentIndex, { segment, plain, verbWord, writeTargets, inputs, verb, name, args, argIsExpanded, gitDir }] of parsed.entries()) {
    // Judged as written, before substitution: `IFS=,; c=rm,x; $c` is still a computed verb.
    const rawVerb = verbWord?.original ?? "";
    if (segment.isProcessSubstitution) return "process substitution runs a command whose text is not on the line";
    // In PowerShell a leading `$x` is an expression, not a call; `& $x` is caught above.
    if (!context.isPowerShell && (rawVerb.startsWith("$") || rawVerb.startsWith("`"))) return "the command name is computed at run time";
    const isTestBracket = rawVerb === "[" || rawVerb === "[[";
    if (verbWord !== undefined && !verbWord.isQuoted && !isTestBracket && (GLOB_CHARS.test(rawVerb) || /\{[^}]*,/.test(rawVerb))) return "the command name is a pattern the shell expands";
    if (name === "eval" || name === "iex" || name === "invoke-expression") return `${name} runs text the guards cannot read`;
    if (name === "alias" && args.some((arg) => arg.includes("="))) return "an alias renames commands the guards judge by name";
    if (name === "hash" && args.includes("-p")) return "hash -p renames a command the guards judge by name";
    if ((name === "source" || name === ".") && STDIN_FILES.has(args[0] ?? "")) return "sourcing stdin runs text the guards cannot read";
    if (segment.isAfterPipe && SHELLS.has(name)) return "piping text into a shell runs code the guards cannot read";
    if (INTERPRETERS.has(name) && segment.heredocs.length === 0 && inputs.length === 0 && readsProgramFromStdin(name, args)) {
      return "an interpreter reading its program from stdin runs code the guards cannot read";
    }
    const inline = inlineCodeFlag(name);
    const inlineIndex = args.findIndex((arg) => inline.test(arg));
    const inlineArg = inlineIndex >= 0 ? args[inlineIndex]! : undefined;
    const program = inlineArg === undefined ? undefined : inlineArg.includes("=") ? inlineArg.slice(inlineArg.indexOf("=") + 1) : args[inlineIndex + 1];
    if (INTERPRETERS.has(name) && ((program !== undefined && /[$`]/.test(program)) || inputs.some((input) => /[$`]/.test(input)))) {
      return "an interpreter fed generated text runs code the guards cannot read";
    }
    const isPowerShellHost = name === "pwsh" || name === "powershell";
    if (isPowerShellHost && args.some((arg) => isOptionPrefix(arg, "-encodedcommand") || arg.toLowerCase() === "-ec")) {
      return "an encoded PowerShell command hides what it runs";
    }
    if (plain.slice(0, verb.index).some((word) => /^(?:BASH_ENV|ENV)=/.test(word))) return "BASH_ENV sources a file the guards cannot read";
    if (name === "base64" && args.some((arg) => /^(?:-d|-D|--decode)$/.test(arg))) {
      // Decoding to stdout (or into read-only display filters like head/jq/grep) is inspection,
      // not execution. Piping into a shell/writer, writing to a file, or decoding inside
      // command substitution stays denied.
      const hasOutputOption = args.some((arg) => OUTPUT_OPTION.test(arg) || ATTACHED_OUTPUT.test(arg));
      let downstreamIsReadOnly = true;
      for (let next = segmentIndex + 1; next < parsed.length && parsed[next]!.segment.isAfterPipe; next++) {
        const stage = parsed[next]!;
        if (!isReader(stage.name, stage.args) || hasRealWriteTarget(stage.writeTargets)) {
          downstreamIsReadOnly = false;
          break;
        }
      }
      const isDisplayOnly = !segment.isInSubstitution && !hasRealWriteTarget(writeTargets) && !hasOutputOption && downstreamIsReadOnly;
      if (!isDisplayOnly) return "decoding base64 hides the command it carries";
    }
    if (name === "apply_patch") {
      const isReadable = segment.heredocs.length > 0 && segment.heredocs.every(({ body, isLiteral }) => {
        try {
          return isLiteral && embeddedPatchPaths(body).length > 0;
        } catch {
          return false;
        }
      });
      if (!isReadable) return "apply_patch reads a patch the guards cannot see; pass it as one quoted heredoc";
    }

    for (const target of writeTargets) {
      if (target.includes("$") || target.includes("`")) return "it writes to a path computed at run time";
      if (hasUnknownBase && isRelative(target)) return "it writes to a relative path after a cd to a directory computed at run time";
      const hit = names(target);
      if (hit !== null) return `it writes to ${hit}, which governs this session`;
    }
    const isWriter = isTreeWriter(name, args);
    if (plain.slice(0, verb.index).some((before) => commandName(before) === "xargs")) {
      const prefixes = plain.slice(0, verb.index).map(commandName);
      const lastPrefix = prefixes.filter((word) => word === "xargs" || COMMAND_PREFIXES.has(word)).at(-1);
      // Bare xargs is echo. A prefix after xargs leaves the real program on stdin.
      if (name.length === 0 && lastPrefix !== undefined && lastPrefix !== "xargs") return "xargs feeds a command the guards cannot read";
      if (isWriter || COMMAND_PREFIXES.has(name)) return `${name || "xargs"} acts on paths read from stdin`;
      if (name === "sed") {
        const hasScript = args.some((arg) => !arg.startsWith("-"));
        const inplace = args.some((arg) => /^-[A-Za-z]*i/.test(arg));
        const flagScript = args.some((arg) => arg === "-e" || arg === "-f" || /^-[A-Za-z]*[ef]/.test(arg));
        if (inplace || !hasScript || flagScript) return "xargs sed takes its script and -i from stdin";
      }
      const producer = segment.isAfterPipe ? parsed[segmentIndex - 1] : undefined;
      const producerTexts = producer === undefined ? [] : [...producer.plain, ...producer.inputs, ...producer.segment.heredocs.map(({ body }) => body)];
      const feedsGoverned = producerTexts.map(collapseStringConcat).some((text) => [text, ...(pathScanText(text).match(EMBEDDED_PATH) ?? [])].some((path) => names(path) !== null));
      if (INTERPRETERS.has(name) && (args.some((arg) => inline.test(arg)) || feedsGoverned)) return "xargs feeds paths or code to an interpreter the guards cannot see";
    }
    if (DIFF_APPLIERS.has(name) || (name === "git" && ["apply", "am"].includes(gitSubcommand(args).name))) {
      return `${name} applies edits whose target files are not on the command line; use the edit tool`;
    }
    // Real file redirections (excluding /dev/null and descriptor copies), downstream pipe
    // writers (`cat ai-eng | tee z`), or an enclosing `{ ...; } > z` redirect count as
    // writing the binary bytes out. Search tools (`grep -l ai-eng ... 2>/dev/null`) never do.
    let hasDownstreamWriter = false;
    for (let next = segmentIndex + 1; next < parsed.length && parsed[next]!.segment.isAfterPipe; next++) {
      const stage = parsed[next]!;
      if (!isReader(stage.name, stage.args) || hasRealWriteTarget(stage.writeTargets)) {
        hasDownstreamWriter = true;
        break;
      }
    }
    const hasEnclosingWrite = parsed.slice(segmentIndex + 1).some((later) =>
      later.plain.length <= 1 && (later.plain[0] === "}" || later.plain[0] === undefined) && hasRealWriteTarget(later.writeTargets),
    );
    const copiesBytesToFile = BINARY_BYTE_READERS.has(name) && (hasRealWriteTarget(writeTargets) || hasDownstreamWriter || hasEnclosingWrite);
    // `find … -exec cp {} …` copies whatever find matched, so the package name counts there too.
    // The program -exec runs, past a wrapper such as `sudo` or `env`.
    const execProgram = (index: number): string => commandName(args.slice(index + 1).find((word) => !COMMAND_PREFIXES.has(commandName(word)) && !word.startsWith("-")) ?? "");
    const execCopies = name === "find" && args.some((arg, index) => /^-(?:exec|execdir|ok|okdir)$/.test(arg) && COPIERS.has(execProgram(index)));
    const copiesPackage = (COPIERS.has(name) || execCopies) && args.some((arg) => AI_ENG_PACKAGE.test(commandName(arg)));
    const copiesBinary = args.some((arg) => AI_ENG_COMMANDS.has(commandName(arg))) || copiesPackage;
    if ((COPIERS.has(name) || isWriter || copiesBytesToFile || execCopies) && copiesBinary) {
      return "it copies or links the ai-eng binary, which would let its verbs run under another name";
    }
    const extractTo = extractionTarget(name, args);
    if (extractTo !== null && (names(extractTo) !== null || (pathCandidates(extractTo, bases) ?? []).some((dir) => isAncestorOfProtected(context.paths, dir)))) {
      return `${name} extracts files into ${extractTo}, which holds what governs this session; extract somewhere else`;
    }
    const candidateDirs = runDirs[segmentIndex] ?? [null];
    for (const target of writeTargets) {
      for (const runDir of candidateDirs) {
        const created = nestedRepositoryDenial(target, runDir);
        if (created !== null) return created;
      }
    }
    if (name === "git") {
      const gitBases = candidateDirs.map((runDir) => {
        const gitRunDir = gitWorkingDirIndexes(args).reduce<string | null>((dir, index) => {
          const value = expandPwd(expandTilde(args[index]!), runDir);
          if (/[$`]/.test(value)) return null;
          if (isAbsolute(value)) return resolve(value);
          return dir === null ? null : resolve(dir, value);
        }, runDir);
        return { gitRunDir, pwdDir: runDir };
      });
      const writesBareRepository = args.includes("--bare") || args.includes("--mirror");
      const repositories = createdRepositories(args);
      for (const directory of repositories) {
        for (const { gitRunDir, pwdDir } of gitBases) {
          const created = nestedRepositoryDenial(writesBareRepository ? directory : join(directory, ".git"), gitRunDir, pwdDir);
          if (created !== null) return created;
        }
      }
      if (repositories.length > 0) {
        const prefixGitDirs = plain.slice(0, verb.index).filter((word) => word.startsWith("GIT_DIR=")).map((word) => word.slice("GIT_DIR=".length));
        for (const gitDirWord of [...prefixGitDirs, ...(gitDir === null ? [] : [gitDir])]) {
          for (const { gitRunDir, pwdDir } of gitBases) {
            const created = nestedRepositoryDenial(gitDirWord, gitRunDir, pwdDir);
            if (created !== null) return created;
          }
        }
      }
    }
    for (const runDir of candidateDirs) {
      for (const path of createdPaths(name, args, runDir)) {
        const created = nestedRepositoryDenial(path, runDir);
        if (created !== null) return created;
      }
    }
    const isForHeader = name === "for" && args.length >= 2 && /^[A-Za-z_]\w*$/.test(args[0]!) && args[1] === "in";
    if (!isReader(name, args) && !isForHeader) {
      const computedOutput = args.findIndex((arg, index) => (OUTPUT_OPTION.test(arg) && /[$`]/.test(args[index + 1] ?? "")) || (ATTACHED_OUTPUT.test(arg) && /[$`]/.test(arg)));
      if (computedOutput >= 0) return `${name} writes to an output path computed at run time`;
      // `git clean` empties its working directory itself: there `-C dir` is the target.
      const workingDirs = name === "git" && gitSubcommand(args).name !== "clean" ? gitWorkingDirIndexes(args) : [];
      // A commit message or a PR body is prose: only git's and gh's whole arguments are
      // paths, and their heredocs are messages. gh is trusted by allowlist: an alias the
      // agent defines, `gh ext`, `gh config` and `gh repo clone -- -c …` can all run code.
      const isProse = name === "git" || (name === "gh" && GH_PROSE_SUBCOMMANDS.has(args[0] ?? ""));
      const reads = readOperands(name, args);
      for (const [index, arg] of args.entries()) {
        // A URL handed to a program that writes no tree is fetched, not opened. Read as a
        // local path it lands under `./http:/`, unless `..` climbs out of it.
        const isUrl = !isWriter && NETWORK_URL.test(arg) && !/(?:^|\/)\.\.(?:\/|$)/.test(arg);
        if (reads.includes(index) || isUrl) continue;
        if (isWriter && (arg.includes("$") || arg.includes("`"))) return `${name} acts on a path computed at run time`;
        if (isWriter && hasUnknownBase && isRelative(arg)) return `${name} acts on a relative path after a cd to a directory computed at run time`;
        // Git records checkpoint files; it is the edit tools that must write them.
        // A quoted glob reaches the program as text: only a tree writer (git rm, find) may
        // expand it itself. Its `.ai-engineering/` before a `*` is a prefix, not a path.
        const isLiteral = !isWriter && argIsExpanded[index] === false;
        const joinsStrings = INTERPRETERS.has(name) || name === "awk";
        const scanned = joinsStrings ? collapseStringConcat(arg) : arg;
        const scannedAsPath = pathScanText(scanned);
        const embedded = isProse ? [] : [...scannedAsPath.matchAll(EMBEDDED_PATH)]
          .filter((match) => match[0] !== scannedAsPath && !(isLiteral && GLOB_CHARS.test(scannedAsPath[(match.index ?? 0) + match[0].length] ?? "")))
          .map((match) => match[0]);
        const fromLoop = loopVariableValues(scanned, loopVariables);
        for (const path of [scanned, ...embedded, ...fromLoop]) {
          const hit = names(path, name !== "git", isLiteral && !fromLoop.includes(path));
          if (hit !== null) return `${name} names ${hit}, which governs this session, and ${name} is not a read-only command`;
        }
        if (isWriter && !workingDirs.includes(index) && (pathCandidates(arg, bases) ?? []).some((candidate) => isAncestorOfProtected(context.paths, candidate))) {
          return `${name} acts on ${arg}, which contains what governs this session; name the files you mean`;
        }
      }
      // A heredoc or here-string is the program's input: `vim -es`, `sqlite3 .output`,
      // `python3`, `at` and `crontab` act on whatever it says.
      if (!SHELLS.has(name) && !isProse) {
        for (const text of [...segment.heredocs.map(({ body }) => body), ...inputs]) {
          if (RESTRICTED_TEXT.test(text)) return `${name} reads input that invokes a governance-changing ai-eng verb`;
          const hit = (pathScanText(text).match(EMBEDDED_PATH) ?? []).map((path) => names(path)).find((found) => found !== null);
          if (hit) return `${name} reads input that names ${hit}, which governs this session`;
        }
        // Programs that take code as an argument (osascript -e, expect -c, tmux, xonsh -c).
        if (name !== "echo" && args.some((arg) => RESTRICTED_TEXT.test(arg))) return `${name} is handed code that invokes a governance-changing ai-eng verb`;
      }
    }

    // `… | xargs npx` takes the program from stdin: a runner after xargs with no program
    // named after it may start ai-eng's package, so it is judged as starting ai-eng.
    const xargsAt = plain.findIndex((word) => commandName(word) === "xargs");
    if (xargsAt >= 0) {
      const xargsArgs = plain.slice(xargsAt + 1);
      // `-I {}` (or `-I{}`, `--replace=x`) names a placeholder stdin fills in.
      // GNU `-i` and a bare `--replace` take no word: their placeholder is `{}`.
      const replaceFlag = xargsArgs.findIndex((word) => ["-I", "-J"].includes(word));
      const attached = xargsArgs.map((word) => /^(?:-I|-J|-i|--replace=)(.+)$/.exec(word)?.[1]).find((value) => value !== undefined);
      const impliesBraces = xargsArgs.some((word) => word === "-i" || word === "--replace");
      const placeholder = replaceFlag >= 0 ? xargsArgs[replaceFlag + 1] : attached ?? (impliesBraces ? "{}" : undefined);
      const words = xargsArgs.filter((word, index) => !word.startsWith("-") && (replaceFlag < 0 || index !== replaceFlag + 1));
      const runnerAt = words.findIndex((word) => RUNTIMES.has(commandName(word)) || PACKAGE_MANAGERS.has(commandName(word)));
      // A package manager names its runner subcommand first (`npm exec`, `pnpm dlx`).
      const isManager = runnerAt >= 0 && PACKAGE_MANAGERS.has(commandName(words[runnerAt]!));
      const program = runnerAt < 0 ? undefined : words.slice(runnerAt + 1).find((word) => !(isManager && ["exec", "x", "dlx"].includes(word)));
      if (runnerAt >= 0 && (program === undefined || program === placeholder)) {
        return "it runs a program named on stdin through a package runner, which may be ai-eng";
      }
    }

    // ai-eng anywhere in the segment: behind nice/watch/find -exec, or fed by xargs. The
    // package name counts as the binary where it is the command (an older bin was named so).
    // A known reader (`grep -l ai-eng /hooks/*`) only searches or prints text — it never
    // executes a word that appears in its arguments.
    const segmentIsReader = isReader(name, args);
    for (let index = 0; index < plain.length; index++) {
      if (index !== verb.index && segmentIsReader) continue;
      const word = plain[index]!;
      const viaRuntime = index > 0 && isCliEntrypoint(word) && startsEntrypoint(plain.slice(0, index));
      const rest = plain.slice(index + 1).flatMap((arg) => expandBraces(arg));
      // Behind a launcher the guards do not model (watch, flock, uv run…), the package
      // name followed by a governance verb is still that bin: a stale global install of an
      // older release put a command named `ai-engineering` on PATH.
      // A verb computed at run time, or a glob that could spell one, counts too — except
      // where the command only names the package (`npm view ai-engineering $FIELD`).
      const isUnknownVerb = !NAMES_THE_PACKAGE.has(name) && rest.some((arg) => /[$`]/.test(arg) || couldSpellGovernanceVerb(arg));
      const asBin = AI_ENG_PACKAGE.test(commandName(word)) && (index === verb.index || restrictedAiEngArgs(rest) || isUnknownVerb);
      if (!AI_ENG_COMMANDS.has(commandName(word)) && !viaRuntime && !asBin) continue;
      if (rest.some((arg) => /[$`]/.test(arg) || GLOB_CHARS.test(arg)) || plain.slice(0, index).some((before) => commandName(before) === "xargs")) {
        return "it runs ai-eng with arguments computed at run time";
      }
      if (restrictedAiEngArgs(rest)) return "it invokes a governance-changing or internal ai-eng verb";
    }

    // Code inside the words: `sh -c '…'`, a heredoc fed to a shell, `trap '…'`,
    // `find -exec`, a git config value git runs, `GIT_EDITOR=…`.
    const nested: string[] = [];
    if (SHELLS.has(name)) {
      const flag = args.findIndex((arg) => (isPowerShellHost ? isOptionPrefix(arg, "-command") : /^-[A-Za-z]*c[A-Za-z]*$/.test(arg)) || /^\/[ck]$/i.test(arg));
      if (flag >= 0 && args[flag + 1] !== undefined) nested.push(args.slice(flag + 1).join(" "));
      if (isPowerShellHost) nested.push(args.filter((arg) => !arg.startsWith("-")).join(" "));
      nested.push(...segment.heredocs.map(({ body }) => body), ...inputs);
    }
    // env -S hides the command in an option value commandIndex skips, so the
    // prefix is gone by the time `name` is known. Read it off the prefix words only.
    const envAt = plain.slice(0, verb.index + 1).findIndex((word) => commandName(word) === "env");
    if (envAt >= 0) {
      const envArgs = plain.slice(envAt + 1, verb.index);
      envArgs.forEach((arg, index) => {
        if ((/^-[A-Za-z]*S$/.test(arg) || arg === "--split-string") && envArgs[index + 1] !== undefined) nested.push(envArgs[index + 1]!);
        else if (arg.startsWith("--split-string=")) nested.push(arg.slice("--split-string=".length));
        else if (/^-[A-Za-z]*S.+/.test(arg)) nested.push(arg.replace(/^-[A-Za-z]*S/, ""));
      });
    }
    if (COMMAND_RUNNERS.has(name)) nested.push(...args.filter((arg) => !arg.startsWith("-")));
    if (name === "find") {
      args.forEach((arg, index) => {
        if (!/^-(?:exec|execdir|ok|okdir)$/.test(arg)) return;
        const end = args.findIndex((word, position) => position > index && (word === ";" || word === "+"));
        nested.push(args.slice(index + 1, end < 0 ? undefined : end).join(" "));
      });
    }
    if (name === "git") nested.push(...gitCodeValues(args));
    // `gh config set editor|pager|browser <cmd>` stores a command gh runs later.
    if (name === "gh" && args[0] === "config" && args[1] === "set" && GH_CODE_KEYS.has(args[2] ?? "") && args[3] !== undefined) nested.push(args[3]);
    for (const word of plain.slice(0, verb.index).concat(name === "export" || name === "declare" ? args : [])) {
      const assignment = /^([A-Za-z_]\w*)=(.*)$/s.exec(word);
      if (assignment && CODE_VARIABLES.has(assignment[1]!)) nested.push(assignment[2]!);
    }
    for (const body of nested) {
      for (const dir of candidateDirs) {
        const inner = judgeShell(body, { ...context, bases, cwd: dir, isPowerShell: context.isPowerShell || isPowerShellHost }, depth + 1);
        if (inner !== null) return inner;
      }
    }
  }
  return null;
}

const RESTRICTED_TEXT = /\bai-eng(?:ineering)?\b[^\n|;&]*?\b(?:uninstall|wrap)\b|\bai-eng(?:ineering)?\b[^\n|;&]*\bconfig\b[^\n|;&]*--remove\b/;
const CHECKPOINT_FILE = /(?:^|\/)\.ai-engineering\/workflow\/checkpoints\//i;
const POWERSHELL_ENCODED = /(?:^|[\s,'"(])(?:-{1,2}|\/)e(?:c|n|nc|nco|ncod|ncode|ncoded|ncodedc|ncodedco|ncodedcom|ncodedcomm|ncodedcomma|ncodedcomman|ncodedcommand)?(?=$|[\s,'")])/i;

/** Where an archive tool writes, or null when the call does not extract. Without -C/-d an
 *  extraction lands in the cwd: the repo root, which holds the governance files. */
function extractionTarget(name: string, args: string[]): string | null {
  const after = (flags: string[]): string | undefined => {
    const index = args.findIndex((arg) => flags.includes(arg));
    if (index >= 0) return args[index + 1];
    const attached = args.find((arg) => flags.some((flag) => flag.startsWith("--") && arg.startsWith(`${flag}=`)));
    return attached?.slice(attached.indexOf("=") + 1);
  };
  if (["tar", "bsdtar", "gtar"].includes(name)) {
    const isExtract = args.includes("--extract") || args.includes("--get") || args.some((arg) => /^-[A-Za-z]*x[A-Za-z]*$/.test(arg)) || /^[A-Za-z]*x[A-Za-z]*$/.test(args[0] ?? "");
    return isExtract ? after(["-C", "--directory"]) ?? "." : null;
  }
  if (name === "unzip") return args.some((arg) => /^-[A-Za-z]*[lvtZ]/.test(arg)) ? null : after(["-d"]) ?? ".";
  if (name === "cpio") return args.some((arg) => /^-[A-Za-z]*i/.test(arg) || arg === "--extract") ? "." : null;
  if (["7z", "7za", "7zz"].includes(name) && ["x", "e"].includes(args[0] ?? "")) {
    return args.find((arg) => arg.startsWith("-o"))?.slice(2) || ".";
  }
  return null;
}

/** A glob or brace word that would expand onto a governed path (or into one), even when the
 *  file is not there yet to be found by a scan: `.git/hoo?s/pre-commit`. Terminal roots
 *  (`.ai-engineering`) only match at exact depth — a child glob like
 *  `.ai-engineering/receipts/*.json` is session data, never the directory itself. */
function globNamesProtected(word: string, bases: string[], paths: ProtectedPaths): string | null {
  if (!GLOB_CHARS.test(word) && !/\{[^}]*,/.test(word)) return null;
  const terminalRoots = paths.terminal.filter((path) => isAbsolute(path));
  for (const pattern of expandBraces(expandTilde(word))) {
    for (const base of bases) {
      const segments = slashed(resolve(base, pattern)).toLowerCase().split("/");
      for (const root of paths.literals) {
        const rootForm = slashed(root).toLowerCase();
        const depth = rootForm.split("/").length;
        const prefix = segments.slice(0, depth).join("/");
        try {
          if (new Bun.Glob(prefix).match(rootForm)) return root;
        } catch {
          return word;
        }
      }
      for (const root of terminalRoots) {
        const rootForm = slashed(root).toLowerCase();
        const depth = rootForm.split("/").length;
        if (segments.length !== depth) continue;
        try {
          if (new Bun.Glob(segments.join("/")).match(rootForm)) return root;
        } catch {
          return word;
        }
      }
    }
  }
  return null;
}

/** git config keys whose values git runs as programs. */
const GIT_CODE_KEYS = /^(?:core\.(?:fsmonitor|editor|pager|sshcommand)|diff\.external|sequence\.editor|credential\.helper|gpg\.program|alias\..*|filter\..*|.*\.(?:askpass|textconv|command|cmd|driver|tool))$/i;
/** Environment variables a tool runs as a command. */
const CODE_VARIABLES = new Set(["GIT_EDITOR", "GIT_PAGER", "GIT_SSH_COMMAND", "GIT_SSH", "GIT_EXTERNAL_DIFF", "GIT_ASKPASS", "GIT_SEQUENCE_EDITOR", "EDITOR", "VISUAL", "PAGER", "SSH_ASKPASS", "PROMPT_COMMAND", "BASH_ENV", "ENV", "GH_BROWSER", "BROWSER", "GH_EDITOR", "GH_PAGER"]);

/** gh subcommands whose arguments are titles, bodies and comments: prose, never code. */
const GH_PROSE_SUBCOMMANDS = new Set(["pr", "issue", "release", "run", "workflow", "label", "search"]);
/** `gh config set` keys whose value is a command gh runs. */
const GH_CODE_KEYS = new Set(["editor", "pager", "browser"]);
/** Verbs that hand one of their arguments to a shell. */
const COMMAND_RUNNERS = new Set(["watch", "su", "runuser", "flock", "script", "trap"]);

/** The command strings a git invocation would run: `-c key=value` and `git config key value`
 *  for a key git executes, and `!` aliases. */
function gitCodeValues(args: string[]): string[] {
  const values: string[] = [];
  const consider = (key: string, value: string): void => {
    if (GIT_CODE_KEYS.test(key)) values.push(value.replace(/^!/, ""));
  };
  args.forEach((arg, index) => {
    if (args[index - 1] === "-c" || /^[\w.-]+\.[\w.-]+=/.test(arg)) {
      const equals = arg.indexOf("=");
      if (equals > 0) consider(arg.slice(0, equals), arg.slice(equals + 1));
    }
  });
  const sub = gitSubcommand(args);
  if (sub.name === "config") {
    const rest = args.slice(sub.index + 1).filter((arg) => !arg.startsWith("-"));
    if (rest[0] !== undefined && rest[1] !== undefined) consider(rest[0], rest[1]);
  }
  return values;
}

function isOptionPrefix(arg: string, option: string): boolean {
  const lower = arg.toLowerCase();
  return lower.length >= 2 && lower.startsWith("-") && option.startsWith(lower);
}

/** PowerShell reaches code and files without a command word: .NET calls, the call operator
 *  on a computed name, and names built by concatenation. */
function powerShellUnreadable(command: string): string | null {
  for (const call of command.matchAll(/\[([\w.]+)\]\s*::/g)) {
    if (/(?:^|\.)(?:file|directory|path|scriptblock|process|convert|activator|assembly|environment|appdomain|marshal|webclient|registry|runspace|powershell)$|^(?:system\.)?(?:io|reflection|management|diagnostics|runtime|net)\b|^microsoft\.win32\b/i.test(call[1]!)) {
      return `[${call[1]}]:: reaches files or code without a command the guards can read`;
    }
  }
  if (/(?:^|[\s;|{(])[&.]\s*[($]/.test(command)) return "the call operator runs a command name computed at run time";
  if (/\(\s*(['"])[^'"]*\1\s*\+/.test(command)) return "it builds a name or path by concatenation at run time";
  return null;
}

/** Whether one parsed command starts ai-eng with a governance-changing verb, directly or
 *  through a wrapper, a runtime, a package runner or a shell's `-c` program. */
function restrictedCommand(command: ShellCommand, depth: number): boolean {
  if (depth > 4) return false;
  const executable = commandName(command.plain[command.verbIndex]?.original ?? "");
  const args = command.args.map((word) => word.value);
  if (AI_ENG_COMMANDS.has(executable) || AI_ENG_PACKAGE.test(executable)) return restrictedAiEngArgs(args);
  if (executable === "bun" || executable === "node") {
    const entrypoint = args.findIndex((word) => isCliEntrypoint(word));
    if (entrypoint >= 0) return restrictedAiEngArgs(args.slice(entrypoint + 1));
  }
  if (["sh", "bash", "zsh", "pwsh", "powershell", "cmd"].includes(executable)) {
    const flag = args.findIndex((word) => ["-c", "-lc", "-Command", "/c", "/k"].includes(word));
    if (flag >= 0) return isRestrictedCliCommand(args.slice(flag + 1).join(" "), depth + 1);
  }
  if (CLI_WRAPPERS.has(executable)) {
    const invocation = args.findIndex((word) => AI_ENG_COMMANDS.has(commandName(word)));
    if (invocation >= 0) return restrictedAiEngArgs(args.slice(invocation + 1));
    const entrypoint = args.findIndex((word) => isCliEntrypoint(word));
    if (entrypoint >= 0) return restrictedAiEngArgs(args.slice(entrypoint + 1));
  }
  return false;
}

// ponytail: this catches direct CLI calls and common wrappers; arbitrary shell code needs an OS sandbox, not more denylist shapes.
function isRestrictedCliCommand(command: string, depth = 0): boolean {
  const expanded = command.replace(/\$\(\s*(?:which|command\s+-v)\s+([^)\s]+)\s*\)/g, "$1");
  return (readCommands(expanded) ?? []).some((parsed) => restrictedCommand(parsed, depth));
}

/** The carriers the registry declares for one scope, from the one table that knows where
 *  each host reads them: a host added there is protected here, with no second list to fall
 *  behind. Read as data so the guard never pulls the templates in. */
function registryCarriers(scope: "repo" | "machine"): { path: string; chain?: string }[] {
  const registry = surfacesJson as {
    surfaces: { carriers: { scope: string; path: string; chain?: string }[] }[];
  };
  return registry.surfaces.flatMap((surface) => surface.carriers.filter((carrier) => carrier.scope === scope));
}

const REPO_CARRIER_PATHS: readonly string[] = registryCarriers("repo").map((carrier) => carrier.path);

/** The machine carriers, entry and chain bundle alike: the bundle beside an in-process entry
 *  is what the host loads, so a write to it ungoverns the session just as well. */
const MACHINE_CARRIER_PATHS: readonly string[] = registryCarriers("machine")
  .flatMap((carrier) => [carrier.path, ...(carrier.chain === undefined ? [] : [carrier.chain])]);

/** The folders a host scans for its plugins: a file of ours (`ai-eng*`) sits inside one, and
 *  the host loads every file there, so a stray file in it disables the host and the whole
 *  folder is machinery — not just our entry. A host that files its hooks by event
 *  (`hooks/pre`, `hooks/post`) scans the folder holding those events, so the event segment
 *  comes off. A host's own settings file names itself and gets no folder rule. */
const HOOK_EVENT_FOLDER = new Set(["pre", "post"]);

const MACHINE_SCAN_DIRS: readonly string[] = MACHINE_CARRIER_PATHS
  .filter((path) => basename(path).startsWith("ai-eng"))
  .map((path) => dirname(path))
  .map((folder) => (HOOK_EVENT_FOLDER.has(basename(folder)) ? dirname(folder) : folder));

/** The settings files this install wires, per surface (derived from what install
 *  wrote; the on-disk check keeps an uninstall from leaving ghosts). */
function surfacesSettings(repoRoot: string): string[] {
  const out: string[] = [];
  const candidates = [
    join(repoRoot, ".claude", "settings.json"),
    join(repoRoot, ".opencode", "plugins", "ai-eng.ts"),
    join(repoRoot, ".agents", "hooks", "ai-eng.ts"),
    ...REPO_CARRIER_PATHS.map((path) => join(repoRoot, path)),
  ];
  // The file only: the ancestor rule already denies deleting or renaming the folder that
  // holds it, while a literal for that folder would deny the project's own files beside it
  // (`.cursor/rules/x.mdc`, `.claude/agents/x.md`) that are not machinery at all.
  for (const path of candidates) if (existsSync(path)) out.push(path);
  return out;
}

/** Every path this session may not write to. Derived, never copied: a list that can
 *  fall behind the wiring lets one edit to the IOC catalogue disarm the injection guard. */

/** The lease file, including a worktree whose git metadata is a pointer. */
function leaseFile(repoRoot: string): string {
  const dotGit = join(repoRoot, ".git");
  try {
    if (!statSync(dotGit).isDirectory()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim();
      if (pointer) return join(resolve(repoRoot, pointer), "ai-eng", "lease.json");
    }
  } catch {
    /* the conventional path still applies */
  }
  return join(dotGit, "ai-eng", "lease.json");
}

/** Whether this governed folder's lock pins an approved contract in `.ai-engineering/spec.html`. */
function isSpecPinned(aiEng: string): boolean {
  try {
    const lock = Bun.TOML.parse(readFileSync(join(aiEng, "ai-eng.lock"), "utf8")) as Record<string, unknown>;
    const pinned = lock["spec_sha256"];
    return typeof pinned === "string" && pinned.length >= 64;
  } catch {
    return false;
  }
}

/** Adjacent quoted pieces joined by + or . or whitespace become one string, so a split path is still a path. */
function collapseStringConcat(text: string): string {
  // Normalize Perl q(...) / qq(...) / q{...} / q[...] literals so `.` joining collapses them too.
  let out = text
    .replace(/\bqq?\(([^()]*)\)/g, "'$1'")
    .replace(/\bqq?\{([^{}]*)\}/g, "'$1'")
    .replace(/\bqq?\[([^[\]]*)\]/g, "'$1'");
  let previous = "";
  while (out !== previous) {
    previous = out;
    out = out.replace(/(['"])\s*(?:\+|\.)\s*(['"])/g, "").replace(/(['"])\s+(['"])/g, "");
  }
  return out;
}

/** `isUnderOverride`: a person wrote a dated `self-protect` exception, so the one file it
 *  names drops out — the layer rules. Everything else stays protected: the files that
 *  decide whether a guard runs at all (config.toml, overrides.toml, the lock and its
 *  pinned spec), the state those guards keep (the stop counter, the one-writer lease, the
 *  receipts), the guard code and its wiring (the hooks, the surface settings, the machine
 *  canon), and the secrets gate's dials, which belong to the floor. */
export function protectedPaths(repoRoot: string | null, isUnderOverride = false): ProtectedPaths {
  const literals: string[] = [];
  // The machine side is protected whether or not this call happens inside a governed
  // repo: the canon and its mirrors govern every session on this machine, and a repo-less
  // call is exactly the one an injected instruction would use to unprotect them (LEARNINGS R4).
  const globalHome = join(home(), "");
  literals.push(join(home(), "skills"));
  literals.push(join(machineBase(), ".claude", "skills"));
  literals.push(join(machineBase(), ".agents", "skills"));
  literals.push(join(machineBase(), ".config", "opencode", "skill"));
  literals.push(join(machineBase(), ".gemini", "config", "skills"));
  literals.push(globalHome);
  for (const carrier of [...MACHINE_CARRIER_PATHS, ...MACHINE_SCAN_DIRS, "machine.json", ".gitconfig", ".config/git/config"]) {
    literals.push(join(machineBase(), carrier));
  }
  const governanceFile = isUnderOverride ? GOVERNANCE_FILE_UNDER_OVERRIDE : GOVERNANCE_FILE;
  if (!repoRoot) return { literals: literals.filter((p) => p.length > 0), specPinned: false, terminal: [], governanceFile };

  // Prose contracts the user owns: editable by the governed agent ("AGENTS.md is not
  // sacred" / "you edit it"), so they are NOT literals.
  // Only the machinery below stays protected.
  //
  // The directory is protected as a TERMINAL match — the last segment, never a prefix: a
  // command that names `.ai-engineering` is deleting everything the chain owns in one
  // word, while a file inside it is the session's own material (the four slots, the
  // research and security artifacts its own nodes write). One substring literal for the
  // directory denied both, which is how a guard ends up stopping the loop it governs. The
  // receipts are inside it and are not the session's material: they are the record a
  // commit trailer is built from, protected below like the guards' other state.
  const aiEng = join(repoRoot, ".ai-engineering");
  const terminal = [".ai-engineering", aiEng];
  // The files the chain itself reads: the ceiling, the guard switches, the pins. The layer
  // rules are the one thing a `self-protect` exception reaches, because rewriting them is
  // the reason a person writes one.
  for (const name of ["config.toml", "overrides.toml", "ai-eng.lock"]) literals.push(join(aiEng, name));
  if (!isUnderOverride) literals.push(join(aiEng, "arch.rules.json"));
  // The git floor itself. The shims live in .git/hooks/ (marker-managed),
  // NOT under .ai-engineering/git/ — protecting a ghost there while the real shims
  // stay writable lets a session overwrite the hook with `exit 0`
  // (Write/Edit/redirect all allowed).
  literals.push(join(repoRoot, ".git", "hooks"));
  // The secrets gate's own dials: whoever can widen .gitleaksrc.toml or append a
  // fingerprint to .gitleaksignore can walk a secret past the floor a commit later.
  literals.push(join(repoRoot, ".gitleaksrc.toml"));
  literals.push(join(repoRoot, ".gitleaksignore"));
  // The stop counter, the one-writer lease and the receipts are repo files a session can
  // otherwise delete to reset a gate or forge to invent a commit trailer. They are state
  // the guards themselves keep, so no exception reaches them.
  literals.push(join(aiEng, "cache", "checkpoint-stop"));
  literals.push(join(aiEng, "receipts"));
  literals.push(leaseFile(repoRoot));
  for (const ancestor of governedAncestors(repoRoot)) {
    const ancestorAiEng = join(ancestor, ".ai-engineering");
    literals.push(join(ancestorAiEng, "cache", "checkpoint-stop"));
    literals.push(join(ancestorAiEng, "receipts"));
    literals.push(leaseFile(ancestor));
    if (isSpecPinned(ancestorAiEng)) literals.push(join(ancestorAiEng, "spec.html"));
    literals.push(...surfacesSettings(ancestor));
  }
  // spec.html is protected ONLY once approved: its sha256 sits in the lock.
  // The fence is that file, not the word. Matching the substring "spec.html" also denied
  // `templates/spec.html.tpl` — the payload `init` generates every project's contract
  // from — and any future `docs/spec.html.md`, while the rule's own criterion is the
  // pinned file. Pushing the path through the literal list keeps the same protection on
  // the same file, through the same matching the other governed paths already use.
  const specPinned = isSpecPinned(aiEng);
  if (specPinned) literals.push(join(aiEng, "spec.html"));
  // Surface wiring we ourselves wrote.
  literals.push(...surfacesSettings(repoRoot));
  // Global canon and machine state: ~/.ai-engineering/** and the home mirrors. Both are
  // protected above, for the repo-less call as well.
  // Drop empties: the test is substring, and "" is a substring of every command.
  return { literals: literals.filter((p) => p.length > 0), specPinned, terminal, governanceFile };
}

/** The path with its longest existing prefix resolved: `/var/…` and `/private/var/…` are
 *  one folder on macOS, and the file a write creates does not exist yet. */
function canonicalPath(path: string): string {
  const missing: string[] = [];
  let existing = resolve(path);
  for (;;) {
    try {
      return join(localRealpath(existing), ...missing);
    } catch {
      const parent = dirname(existing);
      if (parent === existing) return resolve(path);
      missing.unshift(basename(existing));
      existing = parent;
    }
  }
}

/** The `.git` that writing `path` would create below the governed root, or null. A
 *  repository that declares itself is a root of its own (D-019), so a `.git` created in a
 *  folder that already holds `.ai-engineering/config.toml` would move the policy that
 *  governs the session. A `.git` in an undeclared folder moves no root, and neither the
 *  root's own `.git` nor a `.git` that already exists is created: deleting or editing one
 *  moves no root either. */
function createdNestedRepository(root: string | null, path: string): string | null {
  if (root === null) return null;
  const governedRoot = canonicalPath(root);
  const below = relative(governedRoot, canonicalPath(path));
  if (below === "" || below === ".." || below.startsWith(".." + sep)) return null;
  const parts = below.split(sep);
  const gitAt = parts.findIndex((part, index) => index > 0 && part.toLowerCase() === ".git");
  if (gitAt < 0) return null;
  const repository = join(governedRoot, ...parts.slice(0, gitAt + 1));
  if (existsSync(repository)) return null;
  const folder = join(governedRoot, ...parts.slice(0, gitAt));
  return existsSync(join(folder, ".ai-engineering", "config.toml")) ? repository : null;
}

function nestedRepositoryReason(repository: string): string {
  return `creates ${repository}, a repository in a folder that declares itself governed, and a repository that declares itself is a root of its own: it would move the policy that governs this session`;
}


/** The governed path one parsed command writes, or null: a redirect by where it points, a
 *  writer (`tee`, `rm`, a shell handed a script) by the paths it names, a heredoc by what
 *  its body says. */
function writesIn(paths: ProtectedPaths, shellCommand: ShellCommand): string | null {
  const verb = commandName(shellCommand.plain[shellCommand.verbIndex]?.original ?? "");
  const args = shellCommand.args.map((word) => word.value);
  if (WRITERS[verb] === true || (verb === "sed" && args.includes("-i"))) {
    // What the command only reads (the script it runs, the folder it serves) is not
    // written: judge the rest of the command.
    const reads = readOperands(verb, args).map((index) => index + shellCommand.verbIndex + 1);
    const found = offendingPath(paths, shellCommand.plain.filter((_word, index) => !reads.includes(index)).map((word) => word.value).join(" "));
    if (found) return found;
  }
  for (const target of shellCommand.writes) {
    const found = offendingPath(paths, target.value);
    if (found) return found;
  }
  // A heredoc body is data here, not a command: `judgeShell` is what runs a body handed to
  // a shell, and a PR body that names a carrier is prose, not a write.
  return null;
}

/** The protected path this ONE shell command writes to, or null. Every command comes from
 *  the one parse, so a pipeline stage is its own command and needs no second split here. */
export function writesTo(paths: ProtectedPaths, command: string | ShellCommand): string | null {
  const parsed = typeof command === "string" ? readCommands(command) ?? [] : [command];
  for (const shellCommand of parsed) {
    const found = writesIn(paths, shellCommand);
    if (found) return found;
  }
  return null;
}

function expandTilde(path: string): string {
  if (path === "~") return machineBase();
  if (path.startsWith("~/")) return join(machineBase(), path.slice(2));
  return path;
}

/** One carrier path as a whole-segment file pattern: a write that names it — absolute or
 *  relative — is a write to what governs the session, wherever the shell's cwd happens to be. */
function carrierFilePattern(path: string): string {
  return `(?:^|/)${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
}

/** The governed file or path this text offends, or null.
 *
 *  The prose contracts the user owns (AGENTS.md, DECISIONS.md) are
 *  EDITABLE by the governed agent ("AGENTS.md is not sacred"; "you edit it") — they
 *  are instructions, not wiring, and are simply not
 *  in the protected literal list. What must never change from inside a session is
 *  the machinery: the four files the chain reads, surface settings, git hooks, the
 *  global canon, and spec.html once approved. Bare names match as whole path
 *  SEGMENTS (never substrings): "src/AGENTS.md.notes/x.md" is not a contract file.
 *  Absolute literals stay substring. */
/** Governance files by name, wherever they sit. The governed root is the nearest
 *  governed repository, so a config written above an ungoverned repo — or a declaration
 *  slipped into a nested repository, which would then govern itself — would otherwise move
 *  the root out from under the session. The host carriers are here too — every one the
 *  registry declares, from the one table — because a carrier rewritten, or a settings
 *  file with `disableAllHooks`, ungoverns the next session even when this one never wrote
 *  a governed file. */
const governanceFilePattern = (chainFiles: string): RegExp => new RegExp([
  String.raw`(?:^|/)\.ai-engineering/(?:${chainFiles})$`,
  String.raw`(?:^|/)\.gitleaks(?:rc\.toml|ignore)$`,
  String.raw`(?:^|/)\.git/(?:hooks(?:/|$)|config$)`,
  String.raw`(?:^|/)\.github/hooks(?:/|$)`,
  String.raw`(?:^|/)\.github/copilot/settings(?:\.local)?\.json$`,
  String.raw`(?:^|/)\.claude/settings\.local\.json$`,
  String.raw`(?:^|/)\.(?:opencode/plugins|agents/hooks)/ai-eng[^/]*$`,
  ...MACHINE_CARRIER_PATHS.map(carrierFilePattern),
  ...REPO_CARRIER_PATHS.map(carrierFilePattern),
].join("|"), "i");
const GOVERNANCE_FILE = governanceFilePattern(String.raw`config\.toml|overrides\.toml|ai-eng\.lock|arch\.rules\.json`);
const GOVERNANCE_FILE_UNDER_OVERRIDE = governanceFilePattern(String.raw`config\.toml|overrides\.toml|ai-eng\.lock`);

/** Case-folded on purpose: macOS and Windows filesystems ignore case, so
 *  `.Ai-Engineering/CONFIG.TOML` is the governed file there. On Linux the fold over-denies. */
function offendingPath(paths: ProtectedPaths, rawText: string): string | null {
  const text = slashed(rawText).toLowerCase();
  // The directory, as the last segment only. A child of it is the session's material, so
  // this cannot be a substring test: `.ai-engineering/research/x.html` contains the
  // directory and is not it.
  for (const path of paths.terminal) {
    const segment = new RegExp(`(^|/)${slashed(path).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
    if (segment.test(text)) return path;
  }
  for (const path of paths.literals) {
    const bare = path === basename(path);
    if (bare) {
      // Match as a whole path segment: the text ends with the name after / or start.
      const segment = new RegExp(`(^|/)${path.toLowerCase().replace(/\./g, "\\.")}$`);
      if (segment.test(text)) return path;
      continue;
    }
    if (!text.includes(slashed(path).toLowerCase())) continue;
    return path;
  }
  if ((paths.governanceFile ?? GOVERNANCE_FILE).test(text)) return rawText.split(/\s+/).at(-1) ?? rawText;
  return null;
}

/** The protected path a file target lands on, judged from every directory it could be
 *  relative to: the repo root and the shell's own cwd (a session that cd'd into a
 *  subdirectory names `../.ai-engineering/config.toml`). */
function offendingTarget(paths: ProtectedPaths, target: string, bases: string[]): string | null {
  const expanded = expandTilde(target);
  for (const base of bases) {
    const resolved = isAbsolute(expanded) ? resolve(expanded) : resolve(base, expanded);
    // macOS: /var is a symlink of /private/var — canonicalize BEFORE the match, or
    // the tmpdir alias of a governed path evades (same canon the command branch uses).
    let canonical = resolved;
    try {
      canonical = localRealpath(resolved);
    } catch {
      // Not-yet-existing file: canonicalize the longest existing prefix.
      let prefix = parse(resolved).root;
      for (const part of resolved.slice(prefix.length).split(sep)) {
        const next = join(prefix, part);
        try {
          prefix = localRealpath(next);
        } catch {
          prefix = next;
        }
      }
      canonical = prefix;
    }
    const found = [canonical, resolved, expanded, target].map((form) => offendingPath(paths, form)).find((hit) => hit != null);
    if (found) return found;
  }
  return null;
}

function governedFileReason(target: string): string {
  return `${target} is part of what governs this session — it is how the rules reach you and how what happens here is recorded. Changing it from inside the session it governs is not a change a session gets to make. A person edits it, in a diff, in a pull request.`;
}

export function runSelfProtect(payload: Payload, repoRoot: string | null, isUnderOverride = false): GuardResult {
  const paths = protectedPaths(repoRoot, isUnderOverride);
  const args = payload.tool_input;
  const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : null;
  const activeRoot = cwd === null ? null : effectiveRepoRoot(cwd);
  const bases = [...new Set(activeRoot !== null && repoRoot !== null && activeRoot !== repoRoot
    ? [activeRoot, cwd ?? activeRoot]
    : [repoRoot ?? process.cwd(), ...(cwd === null ? [] : [cwd])])];
  const startsIn = cwd ?? repoRoot ?? process.cwd();
  const createdRepository = (target: string): string | null => createdNestedRepository(repoRoot, resolve(startsIn, expandTilde(target)));
  // A patch names many files; every one of them is judged, not just the first.
  const targets = [args["file_path"] ?? args["path"], ...(Array.isArray(args["file_paths"]) ? args["file_paths"] : [])];
  for (const target of targets) {
    if (typeof target !== "string" || target.length === 0) continue;
    if (offendingTarget(paths, target, bases)) return { deny: true, reason: governedFileReason(target) };
    const repository = createdRepository(target);
    if (repository !== null) return { deny: true, reason: `this edit ${nestedRepositoryReason(repository)}.` };
  }
  const rawCommand = args["command"];
  if (typeof rawCommand === "string" && rawCommand.length > 0) {
    // `${IFS}` is a space to the shell; left as text it glues `rm${IFS}path` into one word.
    // PowerShell escapes with a backtick and separates paths with `\`.
    const isPowerShell = payload.tool_name === "PowerShell";
    const spaced = rawCommand.replace(/\$\{IFS\}|\$IFS(?![\w])/g, " ");
    const command = isPowerShell ? spaced.replace(/`(.)/gs, "$1").replace(/\\/g, "/") : spaced;
    // Codex runs apply_patch as a shell heredoc: its headers are the files it writes.
    if (command.includes("*** Begin Patch")) {
      let patched: string[];
      try {
        patched = embeddedPatchPaths(command);
      } catch {
        return { deny: true, reason: "this command carries a patch whose files cannot be read safely. Use well-formed *** Begin Patch / *** End Patch blocks." };
      }
      const governed = patched.find((target) => offendingTarget(paths, target, bases) !== null);
      if (governed !== undefined) return { deny: true, reason: governedFileReason(governed) };
      const repository = patched.map(createdRepository).find((created) => created !== null);
      if (repository != null) return { deny: true, reason: `this patch ${nestedRepositoryReason(repository)}.` };
    }
    if (isRestrictedCliCommand(command)) {
      return {
        deny: true,
        reason: "this command invokes a governance-changing or internal ai-eng verb. Run it from outside the governed agent session.",
      };
    }
    // macOS: /var is a symlink of /private/var — paths must be canonicalized
    // BEFORE the substring test, or the agent evades by writing the tmpdir alias.
    // The command branch shares the canonicalization above.
    const canonPath = (target: string): string => {
      // Canonicalize the longest existing prefix; a not-yet-created file inherits the
      // real prefix of its directory (rm -rf into a symlinked tmpdir must not evade).
      const root = parse(target).root;
      const parts = target.slice(root.length).split(sep === "\\" ? /[\\/]/ : "/");
      let current = root === "" ? process.cwd() : root;
      for (const part of parts) {
        if (part === "" || part === ".") continue;
        if (part === "..") {
          current = join(current, "..");
          try {
            current = realpathSync(current);
          } catch {
            /* keep */
          }
          continue;
        }
        const next = join(current, part);
        try {
          current = realpathSync(next);
        } catch {
          current = next;
        }
      }
      return current;
    };
    const canon = (text: string, base: string): string => {
      const expanded = text.replace(/(^|[\s"'=])~\//g, `$1${machineBase()}/`);
      // Only a path that starts at a `/`: the tail of `.git/hooks/x` is not `/hooks/x`, and
      // on Windows rewriting it as one turns its `/` into `\`, hiding it from the relative rewrite.
      const absolute = expanded.replace(/(?<![\w.@+-])(\/[\w.@+-]+)+/g, (m) => canonPath(m));
      // A relative path escapes a substring test on absolute literals:
      // `> .git/hooks/pre-commit` never matches the absolute literal, so a session
      // can disarm the floor with a redirect or a chmod. Resolve every relative
      // path token against the repo root and the shell's cwd before judging.
      return absolute.replace(RELATIVE_PATH, (match, lead: string, token: string) => `${lead}${canonPath(join(base, token))}`);
    };
    const canonicalPaths: ProtectedPaths = {
      literals: paths.literals.map((p) => {
        try {
          return realpathSync(p);
        } catch {
          return p;
        }
      }),
      specPinned: paths.specPinned,
      ...(paths.governanceFile === undefined ? {} : { governanceFile: paths.governanceFile }),
      // The same canon as the literals: an absolute entry left in its raw form never
      // matches a command whose path tokens were rewritten above. The relative form is
      // left alone on purpose — realpathSync would resolve it against the process cwd,
      // not against the repo being judged.
      terminal: paths.terminal.map((p) => {
        if (!isAbsolute(p)) return p;
        try {
          return realpathSync(p);
        } catch {
          return p;
        }
      }),
    };
    for (const base of bases) {
      const expandedCommand = canon(normalizeRedirects(command), base);
      // Heredoc bodies come with their command in this one parse, so the text below needs
      // no second splitter and no re-joining of the lines a heredoc spans.
      for (const shellCommand of readCommands(expandedCommand) ?? []) {
        if (restrictedCommand(shellCommand, 0)) {
          return {
            deny: true,
            reason: "this command invokes a governance-changing or internal ai-eng verb. Run it from outside the governed agent session.",
          };
        }
        const found = writesTo(canonicalPaths, shellCommand);
        if (found) {
          return {
            deny: true,
            reason: `this command writes to ${found}, which is part of what governs this session. A person changes that, in a reviewed diff — not the session it governs.`,
          };
        }
      }
    }
    const unreadable = judgeShell(command, { paths, bases, isPowerShell, root: repoRoot, cwd: startsIn });
    if (unreadable !== null) {
      return {
        deny: true,
        reason: `this command cannot run here: ${unreadable}. Write the command out plainly, and leave governance files to a person. This check reads the shell; it is not a sandbox.`,
      };
    }
  }
  return undefined;
}
