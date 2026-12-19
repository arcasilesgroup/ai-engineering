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
// credentials), each row naming what would be shown and the safe form. A quoted
// mention and a value passed on without being shown are allowed by design.
//
// The PostToolUse arm reads a tool result instead: it never refuses, names the kind
// on one line without the value, and on a host whose hook may replace the output
// sends the result with the value redacted.
//
// All arms return labels and guidance, never printing or logging a value.

import { homedir } from "node:os";
import { basename, posix } from "node:path";
import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";
import { responseText } from "./local-rules.ts";
import { MAX_BYTES } from "./injection.ts";
import { ENV_SECRET_NAMES, JWT_THREE_PART, PEM_BEGIN, PEM_END, RAW_TOKEN_PATTERNS, URL_CREDS, URL_TRAILING_PUNCTUATION, URL_WITH_CREDS } from "../redact.ts";
import { resolveParentSegments } from "./policy.ts";
import {
  COMMAND_PREFIXES,
  PREFIX_VALUE_OPTIONS,
  RESERVED_WORDS,
  SUBSTITUTION,
  commandOf,
  expandedSegments,
  inlineShellPrograms,
  printsFileContent,
  readCommandsLenient,
  shellSegments,
  type ShellCommand,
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
      what: "`gh auth token` would print your GitHub token into this conversation.",
      safe: "Use `gh auth status` to see the signed-in account, or let gh read its store for commands such as `gh api user`.",
    },
    {
      command: "gh",
      words: [
        ["auth", "status", "--show-token"],
        ["auth", "status", "-t"],
      ],
      what: "`gh auth status --show-token` would print your GitHub token into this conversation.",
      safe: "Use `gh auth status` without `--show-token` to see the account and token state only.",
    },
    {
      command: "gh",
      words: [["auth", "git-credential"]],
      what: "`gh auth git-credential` would print your GitHub credential into this conversation.",
      safe: "Use `gh auth status` to check the login, and let git call gh itself through its credential helper.",
    },
    {
      command: "security",
      words: [["find-generic-password", "-w"], ["find-generic-password", "-g"]],
      what: "`security find-generic-password -w` or `-g` would print a stored password into this conversation.",
      safe: "Use `security find-generic-password` without `-w` or `-g` to see the item's metadata only.",
    },
    {
      command: "security",
      words: [["find-internet-password", "-w"], ["find-internet-password", "-g"]],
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
      what: "`export -p` would print every exported variable into this conversation.",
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
const GREP_LIKE = new Set(["grep", "egrep", "fgrep", "rg", "ag", "zgrep", "select-string", "sls"]);
const SCRIPT_FIRST = new Set(["sed", "awk", "jq", "yq"]);
const POWERSHELL_READERS = new Set(["get-content", "gc", "type", "select-string", "sls"]);

function programName(word: string): string {
  return basename(word.replaceAll("\\", "/")).replace(/\.exe$/i, "").toLowerCase();
}

function secretDumpResult(denial: SecretDumpDenial): GuardResult {
  return { deny: true, reason: `spoken-secret: ${denial.what}\n${denial.safe}` };
}

function normaliseCommandText(command: string, isPowerShell: boolean): string {
  if (!isPowerShell) return command;
  return command.replace(/`(.)/gs, "$1").replaceAll("\\", "/");
}

function commandsOf(command: string): ShellCommand[] {
  const segments = shellSegments(command);
  if (segments === null) return readCommandsLenient(command);
  const expanded = expandedSegments(command);
  return segments.map((segment, index) => commandOf(segment, expanded[index] ?? segment.text));
}

function matchesWord(arg: string, expected: string): boolean {
  if (arg === expected) return true;
  if (!expected.startsWith("-") || !arg.startsWith(`${expected}=`)) return false;
  const value = arg.slice(expected.length + 1).toLowerCase();
  return value !== "false" && value !== "0" && value !== "f";
}

function containsWords(args: readonly string[], words: readonly string[]): boolean {
  let at = 0;
  for (const arg of args) {
    const expected = words[at];
    if (expected === undefined) return true;
    if (!matchesWord(arg, expected)) continue;
    at += 1;
    if (at === words.length) return true;
  }
  return false;
}

function isHelpForm(args: readonly string[]): boolean {
  return args[0] === "help" || args.includes("--help") || args.includes("--version");
}

function skippedWriteForm(rule: CredentialCommandRule, args: readonly string[]): boolean {
  if (rule.unless === undefined) return false;
  return args.some((arg) => rule.unless?.some((word) => arg === word || arg.startsWith(`${word}=`)));
}

function credentialCommandRule(verb: string, args: readonly string[]): CredentialCommandRule | undefined {
  if (isHelpForm(args)) return undefined;
  return SECRET_DUMP_RULES.commands.find(
    (rule) => rule.command === verb && !skippedWriteForm(rule, args) && rule.words.some((words) => containsWords(args, words)),
  );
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
      while (index < words.length && /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[smhd]?$)/.test(words[index]!)) {
        const option = words[index]!;
        if (option === "-S" || option.startsWith("--split-string")) hasSplitString = true;
        index += PREFIX_VALUE_OPTIONS["env"]?.test(option) ? 2 : 1;
      }
      if (hasSplitString) return false;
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
  return isEnvSecretKey(name.toUpperCase()) && !PUBLIC_KEY.test(name);
}

function environmentRule(command: ShellCommand): SecretDumpDenial | undefined {
  const values = command.plain.map((word) => word.value);
  if (isBareEnvDump(values)) return SECRET_DUMP_RULES.environment.env;
  const verb = programName(values[command.verbIndex] ?? "");
  const args = command.args.map((word) => word.value);
  if (isHelpForm(args)) return undefined;
  if (verb === "printenv") {
    const operands = nonOptionOperands(args);
    if (operands.length === 0) return SECRET_DUMP_RULES.environment.printenv;
    if (operands.some(isSecretEnvName)) return SECRET_DUMP_RULES.environment.printenvName;
    return undefined;
  }
  if (verb === "export" && args.some((arg) => arg === "-p" || /^-[A-Za-z]*p[A-Za-z]*$/.test(arg))) {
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

function credentialPathKey(rawPath: string, cwd: string): string | null {
  let value = rawPath.trim();
  if (value.length === 0) return null;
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
  const resolved = resolveParentSegments(value, cwd.replaceAll("\\", "/"));
  if (resolved.length === 0) return null;
  return resolved.replaceAll("\\", "/").toLowerCase();
}

function credentialFileRule(rawPath: string, cwd: string): CredentialFileRule | undefined {
  const key = credentialPathKey(rawPath, cwd);
  if (key === null) return undefined;
  return SECRET_DUMP_RULES.files.find((rule) => homeFileKey(rule.path) === key);
}

function splitNamedParameter(arg: string): { name: string; inline: string | undefined } | undefined {
  if (!arg.startsWith("-") || arg.startsWith("--") || arg.length < 2) return undefined;
  const separatorAt = arg.search(/[=:]/);
  if (separatorAt === -1) return { name: arg.toLowerCase(), inline: undefined };
  return { name: arg.slice(0, separatorAt).toLowerCase(), inline: arg.slice(separatorAt + 1) };
}

function powerShellOperands(args: readonly string[], dropsFirstOperand: boolean): string[] {
  const files: string[] = [];
  const operands: string[] = [];
  let hasPattern = false;
  let index = 0;
  while (index < args.length) {
    const arg = args[index]!;
    if (arg === "--") {
      operands.push(...args.slice(index + 1));
      break;
    }
    const parameter = splitNamedParameter(arg);
    if (parameter === undefined) {
      operands.push(arg);
      index += 1;
      continue;
    }
    if (parameter.name === "-pattern") {
      hasPattern = true;
      index += parameter.inline === undefined ? 2 : 1;
      continue;
    }
    if (parameter.name === "-path" || parameter.name === "-literalpath") {
      if (parameter.inline !== undefined) {
        files.push(parameter.inline);
        index += 1;
      } else {
        if (index + 1 < args.length) files.push(args[index + 1]!);
        index += 2;
      }
      continue;
    }
    index += 1;
  }
  if (dropsFirstOperand && !hasPattern && operands.length > 0) operands.shift();
  return [...files, ...operands];
}

type ContentOptionSpec = {
  readonly sourceShort: string;
  readonly sourceLong: ReadonlySet<string>;
  readonly valueShort: string;
  readonly valueLong: ReadonlySet<string>;
  readonly pairLong: ReadonlySet<string>;
};

const GREP_OPTIONS: ContentOptionSpec = {
  sourceShort: "ef",
  sourceLong: new Set(["regexp", "file"]),
  valueShort: "ABCdDm",
  valueLong: new Set([
    "after-context", "before-context", "context", "max-count", "label", "include", "exclude",
    "exclude-dir", "exclude-from", "directories", "devices", "binary-files",
  ]),
  pairLong: new Set(),
};
const RG_OPTIONS: ContentOptionSpec = {
  ...GREP_OPTIONS,
  valueShort: "ABCmMgjrtTEd",
  valueLong: new Set([
    ...GREP_OPTIONS.valueLong,
    "max-depth", "threads", "glob", "iglob", "type", "type-not", "type-add", "type-clear",
    "encoding", "max-columns", "replace", "sort", "sortr", "pre", "pre-glob", "path-separator",
    "context-separator", "field-context-separator", "field-match-separator",
  ]),
};
const SED_OPTIONS: ContentOptionSpec = {
  sourceShort: "ef",
  sourceLong: new Set(["expression", "file"]),
  valueShort: "il",
  valueLong: new Set(["expression", "file", "line-length"]),
  pairLong: new Set(),
};
const AWK_OPTIONS: ContentOptionSpec = {
  sourceShort: "ef",
  sourceLong: new Set(["file", "source", "expression"]),
  valueShort: "vFil",
  valueLong: new Set(["file", "source", "expression", "field-separator", "assign", "include", "load"]),
  pairLong: new Set(),
};
const JQ_OPTIONS: ContentOptionSpec = {
  sourceShort: "f",
  sourceLong: new Set(["from-file"]),
  valueShort: "LI",
  valueLong: new Set(["from-file", "indent"]),
  pairLong: new Set(["arg", "argjson"]),
};
const YQ_OPTIONS: ContentOptionSpec = {
  sourceShort: "f",
  sourceLong: new Set(["from-file"]),
  valueShort: "Iop",
  valueLong: new Set(["from-file", "indent", "output-format", "input-format"]),
  pairLong: new Set(),
};
const CONTENT_OPTION_SPECS: Readonly<Record<string, ContentOptionSpec>> = {
  grep: GREP_OPTIONS,
  egrep: GREP_OPTIONS,
  fgrep: GREP_OPTIONS,
  zgrep: GREP_OPTIONS,
  rg: RG_OPTIONS,
  ag: RG_OPTIONS,
  sed: SED_OPTIONS,
  awk: AWK_OPTIONS,
  jq: JQ_OPTIONS,
  yq: YQ_OPTIONS,
};

function contentOperands(verb: string, args: readonly string[]): string[] {
  if (POWERSHELL_READERS.has(verb)) return powerShellOperands(args, GREP_LIKE.has(verb));
  const spec = CONTENT_OPTION_SPECS[verb];
  if (spec === undefined) return nonOptionOperands(args);
  const operands: string[] = [];
  let sourceFromOption = false;
  let index = 0;
  while (index < args.length) {
    const arg = args[index]!;
    if (arg === "--") {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const equalsAt = arg.indexOf("=");
      const name = equalsAt === -1 ? arg.slice(2) : arg.slice(2, equalsAt);
      const hasInlineValue = equalsAt !== -1;
      const isSource = spec.sourceLong.has(name);
      if (isSource) sourceFromOption = true;
      const valueCount = spec.pairLong.has(name) ? 2 : spec.valueLong.has(name) || isSource ? 1 : 0;
      index += 1 + (hasInlineValue ? 0 : valueCount);
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      const letters = arg.slice(1);
      let takesNextValue = false;
      for (let at = 0; at < letters.length; at += 1) {
        const letter = letters[at]!;
        const isSource = spec.sourceShort.includes(letter);
        if (isSource) sourceFromOption = true;
        if (isSource || spec.valueShort.includes(letter)) {
          takesNextValue = at === letters.length - 1;
          break;
        }
      }
      index += 1 + (takesNextValue ? 1 : 0);
      continue;
    }
    operands.push(arg);
    index += 1;
  }
  if (!sourceFromOption && operands.length > 0) operands.shift();
  return operands;
}

function commandDenial(command: ShellCommand, cwd: string): SecretDumpDenial | undefined {
  const plainValues = command.plain.map((word) => word.value);
  if (isLookupCommand(plainValues)) return undefined;
  const verb = programName(plainValues[command.verbIndex] ?? "");
  const args = command.args.map((word) => word.value);
  if (isHelpForm(plainValues) || isHelpForm(args)) return undefined;
  const credential = credentialCommandRule(verb, args);
  if (credential !== undefined) return credential;
  const environment = environmentRule(command);
  if (environment !== undefined) return environment;
  if (!printsFileContent(verb, args)) return undefined;
  const targets = [...contentOperands(verb, args), ...command.reads.map((word) => word.value)];
  for (const target of targets) {
    const rule = credentialFileRule(target, cwd);
    if (rule !== undefined) return rule;
  }
  return undefined;
}

function isPipedOnward(commands: readonly ShellCommand[], index: number): boolean {
  const next = commands[index + 1];
  return next !== undefined && next.segment.isAfterPipe;
}

function findParent(commands: readonly ShellCommand[], index: number): number | null {
  const child = commands[index]!;
  if (!child.segment.isInSubstitution) return null;
  const childText = child.segment.text.trim();
  for (let at = index + 1; at < commands.length; at += 1) {
    const segment = commands[at]!.segment;
    if (!segment.opensSubstitution || segment.scope !== child.segment.parentScope) continue;
    if (segment.substitutions.some((inner) => inner.trim() === childText)) return at;
  }
  return null;
}

function substitutionPrinted(commands: readonly ShellCommand[], parentIndex: number): boolean {
  const parent = commands[parentIndex]!;
  const values = parent.plain.map((word) => word.value);
  const verb = programName(values[parent.verbIndex] ?? "");
  const placeholderAt = parent.plain.flatMap((word, at) => (word.value.includes(SUBSTITUTION) ? [at] : []));
  if (placeholderAt.length === 0) return isCommandShown(commands, parentIndex);
  const programWord = values[parent.verbIndex];
  if (programWord !== undefined && programWord.includes(SUBSTITUTION)) return isCommandShown(commands, parentIndex);
  if (placeholderAt.every((at) => at < parent.verbIndex)) return false;
  if (ASSIGNMENT_VERBS.has(verb)) return false;
  if (!DISPLAY_VERBS.has(verb)) return false;
  return isCommandShown(commands, parentIndex);
}

function isCommandShown(commands: readonly ShellCommand[], index: number): boolean {
  const command = commands[index]!;
  if (command.writes.length > 0) return false;
  if (isPipedOnward(commands, index)) return false;
  if (!command.segment.isInSubstitution) return true;
  const parentIndex = findParent(commands, index);
  if (parentIndex === null) return true;
  return substitutionPrinted(commands, parentIndex);
}

function scanCommandLine(command: string, cwd: string, isPowerShell: boolean, depth: number): SecretDumpDenial | undefined {
  const text = normaliseCommandText(command, isPowerShell);
  const commands = commandsOf(text);
  for (const [index, command_] of commands.entries()) {
    const denial = commandDenial(command_, cwd);
    if (denial !== undefined && isCommandShown(commands, index)) return denial;
  }
  if (depth >= 3) return undefined;
  for (const [index, command_] of commands.entries()) {
    if (!isCommandShown(commands, index)) continue;
    const rawVerb = programName(command_.plain[command_.verbIndex]?.value ?? "");
    const programIsPowerShell = isPowerShell || rawVerb === "pwsh" || rawVerb === "powershell";
    for (const program of inlineShellPrograms(command_.segment.text)) {
      const nested = scanCommandLine(program, cwd, programIsPowerShell, depth + 1);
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
    return scanCommandLine(command, cwd, payload.tool_name === "PowerShell", 0);
  }
  if (payload.tool_name === "Read" || payload.tool_name === "ReadFile") {
    const target = payload.tool_input["file_path"] ?? payload.tool_input["path"];
    if (typeof target !== "string" || target.length === 0) return undefined;
    return credentialFileRule(target, cwd);
  }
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
    const denial = preToolSecretDenial(payload);
    return denial === undefined ? undefined : secretDumpResult(denial);
  }
  const prompt = payload["prompt"];
  if (typeof prompt !== "string" || prompt.length === 0) return undefined;
  const { auto } = candidates(prompt);
  if (auto.length === 0) return undefined;
  const labels = auto.map((c) => c.label).join(", ");
  return {
    deny: true,
    reason:
      `spoken-secret: the prompt carries ${auto.length} probable credential${auto.length > 1 ? "s" : ""} ` +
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
