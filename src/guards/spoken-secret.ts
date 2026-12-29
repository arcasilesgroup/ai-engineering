// Spoken-secret guard — a high-confidence credential classifier on three arms.
//
// The prompt arm (UserPromptSubmit) refuses only three unmistakable shapes:
//   1. A provider token with a known prefix (GitHub, Stripe, AWS, Slack).
//   2. A URL/DSN with an inline non-placeholder password.
//   3. A standalone unquoted `.env` assignment with an uppercase secret key
//      (public-by-design keys such as `NEXT_PUBLIC_*` stay allowed). The key
//      names are a closed list on purpose: a key outside it is allowed by design.
// Everything else — spoken phrases, ordinary prose, quoted or embedded
// assignment examples with benign values, fixtures, partial keys and short or
// placeholder values — is allowed by design: a false refusal costs as much as a
// missed guess.
//
// Those three shapes are refused in any context. Everything else — spoken
// phrases, ordinary prose, quoted or embedded assignment examples with benign
// values, fixtures, partial keys and short or placeholder values — is allowed by
// design: a false refusal costs as much as a missed guess.
//
// The pre-tool arm (PreToolUse) refuses only a shell command or file read whose
// single purpose is to show a secret: one short table of three groups (commands
// that print a credential, blanket environment dumps, and files that hold only
// credentials, private keys or environment values), each naming what would be shown
// and the safe form. A quoted mention and a value passed on without being shown are
// allowed by design; a viewer or filter at the end of a pipe shows a private file.
//
// The PostToolUse arm reads a tool result instead: it never refuses, names the kind
// on one line without the value, and on a host whose hook may replace the output
// sends the result with the value redacted.
//
// All arms return labels and guidance, never printing or logging a value.

import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, posix } from "node:path";
import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";
import { responseText } from "./local-rules.ts";
import { MAX_BYTES } from "./injection.ts";
import { ENV_SECRET_NAMES, JWT_THREE_PART, PEM_BEGIN, PEM_END, RAW_TOKEN_PATTERNS, URL_CREDS, URL_TRAILING_PUNCTUATION, URL_WITH_CREDS } from "../redact.ts";
import { awsKeyWriteNote } from "./aws-key-write.ts";
import { resolveParentSegments } from "./real-path.ts";
import { keyFoldersUnder, landingPath, namedFileKind, privateFileKind, type PrivateFileKind } from "./private-files.ts";
import { indirectRead, isInterpreter, searchToolRead, withoutExclusions, type IndirectRead, type InnerCommand } from "./indirect-readers.ts";
import {
  COMMAND_PREFIXES,
  GLOB_CHARS,
  PREFIX_VALUE_OPTIONS,
  RESERVED_WORDS,
  SUBSTITUTION,
  commandOf,
  expandedSegments,
  inlineShellPrograms,
  printsFileContent,
  readCommandsLenient,
  shellSegmentsWithStructure,
  takesPatternOrScript,
  type ShellCommand,
  type ShellStructure,
} from "./shell.ts";

export const MIN_BYTES = 8;

const NOT_A_SECRET: Record<string, true> = {
  true: true, false: true, yes: true, no: true, on: true, off: true, development: true, production: true,
  staging: true, test: true, local: true, localhost: true, debug: true, info: true, warn: true, error: true,
  "utf-8": true, utf8: true, postgres: true, mysql: true, sqlite: true, redis: true, memory: true,
};
const PUBLIC_KEY = /(public|publishable|anon[_-]?key|_pub$|client[_-]?id)/i;
const PLACEHOLDER_WORDS: ReadonlySet<string> = new Set([
  "changeme", "change_me", "change-me", "replace", "placeholder", "example", "dummy", "sample", "todo", "tbd",
  "none", "null", "nil", "n/a", "na", "...", "password", "passwd", "passphrase", "secret", "token", "pwd", "pass",
]);
const PLACEHOLDER_PREFIXES: ReadonlyArray<string> = ["your", "my", "some", "the"];
const PLACEHOLDER_SEPARATORS = "_-";
const PLACEHOLDER_SUFFIXES: ReadonlySet<string> = new Set([
  "password", "secret", "token", "key", "api_key", "apikey", "api-key", "value", "here",
]);

const TOKEN_PREFIX_BODIES: ReadonlyArray<readonly [RegExp, number]> = [
  [/^gh[pousr]_/, 16],
  [/^github_pat_/, 16],
  [/^sk_(?:live|test)_/, 16],
  [/^sk-proj-/, 16],
  [/^sk-/, 16],
  [/^AKIA/, 16],
  [/^xox[baprs]-/, 10],
];
const ENV_KEY = /^(?:export[ \t]+)?([A-Z][A-Z0-9_]*)$/;
const ENV_VALUE_FORBIDDEN = /[\s"'`]/;


const BARE_PATH = /^(\/|~\/|\.\/|[a-z]:\\)/i;

function providerTokenBody(value: string): { body: string; minimumBody: number } | undefined {
  for (const [prefix, minimumBody] of TOKEN_PREFIX_BODIES) {
    const match = prefix.exec(value);
    if (match) return { body: value.slice(match[0].length), minimumBody };
  }
  return undefined;
}

function isProviderTokenPlaceholder(value: string): boolean {
  const token = providerTokenBody(value);
  if (token === undefined) return false;
  if (token.body.length < token.minimumBody) return true;
  if (/^x+$/i.test(token.body)) return true;
  if (/example|placeholder|redacted|your/i.test(token.body)) return true;
  return new Set(token.body.replace(/[^A-Za-z0-9]/g, "")).size < 4;
}

function isRepeatedCharacter(value: string, character: string): boolean {
  return value.length > 0 && value === character.repeat(value.length);
}

function isPrefixedPlaceholder(lower: string): boolean {
  for (const prefix of PLACEHOLDER_PREFIXES) {
    if (!lower.startsWith(prefix)) continue;
    const rest = lower.slice(prefix.length);
    if (rest.length < 2 || !PLACEHOLDER_SEPARATORS.includes(rest.charAt(0))) continue;
    if (PLACEHOLDER_SUFFIXES.has(rest.slice(1))) return true;
  }
  return false;
}

function isWrappedPlaceholder(value: string): boolean {
  if (value.length < 2) return false;
  return "<${".includes(value.charAt(0)) && ">}".includes(value.charAt(value.length - 1));
}

function isPlaceholderWord(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    PLACEHOLDER_WORDS.has(lower) ||
    (lower.length >= 3 && isRepeatedCharacter(lower, "x")) ||
    isRepeatedCharacter(value, "*") ||
    isPrefixedPlaceholder(lower) ||
    isWrappedPlaceholder(value) ||
    lower.endsWith("here")
  );
}

function isPlaceholder(value: string): boolean {
  return (
    isPlaceholderWord(value) ||
    isProviderTokenPlaceholder(value) ||
    value.endsWith("...") ||
    value.endsWith("…") ||
    value.endsWith("•")
  );
}

function isUsableValue(value: string): boolean {
  return (
    value.length > 0 &&
    !/^\d+$/.test(value) &&
    new TextEncoder().encode(value).length >= MIN_BYTES &&
    !isPlaceholder(value) &&
    !BARE_PATH.test(value) &&
    !NOT_A_SECRET[value.toLowerCase()]
  );
}

function isEnvSecretKey(key: string): boolean {
  return ENV_SECRET_NAMES.some((name) => key === name || key.endsWith(`_${name}`));
}

function trimDashEdges(text: string): string {
  return text.replace(/^-/, "").replace(/-$/, "");
}

export function slug(text: string): string {
  return (
    trimDashEdges(text.replace(/[^a-zA-Z0-9]+/g, "-"))
      .toLowerCase()
      .slice(0, 48) || "value"
  );
}

function labelFor(key: string): string {
  return slug("prompt-" + trimDashEdges(key.toLowerCase().replace(/[\s_-]+/g, "-")));
}

function stripTrailingUrlPunctuation(url: string): string {
  let end = url.length;
  while (end > 0 && URL_TRAILING_PUNCTUATION.includes(url.charAt(end - 1))) end -= 1;
  return url.slice(0, end);
}

