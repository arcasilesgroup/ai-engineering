// Spoken-secret guard — a high-confidence credential classifier. On a prompt it
// refuses only three unmistakable shapes:
//
//   1. A provider token with a known prefix (GitHub, Stripe, AWS, Slack).
//   2. A URL/DSN with an inline non-placeholder password.
//   3. A standalone unquoted `.env` assignment with an uppercase secret key
//      (public-by-design keys such as `NEXT_PUBLIC_*` stay allowed). The key
//      names are a closed list on purpose: a key outside it is allowed by design.
//
// Those three shapes are refused in any context. Everything else — spoken
// phrases, ordinary prose, quoted or embedded assignment examples with benign
// values, fixtures, partial keys and short or placeholder values — is allowed by
// design: a false refusal costs as much as a missed guess. The prompt verdict is advice,
// never an action: candidates() returns labels and values for the caller to
// handle, never printing or logging a value.
//
// The PostToolUse arm reads a tool result instead: it never refuses, names the kind
// on one line without the value, and on a host whose hook may replace the output
// sends the result with the value redacted.

import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";
import { responseText } from "./local-rules.ts";
import { MAX_BYTES } from "./injection.ts";
import { ENV_SECRET_NAMES, JWT_THREE_PART, PEM_BEGIN, PEM_END, RAW_TOKEN_PATTERNS, URL_CREDS, URL_TRAILING_PUNCTUATION, URL_WITH_CREDS } from "../redact.ts";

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

/** Chain entry: the UserPromptSubmit arm. Reads the host's `prompt` field (Claude
 *  Code and Codex both send it; Copilot CLI's `userPromptSubmitted` names it the same).
 *  A hit never echoes the value back — the message names the SHAPE and what to do,
 *  and returns deny so the prompt cannot enter the transcript carrying a secret the
 *  agent has not been told to protect. */
export function runSpokenSecret(payload: Payload): GuardResult {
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
