// What a command or the host's search tool would print without naming the file the way a
// reader does: `find -exec`, `tar`, `git show` and `git diff`, an interpreter's one-line
// program, and a Grep call. This module only says which paths are printed; the guard judges them.
//
// ponytail: names that are written out, not computed. A path the program builds at run time,
// and a whole tree that merely holds a `.env` file, are recorded in docs/what-this-misses.md.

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

/** `isPrinter` says whether a program run by `-exec` puts file content on its output. */
function findRead(args: readonly string[], isPrinter: (command: InnerCommand) => boolean): IndirectRead {
  const inner: InnerCommand[] = [];
  const names: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    if (FIND_NAME_TEST.test(arg)) {
      const isNegated = args[at - 1] === "!" || args[at - 1] === "-not";
      if (!isNegated) names.push(args[at + 1] ?? "");
      at += 1;
      continue;
    }
    if (!FIND_EXEC.has(arg)) continue;
    let end = at + 1;
    while (end < args.length && args[end] !== ";" && args[end] !== "+") end += 1;
    const [program = "", ...rest] = args.slice(at + 1, end);
    const command = { verb: program, args: rest.filter((word) => word !== "{}") };
    if (isPrinter(command)) inner.push(command);
    at = end;
  }
  if (inner.length === 0) return NOTHING;
  const firstExpression = args.findIndex((arg) => /^[-(!]/.test(arg) && !/^-[HLP]$/.test(arg));
  const starts = args.slice(0, firstExpression === -1 ? args.length : firstExpression).filter((arg) => !/^-[HLP]$/.test(arg));
  return { files: [], named: [], tree: { roots: starts.length > 0 ? starts : ["."], names }, inner };
}

/** Short tar options that take the next word, or the rest of their group, as a value. */
const TAR_VALUE_LETTERS = "fCbTXI";

/** tar prints when it writes the archive to its own output, or extracts members to it. */
function tarRead(args: readonly string[]): IndirectRead {
  const members: string[] = [];
  let mode = "";
  let archive = "-";
  let folder: string | undefined;
  let isExtractToOutput = false;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    if (arg.startsWith("--")) {
      const [name = "", attached] = arg.split("=", 2);
      if (name === "--create") mode = "c";
      else if (name === "--extract" || name === "--get") mode = "x";
      else if (name === "--list") mode = "t";
      else if (name === "--to-stdout") isExtractToOutput = true;
      else if (name === "--file") archive = attached ?? args[++at] ?? "";
      else if (name === "--directory") folder = attached ?? args[++at];
      continue;
    }
    // The first word may be the option letters without a dash: `tar czf`.
    const isOptionGroup = arg.startsWith("-") ? arg.length > 1 : at === 0;
    if (!isOptionGroup) {
      members.push(arg);
      continue;
    }
    const letters = arg.replace(/^-/, "");
    for (let letterAt = 0; letterAt < letters.length; letterAt += 1) {
      const letter = letters[letterAt]!;
      if ("cxtru".includes(letter)) mode = letter;
      if (letter === "O") isExtractToOutput = true;
      if (!TAR_VALUE_LETTERS.includes(letter)) continue;
      // Without a dash every value follows as its own word; with one, the rest of the group is it.
      const attached = arg.startsWith("-") ? letters.slice(letterAt + 1) : "";
      const value = attached || args[++at] || "";
      if (letter === "f") archive = value;
      if (letter === "C") folder = value;
      if (attached) break;
    }
  }
  const at = folder === undefined ? {} : { folder };
  if (mode === "x" && isExtractToOutput) return { ...at, files: [], named: members };
  if (mode !== "c" || (archive !== "-" && archive !== "/dev/stdout")) return NOTHING;
  return { ...at, files: members, named: [], tree: { roots: members, names: [] } };
}

const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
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

function gitRead(args: readonly string[]): IndirectRead {
  let at = 0;
  let folder: string | undefined;
  for (; at < args.length && args[at]!.startsWith("-"); at += 1) {
    if (args[at] === "-C") folder = args[at + 1];
    if (GIT_VALUE_OPTIONS.has(args[at]!)) at += 1;
  }
  const subcommand = args[at] ?? "";
  const options: string[] = [];
  const operands: string[] = [];
  let isAfterSeparator = false;
  let hasPatternOption = false;
  for (at += 1; at < args.length; at += 1) {
    const arg = args[at]!;
    if (isAfterSeparator || !arg.startsWith("-")) operands.push(arg);
    else if (arg === "--") isAfterSeparator = true;
    else {
      options.push(arg);
      hasPatternOption ||= arg === "-e";
      if (GIT_NOT_A_PATH.has(arg)) at += 1;
      // `-L start,end:file` carries its path inside the value.
      if (arg.startsWith("-L")) operands.push(arg === "-L" ? (args[++at] ?? "") : arg.slice(2));
    }
  }
  if (!gitPrintsContent(subcommand, options)) return NOTHING;
  const searched = subcommand === "grep" && !hasPatternOption ? operands.slice(1) : operands;
  // `rev:path` and `:(top)path` name the file after the last colon.
  const paths = searched.map((operand) => operand.slice(operand.lastIndexOf(":") + 1)).filter((path) => path !== "");
  return { ...(folder === undefined ? {} : { folder }), files: paths, named: paths };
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