function envAssignment(rawLine: string): { key: string; value: string } | undefined {
  const line = rawLine.trim();
  const commentAt = line.search(/[ \t]#/);
  const code = (commentAt === -1 ? line : line.slice(0, commentAt)).trimEnd();
  const equalsAt = code.indexOf("=");
  if (equalsAt === -1) return undefined;
  const keyMatch = ENV_KEY.exec(code.slice(0, equalsAt).trimEnd());
  if (keyMatch === null) return undefined;
  const value = code.slice(equalsAt + 1).trimStart();
  if (value === "" || ENV_VALUE_FORBIDDEN.test(value)) return undefined;
  return { key: keyMatch[1] ?? "", value };
}

function rawTokens(prompt: string): Array<{ index: number; token: string }> {
  const found: Array<{ index: number; token: string }> = [];
  for (const pattern of RAW_TOKEN_PATTERNS) {
    for (const match of prompt.matchAll(pattern)) {
      found.push({ index: match.index ?? 0, token: match[0] });
    }
  }
  return found.sort((left, right) => left.index - right.index);
}

export type Candidates = {
  /** Exact values with a clean boundary: a label for the thing, never the value. */
  auto: Array<{ value: string; label: string }>;
};

/** Scan a prompt for the three high-confidence secret shapes. Values are
 *  returned to the caller for handling, never printed or logged by this module. */
export function candidates(prompt: string): Candidates {
  const auto: Candidates["auto"] = [];
  const seen = new Set<string>();
  const add = (value: string, label: string): void => {
    if (seen.has(value)) return;
    seen.add(value);
    auto.push({ value, label });
  };

  for (const rawLine of prompt.split("\n")) {
    const assignment = envAssignment(rawLine);
    if (assignment === undefined) continue;
    const { key, value } = assignment;
    if (!isEnvSecretKey(key) || PUBLIC_KEY.test(key) || !isUsableValue(value)) continue;
    if (URL_CREDS.test(value)) continue;
    add(value, labelFor(key));
  }

  for (const match of prompt.matchAll(URL_WITH_CREDS)) {
    const url = stripTrailingUrlPunctuation(match[0]);
    const creds = URL_CREDS.exec(url);
    const password = creds?.groups?.pw ?? "";
    if (!creds || !isUsableValue(password)) continue;
    add(url, labelFor("credential url"));
    seen.add(password);
  }

  for (const { token } of rawTokens(prompt)) {
    if (seen.has(token)) continue;
    if (isProviderTokenPlaceholder(token)) continue;
    add(token, "raw token");
  }

  return { auto };
}

type SecretDumpDenial = {
  readonly what: string;
  readonly safe: string;
};

type CredentialCommandRule = SecretDumpDenial & {
  readonly command: string;
  readonly words: readonly (readonly string[])[];
  /** Flags that make the command print the credential; `=false`, `=0` and `=f` turn one off. */
  readonly dumpFlags?: readonly string[];
  /** The dump flags whose value goes to stderr, so redirecting stdout does not hide it. */
  readonly stderrFlags?: readonly string[];
  /** Short flags that take a value: in a group such as `-awill`, the letters after one
   *  are its value, not more flags. */
  readonly valueFlagLetters?: string;
  /** Flags after the table words that mean usage rather than a dump. */
  readonly helpFlags?: readonly string[];
  /** Argument words that mean the command writes or deletes instead of listing. */
  readonly unless?: readonly string[];
};

type CredentialFileRule = SecretDumpDenial & {
  readonly path: string;
};

/** The one table of secret-dump rules: three groups and no more. Group 1 lists
 *  commands whose purpose is to print a credential; group 2 the blanket environment
 *  dumps; group 3 the files that hold only credentials. Every row names what would
 *  be shown and the safe form to use instead. */
const SECRET_DUMP_RULES: {
  readonly commands: readonly CredentialCommandRule[];
  readonly environment: {
    readonly env: SecretDumpDenial;
    readonly printenv: SecretDumpDenial;
    readonly printenvName: SecretDumpDenial;
    readonly exportPrint: SecretDumpDenial;
    readonly set: SecretDumpDenial;
  };
  readonly files: readonly CredentialFileRule[];
} = {
  commands: [
    {
      command: "gh",
      words: [["auth", "token"]],
      helpFlags: ["--help"],
      what: "`gh auth token` would print your GitHub token into this conversation.",
      safe: "Use `gh auth status` to see the signed-in account, or let gh read its store for commands such as `gh api user`.",
    },
    {
      command: "gh",
      words: [["auth", "status"]],
      dumpFlags: ["--show-token", "-t"],
      valueFlagLetters: "h",
      helpFlags: ["--help"],
      what: "`gh auth status --show-token` would print your GitHub token into this conversation.",
      safe: "Use `gh auth status` without `--show-token` to see the account and token state only.",
    },
    {
      command: "gh",
      words: [["auth", "git-credential"]],
      helpFlags: ["--help"],
      what: "`gh auth git-credential` would print your GitHub credential into this conversation.",
      safe: "Use `gh auth status` to check the login, and let git call gh itself through its credential helper.",
    },
    {
      command: "security",
      words: [["find-generic-password"]],
      dumpFlags: ["-w", "-g"],
      stderrFlags: ["-g"],
      valueFlagLetters: "acCDGjls",
      what: "`security find-generic-password -w` or `-g` would print a stored password into this conversation.",
      safe: "Use `security find-generic-password` without `-w` or `-g` to see the item's metadata only.",
    },
    {
      command: "security",
      words: [["find-internet-password"]],
      dumpFlags: ["-w", "-g"],
      stderrFlags: ["-g"],
      valueFlagLetters: "acCdDjlpPrst",
      what: "`security find-internet-password -w` or `-g` would print a stored password into this conversation.",
      safe: "Use `security find-internet-password` without `-w` or `-g` to see the item's metadata only.",
    },
    {
      command: "doctl",
      words: [["auth", "token"]],
      what: "`doctl auth token` would print your DigitalOcean token into this conversation.",
      safe: "Use `doctl account get` to see the account, or let doctl use its own stored token.",
    },
    {
      command: "flyctl",
      words: [["auth", "token"]],
      what: "`flyctl auth token` would print your Fly.io token into this conversation.",
      safe: "Use `flyctl auth whoami` to see the account, or let flyctl use its own stored token.",
    },
    {
      command: "fastly",
      words: [["auth", "token"]],
      what: "`fastly auth token` would print your Fastly token into this conversation.",
      safe: "Use `fastly whoami` to see the account, or let fastly use its own stored token.",
    },
    {
      command: "railway",
      words: [["variables"], ["variable", "list"], ["variables", "list"], ["variable", "ls"], ["variables", "ls"]],
      unless: ["--set", "set", "--delete", "delete", "--remove", "remove", "--unset", "unset"],
      what: "`railway variables` would print your project variables into this conversation.",
      safe: "Use `railway status` or the Railway dashboard to check the project without printing the values.",
    },
  ],
  environment: {
    env: {
      what: "`env` would print the whole environment into this conversation.",
      safe: "Use `env NAME=value command` to run one command with one variable, or `printenv NAME` to print one non-secret variable.",
    },
    printenv: {
      what: "`printenv` would print the whole environment into this conversation.",
      safe: "Use `printenv NAME` to print one non-secret variable, or `env NAME=value command` to pass one to a command.",
    },
    printenvName: {
      what: "`printenv NAME` would print a secret-named variable into this conversation.",
      safe: "Use the command that needs the variable without printing it; non-secret names such as `printenv PATH` stay allowed.",
    },
    exportPrint: {
      what: "`export` alone or `export -p` would print every exported variable into this conversation.",
      safe: "Use `printenv NAME` to read one non-secret variable, or let the command that needs the value read it.",
    },
    set: {
      what: "`set` would print every shell variable into this conversation.",
      safe: "Use `set -e` for shell options, or name the one variable you need instead of dumping the environment.",
    },
  },
  files: [
    {
      path: "~/.aws/credentials",
      what: "Reading ~/.aws/credentials would print AWS credentials into this conversation.",
      safe: "Use `aws sts get-caller-identity` or a named profile without printing the keys.",
    },
    {
      path: "~/.config/gh/hosts.yml",
      what: "Reading ~/.config/gh/hosts.yml would print GitHub credentials into this conversation.",
      safe: "Use `gh auth status` to see the account without the token.",
    },
    {
      path: "~/.codex/auth.json",
      what: "Reading ~/.codex/auth.json would print Codex credentials into this conversation.",
      safe: "Let Codex use its own stored login; do not print the file.",
    },
    {
      path: "~/.local/share/opencode/auth.json",
      what: "Reading ~/.local/share/opencode/auth.json would print OpenCode credentials into this conversation.",
      safe: "Let OpenCode use its own stored login; do not print the file.",
    },
    {
      path: "~/.netrc",
      what: "Reading ~/.netrc would print stored logins into this conversation.",
      safe: "Let the tool use the login (for example `curl --netrc`) without printing the file.",
    },
    {
      path: "~/.npmrc",
      what: "Reading ~/.npmrc would print registry tokens into this conversation.",
      safe: "Use `npm config get registry` or let npm read the file; do not print it.",
    },
    {
      path: "~/.docker/config.json",
      what: "Reading ~/.docker/config.json would print Docker credentials into this conversation.",
      safe: "Use `docker info` or `docker logout` and let Docker read the file; do not print it.",
    },
  ],
};

const SHELL_TOOLS = /^(Bash|PowerShell|shell|command)$/;
const ASSIGNMENT_VERBS = new Set(["export", "declare", "typeset", "local", "readonly"]);
const DISPLAY_VERBS = new Set([
  "echo", "printf", "print", "write-output", "write-host", "out-host",
  "cat", "tee", "base64", "xxd", "od", "strings", "less", "more", "head", "tail",
]);

function programName(word: string): string {
  return basename(word.replaceAll("\\", "/")).replace(/\.exe$/i, "").toLowerCase();
}

function secretDumpResult(denial: SecretDumpDenial): GuardResult {
  return { deny: true, reason: `${denial.what} ${denial.safe}` };
}

function normaliseCommandText(command: string, isPowerShell: boolean): string {
  if (!isPowerShell) return command;
  return command.replace(/`(.)/gs, "$1").replaceAll("\\", "/");
}

function commandsOf(command: string): { commands: ShellCommand[]; structure: ShellStructure } {
  const parsed = shellSegmentsWithStructure(command);
  if (parsed === null) {
    const commands = readCommandsLenient(command);
    return { commands, structure: { frames: [], containers: commands.map(() => null), heredocSegments: new Set() } };
  }
  const expanded = expandedSegments(command);
  const commands = parsed.segments.map((segment, index) => commandOf(segment, expanded[index] ?? segment.text));
  return { commands, structure: parsed.structure };
}

function matchesFlagValue(arg: string, flag: string): boolean {
  if (arg === flag) return true;
  if (!arg.startsWith(`${flag}=`)) return false;
  const value = arg.slice(flag.length + 1).toLowerCase();
  return value !== "false" && value !== "0" && value !== "f";
}

/** Where the rule's words end among the arguments. Before each word, a non-option right after
 *  a flag may be that flag's value (`gh --hostname x auth token`), so it is passed over. */
function wordsEndAt(words: readonly string[], args: readonly string[]): number | undefined {
  let at = 0;
  for (const expected of words) {
    for (; at < args.length && args[at] !== expected; at += 1) {
      const isOption = args[at]!.startsWith("-") && args[at]!.length > 1;
      const followsFlag = args[at - 1]?.startsWith("-") === true && !args[at - 1]!.includes("=");
      if (!isOption && !followsFlag) return undefined;
    }
    if (at >= args.length) return undefined;
    at += 1;
  }
  return at - 1;
}

function ruleWordsEndAt(rule: CredentialCommandRule, args: readonly string[]): number | undefined {
  for (const words of rule.words) {
    const end = wordsEndAt(words, args);
    if (end !== undefined) return end;
  }
  return undefined;
}

const DEFAULT_HELP_FLAGS: readonly string[] = ["--help", "-h"];

function hasHelpAfter(rule: CredentialCommandRule, args: readonly string[], from: number): boolean {
  const flags = rule.helpFlags ?? DEFAULT_HELP_FLAGS;
  return args.slice(from + 1).some((arg) => flags.includes(arg));
}

/** The dump flags an argument turns on: itself, or each one in a group such as `-gs`. */
function dumpFlagsIn(rule: CredentialCommandRule, arg: string): string[] {
  const flags = rule.dumpFlags ?? [];
  if (!/^-[A-Za-z]{2,}$/.test(arg)) return flags.filter((flag) => matchesFlagValue(arg, flag));
  const found: string[] = [];
  for (const letter of arg.slice(1)) {
    if (flags.includes(`-${letter}`)) found.push(`-${letter}`);
    if (rule.valueFlagLetters?.includes(letter)) break;
  }
  return found;
}

type SecretStreams = { readonly isOnStdout: boolean; readonly isOnStderr: boolean };

/** Which of the command's streams would carry the secret, or undefined when neither does. */
function dumpedStreams(rule: CredentialCommandRule, args: readonly string[], from: number): SecretStreams | undefined {
  if (rule.dumpFlags === undefined) return { isOnStdout: true, isOnStderr: false };
  const found = args.slice(from + 1).flatMap((arg) => dumpFlagsIn(rule, arg));
  if (found.length === 0) return undefined;
  const isStderrFlag = (flag: string) => rule.stderrFlags?.includes(flag) === true;
  return { isOnStdout: found.some((flag) => !isStderrFlag(flag)), isOnStderr: found.some(isStderrFlag) };
}

function skippedWriteForm(rule: CredentialCommandRule, args: readonly string[]): boolean {
  if (rule.unless === undefined) return false;
  return args.some((arg) => rule.unless?.some((word) => arg === word || arg.startsWith(`${word}=`)));
}

type ShownSecret = SecretStreams & { readonly denial: SecretDumpDenial; readonly isShownByFilters?: boolean };

function credentialCommand(verb: string, args: readonly string[]): ShownSecret | undefined {
  for (const rule of SECRET_DUMP_RULES.commands) {
    if (rule.command !== verb || skippedWriteForm(rule, args)) continue;
    const wordsEnd = ruleWordsEndAt(rule, args);
    if (wordsEnd === undefined || hasHelpAfter(rule, args, wordsEnd)) continue;
    const streams = dumpedStreams(rule, args, wordsEnd);
    if (streams !== undefined) return { denial: rule, ...streams };
  }
  return undefined;
}

function nonOptionOperands(args: readonly string[]): string[] {
  const operands: string[] = [];
  let optionsEnded = false;
  for (const arg of args) {
    if (!optionsEnded && arg === "--") {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && arg.startsWith("-") && arg.length > 1) continue;
    operands.push(arg);
  }
  return operands;
}

function isLookupCommand(words: readonly string[]): boolean {
  let index = 0;
  while (index < words.length) {
    const word = words[index]!;
    if (RESERVED_WORDS.has(word) || /^[A-Za-z_]\w*\+?=/.test(word)) {
      index += 1;
      continue;
    }
    const name = programName(word);
    if (name === "command") {
      let at = index + 1;
      while (at < words.length && words[at]!.startsWith("-") && words[at] !== "--") {
        if (/^-[A-Za-z]*[vV]/.test(words[at]!)) return true;
        at += 1;
      }
      index = at;
      continue;
    }
    if (!COMMAND_PREFIXES.has(name)) return false;
    index += 1;
    while (index < words.length && /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[smhd]?$)/.test(words[index]!)) {
      index += PREFIX_VALUE_OPTIONS[name]?.test(words[index]!) ? 2 : 1;
    }
  }
  return false;
}

function isBareEnvDump(words: readonly string[]): boolean {
  let index = 0;
  let sawEnv = false;
  while (index < words.length) {
    const word = words[index]!;
    if (RESERVED_WORDS.has(word) || /^[A-Za-z_]\w*\+?=/.test(word)) {
      index += 1;
      continue;
    }
    const name = programName(word);
    if (name === "env") {
      sawEnv = true;
      index += 1;
      let hasSplitString = false;
      let hasHelp = false;
      while (index < words.length && /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[smhd]?$)/.test(words[index]!)) {
        const option = words[index]!;
        if (option === "--help" || option === "--version") hasHelp = true;
        if (option === "-S" || option.startsWith("--split-string")) hasSplitString = true;
        index += PREFIX_VALUE_OPTIONS["env"]?.test(option) ? 2 : 1;
      }
      if (hasSplitString || hasHelp) return false;
      if (index < words.length) {
        if (programName(words[index]!) === "env") continue;
        return false;
      }
      return sawEnv;
    }
    if (!COMMAND_PREFIXES.has(name)) return false;
    index += 1;
    while (index < words.length && /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[smhd]?$)/.test(words[index]!)) {
      index += PREFIX_VALUE_OPTIONS[name]?.test(words[index]!) ? 2 : 1;
    }
  }
  return false;
}

function isSecretEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  return upper !== "PWD" && isEnvSecretKey(upper) && !PUBLIC_KEY.test(name);
}

function environmentRule(command: ShellCommand): SecretDumpDenial | undefined {
  const values = command.plain.map((word) => word.value);
  if (isBareEnvDump(values)) return SECRET_DUMP_RULES.environment.env;
  const verb = programName(values[command.verbIndex] ?? "");
  const args = command.args.map((word) => word.value);
  if (verb === "printenv") {
    if (args[0] === "--help" || args[0] === "-h" || args[0] === "--version") return undefined;
    const operands = nonOptionOperands(args);
    if (operands.length === 0) return SECRET_DUMP_RULES.environment.printenv;
    if (operands.some(isSecretEnvName)) return SECRET_DUMP_RULES.environment.printenvName;
    return undefined;
  }
  if (verb === "export") {
    if (args.length === 0) return SECRET_DUMP_RULES.environment.exportPrint;
    const prints = args.some((arg) => arg === "-p" || /^-[A-Za-z]*p[A-Za-z]*$/.test(arg));
    if (!prints) return undefined;
    const operands = nonOptionOperands(args);
    if (operands.length === 0 || operands.some(isSecretEnvName)) return SECRET_DUMP_RULES.environment.exportPrint;
    return undefined;
  }
  if (verb === "set" && args.length === 0) return SECRET_DUMP_RULES.environment.set;
  return undefined;
}

function homeDirectory(): string {
  return homedir().replaceAll("\\", "/").replace(/\/+$/, "");
}

function homeFileKey(path: string): string {
  return posix.normalize(`${homeDirectory()}${path.slice(1)}`).toLowerCase();
}

function absolutePath(rawPath: string, cwd: string): string {
  let value = rawPath.trim();
  if (value.length === 0) return "";
  value = value.replaceAll("\\", "/");
  const home = homeDirectory();
  if (value === "~" || value.startsWith("~/")) value = `${home}${value.slice(1)}`;
  else {
    value = value
      .replace(/^\$\{HOME\}(?=\/|$)/i, home)
      .replace(/^\$HOME(?=\/|$)/i, home)
      .replace(/^\$\{?env:(?:HOME|USERPROFILE)\}?(?=\/|$)/i, home)
      .replace(/^%USERPROFILE%(?=\/|$)/i, home);
  }
  return resolveParentSegments(value, cwd.replaceAll("\\", "/")).replaceAll("\\", "/");
}

function credentialFileRule(rawPath: string, cwd: string): CredentialFileRule | undefined {
  const path = absolutePath(rawPath, cwd);
  if (path === "") return undefined;
  // The landing path too, so a link under another name is still the credential file.
  const keys = [path.toLowerCase(), landingPath(path).toLowerCase()];
  return SECRET_DUMP_RULES.files.find((rule) => keys.includes(homeFileKey(rule.path)));
}

/** Larger than any real environment file; past it the values are not checked, only refused. */
const MAX_ENV_FILE_BYTES = 64 * 1024;
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*(?:=|:\s)(.*)$/;

function envLineValue(rest: string): string {
  const text = rest.trim();
  const quote = text.charAt(0);
  if (quote === '"' || quote === "'") {
    const closing = text.indexOf(quote, 1);
    return closing === -1 ? text.slice(1) : text.slice(1, closing);
  }
  return text.startsWith("#") ? "" : text.replace(/\s+#.*$/, "");
}

const TEST_VALUE = /placeholder|changeme|example|dummy|sample|redacted|localhost|127\.0\.0\.1|example\.(?:com|invalid|test)|\.invalid\b|\.test\b/i;

/** A value a fixture uses: a placeholder, a local address, an email, a flag, or a short
 *  string with no provider-token prefix. A known token prefix is never a test value. */
function isTestValue(value: string): boolean {
  if (isPlaceholder(value) || TEST_VALUE.test(value) || NOT_A_SECRET[value.toLowerCase()] === true) return true;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return true;
  const token = providerTokenBody(value);
  if (token !== undefined) return isProviderTokenPlaceholder(value);
  return value.length < 20;
}

/** A private-key block whose body is an alphabet run, not key material. */
function isSyntheticKeyLine(line: string): boolean {
  const body = line.replace(/^MII/i, "");
  const letters = body.toLowerCase().replace(/[^a-z]/g, "");
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  const reversed = "zyxwvutsrqponmlkjihgfedcba";
  if (letters.length >= 8 && (alphabet.includes(letters) || reversed.includes(letters))) return true;
  return new Set(body).size < 8;
}

function hasRealPrivateKey(content: string): boolean {
  const blocks = content.match(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g) ?? [];
  return blocks.some((block) =>
    block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.includes("-----"))
      .some((line) => !isSyntheticKeyLine(line) && line.length >= 16),
  );
}

/** An environment file holds a shown secret only when a value is a real key, a provider
 *  token, or a secret-named value that is not a test value. A port, a local address, a
 *  placeholder and a short fixture do not count. */
function withoutSyntheticKeys(content: string): string {
  return content.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, (block) =>
    hasRealPrivateKey(block) ? block : "",
  );
}

function isPemMarker(value: string): boolean {
  return /-----BEGIN [^-]*PRIVATE KEY-----/.test(value) || /-----END [^-]*PRIVATE KEY-----/.test(value);
}

function envContentHoldsValues(content: string): boolean {
  if (hasRealPrivateKey(content)) return true;
  const stripped = withoutSyntheticKeys(content);
  if (candidates(stripped).auto.some((candidate) => !isTestValue(candidate.value))) return true;
  return stripped.split("\n").some((line) => {
    const [, key = "", rest = ""] = ENV_LINE.exec(line) ?? [];
    const value = envLineValue(rest);
    if (value === "" || isTestValue(value) || isPemMarker(value) || isSyntheticKeyLine(value)) return false;
    return isEnvSecretKey(key.toUpperCase()) && !PUBLIC_KEY.test(key) && isUsableValue(value);
  });
}

function envFileHoldsValues(path: string): boolean {
  try {
    const stats = statSync(path);
    // A pipe or a device would block the hook, and an oversized file is not read to the end.
    if (!stats.isFile() || stats.size > MAX_ENV_FILE_BYTES) return true;
    return envContentHoldsValues(readFileSync(path, "utf8"));
  } catch {
    return true; // a file that exists and cannot be checked is not proven empty
  }
}

/** Where the paths of a command line can be relative to: the session's folder and every
 *  folder a `cd` on the line names. */
type Bases = { readonly folders: readonly string[]; readonly hasUnknownFolder: boolean };

/** Bounds the work a line full of `cd` can ask of the hook. */
const MAX_BASE_FOLDERS = 8;

function basesAfterCd(bases: Bases, target: string): Bases {
  if (target === "-" || /[$`*?]/.test(target)) return { ...bases, hasUnknownFolder: true };
  const moved = bases.folders.map((folder) => absolutePath(target, folder));
  return { ...bases, folders: [...new Set([...bases.folders, ...moved])].slice(0, MAX_BASE_FOLDERS) };
}

