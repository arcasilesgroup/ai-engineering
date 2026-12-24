// --no-verify, and everything else that skips .git/hooks — plus every linter silence
// too, because silencing a check is the same act as skipping a hook.

import { basename, resolve, isAbsolute, join, relative, win32 } from "node:path";
import { realpathSync } from "node:fs";
import type { Payload } from "../payload.ts";
import { argumentWords, COMMAND_PREFIXES, commandIndex, fileRedirectTargets, inlineShellPrograms, normalizeRedirects, RESERVED_WORDS, shellSegments, shellWords, staticPrintfValue, SUBSTITUTION, unquoteShell, type ShellSegment, type ShellWord } from "./shell.ts";
import type { GuardResult } from "./result.ts";
import { isComputedRef, isRefQuery, REF_SUBCOMMANDS, SUBCOMMANDS_WITHOUT_SKIP, unsafelyBoundNames } from "./computed-ref.ts";
import { guardSettingsEdit } from "./settings-protected.ts";
import { findSuppressionMarker, INTEGRITY_NO_SUPPRESSION } from "../shared-hygiene.ts";

type Skip = { pattern: RegExp; label: string };

const SKIPS: Skip[] = [
  { pattern: /\bgit\b[^|;&]*\binclude(?:if\.[^\s=]*)?\.path\b/i, label: "a git config include" },
  { pattern: /\brm\b[^|;&]*\.git\/hooks/, label: "deleting .git/hooks" },
];

/** The three flags that switch the hooks off through a program's environment, spelled as
 *  base spelled them: husky's disable value (`HUSKY=0`) and the other two by name. */
const HOOK_FLAG = /\bHUSKY=0\b|\bPRE_COMMIT_ALLOW_NO_VERIFY\b|\bSKIP_HOOKS\b/;

/** The grep options that only shape a search: what to match and how to print it. */
const GREP_READ_LETTERS = new Set(["n", "i", "E", "F", "w", "l", "c", "r", "R", "s", "q", "o", "H", "h"]);

/** The characters a shell can execute or chain with, plus the ones that end a line. A plain
 *  grep holds none of them; everything else — a Spanish letter, a tab, `!`, a glob — is a
 *  search's own text. A glob is welcome because it only changes which files grep reads.
 *  The control characters are the ASCII ones (`\p{Cc}` without the U+0080–U+009F block) but a tab. */
