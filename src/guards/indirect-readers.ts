// What a command or the host's search tool would print without naming the file the way a
// reader does: `find -exec`, `tar`, `git show` and `git diff`, an interpreter's one-line
// program, and a Grep call. This module only says which paths are printed; the guard judges them.
//
// ponytail: names that are written out, not computed. A path the program builds at run time,
// and a whole tree that merely holds a `.env` file, are recorded in docs/what-this-misses.md.

import { GIT_VALUE_OPTIONS } from "./shell-steps.ts";

/** A program another command runs: `find -exec cat {} +`. */
export type InnerCommand = { readonly verb: string; readonly args: readonly string[] };

export type IndirectRead = {
  /** The folder the paths are relative to, when the command names one (`git -C`, `tar -C`). */
  readonly folder?: string;
  /** Files on disk whose content is printed. */
  readonly files: readonly string[];
  /** Files printed from history or an archive, where only the name says what they are. */
  readonly named: readonly string[];
  /** Folders searched or packed whole; `names` narrows them to the files that match. */
  readonly tree?: { readonly roots: readonly string[]; readonly names: readonly string[] };
  readonly inner?: readonly InnerCommand[];
};

const NOTHING: IndirectRead = { files: [], named: [] };

const FIND_EXEC = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_NAME_TEST = /^-i?(?:name|path|wholename)$/;
const FIND_LINK_OPTION = /^-[HLP]$/;

/** The patterns `find` keeps files by; one that leaves the file out names nothing. `-prune`
 *  only leaves it out for what follows an `-o`: without one, the file goes on to `-exec`. */
function findNames(args: readonly string[]): string[] {
  return args.flatMap((arg, at) => {
    const isNegated = args[at - 1] === "!" || args[at - 1] === "-not";
    const isPruned = args[at + 2] === "-prune" && /^-or?$/.test(args[at + 3] ?? "");
    return FIND_NAME_TEST.test(arg) && !isNegated && !isPruned ? [args[at + 1] ?? ""] : [];
  });
}

/** The commands after each `-exec`, without the `{}` that stands for the file found. */
function findCommands(args: readonly string[]): InnerCommand[] {
  return args.flatMap((arg, at) => {
    if (!FIND_EXEC.has(arg)) return [];
    const length = args.slice(at + 1).findIndex((word) => word === ";" || word === "+");
    const [verb = "", ...rest] = args.slice(at + 1, length === -1 ? args.length : at + 1 + length);
    return [{ verb, args: rest.filter((word) => word !== "{}") }];
  });
}