/** Both spellings of one path are judged, and the strictest kind wins: `.env.example`
 *  linked to `.env` is the `.env`. */
const STRICTEST_FIRST: readonly PrivateFileKind[] = ["ssh-key", "gnupg-key", "env-file", "env-example"];

function privatePathKind(path: string, bases: Bases): PrivateFileKind | undefined {
  const landing = landingPath(path);
  const kinds = [privateFileKind(path), privateFileKind(landing)];
  const kind = STRICTEST_FIRST.find((candidate) => kinds.includes(candidate));
  if (kind !== "env-file" && kind !== "env-example") return kind;
  // A glob names files the guard has not read.
  if (GLOB_CHARS.test(basename(path))) return kind === "env-file" ? kind : undefined;
  if (!existsSync(landing)) return kind === "env-file" && bases.hasUnknownFolder ? kind : undefined;
  return envFileHoldsValues(landing) ? kind : undefined;
}

const PRIVATE_FILE_DENIALS: Record<PrivateFileKind, (shown: string) => SecretDumpDenial> = {
  "ssh-key": (shown) => ({
    what: `Reading ${shown} would print a private SSH key into this conversation.`,
    safe: "Let ssh and git use the key themselves; `~/.ssh/config`, `known_hosts` and `.pub` files stay readable, and `ssh-add -l` lists the loaded keys.",
  }),
  "gnupg-key": (shown) => ({
    what: `Reading ${shown} would print private GnuPG key material into this conversation.`,
    safe: "Let git and gpg use the key themselves; `.conf` files stay readable, and `gpg --list-secret-keys` shows which keys exist.",
  }),
  "env-file": (shown) => ({
    what: `Reading ${shown} would print its environment values into this conversation.`,
    safe: "Let the program that needs the values load the file; read `.env.example` for the names, or ask the person.",
  }),
  "env-example": (shown) => ({
    what: `Reading ${shown} would print a real secret that this example file holds.`,
    safe: "Ask the person to replace the value with a placeholder and rotate the secret.",
  }),
};

