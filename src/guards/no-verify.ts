// A commit or push that skips the project's checks: `--no-verify` and every other way to
// keep `.git/hooks` from running. The guard refuses the ways it recognises in a command the
// line runs. A word it cannot read, which might turn out to be one, runs with a note. An edit
// that silences a linter is only noted: the commit check still refuses it.

import { basename, resolve, isAbsolute, join, sep } from "node:path";
import { realpathSync } from "node:fs";
import type { Payload } from "../payload.ts";
import { readsOperandsOnly, SUBSTITUTION, type ShellWord } from "./shell.ts";
import { GIT_VALUE_OPTIONS, programsOf, readSteps, type ShellStep } from "./shell-steps.ts";
import { noted, type GuardResult } from "./result.ts";
import { isComputedRef, isRefQuery, REF_SUBCOMMANDS, SUBCOMMANDS_WITHOUT_SKIP, unsafelyBoundNames } from "./computed-ref.ts";
import { guardSettingsEdit } from "./settings-protected.ts";
import { findSuppressionMarker, INTEGRITY_NO_SUPPRESSION } from "../shared-hygiene.ts";
import { subjectProblem } from "../floor/subject.ts";

/** What a line does to the git hooks: a skip the guard recognises, or words it cannot read
 *  that may turn out to be one. */
type Finding = { readonly isRecognised: boolean; readonly what: string };
const recognised = (what: string): Finding => ({ isRecognised: true, what });
const unread = (what: string): Finding => ({ isRecognised: false, what });

const HOOKED = new Set(["commit", "push", "merge", "pull", "rebase", "am", "cherry-pick", "revert"]);
/** Commands no check stands behind. Any other name may be a person's alias for `commit`. */
const CHECKLESS = new Set(["add", "blame", "branch", "checkout", "clone", "config", "diff", "fetch", "grep", "init", "log", "ls-files", "restore", "rev-parse", "show", "status", "switch", "tag", "worktree"]);
/** Options whose next word is a value (a message, a file, an author), never an option. */
const VALUE_OPTIONS = new Set(["-m", "--message", "-F", "--file", "-t", "--template", "--author", "--date", "--trailer", "--cleanup", "-C", "--reuse-message", "-c", "--reedit-message", "--fixup", "--squash"]);
/** Their value is a command git runs, never a ref. */
const COMMAND_OPTIONS = new Set(["-x", "--exec", "--receive-pack"]);
/** The flags that take no value, so a `--` right after one still ends the options. */
const VALUELESS_FLAGS = new Set(["--ff", "--no-ff", "--ff-only", "--squash", "--no-commit", "--no-edit", "--force", "--force-with-lease", "-f", "--set-upstream", "-a", "--all", "--signoff", "-q", "--quiet", "-v", "--verbose", "--amend", "-3", "--3way", "--include", "--only"]);

/** The builtins that put `NAME=value` in the environment of the commands after them. */
const ENVIRONMENT_BUILTINS = new Set(["export", "declare", "typeset", "local", "readonly", "set"]);
/** What switches the hooks off through the environment: husky's disable value, the two flags
 *  hook runners read, and a git setting that names the hooks folder. PowerShell writes `$env:`. */