/** `isPrinter` says whether a program run by `-exec` puts file content on its output. */
function findRead(args: readonly string[], isPrinter: (command: InnerCommand) => boolean): IndirectRead {
  const inner = findCommands(args).filter(isPrinter);
  if (inner.length === 0) return NOTHING;
  const words = args.filter((arg) => !FIND_LINK_OPTION.test(arg));
  const firstExpression = words.findIndex((arg) => /^[-(!]/.test(arg));
  const starts = words.slice(0, firstExpression === -1 ? words.length : firstExpression);
  return { files: [], named: [], tree: { roots: starts.length > 0 ? starts : ["."], names: findNames(args) }, inner };
}

/** Short tar options that take the next word, or the rest of their group, as a value. */
const TAR_VALUE_LETTERS = "fCbTXI";
const TAR_LONG_MODES: Readonly<Record<string, string>> = { "--create": "c", "--extract": "x", "--get": "x", "--list": "t" };

type TarCall = { mode: string; archive: string; folder?: string; isExtractToOutput: boolean; readonly members: string[] };

/** Reads one `--long` option and returns how many of the following words it took. */
function tarLongOption(call: TarCall, arg: string, next: string): number {
  const [name = "", attached] = arg.split("=", 2);
  call.mode = TAR_LONG_MODES[name] ?? call.mode;
  call.isExtractToOutput ||= name === "--to-stdout";
  if (name !== "--file" && name !== "--directory") return 0;
  if (name === "--file") call.archive = attached ?? next;
  else call.folder = attached ?? next;
  return attached === undefined ? 1 : 0;
}

/** Reads a group of option letters and returns how many of the following words it took.
 *  With a dash, the rest of a group is the value; without one, every value is its own word. */
function tarLetters(call: TarCall, group: string, following: readonly string[]): number {
  const hasDash = group.startsWith("-");
  const letters = hasDash ? group.slice(1) : group;
  let taken = 0;
  for (let at = 0; at < letters.length; at += 1) {
    const letter = letters[at]!;
    if ("cxtru".includes(letter)) call.mode = letter;
    call.isExtractToOutput ||= letter === "O";
    if (!TAR_VALUE_LETTERS.includes(letter)) continue;
    const attached = hasDash ? letters.slice(at + 1) : "";
    const value = attached || (following[taken++] ?? "");
    if (letter === "f") call.archive = value;
    if (letter === "C") call.folder = value;
    if (attached) break;
  }
  return taken;
}

function tarCall(args: readonly string[]): TarCall {
  const call: TarCall = { mode: "", archive: "-", isExtractToOutput: false, members: [] };
  let taken = 0;
  for (const [at, arg] of args.entries()) {
    if (taken > 0) taken -= 1;
    else if (arg.startsWith("--")) taken = tarLongOption(call, arg, args[at + 1] ?? "");
    // The first word may be the option letters without a dash: `tar czf`.
    else if (at === 0 || (arg.startsWith("-") && arg.length > 1)) taken = tarLetters(call, arg, args.slice(at + 1));
    else call.members.push(arg);
  }
  return call;
}

/** tar prints when it writes the archive to its own output, or extracts members to it. */
function tarRead(args: readonly string[]): IndirectRead {
  const { mode, archive, folder, isExtractToOutput, members } = tarCall(args);
  const base = folder === undefined ? {} : { folder };
  if (mode === "x" && isExtractToOutput) return { ...base, files: [], named: members };
  if (mode !== "c" || (archive !== "-" && archive !== "/dev/stdout")) return NOTHING;
  return { ...base, files: members, named: [], tree: { roots: members, names: [] } };
}

/** Options of the printing subcommands whose next word is not a path. */
const GIT_NOT_A_PATH = new Set(["-S", "-G", "-n", "-e", "--grep", "--author", "--committer", "--format", "--pretty", "--since", "--until"]);
const GIT_SUMMARY_OPTION = /^(?:--stat(?:=.*)?|--numstat|--shortstat|--name-only|--name-status|--summary|--quiet|--no-patch|-s)$/;
const GIT_PATCH_OPTION = /^(?:-p|-u|--patch|-U\d*|-L.*)$/;

function gitPrintsContent(subcommand: string, options: readonly string[]): boolean {
  const hasPatch = options.some((option) => GIT_PATCH_OPTION.test(option));
  if (subcommand === "show" || subcommand === "diff") return hasPatch || !options.some((option) => GIT_SUMMARY_OPTION.test(option));
  if (subcommand === "log" || subcommand === "whatchanged" || subcommand === "stash") return hasPatch;
  if (subcommand === "cat-file") return !options.some((option) => /^-[ets]$|^--batch-check/.test(option));
  if (subcommand === "grep") return !options.some((option) => /^-[qlcL]$|^--(?:quiet|count|name-only|files-with)/.test(option));
  return subcommand === "blame" || subcommand === "annotate";
}

type GitCall = { readonly folder?: string; readonly subcommand: string; readonly options: string[]; readonly operands: string[] };

/** Splits what follows the subcommand into its options and the words that may be paths. */
function gitArguments(subcommand: string, args: readonly string[]): Pick<GitCall, "options" | "operands"> {
  const options: string[] = [];
  const operands: string[] = [];
  let isAfterSeparator = false;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    if (isAfterSeparator || !arg.startsWith("-")) operands.push(arg);
    else if (arg === "--") isAfterSeparator = true;
    else {
      options.push(arg);
      // `git grep -n` prints line numbers; everywhere else `-n` counts commits.
      if (GIT_NOT_A_PATH.has(arg) && !(arg === "-n" && subcommand === "grep")) at += 1;
      // `-L start,end:file` carries its path inside the value.
      if (arg.startsWith("-L")) operands.push(arg === "-L" ? (args[++at] ?? "") : arg.slice(2));
    }
  }
  return { options, operands };
}