/** A git pathspec that leaves the file out is a name, not a read. `:!.env` and an exclude magic path are names. */
function isExclusionPath(rawPath: string): boolean {
  return /^:(?:\([^)]*exclude[^)]*\)|[/]*[!^])/.test(rawPath);
}

function privateFileDenial(rawPath: string, bases: Bases): SecretDumpDenial | undefined {
  if (isExclusionPath(rawPath)) return undefined;
  for (const folder of bases.folders) {
    const path = absolutePath(rawPath, folder);
    if (path === "") return undefined;
    const kind = privatePathKind(path, bases);
    if (kind !== undefined) return PRIVATE_FILE_DENIALS[kind](rawPath);
  }
  return undefined;
}

type OptionSyntax = {
  /** Short options that take a value, attached or as the next word. */
  readonly valueLetters: string;
  /** The ones among them that supply the pattern or script. */
  readonly patternLetters: string;
};

const GREP_OPTIONS: OptionSyntax = { valueLetters: "efABCmdD", patternLetters: "ef" };
const OPTION_SYNTAX: Readonly<Record<string, OptionSyntax>> = {
  grep: GREP_OPTIONS,
  egrep: GREP_OPTIONS,
  fgrep: GREP_OPTIONS,
  zgrep: GREP_OPTIONS,
  rg: { valueLetters: "efABCmtTgEMj", patternLetters: "ef" },
  ag: { valueLetters: "ABCmG", patternLetters: "" },
  sed: { valueLetters: "ef", patternLetters: "ef" },
  awk: { valueLetters: "fFv", patternLetters: "f" },
  jq: { valueLetters: "f", patternLetters: "f" },
};
/** Long options whose value is the next word, with how many words it takes. */
const LONG_VALUE_WORDS: Readonly<Record<string, number>> = {
  "--regexp": 1, "--file": 1, "--type": 1, "--type-not": 1, "--glob": 1, "--max-count": 1, "--max-depth": 1,
  "--context": 1, "--after-context": 1, "--before-context": 1, "--encoding": 1, "--indent": 1,
  "--arg": 2, "--argjson": 2,
};
const POWERSHELL_PATH_OPTION = /^-(?:path|literalpath)$/;
const POWERSHELL_VALUE_OPTION = /^-(?:pattern|context|encoding|include|exclude)$/;