const HOOK_FLAG = /^(?:\$env:)?(?:HUSKY=0$|(?:SKIP_HOOKS|PRE_COMMIT_ALLOW_NO_VERIFY)=.|GIT_CONFIG_KEY_\d+=core\.hookspath$|GIT_CONFIG_PARAMETERS=.*core\.hookspath)/i;
/** Another git directory, config or home is another set of hooks, which the line does not show. */
const OTHER_GIT_SETTINGS = /^(?:\$env:)?(?:GIT_DIR|GIT_COMMON_DIR|GIT_EXEC_PATH|GIT_TEMPLATE_DIR|HOME|XDG_CONFIG_HOME|GIT_CONFIG(?:_(?:PARAMETERS|GLOBAL|SYSTEM))?)=|^(?:\$env:)?GIT_CONFIG_KEY_\d+=(?:include|alias|.*[$`])/i;
const HOOKS_PATH_KEY = /^core\.hookspath$/i;
const CONFIG_READS = new Set(["--get", "--get-all", "--get-regexp", "--list", "-l", "--unset", "--unset-all", "get", "list", "unset"]);

/** `-n` behind only the letters of `git commit` that take no value: in `-mnote` and `-uno`
 *  the rest of the word is a message and a mode. */
const COMMIT_WITHOUT_HOOKS = /^-[aehiopqsvz]*n/;
/** A group whose last letter takes the next word, `-am "message"`, unless an earlier one
 *  already took the rest: `-mfirst`. */
const GROUP_TAKES_VALUE = /^-[^-mFtCcuS]*[mFtCc]$/;

const MAX_ALIAS_DEPTH = 3;
const COMPUTED_OPTION = "an option that is only known at run time";
const OTHER_SETTINGS = "git settings from another place";

/** The `NAME=value` words this command puts in an environment: in front of a program, given to
 *  `export` and its kin, or handed to a wrapper that runs git (`npx cross-env HUSKY=0 git commit`). */
function environmentWords({ command, name, args }: ShellStep): string[] {
  const words = command.plain.map((word) => word.value);
  // PowerShell also takes the assignment in three words: `$env:HUSKY = '0'`.
  if (/^\$env:\w+$/i.test(words[0] ?? "") && words[1] === "=") return [`${words[0]}=${words[2] ?? ""}`];
  const lastGitAt = readsOperandsOnly(name, args) ? -1 : words.lastIndexOf("git");
  const end = ENVIRONMENT_BUILTINS.has(name) ? words.length : Math.max(command.verbIndex, lastGitAt) + 1;
  return words.slice(0, end).filter((word) => /^(?:\$env:)?[A-Za-z_]\w*=/i.test(word));
}

/** Where a git call leaves `core.hooksPath`, as written, for each time it sets it. One set
 *  for a command that runs no check (`git -c core.hooksPath= log`) is absent. So is removing
 *  the setting: git's default is `.git/hooks`, which is where the checks are. */
function hooksPathValues(globals: readonly string[], subcommand: string, rest: readonly string[]): string[] {
  const values = CHECKLESS.has(subcommand) ? [] : globals.flatMap((option) => {
    const setting = /^(?:-c=?|--config-env=)core\.hookspath(?:=(.*))?$/is.exec(option);
    // git reads a bare `-c core.hooksPath` as `true`, a relative folder with no hooks in it.
    return setting === null ? [] : [setting[1] ?? "true"];
  });
  if (subcommand !== "config" || rest.some((word) => CONFIG_READS.has(word))) return values;
  const keyAt = rest.findIndex((word) => HOOKS_PATH_KEY.test(word));
  const value = keyAt < 0 ? undefined : rest.slice(keyAt + 1).find((word) => !word.startsWith("-"));
  return value === undefined ? values : [...values, value];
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

/** The commands git will run later under another name, from `-c alias.x=…` and `git config alias.x …`. */
function aliasPrograms(globals: readonly string[], subcommand: string, rest: readonly string[]): string[] {
  const aliases = globals.flatMap((option) => /^-c=?alias\.[^=]+=(.*)$/s.exec(option)?.[1] ?? []);
  const [key = "", value] = rest.filter((word) => !word.startsWith("-") && word !== "set");
  if (subcommand === "config" && /^alias\./i.test(key) && value !== undefined) aliases.push(value);
  return aliases.map((alias) => (alias.startsWith("!") ? alias.slice(1) : `git ${alias}`));
}

type LineContext = { readonly repoRoot: string | null; readonly unsafeNames: ReadonlySet<string>; readonly depth: number };

/** What the options and operands of a hooked git command do to the hooks. */
function optionFindings({ command: { segment } }: ShellStep, words: readonly ShellWord[], position: number, { unsafeNames }: LineContext): Finding[] {
  const sub = words[position]!.value;
  const takesValue = (value: string): boolean => VALUE_OPTIONS.has(value) || GROUP_TAKES_VALUE.test(value);
  // A `$(…)` may name a ref from a read-only git query (`git push origin "$(git describe)"`).
  const isGitQuery = (word: ShellWord): boolean =>
    word.value.includes(SUBSTITUTION) && segment.substitutions.every((query) => isRefQuery(query, unsafeNames));
  // Unquoted, `$x`, `*` and `{a,b}` become several words, a message value included:
  // `-m {x,--no-verify}` is `-m x --no-verify`.
  const splitsIntoWords = (word: ShellWord): boolean => /[$`*?[]|\{[^}]*,/.test(word.unquoted);
  const findings: Finding[] = [];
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
      if (!isAfterOptions && !SUBCOMMANDS_WITHOUT_SKIP.has(sub) && !isRef) findings.push(unread(COMPUTED_OPTION));
      continue;
    }
    if (sub === "commit" && COMMIT_WITHOUT_HOOKS.test(value)) return [recognised("`git commit -n`")];
    if (takesValue(value)) {
      at++;
      const optionValue = words[at];
      if (optionValue !== undefined && !isGitQuery(optionValue) && splitsIntoWords(optionValue)) findings.push(unread(COMPUTED_OPTION));
      continue;
    }
    // git accepts any unique prefix of a long option: `--no-veri` is `--no-verify`, while
    // `--no-verify-signatures` is another option.
    if (value.startsWith("--no-veri") && "--no-verify".startsWith(value)) return [recognised("`--no-verify`")];
  }
  return findings;
}

