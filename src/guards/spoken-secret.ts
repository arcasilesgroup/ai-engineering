// Spoken-secret guard — a high-confidence prompt classifier. It refuses only
// three unmistakable shapes:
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
// design: a false refusal costs as much as a missed guess. The verdict is advice,
// never an action: candidates() returns labels and values for the caller to
// handle, never printing or logging a value.

import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";

export const MIN_BYTES = 8;

const NOT_A_SECRET: Record<string, true> = {
  true: true, false: true, yes: true, no: true, on: true, off: true, development: true, production: true,
  staging: true, test: true, local: true, localhost: true, debug: true, info: true, warn: true, error: true,
  "utf-8": true, utf8: true, postgres: true, mysql: true, sqlite: true, redis: true, memory: true,
};
const PUBLIC_KEY = /(public|publishable|anon[_-]?key|_pub$|client[_-]?id)/i;
const URL_CREDS = /^[a-z][a-z0-9+.-]*:\/\/(?<user>[^:/?#\s]*):(?<pw>[^@/?#\s]+)@/i;
const PLACEHOLDER =
  /^(?:your|my|some|the)[_-](?:password|secret|token|key|api[_-]?key|value|here)$|^(?:changeme|change[_-]me|replace|placeholder|example|dummy|sample|todo|tbd|none|null|nil|n\/?a|xxx+|\.\.\.|\*+|password|passwd|passphrase|secret|token|pwd|pass)$|^[<${].*[>}]$|(here|goes[_-]here|_here)$/i;

const TOKEN_PREFIX_BODIES: ReadonlyArray<readonly [RegExp, number]> = [
  [/^gh[pousr]_/, 16],
  [/^github_pat_/, 16],
  [/^sk_(?:live|test)_/, 16],
  [/^sk-proj-/, 16],
  [/^sk-/, 16],
  [/^AKIA/, 16],
  [/^xox[baprs]-/, 10],
];
const ENV_ASSIGNED = /^[ \t]*(?:export[ \t]+)?(?<key>[A-Z][A-Z0-9_]*)[ \t]*=[ \t]*(?<val>[^\s"'`]+)(?:[ \t]+#[^\r\n]*)?[ \t\r]*$/gm;
const ENV_SECRET_NAMES: ReadonlyArray<string> = [
  "PASSWORD", "PASSWD", "PASSPHRASE", "PWD", "SECRET", "SECRET_KEY", "TOKEN",
  "API_KEY", "ACCESS_KEY", "PRIVATE_KEY", "SIGNING_KEY", "ENCRYPTION_KEY", "CREDENTIAL", "CREDENTIALS", "DSN",
];

const URL_WITH_CREDS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>]+/gi;

const RAW_TOKEN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;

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

function isPlaceholder(value: string): boolean {
  return (
    PLACEHOLDER.test(value) ||
    isProviderTokenPlaceholder(value) ||
    /(?:\.\.\.|…|•+)$/.test(value)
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

export function slug(text: string): string {
  return (
    text
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 48) || "value"
  );
}

function labelFor(key: string): string {
  return slug("prompt-" + key.toLowerCase().replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, ""));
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

  for (const match of prompt.matchAll(ENV_ASSIGNED)) {
    const key = match.groups?.key ?? "";
    const value = match.groups?.val ?? "";
    if (!isEnvSecretKey(key) || PUBLIC_KEY.test(key) || !isUsableValue(value)) continue;
    if (URL_CREDS.test(value)) continue;
    add(value, labelFor(key));
  }

  for (const match of prompt.matchAll(URL_WITH_CREDS)) {
    const url = match[0].replace(/[.,;:!?)\]}]+$/, "");
    const creds = URL_CREDS.exec(url);
    const password = creds?.groups?.pw ?? "";
    if (!creds || !isUsableValue(password)) continue;
    add(url, labelFor("credential url"));
    seen.add(password);
  }

  for (const match of prompt.matchAll(RAW_TOKEN)) {
    const token = match[0];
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