type ReaderArguments = { readonly files: readonly string[]; readonly options: readonly string[] };

/** The words a reader opens as files and the options it was given. A search or script program
 *  takes its pattern first, unless an option already supplied it. */
function readerArguments(verb: string, args: readonly string[]): ReaderArguments {
  if (!takesPatternOrScript(verb)) return { files: args, options: [] };
  const isPowerShell = verb === "select-string" || verb === "sls";
  const syntax = OPTION_SYNTAX[verb] ?? { valueLetters: "", patternLetters: "" };
  const positionals: string[] = [];
  const namedFiles: string[] = [];
  const options: string[] = [];
  let hasPatternOption = false;
  let at = 0;
  for (; at < args.length && args[at] !== "--"; at += 1) {
    const arg = args[at]!;
    if (!arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
    } else if (isPowerShell) {
      const name = arg.toLowerCase();
      options.push(name);
      if (POWERSHELL_PATH_OPTION.test(name)) {
        at += 1;
        namedFiles.push(args[at] ?? "");
      } else if (POWERSHELL_VALUE_OPTION.test(name)) {
        hasPatternOption ||= name === "-pattern";
        at += 1;
      }
    } else if (arg.startsWith("--")) {
      const [name = "", attached] = arg.split("=", 2);
      options.push(name);
      hasPatternOption ||= name === "--regexp" || name === "--file";
      if (attached === undefined) at += LONG_VALUE_WORDS[name] ?? 0;
    } else {
      for (let letterAt = 1; letterAt < arg.length; letterAt += 1) {
        const letter = arg[letterAt]!;
        options.push(`-${letter}`);
        if (!syntax.valueLetters.includes(letter)) continue;
        hasPatternOption ||= syntax.patternLetters.includes(letter);
        if (letterAt === arg.length - 1) at += 1;
        break;
      }
    }
  }
  positionals.push(...args.slice(at + 1));
  return { files: [...(hasPatternOption ? positionals : positionals.slice(1)), ...namedFiles], options };
}

function readTargets(verb: string, args: readonly string[], reads: readonly string[]): readonly string[] {
  if (verb === "tee" || !printsFileContent(verb, args)) {
    // `$(<file)` has no program: the shell itself prints the file.
    return verb === "tee" || verb === "" ? reads : [];
  }
  return [...readerArguments(verb, args).files, ...reads];
}

/** A sed substitution that deletes everything after "=" drops the value. One that keeps the match does not. */
function sedMasksValues(script: string): boolean {
  if (!script.startsWith("s") || script.length < 4) return false;
  const marker = script[1] ?? "";
  if (!"/=|#,".includes(marker)) return false;
  const parts = script.slice(2).split(marker);
  const pattern = parts[0] ?? "";
  const replacement = parts[1] ?? "";
  if (pattern !== "=.*" && pattern !== "=.+" && pattern !== "=") return false;
  return !replacement.includes("&") && !/\\[1-9]/.test(replacement);
}

function masksAssignmentValues(verb: string, args: readonly string[]): boolean {
  return verb === "sed" && args.some((arg) => sedMasksValues(arg));
}

function credentialFileDenial(
  verb: string,
  args: readonly string[],
  reads: readonly string[],
  cwd: string,
): SecretDumpDenial | undefined {
  if (verb === "" || isSilentSearch(verb, args) || masksAssignmentValues(verb, args)) return undefined;
  for (const target of readTargets(verb, args, reads)) {
    const rule = credentialFileRule(target, cwd);
    if (rule !== undefined) return rule;
  }
  return undefined;
}

const SEARCH_VERBS = new Set(["grep", "egrep", "fgrep", "rg", "ag", "zgrep"]);
/** A search that answers with a status, a count or a file name prints none of the file. */
const SILENT_SEARCH_OPTION = /^(?:-[qcl]|--quiet|--silent|--count|--files-with(?:out)?-match(?:es)?)$/;

function isSilentSearch(verb: string, args: readonly string[]): boolean {
  if (!SEARCH_VERBS.has(verb)) return false;
  // `-L` lists file names everywhere but in rg, where it follows links and still prints.
  return readerArguments(verb, args).options.some((option) => SILENT_SEARCH_OPTION.test(option) || (option === "-L" && verb !== "rg"));
}

/** Programs that also print what they are given, watched for private files only. */
function isPrivatePrinter(verb: string, args: readonly string[]): boolean {
  return verb === "openssl" || (verb === "dd" && !args.some((arg) => arg.startsWith("of=")));
}

function privatePrinterTargets(verb: string, args: readonly string[], reads: readonly string[]): readonly string[] {
  if (!isPrivatePrinter(verb, args)) return [];
  const named = verb === "openssl"
    ? args.filter((_, at) => args[at - 1] === "-in")
    : args.filter((arg) => arg.startsWith("if=")).map((arg) => arg.slice(3));
  return [...named, ...reads];
}

function isRegularFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

/** A file read from history or an archive: the disk cannot say what it holds. */
function namedFileDenial(rawPath: string, bases: Bases): SecretDumpDenial | undefined {
  // A name that gives nothing away is still judged on disk, where the key folder and example rules apply.
  const kind = namedFileKind(rawPath);
  return kind === undefined ? privateFileDenial(rawPath, bases) : PRIVATE_FILE_DENIALS[kind](rawPath);
}

type Tree = NonNullable<IndirectRead["tree"]>;

/** A key folder inside a searched tree. `*.md` under the home folder asks for no key; no
 *  filter, `id_*` and `id_rsa` do. */