/** What the git call whose `git` word stands at `gitAt` does to the hooks. Behind a wrapper
 *  this reader does not know, the first hooked subcommand after it is the one judged. */
function gitFindings(step: ShellStep, words: readonly ShellWord[], gitAt: number, context: LineContext): Finding[] {
  const values = words.map((word) => word.value);
  let position = gitAt + 1;
  const globals: string[] = [];
  while (position < words.length && values[position]!.startsWith("-")) {
    const option = values[position]!;
    const takesNext = GIT_VALUE_OPTIONS.has(option);
    globals.push(takesNext ? `${option}=${values[position + 1] ?? ""}` : option);
    position += takesNext ? 2 : 1;
  }
  if (gitAt !== step.command.verbIndex && !HOOKED.has(values[position] ?? "")) {
    const hooked = values.findIndex((word, at) => at > position && HOOKED.has(word));
    if (hooked >= 0) position = hooked;
  }
  const sub = values[position] ?? "";
  const rest = values.slice(position + 1);
  const findings = hooksPathValues(globals, sub, rest)
    .filter((value) => hooksPathElsewhere(value, context.repoRoot))
    .map((value) => recognised(`pointing core.hooksPath at ${value || "nothing"}`));
  for (const program of aliasPrograms(globals, sub, rest)) findings.push(...lineFindings(program, step.folder, { ...context, depth: context.depth + 1 }));
  // `xargs git {}`: the words xargs adds are not on the line.
  const isFedByXargs = words.slice(0, gitAt).some((word) => basename(word.value) === "xargs");
  if (!HOOKED.has(sub)) {
    if (/[$`]/.test(sub) || (isFedByXargs && !/^[a-z][a-z-]+$/.test(sub))) findings.push(unread("a git command that is only known at run time"));
    return findings;
  }
  if (globals.some((option) => /^--(?:git-dir|exec-path|config-env)(?:=|$)|^-c=?include/i.test(option))) findings.push(unread(OTHER_SETTINGS));
  if (isFedByXargs) findings.push(unread("git options that arrive through xargs"));
  return [...findings, ...optionFindings(step, words, position, context)];
}

/** Whether the command is git, or a wrapper that names it. */
function runsGit({ command, name, args }: ShellStep): boolean {
  return !readsOperandsOnly(name, args) && command.plain.some((word) => basename(word.value) === "git");
}

/** Whether git gets what is set in front of this command: the command runs git, or it is a
 *  shell whose own line does. `readSteps` already returns the commands of programs inside
 *  programs, so none is read again here: that would double the work at every level. */
function handsEnvironmentToGit(step: ShellStep): boolean {
  return runsGit(step) || programsOf(step.command, step.name).some((program) => readSteps(program, step.folder).steps.some(runsGit));
}

/** What a flag that switches the hooks off does here. Set on its own or exported it stays for
 *  the commits after it; in front of one program that is not git (`HUSKY=0 npm ci`) it goes no
 *  further than that program, which may still commit out of sight. */
function flagFindings(step: ShellStep): Finding[] {
  const flag = environmentWords(step).find((word) => HOOK_FLAG.test(word));
  if (flag === undefined) return [];
  const { plain, verbIndex } = step.command;
  const isForOneProgram = step.name !== "" && plain.slice(0, verbIndex).some((word) => word.value === flag);
  const flagName = `\`${flag.replace(/=.*/s, "")}\``;
  return isForOneProgram && !handsEnvironmentToGit(step) ? [unread(`${flagName} set for a program other than git`)] : [recognised(flagName)];
}

/** What one command does to the hooks. */
function stepFindings(step: ShellStep, context: LineContext): Finding[] {
  const { command, name, args } = step;
  const words = command.plain;
  const findings = flagFindings(step);
  if (name === "rm" && args.some((arg) => /(?:^|\/)\.git\/hooks(?:\/|$)/.test(arg))) findings.push(recognised("deleting .git/hooks"));
  words.forEach((word, at) => {
    if (basename(word.value) !== "git") return;
    // `echo git commit -n` and `grep -rn git .` only mention git. Any other program in front
    // may be a wrapper that runs it (`chronic git commit -n`).
    if (at !== command.verbIndex && readsOperandsOnly(name, args)) return;
    findings.push(...gitFindings(step, words, at, context));
  });
  return findings;
}

/** The first `-m` subject of a `git commit` the line runs, when the line writes it out. */
function commitSubject(step: ShellStep): string | undefined {
  if (step.name !== "git" || !step.args.includes("commit")) return undefined;
  for (let index = 0; index < step.args.length; index += 1) {
    const arg = step.args[index] ?? "";
    if (arg === "-m" || arg === "--message") return readableSubject(step.args[index + 1]);
    if (arg.startsWith("--message=")) return readableSubject(arg.slice("--message=".length));
  }
  return undefined;
}

/** A subject the line writes out. A substitution is not read: the warning waits until the text is known. */
function readableSubject(raw: string | undefined): string | undefined {
  const subject = raw?.split("\n")[0];
  if (subject === undefined || subject.length === 0 || /[$`]/.test(subject)) return undefined;
  return subject;
}

/** A folder this repository does not contain. A subfolder, `git -C sub` included, is still this repository. */
function isOutsideRepo(folder: string | null, root: string | null): boolean {
  if (folder === null || root === null) return false;
  const place = resolve(folder);
  const base = resolve(root);
  return place !== base && !place.startsWith(`${base}${sep}`);
}

/** What a line does to the hooks, in the order its commands run. */
function lineFindings(line: string, folder: string | null, context: LineContext): Finding[] {
  if (context.depth > MAX_ALIAS_DEPTH) return [unread("git aliases nested too deep to read")];
  const { steps, isWhole } = readSteps(line, folder);
  const root = context.repoRoot === null ? null : resolve(context.repoRoot);
  const initAt = steps.findIndex((step) => step.name === "git" && step.args.includes("init") && step.folder === null);
  const initsUnreadableScratch = initAt >= 0 && steps.slice(0, initAt).some((step) => step.name === "cd" && step.args.some((arg) => /\$/.test(arg) && !/^\$\{?PWD\}?$/.test(arg)));
  const findings = steps.flatMap((step, index) => {
    const found = stepFindings(step, context);
    const outside = isOutsideRepo(step.folder, root);
    if (!outside && !(initsUnreadableScratch && index > initAt)) return found;
    return found.filter((finding) => !finding.what.includes("core.hooksPath"));
  });
  const runsHookedGit = steps.some((step) => step.name === "git" && step.args.some((arg) => HOOKED.has(arg)));
  if (runsHookedGit && steps.some((step) => environmentWords(step).some((word) => OTHER_GIT_SETTINGS.test(word)))) findings.push(unread(OTHER_SETTINGS));
  if (!isWhole) findings.push(unread("a command whose quoting or nesting cannot be read"));
  return findings;
}

/** Judge a shell line: refuse a skip it recognises, note one it cannot rule out. */
export function checkBash(line: string, repoRoot: string | null, cwd: string | null = null): GuardResult {
  const findings = lineFindings(line, cwd ?? repoRoot, { repoRoot, unsafeNames: unsafelyBoundNames(line), depth: 0 });
  const skip = findings.find((finding) => finding.isRecognised);
  if (skip !== undefined) {
    return { deny: true, reason: `${skip.what} skips the git hooks, which every commit here goes through. Run the command without it and fix what the hooks report.` };
  }
  const [unclear] = findings;
  if (unclear !== undefined) return noted("unreadable-command", `this command ran with ${unclear.what}, so nothing here can say whether it skips the git hooks.`);
  const { steps } = readSteps(line, cwd ?? repoRoot);
  const problem = steps.map(commitSubject).filter((subject): subject is string => subject !== undefined).map(subjectProblem).find((found) => found !== null);
  return problem === undefined
    ? undefined
    : noted("commit-wording", `warning: the message ${problem.cause}. ${problem.fix}`);
}

/** An edit that silences a linter. The commit check refuses the line, so this only says so early. */
export function checkContent(content: string): GuardResult {
  const marker = findSuppressionMarker(content);
  if (marker === undefined) return undefined;
  return noted("linter-silence", `${INTEGRITY_NO_SUPPRESSION}: this edit silences a check (${marker.stack}), and the commit check will refuse it. Fix the finding instead.`);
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
  const command = payload.tool_input["command"];
  if (typeof command === "string") {
    const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : null;
    return checkBash(command, repoRoot, cwd);
  }
  for (const chunk of writtenChunks(payload.tool_input)) {
    const silence = checkContent(chunk);
    if (silence !== undefined) return silence;
  }
  return guardSettingsEdit(payload, repoRoot);
}