function gitCall(args: readonly string[]): GitCall {
  let at = 0;
  let folder: string | undefined;
  for (; at < args.length && args[at]!.startsWith("-"); at += 1) {
    if (args[at] === "-C") folder = args[at + 1];
    if (GIT_VALUE_OPTIONS.has(args[at]!)) at += 1;
  }
  const subcommand = args[at] ?? "";
  return { ...(folder === undefined ? {} : { folder }), subcommand, ...gitArguments(subcommand, args.slice(at + 1)) };
}

// The path a git operand names, or null for a pathspec that leaves files out: `:!.env`,
// `:^.env`, `:(exclude,glob)**/.env*`. `rev:path` and `:(top)path` name it after the last colon.
function gitOperandPath(operand: string): string | null {
  const [magic = "", names = ""] = /^:(?:\(([^)]*)\)|[!^/]*)/.exec(operand) ?? [];
  if (names.split(",").includes("exclude") || /^:[/]*[!^]/.test(magic)) return null;
  const path = operand.slice(magic.length);
  return path.slice(path.lastIndexOf(":") + 1);
}

function gitRead(args: readonly string[]): IndirectRead {
  const { folder, subcommand, options, operands } = gitCall(args);
  if (!gitPrintsContent(subcommand, options)) return NOTHING;
  const searched = subcommand === "grep" && !options.includes("-e") ? operands.slice(1) : operands;
  const paths = searched.flatMap((operand) => gitOperandPath(operand) || []);
  return { ...(folder === undefined ? {} : { folder }), files: paths, named: paths };
}

const GREP_LEAVES_OUT = /^--exclude(?:-dir|-from)?$/;
const TAR_LEAVES_OUT = /^--exclude(?:-from)?$/;
/** The options whose value a program leaves out of what it prints. Any other program reads the
 *  word after `--exclude` as a file, or refuses the option. */
const LEAVE_OUT_OPTIONS: ReadonlyMap<string, RegExp> = new Map([
  ["grep", GREP_LEAVES_OUT],
  ["egrep", GREP_LEAVES_OUT],
  ["fgrep", GREP_LEAVES_OUT],
  ["ag", /^--ignore(?:-dir)?$/],
  ["diff", /^(?:-x|--exclude(?:-from)?)$/],
  ["tar", TAR_LEAVES_OUT],
  ["bsdtar", TAR_LEAVES_OUT],
  ["gtar", TAR_LEAVES_OUT],
]);

/** `args` without what the command is told to leave out, so `--exclude .env` names no read.
 *  After a `--` every word is a file or a pattern. */
export function withoutExclusions(verb: string, args: readonly string[]): readonly string[] {
  const option = LEAVE_OUT_OPTIONS.get(verb);
  if (option === undefined) return args;
  const optionsEnd = args.includes("--") ? args.indexOf("--") : args.length;
  const isLeaveOut = (at: number): boolean => at < optionsEnd && option.test(args[at] ?? "");
  return args.filter((_, at) => !isLeaveOut(at) && !isLeaveOut(at - 1));
}