function reachedKeysDenial(root: string, path: string, names: readonly string[]): SecretDumpDenial | undefined {
  const keys = keyFoldersUnder(path).find(
    (folder) => names.length === 0 || names.some((name) => !name.startsWith("*") && privateFileKind(`${folder.path}/${name}`) !== undefined),
  );
  return keys === undefined ? undefined : PRIVATE_FILE_DENIALS[keys.kind](root);
}

function rootDenial(root: string, names: readonly string[], bases: Bases): SecretDumpDenial | undefined {
  const path = absolutePath(root, bases.folders[0]!);
  if (path === "") return undefined;
  // A file named where a folder is expected is read whatever the name filter says.
  const file = isRegularFile(path) ? privateFileDenial(root, bases) : undefined;
  const reached = file ?? reachedKeysDenial(root, path, names);
  if (reached !== undefined) return reached;
  if (names.length === 0) return privateFileDenial(root, bases);
  const folder = root.endsWith("/") ? root : `${root}/`;
  for (const name of names) {
    const denial = namedFileDenial(`${folder}${name}`, bases);
    if (denial !== undefined) return denial;
  }
  return undefined;
}

/** A search or an archive of whole folders. Without a name filter the folders themselves are
 *  judged; with one, only the files it can match. */
function treeDenial({ roots, names }: Tree, bases: Bases): SecretDumpDenial | undefined {
  for (const root of roots) {
    for (const folder of bases.folders) {
      const denial = rootDenial(root, names, { ...bases, folders: [folder] });
      if (denial !== undefined) return denial;
    }
  }
  return undefined;
}

function indirectDenial(read: IndirectRead, bases: Bases): SecretDumpDenial | undefined {
  const here = read.folder === undefined ? bases : basesAfterCd(bases, read.folder);
  for (const file of read.files) {
    const denial = privateFileDenial(file, here);
    if (denial !== undefined) return denial;
  }
  for (const file of read.named) {
    const denial = namedFileDenial(file, here);
    if (denial !== undefined) return denial;
  }
  for (const command of read.inner ?? []) {
    const denial = privateTargetsDenial(programName(command.verb), command.args, [], here);
    if (denial !== undefined) return denial;
  }
  return read.tree === undefined ? undefined : treeDenial(read.tree, here);
}

/** Whether a program `find` runs puts the files it is handed on the output. */
function isContentPrinter({ verb, args }: InnerCommand): boolean {
  const name = programName(verb);
  if (isSilentSearch(name, args)) return false;
  return printsFileContent(name, args) || isPrivatePrinter(name, args) || isInterpreter(name) || /^(?:ba|z|da)?sh$/.test(name);
}

function privateTargetsDenial(
  verb: string,
  written: readonly string[],
  reads: readonly string[],
  bases: Bases,
): SecretDumpDenial | undefined {
  const args = withoutExclusions(verb, written);
  if (isSilentSearch(verb, args)) return undefined;
  for (const target of [...readTargets(verb, args, reads), ...privatePrinterTargets(verb, args, reads)]) {
    const denial = privateFileDenial(target, bases);
    if (denial !== undefined) return denial;
  }
  return indirectDenial(indirectRead(verb, args, isContentPrinter), bases);
}

/** The host's own search tool prints matching lines, so it is judged like a search program. */
function searchToolDenial(input: Record<string, unknown>, cwd: string): SecretDumpDenial | undefined {
  const denial = indirectDenial(searchToolRead(input), { folders: [cwd], hasUnknownFolder: false });
  if (denial === undefined) return undefined;
  return { ...denial, safe: `${denial.safe} A search with output_mode "files_with_matches" or "count" stays allowed.` };
}

const GPG_EXPORT_DENIAL: SecretDumpDenial = {
  what: "`gpg --export-secret-keys` would print a private GnuPG key into this conversation.",
  safe: "Let git and gpg use the key themselves; `gpg --list-secret-keys` shows which keys exist.",
};

/** `-o file`, `-ofile`, `-ao file`, `--output file` and `--output=file`; `-r` and `-u` take
 *  the rest of their group as a value, so an `o` after them is not the output option. */
function gpgOutput(args: readonly string[]): string | undefined {
  for (const [at, arg] of args.entries()) {
    const attached = /^(?:--output=|-[^-ruo]*o)(.*)$/.exec(arg)?.[1];
    if (arg === "--output" || attached !== undefined) return attached || args[at + 1];
  }
  return undefined;
}

const TRANSCRIPT_OUTPUTS = new Set(["-", "/dev/stdout", "/dev/stderr", "/dev/tty", "/dev/fd/1", "/dev/fd/2"]);

function isSecretKeyExport(verb: string, args: readonly string[]): boolean {
  if (verb !== "gpg" && verb !== "gpg2") return false;
  const output = gpgOutput(args);
  const isWrittenToFile = output !== undefined && !TRANSCRIPT_OUTPUTS.has(output);
  return !isWrittenToFile && args.some((arg) => arg.startsWith("--export-secret-"));
}

function onStdout(denial: SecretDumpDenial | undefined): ShownSecret | undefined {
  return denial === undefined ? undefined : { denial, isOnStdout: true, isOnStderr: false };
}

/** A private file or key stays private through a pipe that only shows or filters it. */
function onStdoutThroughFilters(denial: SecretDumpDenial | undefined): ShownSecret | undefined {
  return denial === undefined ? undefined : { denial, isOnStdout: true, isOnStderr: false, isShownByFilters: true };
}

function commandSecret(command: ShellCommand, cwd: string, bases: Bases, isTestKeyExport: boolean): ShownSecret | undefined {
  const plainValues = command.plain.map((word) => word.value);
  if (isLookupCommand(plainValues)) return undefined;
  const verb = programName(plainValues[command.verbIndex] ?? "");
  const args = command.args.map((word) => word.value);
  const credential = credentialCommand(verb, args);
  if (credential !== undefined) return credential;
  const environment = environmentRule(command);
  if (environment !== undefined) return onStdout(environment);
  const reads = command.stdinReads.map((word) => word.value);
  const credentialFile = credentialFileDenial(verb, args, reads, cwd);
  if (credentialFile !== undefined) return onStdout(credentialFile);
  if (isSecretKeyExport(verb, args)) return isTestKeyExport ? undefined : onStdoutThroughFilters(GPG_EXPORT_DENIAL);
  return onStdoutThroughFilters(privateTargetsDenial(verb, args, reads, bases));
}

/** A key this same line just generated into a temporary GnuPG home is a fixture, not a stored key. */
function generatedTestKey(command: ShellCommand, line: string): boolean {
  const verb = programName(command.plain[command.verbIndex]?.value ?? "");
  if (verb !== "gpg" && verb !== "gpg2") return false;
  const args = command.args.map((word) => word.value);
  const generates = args.some((arg) => arg === "--quick-generate-key" || arg === "--gen-key" || arg.startsWith("--quick-gen-key"));
  return generates && /GNUPGHOME=(?:\/tmp\b|\$\{?TMPDIR\}?|\$\{?TMP\}?)/.test(line);
}

/** The command this one pipes into, or undefined when it pipes into none. */
function pipeTarget(commands: readonly ShellCommand[], structure: ShellStructure, index: number): number | undefined {
  const container = structure.containers[index] ?? null;
  for (let at = index + 1; at < commands.length; at += 1) {
    if (structure.heredocSegments.has(at)) continue;
    if ((structure.containers[at] ?? null) !== container) continue;
    return commands[at]!.segment.isAfterPipe ? at : undefined;
  }
  return undefined;
}

function placeholderWordIndex(command: ShellCommand, ordinal: number): number | null {
  let seen = 0;
  for (const [at, word] of command.plain.entries()) {
    const count = word.value.split(SUBSTITUTION).length - 1;
    if (count === 0) continue;
    if (ordinal < seen + count) return at;
    seen += count;
  }
  return null;
}

function substitutionPrinted(
  commands: readonly ShellCommand[],
  structure: ShellStructure,
  ownerIndex: number,
  ordinal: number,
  isShownByFilters: boolean,
): boolean {
  const owner = commands[ownerIndex]!;
  const isOwnerShown = (): boolean => isCommandShown(commands, structure, ownerIndex, isShownByFilters);
  const wordIndex = placeholderWordIndex(owner, ordinal);
  if (wordIndex === null) return isOwnerShown();
  if (wordIndex < owner.verbIndex) return false;
  if (wordIndex === owner.verbIndex) return isOwnerShown();
  const verb = programName(owner.plain[owner.verbIndex]?.value ?? "");
  if (ASSIGNMENT_VERBS.has(verb)) return false;
  if (!DISPLAY_VERBS.has(verb)) return false;
  return isOwnerShown();
}