const SHELL_CHARACTERS = /(?![\t\u0080-\u009f])[\p{Cc}\\`#;&$|<>(){}]/u;

/** The grep options whose value is a line count: `-A 3`, `-m 2`. */
const GREP_COUNT_LETTERS = new Set(["A", "B", "C", "m"]);

/** The long spellings of those count options: `--after-context 3`, `--max-count=2`. */
const GREP_COUNT_OPTIONS = new Set(["--max-count", "--after-context", "--before-context", "--context"]);

const GIT_CONFIG_ENV_ASSIGN = /^(?:\$env:)?GIT_CONFIG(?:_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS|GLOBAL|SYSTEM))?=/i;
const GIT_CONFIG_ENV_NAME = /^GIT_CONFIG(?:_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS|GLOBAL|SYSTEM))?$/;

/** Read only when the shell grammar cannot be: the token checks below are the precise ones. */
const RAW_SKIPS: Skip[] = [
  // git accepts any unique prefix of a long option: `--no-veri` is `--no-verify`.
  { pattern: /\bgit\b[^|;&]*\b(commit|push|merge|rebase|am|pull)\b[^|;&]*--no-veri/, label: "--no-verify" },
  { pattern: /\bgit\b[^|;&]*\bcommit\b[^|;&]*(?<![\w-])-[a-zA-Z]*n/, label: "git commit -n" },
  { pattern: /(?:^|[\s;|&(])(?:export\s+|env\s+|declare\s+|typeset\s+|local\s+|\$env:)?GIT_CONFIG(?:_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS|GLOBAL|SYSTEM))?=/i, label: "git config from the environment" },
  { pattern: /\bgit\b[^|;&]*--config-env\b/, label: "git config from the environment" },
];

const HOOKED = new Set(["commit", "push", "merge", "pull", "rebase", "am", "cherry-pick", "revert"]);
/** Options whose next word is a value (a message, a file, an author), never an option. */
const VALUE_OPTIONS = new Set(["-m", "--message", "-F", "--file", "-t", "--template", "--author", "--date", "--trailer", "--cleanup", "-C", "--reuse-message", "-c", "--reedit-message", "--fixup", "--squash"]);
const GLOBAL_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"]);

const XARGS_STDIN = "xargs completing git arguments from stdin";
const COMPUTED_OPTION = "an option computed at run time";
/** Their value is a command git runs, never a ref. */
const COMMAND_OPTIONS = new Set(["-x", "--exec", "--receive-pack"]);

/** The flags that take no value, so a `--` right after one still ends the options. */
const VALUELESS_FLAGS = new Set(["--ff", "--no-ff", "--ff-only", "--squash", "--no-commit", "--no-edit", "--force", "--force-with-lease", "-f", "--set-upstream", "-a", "--all", "--signoff", "-q", "--quiet", "-v", "--verbose", "--amend", "-3", "--3way", "--include", "--only"]);

/** Same option-value spellings commandIndex consumes. A drift here would read a
 *  prefix value as the program (`sudo -u xargs` is a user, not xargs). */
function prefixTakesValue(prefix: string, option: string): boolean {
  if (prefix === "xargs") return /^-[0-9A-Za-z]*[aIiLlnsPEed]$/.test(option);
  if (prefix === "sudo") return /^-[A-Za-z]*[ugCDhpRrT]$/.test(option);
  if (prefix === "doas") return /^-[A-Za-z]*[uC]$/.test(option);
  if (prefix === "env") return /^(?:-[A-Za-z]*[uCS]|--(?:split-string|unset|chdir))$/.test(option);
  if (prefix === "nice") return option === "-n";
  if (prefix === "timeout") return /^-[sk]$/.test(option);
  if (prefix === "stdbuf") return /^-[ioe]$/.test(option);
  if (prefix === "exec") return option === "-a";
  return false;
}

/** When xargs builds this git command, the words it appends are not on the line.
 *  `placeholder` is the -I / -i / --replace token stdin is substituted for. */
function xargsFeed(words: ShellWord[], gitAt: number): { invokes: boolean; placeholder: string | undefined } {
  let index = 0;
  let sawXargs = false;
  let placeholder: string | undefined;
  while (index < words.length) {
    const value = words[index]!.value;
    const name = basename(value);
    if (RESERVED_WORDS.has(value) || /^[A-Za-z_]\w*\+?=/.test(value)) {
      index++;
      continue;
    }
    if (!COMMAND_PREFIXES.has(name)) return { invokes: sawXargs && index === gitAt, placeholder };
    if (name === "xargs") sawXargs = true;
    const prefix = name;
    index++;
    while (index < words.length && /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[smhd]?$)/.test(words[index]!.value)) {
      const option = words[index]!.value;
      if (prefix === "xargs") {
        const attached = /^(?:-I|-J|-i|--replace=)(.+)$/.exec(option)?.[1];
        if (attached !== undefined) placeholder = attached;
        else if (option === "-i" || option === "--replace") placeholder = "{}";
        else if ((option === "-I" || option === "-J") && words[index + 1] !== undefined) placeholder = words[index + 1]!.value;
      }
      index += prefixTakesValue(prefix, option) ? 2 : 1;
    }
  }
  return { invokes: false, placeholder };
}

/** stdin can still name the hooked subcommand when the line has none, or when the
 *  subcommand word is the xargs placeholder (`xargs git`, `xargs -I{} git {}`). */
function xargsHidesHook(words: ShellWord[], gitAt: number, sub: string): boolean {
  const feed = xargsFeed(words, gitAt);
  if (!feed.invokes) return false;
  return sub === "" || (feed.placeholder !== undefined && sub === feed.placeholder);
}

/** The hook-skipping environment flag this line uses, or null when it names none or is one
 *  plain grep searching for it. The test is the raw text, as it was before the grep
 *  exception: what a line says outranks how a reader parses it, so a comment, a continuation
 *  or a quoting trick cannot hide the assignment inside it. Everything that names a flag uses
 *  it — an assignment, an `export`, an `echo` into `~/.config/husky/init.sh`, `rg --pre`, a
 *  commit message, any pipe, `xargs` — and only the search below is a mention. */
function environmentFlagSkip(command: string): string | null {
  if (isPlainGrepSearch(command)) return null;
  // Both spellings base judged: `HUSK"Y"=0` is the flag to the shell and not to the raw text.
  for (const spelled of [command, unquoteShell(command)]) {
    if (HOOK_FLAG.test(spelled)) return "an environment flag";
  }
  return null;
}

/** Whether the whole line is one plain `grep` whose flag text sits in a search pattern: only
 *  characters no shell executes, read options only, and the flag in no other argument. A single
 *  trailing line ending is the end of this command, not a second one.
 *  Anything a shell or PowerShell could run or carry to another command makes the line a use,
 *  so this is judged on the text, never on parsed segments. */
function isPlainGrepSearch(command: string): boolean {
  const line = command.replace(/(?:\r\n|\r|\n)$/, "");
  if (SHELL_CHARACTERS.test(line)) return false;
  const words = argumentWords(line).map((word) => word.value);
  if (words[0] !== "grep") return false;
  const grepArguments = words.slice(1);
  const patterns = grepPatterns(grepArguments);
  if (patterns === null) return false;
  const otherWords = grepArguments.filter((_word, position) => !patterns.some((pattern) => pattern.position === position));
  return patterns.some((pattern) => HOOK_FLAG.test(pattern.text)) && !HOOK_FLAG.test(otherWords.join(" "));
}

/** grep's search patterns and the argument each stands in: every `-e` / `--regexp` value, or
 *  else the first operand. A pattern is that argument, not its text: the same text in another
 *  word is an argument. Null when an option is anything but a read option, so the line is not a
 *  plain search. */
function grepPatterns(args: readonly string[]): Array<{ position: number; text: string }> | null {
  const patterns: Array<{ position: number; text: string }> = [];
  const operands: Array<{ position: number; text: string }> = [];
  let isOptionsEnded = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (isOptionsEnded || !arg.startsWith("-") || arg === "-") {
      operands.push({ position: index, text: arg });
      continue;
    }
    if (arg === "--") {
      isOptionsEnded = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const separator = arg.indexOf("=");
      const name = separator === -1 ? arg : arg.slice(0, separator);
      const attached = separator === -1 ? undefined : arg.slice(separator + 1);
      if (name === "--regexp") {
        const value = attached ?? args[++index];
        patterns.push({ position: index, text: value ?? "" });
        continue;
      }
      if (!GREP_COUNT_OPTIONS.has(name)) return null;
      const count = attached ?? args[++index];
      if (!/^\d+$/.test(count ?? "")) return null;
      continue;
    }
    for (let at = 1; at < arg.length; at++) {
      const letter = arg[at]!;
      if (GREP_READ_LETTERS.has(letter)) continue;
      const rest = arg.slice(at + 1);
      if (letter === "e") {
        if (rest === "") index++;
        patterns.push({ position: index, text: rest === "" ? (args[index] ?? "") : rest });
        break;
      }
      if (!GREP_COUNT_LETTERS.has(letter)) return null;
      const count = rest === "" ? args[++index] : rest;
      if (!/^\d+$/.test(count ?? "")) return null;
      break;
    }
  }
  if (patterns.length === 0 && operands.length > 0) patterns.push(operands[0]!);
  return patterns;
}

/** The hook skip a hooked git command spells as the shell will read it, or null. A message
 *  that mentions `-n` or `--no-verify` is prose; `$x`, `$(…)` or a glob in an option slot is
 *  an option computed at run time, which the shell could turn into `--no-verify`, unless it
 *  can only be a ref or a path.
 *  Undefined: the grammar could not be read, so the raw patterns decide. */
function gitHookSkip(command: string, depth = 0): string | null | undefined {
  if (depth > 3) return "git aliases nested too deep to read";
  const segments = shellSegments(normalizeRedirects(command));
  if (segments === null) return undefined;
  const unsafeNames = unsafelyBoundNames(command);
  for (const segment of segments) {
    const words = argumentWords(segment.text);
    const commandAt = commandIndex(words.map((word) => word.value));
    const cmdName = basename(words[commandAt]?.value ?? "").toLowerCase();
    // Config from the environment can redirect core.hooksPath without naming it on the line,
    // but only when ASSIGNED (`GIT_CONFIG_GLOBAL=x`, `export GIT_CONFIG=...`, `printf -v GIT_CONFIG ...`)
    // or passed as `git --config-env`. Reading the environment (`env | grep '^GIT_CONFIG'`) is safe.
    for (let i = 0; i < words.length; i++) {
      const value = words[i]!.value;
      if (GIT_CONFIG_ENV_ASSIGN.test(value)) return "git config from the environment";
      if (cmdName === "printf" && value === "-v" && GIT_CONFIG_ENV_NAME.test(words[i + 1]?.value ?? "")) {
        return "git config from the environment";
      }
      if (cmdName === "set-item" && /^env:GIT_CONFIG(?:_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS|GLOBAL|SYSTEM))?$/i.test(value)) {
        return "git config from the environment";
      }
    }
    // Every `git` word is judged, not only the one in command position: a wrapper this
    // reader does not know (`chronic git commit -n`) still runs git with its flags.
    for (let gitAt = 0; gitAt < words.length; gitAt++) {
      if (basename(words[gitAt]!.value) !== "git") continue;
      const skip = gitInvocationSkip(segment, words, gitAt, gitAt !== commandAt, depth, unsafeNames);
      if (skip) return skip;
    }
  }
  return null;
}

/** The hook skip of the git invocation whose `git` word stands at `gitAt`, or null. When
 *  `git` is not the command name, the first hooked subcommand after it is the one judged. */
function gitInvocationSkip(segment: ShellSegment, words: ShellWord[], gitAt: number, isWrapped: boolean, depth: number, unsafeNames: ReadonlySet<string>): string | null {
  const environment = words.slice(0, gitAt).map((word) => word.value);
  let position = gitAt + 1;
  const globals: string[] = [];
  while (position < words.length && words[position]!.value.startsWith("-")) {
    const option = words[position]!.value;
    if (option === "--config-env" || option.startsWith("--config-env=")) return "git config from the environment";
    const takesNext = GLOBAL_VALUE_OPTIONS.has(option);
    globals.push(takesNext ? `${option}=${words[position + 1]?.value ?? ""}` : option);
    position += takesNext ? 2 : 1;
  }
  if (isWrapped && !HOOKED.has(words[position]?.value ?? "")) {
    const hooked = words.findIndex((word, at) => at > position && HOOKED.has(word.value));
    if (hooked >= 0) position = hooked;
  }
  const sub = words[position]?.value ?? "";
  // An alias is a command git will run later under another name: judge what it expands to.
  const aliases = globals.map((option) => /^-c=?(alias\.[^=]+)=(.*)$/s.exec(option.replace(/^-c(?=[^=])/, "-c=")))
    .filter((match) => match !== null).map((match) => match[2]!);
  if (sub === "config") {
    const rest = words.slice(position + 1).map((word) => word.value).filter((value) => !value.startsWith("-"));
    if (/^alias\./i.test(rest[0] ?? "") && rest[1] !== undefined) aliases.push(rest[1]);
  }
  for (const alias of aliases) {
    const expanded = gitHookSkip(alias.startsWith("!") ? alias.slice(1) : `git ${alias}`, depth + 1);
    if (expanded) return expanded;
  }
  if (!HOOKED.has(sub)) {
    if (xargsHidesHook(words, gitAt, sub)) return XARGS_STDIN;
    return null;
  }
  // Another git directory, exec path or config home is another set of hooks.
  if (environment.some((value) => /^(?:GIT_DIR|GIT_COMMON_DIR|GIT_EXEC_PATH|GIT_TEMPLATE_DIR|HOME|XDG_CONFIG_HOME)=/.test(value))
    || globals.some((option) => /^--(?:git-dir|exec-path)(?:=|$)/.test(option))) {
    return "pointing git at another directory or config";
  }
  const takesValue = (value: string): boolean => VALUE_OPTIONS.has(value) || /^-[a-zA-Z]*[mFtCc]$/.test(value);
  // A `$(…)` may name a ref from a read-only git query (`git push origin "$(git branch
  // --show-current)"`).
  const isGitQuery = (word: ShellWord): boolean =>
    word.value.includes(SUBSTITUTION) && segment.substitutions.every((query) => isRefQuery(query, unsafeNames));
  // Unquoted, `$x`, `*` and `{a,b}` become several words — a message value included:
  // `-m {x,--no-verify}` is `-m x --no-verify`.
  const splitsIntoWords = (word: ShellWord): boolean => /[$`*?[]|\{[^}]*,/.test(word.unquoted);
  let isAfterOptions = false;
  for (let at = position + 1; at < words.length; at++) {
    const word = words[at]!;
    const value = word.value;
    if (isGitQuery(word)) continue;
    // A `--` that an option takes as its value ends nothing.
    const previous = words[at - 1]!.value;
    if (value === "--" && (at - 1 === position || !previous.startsWith("-") || VALUELESS_FLAGS.has(previous))) isAfterOptions = true;
    if (/[$`]/.test(value) || splitsIntoWords(word)) {
      const isRef = REF_SUBCOMMANDS.has(sub) && !COMMAND_OPTIONS.has(previous) && isComputedRef(word, unsafeNames);
      if (isAfterOptions || SUBCOMMANDS_WITHOUT_SKIP.has(sub) || isRef) continue;
      return COMPUTED_OPTION;
    }
    if (takesValue(value)) {
      if (sub === "commit" && /^-[a-zA-Z]*n[a-zA-Z]*$/.test(value)) return "git commit -n";
      at++;
      const optionValue = words[at];
      if (optionValue !== undefined && !isGitQuery(optionValue) && splitsIntoWords(optionValue)) return COMPUTED_OPTION;
      continue;
    }
    if (value.startsWith("--no-veri")) return "--no-verify";
    if (sub === "commit" && /^-[a-zA-Z]*n[a-zA-Z]*$/.test(value)) return "git commit -n";
  }
  // Appended by xargs, so they are not words on this line: a pipe, -I{}, or a
  // process substitution feeding xargs. A non-hooked utility stays allowed
  // (`git ls-files | xargs wc -l`, `xargs git status`).
  if (xargsFeed(words, gitAt).invokes) return XARGS_STDIN;
  return null;
}