const INTERPRETER = /^(?:python(?:\d+(?:\.\d+)?)?|node|nodejs|deno|bun|ruby|perl|php)$/;
/** The options whose next word is the program: `-c`, `-e`, `-pe`, `-ne`, `-r` (php). */
const PROGRAM_OPTION: Readonly<Record<string, RegExp>> = {
  python: /^-[A-Za-z]*c$/,
  node: /^(?:-e|-p|-pe|--eval|--print)$/,
  nodejs: /^(?:-e|-p|-pe|--eval|--print)$/,
  bun: /^(?:-e|-p|--eval|--print)$/,
  deno: /^eval$/,
  ruby: /^-[A-Za-z0]*e$/,
  perl: /^-[A-Za-z0]*[eE]$/,
  php: /^-r$/,
};
/** A program that opens a file without one of these words only tests, writes or names it. */
const READS_A_FILE = /open|read|slurp|file_get_contents|Bun\.file|dotenv_values|\bfile\(|\bcat\b/i;
const STRING_LITERAL = /(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
/** `open(path, "w")` writes the file it names. */
const WRITE_MODE_AFTER = /^\s*,\s*["'][wax]/;
/** `python3 -m <module> file` prints the file. */
const PRINTING_MODULES = new Set(["base64", "quopri", "json.tool", "tokenize"]);

function literalsRead(program: string): string[] {
  if (!READS_A_FILE.test(program)) return [];
  const paths: string[] = [];
  for (const match of program.matchAll(STRING_LITERAL)) {
    if (WRITE_MODE_AFTER.test(program.slice((match.index ?? 0) + match[0].length))) continue;
    // Perl spells a read as `"<path"` and a write as `">path"`.
    const literal = match[2]!.replace(/^<\s*/, "");
    if (literal !== "" && !literal.startsWith(">")) paths.push(literal);
  }
  return paths;
}

function interpreterRead(verb: string, args: readonly string[]): IndirectRead {
  const family = verb.replace(/^python.*/, "python");
  if (family === "python" && args[0] === "-m") {
    return PRINTING_MODULES.has(args[1] ?? "") ? { files: args.slice(2), named: [] } : NOTHING;
  }
  const programOption = PROGRAM_OPTION[family]!;
  const programAt = args.findIndex((arg) => programOption.test(arg));
  if (programAt === -1) return NOTHING;
  const files = literalsRead(args[programAt + 1] ?? "");
  // `perl -ne` and `ruby -pe` loop over the files named after the program.
  const isLoop = (family === "perl" || family === "ruby") && args.slice(0, programAt + 1).some((arg) => /^-[A-Za-z0]*[np]/.test(arg));
  if (isLoop) files.push(...args.slice(programAt + 2));
  return { files, named: [] };
}

export function isInterpreter(verb: string): boolean {
  return INTERPRETER.test(verb);
}

/** What a shell command prints indirectly. */
export function indirectRead(verb: string, args: readonly string[], isPrinter: (command: InnerCommand) => boolean): IndirectRead {
  if (verb === "find") return findRead(args, isPrinter);
  if (verb === "tar" || verb === "bsdtar" || verb === "gtar") return tarRead(args);
  if (verb === "git") return gitRead(args);
  if (isInterpreter(verb)) return interpreterRead(verb, args);
  return NOTHING;
}

/** One level of `{a,b}`, which the search tool's glob accepts. */
function expandBraces(glob: string): string[] {
  const [, head, choices, tail] = /^(.*?)\{([^{}]*)\}(.*)$/.exec(glob) ?? [];
  return choices === undefined ? [glob] : choices.split(",").map((choice) => `${head}${choice}${tail}`);
}

/** Output modes that answer with file names or numbers. A host that sends none may print lines. */
const SILENT_OUTPUT_MODES = new Set(["files_with_matches", "count"]);

/** What a `Grep` call would print. */
export function searchToolRead(input: Record<string, unknown>): IndirectRead {
  const text = (key: string): string => (typeof input[key] === "string" ? (input[key] as string) : "");
  if (SILENT_OUTPUT_MODES.has(text("output_mode"))) return NOTHING;
  const root = text("file_path") || text("path") || ".";
  // Claude Code and pi call the filter `glob`, OpenCode `include`.
  const glob = text("glob") || text("include");
  const names = glob === "" || glob.startsWith("!") ? [] : expandBraces(glob);
  return { files: names.length === 0 ? [root] : [], named: names, tree: { roots: [root], names } };
}