/** A program that puts what it is piped back on its own output. */
function isFilter(command: ShellCommand): boolean {
  const words = command.plain.map((word) => word.value);
  const verb = programName(words[command.verbIndex] ?? "");
  const args = command.args.map((word) => word.value);
  // `xargs` with no program echoes what it reads.
  if (verb === "") return words.map(programName).includes("xargs");
  if (isSilentSearch(verb, args)) return false;
  return DISPLAY_VERBS.has(verb) || printsFileContent(verb, args) || isPrivatePrinter(verb, args);
}

/** Whether the command's output reaches the transcript. `isShownByFilters` marks a secret that
 *  stays one through a pipe that only shows or filters it. */
function isCommandShown(commands: readonly ShellCommand[], structure: ShellStructure, index: number, isShownByFilters: boolean): boolean {
  if (structure.heredocSegments.has(index)) return false;
  const { stdout } = streamEnds(commands, structure, index);
  if (stdout === "hidden") {
    const next = isShownByFilters ? pipeTarget(commands, structure, index) : undefined;
    return next !== undefined && isFilter(commands[next]!) && isCommandShown(commands, structure, next, isShownByFilters);
  }
  // Copied onto stderr, the output skips the pipe or substitution around the command.
  return stdout === "stderr" || isContainerShown(commands, structure, index, isShownByFilters);
}

/** Whether what the command leaves on its surrounding stdout reaches the transcript. */
function isContainerShown(commands: readonly ShellCommand[], structure: ShellStructure, index: number, isShownByFilters: boolean): boolean {
  const container = structure.containers[index] ?? null;
  if (container === null) return true;
  const frame = structure.frames[container];
  if (frame === undefined) return true;
  const outerIndex = frame.outerSegment;
  if (outerIndex === null) return true;
  if (frame.kind === "array") return false;
  if (frame.kind === "substitution") {
    return substitutionPrinted(commands, structure, outerIndex, frame.placeholderOrdinal ?? 0, isShownByFilters);
  }
  return isCommandShown(commands, structure, outerIndex, isShownByFilters);
}

type StreamEnd = "stdout" | "stderr" | "hidden";

/** Follows the redirections in order to where stdout and stderr end up. */
function streamEnds(commands: readonly ShellCommand[], structure: ShellStructure, index: number): { stdout: StreamEnd; stderr: StreamEnd } {
  let stdout: StreamEnd = pipeTarget(commands, structure, index) === undefined ? "stdout" : "hidden";
  let stderr: StreamEnd = "stderr";
  for (const { operator, fd, target } of commands[index]!.redirects) {
    if (!operator.startsWith(">") || target === null) continue;
    const isToStderr = fd === "2";
    if (!isToStderr && fd !== null && fd !== "1") continue;
    let destination: StreamEnd = "hidden";
    if (target.value === "/dev/fd/1" || target.value === "/dev/stdout") destination = stdout;
    else if (target.value === "/dev/fd/2" || target.value === "/dev/stderr") destination = stderr;
    else if (target.value === "/dev/tty") destination = "stderr";
    if (isToStderr) stderr = destination;
    else stdout = destination;
  }
  return { stdout, stderr };
}

/** A substitution captures only stdout, so stderr left alone is read even from inside one. */
function isStderrShown(commands: readonly ShellCommand[], structure: ShellStructure, index: number): boolean {
  if (structure.heredocSegments.has(index)) return false;
  const { stderr } = streamEnds(commands, structure, index);
  if (stderr === "stdout") return isContainerShown(commands, structure, index, false);
  return stderr === "stderr";
}

/** The folder a `cd` or `pushd` names, `~` for a bare `cd`, undefined for any other command. */
function cdTarget(command: ShellCommand): string | undefined {
  const verb = programName(command.plain[command.verbIndex]?.value ?? "");
  if (verb !== "cd" && verb !== "pushd") return undefined;
  return nonOptionOperands(command.args.map((word) => word.value))[0] ?? "~";
}

type LineContext = {
  readonly cwd: string;
  readonly isPowerShell: boolean;
  readonly depth: number;
  readonly bases: Bases;
  /** The line's output is piped on, so only a secret that filters still show counts. */
  readonly isFilteredOnly: boolean;
};

/** A later filter that strips assignment values means the secret never reaches the transcript. */
function pipeMasksValues(commands: readonly ShellCommand[], structure: ShellStructure, index: number): boolean {
  let next = pipeTarget(commands, structure, index);
  while (next !== undefined) {
    const command = commands[next]!;
    const verb = programName(command.plain[command.verbIndex]?.value ?? "");
    const args = command.args.map((word) => word.value);
    if (masksAssignmentValues(verb, args)) return true;
    if (!isFilter(command)) return false;
    next = pipeTarget(commands, structure, next);
  }
  return false;
}

function scanCommandLine(command: string, context: LineContext): SecretDumpDenial | undefined {
  const { cwd, isPowerShell, depth, isFilteredOnly } = context;
  const text = normaliseCommandText(command, isPowerShell);
  const { commands, structure } = commandsOf(text);
  let { bases } = context;
  let hasTestKey = false;
  for (const [index, command_] of commands.entries()) {
    const folder = cdTarget(command_);
    if (folder !== undefined) bases = basesAfterCd(bases, folder);
    if (generatedTestKey(command_, text)) hasTestKey = true;
    const secret = commandSecret(command_, cwd, bases, hasTestKey);
    if (secret === undefined) continue;
    const isShownByFilters = secret.isShownByFilters === true;
    if (isFilteredOnly && !isShownByFilters) continue;
    if (pipeMasksValues(commands, structure, index)) continue;
    if (secret.isOnStdout && isCommandShown(commands, structure, index, isShownByFilters)) return secret.denial;
    if (secret.isOnStderr && isStderrShown(commands, structure, index)) return secret.denial;
  }
  if (depth >= 3) return undefined;
  for (const [index, command_] of commands.entries()) {
    if (!isCommandShown(commands, structure, index, true)) continue;
    const rawVerb = programName(command_.plain[command_.verbIndex]?.value ?? "");
    const programIsPowerShell = isPowerShell || rawVerb === "pwsh" || rawVerb === "powershell";
    for (const program of inlineShellPrograms(command_.segment.text)) {
      const nested = scanCommandLine(program, {
        cwd,
        isPowerShell: programIsPowerShell,
        depth: depth + 1,
        bases,
        isFilteredOnly: isFilteredOnly || !isCommandShown(commands, structure, index, false),
      });
      if (nested !== undefined) return nested;
    }
  }
  return undefined;
}

function preToolSecretDenial(payload: Payload): SecretDumpDenial | undefined {
  const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : process.cwd();
  if (SHELL_TOOLS.test(payload.tool_name)) {
    const command = payload.tool_input["command"];
    if (typeof command !== "string" || command.length === 0) return undefined;
    return scanCommandLine(command, {
      cwd,
      isPowerShell: payload.tool_name === "PowerShell",
      depth: 0,
      bases: { folders: [cwd], hasUnknownFolder: false },
      isFilteredOnly: false,
    });
  }
  if (payload.tool_name === "Read" || payload.tool_name === "ReadFile") {
    const target = payload.tool_input["file_path"] ?? payload.tool_input["path"];
    if (typeof target !== "string" || target.length === 0) return undefined;
    return credentialFileRule(target, cwd) ?? privateFileDenial(target, { folders: [cwd], hasUnknownFolder: false });
  }
  if (payload.tool_name === "Grep") return searchToolDenial(payload.tool_input, cwd);
  return undefined;
}

/** Chain entry: both arms of the guard. Before a prompt enters the transcript it refuses
 *  a high-confidence credential (Claude Code and Codex both send `prompt`; Copilot CLI's
 *  `userPromptSubmitted` names it the same). Before a shell command or a file read it
 *  refuses only a command or file whose single purpose is to show a secret, and never
 *  repeats a value. */