// `-c core.hooksPath=x`, attached `-ccore.hooksPath=x`, and the bare `-c core.hooksPath`,
// which git reads as the boolean `true` — a relative directory with no hooks in it.
const INLINE = /-c\s*core\.hookspath(?:=(\S*))?(?=\s|$)/gi;

/** Every value this command would leave core.hooksPath at, as written. Unsetting is
 *  deliberately absent: no core.hooksPath at all is git's default .git/hooks — the
 *  floor's own location, since init wires no redirect there — so `--unset` is the safe
 *  direction (it restores the hooks, it does not stop them) and the set-or-change
 *  direction is the one this list exists to deny. */
function hooksPathTargetsIn(command: string): string[] {
  const words = command.split(/\s+/);
  const found: string[] = [];
  for (const match of command.matchAll(INLINE)) found.push((match[1] ?? "true").replace(/^["']|["']$/g, ""));
  if (words.some((w) => w === "config") && words.some((w) => w.toLowerCase() === "core.hookspath")) {
    // A read flag only covers the segment it stands in. The next segment can still set the key.
    if (!words.some((w) => ["--get", "--get-all", "--list"].includes(w))) {
      const index = words.findIndex((w) => w.toLowerCase() === "core.hookspath");
      const after = words.slice(index + 1).filter((w) => !w.startsWith("-"));
      if (after.length > 0) found.push(after[0]!.replace(/^["']|["']$/g, ""));
    }
  }
  return found;
}

/** Every value this command would leave core.hooksPath at, one shell segment at a time. */
export function hooksPathTargets(command: string): string[] {
  const segments = shellSegments(normalizeRedirects(command));
  const pieces = segments === null ? [command] : segments.map((segment) => segment.text);
  return pieces.flatMap(hooksPathTargetsIn);
}

export function hooksPathElsewhere(value: string, repoRoot: string | null): boolean {
  if (!value) return true;
  const root = repoRoot ?? process.cwd();
  try {
    const candidate = isAbsolute(value) ? value : resolve(root, value);
    // Only this repo's own .git/hooks, where the floor's shims live: /dev/null, /tmp, an
    // empty `src/` or a directory holding a look-alike pre-commit all stop the real hooks.
    const floor = join(root, ".git", "hooks");
    return realpathSync(candidate) !== realpathSync(floor);
  } catch {
    return true;
  }
}

/** Judge a Bash command for hook skips. */
function skipDenial(label: string): GuardResult {
  const explanation = label === COMPUTED_OPTION
    ? " if it turns out to be --no-verify. Write the value out in place of the variable or $(…), quote a message, and put a file path after --."
    : ", which every commit here goes through, from an agent or a person. Whatever the hooks would have said is what needs fixing. Run the command without it.";
  return { deny: true, reason: `${label} skips the git hooks${explanation}` };
}

export function checkBash(rawCommand: string, repoRoot: string | null, depth = 0, cwd: string | null = null): GuardResult {
  if (depth > 3) return skipDenial("a shell command nested too deep to read");
  const tokenSkip = gitHookSkip(rawCommand);
  if (tokenSkip) return skipDenial(tokenSkip);
  const flagSkip = environmentFlagSkip(rawCommand);
  if (flagSkip) return skipDenial(flagSkip);
  // `--no-ver''ify` and `\-\-no-verify` are `--no-verify` to the shell; judge both forms.
  // An unreadable line keeps the raw `--no-verify` patterns; the environment flag was already
  // judged above, on the raw text.
  const skips = tokenSkip === undefined ? [...SKIPS, ...RAW_SKIPS] : SKIPS;
  for (const command of [rawCommand, unquoteShell(rawCommand)]) {
    const denied = checkBashForm(command, repoRoot, skips);
    if (denied) return denied;
  }
  // The raw patterns name what they recognise; a git command they miss is still unread.
  if (tokenSkip === undefined && /\bgit\b/.test(rawCommand)) return skipDenial("a git command whose quoting or expansion cannot be read");
  const written = silenceInWrites(rawCommand, repoRoot, cwd);
  if (written) return written;
  if (depth === 0) {
    for (const inner of inlineShellPrograms(rawCommand)) {
      const nested = checkBash(inner, repoRoot, depth + 1, cwd);
      if (nested) return nested;
    }
  }
  return undefined;
}

/** The files a `tee` in this segment writes, ignoring options and devices. */
function teeTargets(text: string): string[] {
  const words = argumentWords(text).map((word) => word.value);
  const at = commandIndex(words);
  if (basename(words[at] ?? "") !== "tee") return [];
  return words.slice(at + 1).filter((arg) => !arg.startsWith("-") && !arg.startsWith("/dev/"));
}

/** The text an `echo` or `printf` copies to its output, which this command's redirect or a
 *  downstream `tee` then puts in the file. Every other program writes its own output. */
function printedTexts(text: string): string[] {
  const words = argumentWords(text).map((word) => word.value);
  const at = commandIndex(words);
  const verb = basename(words[at] ?? "");
  const values = words.slice(at + 1);
  if (verb === "echo") return [values.join(" ")];
  if (verb !== "printf") return [];
  // The format fills its conversions with the values, so `%s%s` and its two words are one text.
  const printed = staticPrintfValue(values);
  return printed === null ? values : [...values, printed];
}

/** The body of every `<<<` word in this segment: data the command reads and may write out. */
function hereStringTexts(text: string): string[] {
  const words = shellWords(text);
  const texts: string[] = [];
  for (let index = 0; index < words.length; index++) {
    const word = words[index]!;
    const body = words[index + 1];
    if (word.isOperator && word.value === "<<<" && body !== undefined && !body.isOperator) texts.push(body.value);
    if (word.isOperator) index++;
  }
  return texts;
}

/** The program and the files of an in-place edit (`sed -i`, `perl -i`, `awk -i inplace`):
 *  the program is the text that lands in the files listed after it. */
function inPlaceEdit(text: string): { files: string[]; program: string[] } | null {
  const words = argumentWords(text).map((word) => word.value);
  const at = commandIndex(words);
  const verb = basename(words[at] ?? "");
  const args = words.slice(at + 1);
  const isInPlace =
    verb === "awk"
      ? args.some((arg, index) => arg === "-iinplace" || (arg === "-i" && args[index + 1] === "inplace"))
      : (verb === "sed" || verb === "perl") && args.some((arg) => /^-[A-Za-z]*i/.test(arg) || arg === "--in-place" || arg.startsWith("--in-place="));
  if (!isInPlace) return null;
  const operands: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    // `awk -i inplace`: the mode is the flag's value, not the program or a file.
    if (verb === "awk" && arg === "-i") {
      index++;
      continue;
    }
    if (arg.startsWith("-") || arg.length === 0) continue;
    operands.push(arg);
  }
  return { files: operands.slice(1), program: operands.slice(0, 1) };
}

/** A repository root that lives on a Windows filesystem: a drive letter or a UNC share. */
const WINDOWS_PATH = /^(?:[A-Za-z]:[\\/]|\\\\)/;

/** Both spellings of a Windows path, the one the guard can compare on. The shell's POSIX
 *  escaping eats the separators of an unquoted word — the real `C:\dir\file` arrives here as
 *  `C:dirfile` — while a quoted word keeps them. Dropping the separators from both sides is the
 *  only reading that survives both, and it is conservative: a word that spells the repository
 *  with anything after it stays governed. */
function windowsSpelling(text: string): string {
  return text.toLowerCase().replace(/[\\/]/g, "");
}

/** Whether a write target on a Windows root belongs to this repository. A word carrying a drive
 *  letter is judged by its spelling against the root's, never joined onto the root: joining
 *  `C:dirfile` to the repository is what made a write to the temp folder look governed. A word
 *  with no drive letter is still relative, so it keeps the platform's own resolution. */
function isGovernedWindowsTarget(target: string, repoRoot: string, base: string): boolean {
  if (/^[A-Za-z]:/.test(target)) return windowsSpelling(target).startsWith(windowsSpelling(repoRoot));
  const inside = win32.relative(repoRoot, win32.resolve(base, target));
  return inside === "" || (!inside.startsWith("..") && !win32.isAbsolute(inside));
}

/** Whether the file a write lands in is one this repository governs. With no repository to
 *  compare against, the write stays governed: this guard does not fall open. */
function isGovernedTarget(target: string, repoRoot: string | null, cwd: string | null = null): boolean {
  if (repoRoot === null) return true;
  const base = cwd ?? repoRoot;
  if (WINDOWS_PATH.test(repoRoot)) return isGovernedWindowsTarget(target, repoRoot, base);
  const root = resolve(repoRoot);
  const inside = relative(root, resolve(base, target));
  return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside));
}

/** The files a segment's own output lands in: its redirects and the files a `tee` it runs names. */
function outputTargets(segment: ShellSegment): string[] {
  return [...fileRedirectTargets(shellWords(segment.text)).map((word) => word.value), ...teeTargets(segment.text)];
}

/** A redirect or tee into a file carries the bytes a shell write puts on disk.
 *  Stderr redirects (`2>&1`, `2>/dev/null`) and commit-message heredocs are not file writes,
 *  and a token that only names a silence in the command's own arguments is never written. */
function silenceInWrites(command: string, repoRoot: string | null, cwd: string | null = null): GuardResult {
  const segments = shellSegments(normalizeRedirects(command));
  if (segments === null) return undefined;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index]!;
    const edit = inPlaceEdit(segment.text);
    const payloads = [...segment.heredocs.map((heredoc) => heredoc.body), ...hereStringTexts(segment.text), ...printedTexts(segment.text), ...(edit?.program ?? [])];
    if (payloads.length === 0) continue;
    // What a pipeline prints reaches the file its own stage, or any later stage of that same
    // pipeline, redirects: `echo … | cat > f` writes the echo's bytes, not the cat's.
    const targets = [...outputTargets(segment), ...(edit?.files ?? [])];
    for (let later = index + 1; later < segments.length && segments[later]!.isAfterPipe; later++) targets.push(...outputTargets(segments[later]!));
    if (!targets.some((target) => isGovernedTarget(target, repoRoot, cwd))) continue;
    for (const payload of payloads) {
      const hit = checkContent(payload);
      if (hit) return hit;
    }
  }
  return undefined;
}

function checkBashForm(command: string, repoRoot: string | null, skips: Skip[]): GuardResult {
  for (const target of hooksPathTargets(command)) {
    if (hooksPathElsewhere(target, repoRoot)) {
      return {
        deny: true,
        reason: `this points core.hooksPath at ${target || "nothing"} instead of the git hooks this install wires, so the git hooks stop running and nothing says so. Whatever the hooks would have said is what needs fixing.`,
      };
    }
  }
  const skip = skips.find((candidate) => candidate.pattern.test(command));
  return skip === undefined ? undefined : skipDenial(skip.label);
}

/** Judge file content for linter silences — the same act in the other vocabulary. */
export function checkContent(content: string): GuardResult {
  const marker = findSuppressionMarker(content);
  if (marker === undefined) return undefined;
  return {
    deny: true,
    reason: `${INTEGRITY_NO_SUPPRESSION}: this silences a check (${marker.stack}). Fix the finding, not silence it. A person changes a rule in a reviewed diff.`,
  };
}

export function writtenChunks(input: Record<string, unknown>): string[] {
  const chunks: string[] = [];
  // An empty new_string is the edit. content beside it is not a second write.
  const primary = typeof input["new_string"] === "string" ? input["new_string"] : input["content"];
  if (typeof primary === "string" && primary.length > 0) chunks.push(primary);
  const source = input["new_source"];
  if (typeof source === "string" && source.length > 0) chunks.push(source);
  const edits = input["edits"];
  if (!Array.isArray(edits)) return chunks;
  for (const edit of edits) {
    if (edit === null || typeof edit !== "object" || Array.isArray(edit)) continue;
    const next = (edit as Record<string, unknown>)["new_string"];
    if (typeof next === "string" && next.length > 0) chunks.push(next);
  }
  return chunks;
}

export function runNoVerify(payload: Payload, repoRoot: string | null): GuardResult {
  const shells = new Set(["Bash", "PowerShell", "shell", "command"]);
  if (shells.has(payload.tool_name)) {
    const command = payload.tool_input["command"];
    const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : null;
    if (typeof command === "string" && command.length > 0) return checkBash(command, repoRoot, 0, cwd);
    return undefined;
  }
  for (const chunk of writtenChunks(payload.tool_input)) {
    const hit = checkContent(chunk);
    if (hit) return hit;
  }
  return guardSettingsEdit(payload, repoRoot);
}