export function runSpokenSecret(payload: Payload): GuardResult {
  const event = payload._event;
  if (event === "PreToolUse" || (event === undefined && typeof payload["prompt"] !== "string")) {
    const cwd = typeof payload["cwd"] === "string" && payload["cwd"].length > 0 ? payload["cwd"] : process.cwd();
    const denial = preToolSecretDenial(payload);
    return denial === undefined ? awsKeyWriteNote(payload, cwd) : secretDumpResult(denial);
  }
  const prompt = payload["prompt"];
  if (typeof prompt !== "string" || prompt.length === 0) return undefined;
  const { auto } = candidates(prompt);
  if (auto.length === 0) return undefined;
  const labels = auto.map((c) => c.label).join(", ");
  return {
    deny: true,
    reason:
      `the prompt carries ${auto.length} probable credential${auto.length > 1 ? "s" : ""} ` +
      `(label${auto.length > 1 ? "s" : ""}: ${labels}). ` +
      "Do not write the value into code, .env or a commit: put it in a gitignored file (or the user's secret store) and refer to it by label. " +
      "The prompt text itself is the leak surface: treat every value it carried as something to keep out of the repo.",
  };
}

const ROTATE = "Do not repeat it, write it or send it; tell the person to rotate it if it is real.";
const REDACTED = "<redacted>";
/** Said only when the host is shown a replaced value, so it does not write that marker back. */
export const REDACTED_FILE_NOTE = "The value is shown as <redacted>; this part of the file must stay as it is on disk.";
const BASE64_LINE = /^[A-Za-z0-9+/=]+$/;
const PEM_BREAK = /\\r\\n|\\n|\\r|\r\n|\n|\r/;
const PEM_BREAK_ALL = /\\r\\n|\\n|\\r|\r\n|\n|\r/g;
const PEM_HEADER_LINE = /^[A-Za-z][A-Za-z0-9-]*:/;
const RESULT_RULE = {
  id: "spoken-secret-result",
  name: "credential in a tool result",
  enabled: true,
  scope: "all_text" as const,
  match: "contains" as const,
  pattern: "credential",
  action: "review" as const,
  risk: 0.9,
};

type Hit = { start: number; end: number; kind: string };

function patternMatches(pattern: RegExp, text: string): RegExpMatchArray[] {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags))];
}

function keepNonOverlapping(hits: readonly Hit[]): Hit[] {
  const ordered = [...hits].sort((left, right) => left.start - right.start || right.end - left.end);
  const kept: Hit[] = [];
  let end = -1;
  for (const hit of ordered) {
    if (hit.start < end) continue;
    kept.push(hit);
    end = hit.end;
  }
  return kept;
}

function isPemHeader(line: string): boolean {
  return PEM_HEADER_LINE.test(line);
}

function compactKeyBody(body: string): string {
  return body
    .split(PEM_BREAK)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !isPemHeader(line))
    .join("");
}

function isPrivateKeyBody(body: string): boolean {
  const compact = compactKeyBody(body);
  return compact.length > 0 && BASE64_LINE.test(compact) && isUsableValue(compact);
}

function nextLineEnd(text: string, from: number): { end: number; next: number } {
  PEM_BREAK_ALL.lastIndex = from;
  const breakMatch = PEM_BREAK_ALL.exec(text);
  if (breakMatch === null) return { end: text.length, next: text.length };
  return { end: breakMatch.index, next: breakMatch.index + breakMatch[0].length };
}

/** Base64 lines that follow a BEGIN line, past any PEM headers and blank lines.
 *  Real and escaped line breaks all end a line. */
function base64AfterBegin(text: string, from: number): { start: number; end: number } | undefined {
  let start = -1;
  let end = -1;
  let cursor = from;
  while (cursor < text.length) {
    const line = nextLineEnd(text, cursor);
    const content = text.slice(cursor, line.end).trim();
    if (content.length === 0 || isPemHeader(content)) {
      if (start < 0) {
        cursor = line.next;
        continue;
      }
      break;
    }
    if (!BASE64_LINE.test(content)) break;
    if (start < 0) start = cursor;
    end = line.end;
    cursor = line.next;
  }
  return start < 0 ? undefined : { start, end };
}

/** A private key needs its END line and a base64 body. Without an END line, only the
 *  base64 lines after BEGIN count, and a BEGIN line with none is not a key. The receipt
 *  redactor keeps its own pattern: a missing END there still runs to the end of the text. */
function privateKeyHits(text: string): Hit[] {
  const hits: Hit[] = [];
  const pending = { start: -1, after: -1 };
  const closeUnterminated = (): void => {
    if (pending.start < 0) return;
    const span = base64AfterBegin(text, pending.after);
    if (span !== undefined && isUsableValue(compactKeyBody(text.slice(span.start, span.end)))) {
      hits.push({ start: span.start, end: span.end, kind: "private key" });
    }
    pending.start = -1;
  };
  const marker = new RegExp(`${PEM_BEGIN.source}|${PEM_END.source}`, "gi");
  for (const match of text.matchAll(marker)) {
    const at = match.index ?? 0;
    if (match[0].startsWith("-----BEGIN")) {
      closeUnterminated();
      pending.start = at;
      pending.after = at + match[0].length;
      continue;
    }
    if (pending.start < 0) continue;
    if (isPrivateKeyBody(text.slice(pending.after, at))) {
      hits.push({ start: pending.start, end: at + match[0].length, kind: "private key" });
      pending.start = -1;
      continue;
    }
    closeUnterminated();
  }
  closeUnterminated();
  return hits;
}

function credentialHits(text: string): Hit[] {
  const hits: Hit[] = [...privateKeyHits(text)];
  for (const match of patternMatches(JWT_THREE_PART, text)) {
    if (!isUsableValue(match[0])) continue;
    const start = match.index ?? 0;
    hits.push({ start, end: start + match[0].length, kind: "jwt" });
  }
  for (const pattern of RAW_TOKEN_PATTERNS) {
    for (const match of patternMatches(pattern, text)) {
      if (!isUsableValue(match[0])) continue;
      const start = match.index ?? 0;
      hits.push({ start, end: start + match[0].length, kind: "provider token" });
    }
  }
  for (const match of patternMatches(URL_WITH_CREDS, text)) {
    const url = stripTrailingUrlPunctuation(match[0]);
    const password = new RegExp(URL_CREDS.source, URL_CREDS.flags).exec(url)?.groups?.["pw"] ?? "";
    if (!isUsableValue(password)) continue;
    const at = url.indexOf(`:${password}@`);
    if (at < 0) continue;
    const start = (match.index ?? 0) + at + 1;
    hits.push({ start, end: start + password.length, kind: "url password" });
  }
  return keepNonOverlapping(hits);
}

function redactText(text: string, kinds: string[]): string {
  const hits = credentialHits(text);
  if (hits.length === 0) return text;
  let out = "";
  let cursor = 0;
  for (const hit of hits) {
    out += text.slice(cursor, hit.start) + REDACTED;
    cursor = hit.end;
    if (!kinds.includes(hit.kind)) kinds.push(hit.kind);
  }
  return out + text.slice(cursor);
}

function redactNode(node: unknown, kinds: string[]): unknown {
  if (typeof node === "string") return redactText(node, kinds);
  if (Array.isArray(node)) return node.map((item) => redactNode(item, kinds));
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) out[key] = redactNode(value, kinds);
    return out;
  }
  return node;
}

/** PostToolUse arm. A shell result, a file read, a web fetch or an MCP result that
 *  carries a private key, a provider token, a URL password or a three-part JWT gets
 *  one line naming the kind. The line never contains the value, and the tool has
 *  already run, so this never denies. A result past the injection size cap was not
 *  checked: the line says that and nothing about a credential. A prefix is not a verdict. */
export function runSpokenSecretResult(payload: Payload): GuardResult {
  if (payload._event !== "PostToolUse") return undefined;
  const response = payload.tool_response;
  if (response === undefined || response === null) return undefined;
  if (responseText(response).length > MAX_BYTES) {
    return {
      deny: false,
      review: true,
      reason: `the result is larger than the credential scan can cover (${MAX_BYTES} bytes) and was not checked for credentials.`,
      rule: RESULT_RULE,
    };
  }
  const kinds: string[] = [];
  const value = redactNode(response, kinds);
  if (kinds.length === 0) return undefined;
  return {
    deny: false,
    review: true,
    reason: `the result has a credential (${kinds.join(", ")}). ${ROTATE} ${REDACTED_FILE_NOTE}`,
    rule: RESULT_RULE,
    replacement: { value, text: responseText(value), mcp: payload.tool_name.startsWith("mcp__") },
  };
}
