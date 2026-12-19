// Deterministic secret redaction: one table of known credential shapes, applied in
// order, replacing only the secret value with `<redacted>` so the rest stays readable.
// The token, URL-credential and secret-name shapes are exported for spoken-secret.

const REDACTED = "<redacted>";

/** Provider token prefixes, shared with the spoken-secret guard. */
export const RAW_TOKEN_PATTERNS: ReadonlyArray<RegExp> = [
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bgithub_pat_\w{16,}\b/g,
  /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
];

/** Uppercase secret key suffixes, shared with the spoken-secret guard. */
export const ENV_SECRET_NAMES: ReadonlyArray<string> = [
  "PASSWORD", "PASSWD", "PASSPHRASE", "PWD", "SECRET", "SECRET_KEY", "TOKEN",
  "API_KEY", "ACCESS_KEY", "PRIVATE_KEY", "SIGNING_KEY", "ENCRYPTION_KEY", "CREDENTIAL", "CREDENTIALS", "DSN",
];

const URL_CREDS_TAIL = "://(?:[^:/?#\\s]*):(?<pw>[^@/?#\\s]+)@";
const URL_ROW_TAIL = "://(?:[^:/?#\\s]*):(?<pw>[^/?#\\s]+)@";
/** URL userinfo with a password, shared with the spoken-secret guard. */
export const URL_CREDS = new RegExp(`^[a-z][a-z0-9+.-]*${URL_CREDS_TAIL}`, "i");
export const URL_WITH_CREDS = /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"'`<>]+/gi;
export const URL_TRAILING_PUNCTUATION = ".,;:!?)]}";

type Replace = string | ((match: string, ...groups: string[]) => string);
type Row = { readonly pattern: RegExp; readonly replace: Replace };

// A value is a quoted run (backslash escapes allowed) or an unquoted word whose
// internal quotes are consumed while a quote before a format delimiter ends it.
const QUOTED_VALUE = String.raw`(?:"(?:[^"\\\n\r]|\\.)*"|'(?:[^'\\\n\r]|\\.)*')`;
const QUOTED_INTERNAL = String.raw`(?:"(?![\s,}\]:])(?:[^"\\\n\r]|\\.)*"|'(?![\s,}\]:])(?:[^'\\\n\r]|\\.)*')`;
const UNCLOSED_VALUE = String.raw`(?:"(?:[^"\\\n\r]|\\.)*|'(?:[^'\\\n\r]|\\.)*)`;
const QUOTED_AT_BOUNDARY = String.raw`(?<![^\s=:.])${QUOTED_VALUE}`;
const QUOTED_AFTER_VALUE = String.raw`(?<=[^\s=:.])${QUOTED_INTERNAL}`;
const INTERNAL_QUOTE = String.raw`["'](?=[^\s,}\]:])`;
const UNCLOSED_AT_BOUNDARY = String.raw`(?<![^\s=:.])${UNCLOSED_VALUE}`;
const VALUE = String.raw`(?:${QUOTED_AT_BOUNDARY}|${QUOTED_AFTER_VALUE}|${UNCLOSED_AT_BOUNDARY}|[^\s"'\\\n\r]|\\.|${INTERNAL_QUOTE})+`;
const LEAD = /(^|[\s;|&("'`])/.source;
// The secret-name list feeds both the flag row and the NAME=value row, so
// metadata names such as secret_name, key_id and token_count never match.
const SECRET_SUFFIX = [...ENV_SECRET_NAMES]
  .sort((left, right) => right.length - left.length)
  .map((name) => name.toLowerCase().replaceAll("_", "[-_]"))
  .join("|");
const SECRET_NAME = `(?:${SECRET_SUFFIX}|[A-Za-z0-9_-]*[-_](?:${SECRET_SUFFIX}))`;
const CREDENTIAL_HEADER_PATTERN = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token)$/i;
const HEADER_NAME = "authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token";
const AUTH_HEADER = /^(?:proxy-)?authorization$/i;
const AUTH_SCHEME_ONLY = /^(?:basic|bearer|digest|negotiate|ntlm|oauth|token|apikey|api-key)$/i;
const HEADER_VALUE_BARE = String.raw`(?:${QUOTED_AT_BOUNDARY}|${QUOTED_AFTER_VALUE}|${UNCLOSED_AT_BOUNDARY}|[^"'\\\n\r]|\\.|${INTERNAL_QUOTE})+`;
const JSON_HEADER_VALUE_BARE = String.raw`(?:[^"'\\\s,}\]]|\\.)+`;
const CURL_PLAIN = String.raw`(?:[^"'\s;|&\\]|\\.)`;
const CURL_SPACE = String.raw`(?:[ \t]|\\\r?\n)`;
const CURL_SHORT_FLAG = String.raw`-[A-Za-z]*u`;
const CURL_FLAG_SEPARATED = String.raw`(?:${CURL_SHORT_FLAG}|--user|--proxy-user)(?:[ \t]*=[ \t]*|(?:${CURL_SPACE})+)`;
const CURL_PART = new RegExp(
  String.raw`(?:${QUOTED_VALUE})|(${CURL_SPACE}(?:(?:${CURL_FLAG_SEPARATED})|${CURL_SHORT_FLAG}))(${VALUE})`,
  "gi",
);
const CURL_SEGMENT = String.raw`\bcurl\b(?:${QUOTED_VALUE}|${UNCLOSED_VALUE}|${CURL_SPACE}|${CURL_PLAIN}|${INTERNAL_QUOTE})*`;
/** SGR color escapes, shared with the wrap painters. */
export const ANSI_SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const FLAG_ROW = new RegExp(`${LEAD}--(${SECRET_NAME})([ \\t]*=[ \\t]*|[ \\t]+)(${VALUE})`, "gi");
const HEADER_ROW = new RegExp(
  String.raw`((?:(?:-H|--header)[ \t]+)?)` +
    String.raw`(?:"((?:${HEADER_NAME})[ \t]*:[ \t]*)((?:[^"\\\n]|\\.)*)"` +
    String.raw`|'((?:${HEADER_NAME})[ \t]*:[ \t]*)((?:[^'\\\n]|\\.)*)'` +
    String.raw`|((?:${HEADER_NAME}))([ \t]*:[ \t]*)(?=\S)(${HEADER_VALUE_BARE}))`,
  "gi",
);
const JSON_HEADER_ROW = new RegExp(
  String.raw`(["'])(${HEADER_NAME})\1([ \t]*:[ \t]*)` +
    String.raw`(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|(?=\S)(${JSON_HEADER_VALUE_BARE}))`,
  "gi",
);
const CURL_ROW = new RegExp(CURL_SEGMENT, "gi");
const ASSIGNMENT_ROW = new RegExp(
  `(?<![A-Za-z0-9_-])([A-Za-z0-9]*(?:password|passwd)|${SECRET_NAME})([ \\t]*=[ \\t]*)(${VALUE})`,
  "gi",
);
const URL_ROW = new RegExp(`\\b[a-z][a-z0-9+.-]{0,30}${URL_ROW_TAIL}`, "gi");
const TOKEN_ROW = new RegExp(RAW_TOKEN_PATTERNS.map((pattern) => pattern.source).join("|"), "gi");
const JWT_ROW = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![A-Za-z0-9_-])/gi;
const PEM_ROW = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/gi;

function redactValue(value: string): string {
  const quote = value.charAt(0);
  const isQuoted = (quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote);
  return isQuoted ? `${quote}${REDACTED}${quote}` : REDACTED;
}

function isSchemeOnlyAuthHeader(name: string, value: string): boolean {
  return AUTH_HEADER.test(name) && AUTH_SCHEME_ONLY.test(value.trim());
}

export function isCredentialHeaderName(name: string): boolean {
  return CREDENTIAL_HEADER_PATTERN.test(name);
}

export function redactHeaderValue(name: string, value: string): string {
  if (isValueLessHeader(value) || isSchemeOnlyAuthHeader(name, value)) return value;
  return REDACTED;
}

function isValueLessHeader(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  const quote = trimmed.charAt(0);
  if ((quote === '"' || quote === "'") && trimmed.length > 1 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1).trim().length === 0;
  }
  return false;
}

function redactCurlCredential(lead: string, credential: string): string {
  const isQuoted =
    credential.length > 1 &&
    (credential.startsWith('"') || credential.startsWith("'")) &&
    credential.endsWith(credential.charAt(0));
  const quote = isQuoted ? credential.charAt(0) : "";
  const body = isQuoted ? credential.slice(1, -1) : credential;
  const colonAt = body.indexOf(":");
  if (colonAt < 0) return `${lead}${credential}`;
  return `${lead}${quote}${body.slice(0, colonAt)}:${REDACTED}${quote}`;
}

function redactCurlSegment(segment: string): string {
  return segment.replace(CURL_PART, (match, lead: string | undefined, credential: string | undefined) => {
    if (credential === undefined) return match;
    return redactCurlCredential(lead ?? "", credential);
  });
}

const ROWS: ReadonlyArray<Row> = [
  { pattern: PEM_ROW, replace: REDACTED },
  { pattern: JWT_ROW, replace: REDACTED },
  { pattern: TOKEN_ROW, replace: REDACTED },
  {
    pattern: URL_ROW,
    replace: (match, password) => `${match.slice(0, match.length - 1 - password.length)}${REDACTED}@`,
  },
  {
    pattern: HEADER_ROW,
    replace: (
      _match: string,
      lead: string,
      doubleHead: string | undefined,
      doubleValue: string | undefined,
      singleHead: string | undefined,
      singleValue: string | undefined,
      bareName: string | undefined,
      bareSeparator: string | undefined,
      bareValue: string | undefined,
    ) => {
      if (doubleValue !== undefined) {
        return isValueLessHeader(doubleValue) ? _match : `${lead}"${doubleHead}${REDACTED}"`;
      }
      if (singleValue !== undefined) {
        return isValueLessHeader(singleValue) ? _match : `${lead}'${singleHead}${REDACTED}'`;
      }
      if (isValueLessHeader(bareValue ?? "") || isSchemeOnlyAuthHeader(bareName ?? "", bareValue ?? "")) {
        return _match;
      }
      return `${lead}${bareName}${bareSeparator}${REDACTED}`;
    },
  },
  {
    pattern: JSON_HEADER_ROW,
    replace: (_match, quote, name, separator, doubleValue, singleValue, bareValue) => {
      if (doubleValue !== undefined) {
        if (redactHeaderValue(name, doubleValue) === doubleValue) return _match;
        return `${quote}${name}${quote}${separator}"${REDACTED}"`;
      }
      if (singleValue !== undefined) {
        if (redactHeaderValue(name, singleValue) === singleValue) return _match;
        return `${quote}${name}${quote}${separator}'${REDACTED}'`;
      }
      if (bareValue === undefined || redactHeaderValue(name, bareValue) === bareValue) return _match;
      return `${quote}${name}${quote}${separator}${REDACTED}`;
    },
  },
  {
    pattern: FLAG_ROW,
    replace: (_match, lead, name, separator, value) => `${lead}--${name}${separator}${redactValue(value)}`,
  },
  { pattern: CURL_ROW, replace: redactCurlSegment },
  { pattern: ASSIGNMENT_ROW, replace: (_match, name, separator, value) => `${name}${separator}${redactValue(value)}` },
];

/** Replace every recognised secret value with `<redacted>`, leaving all other text
 *  byte for byte unchanged. Linear on long input. */
export function redact(text: string): string {
  const hasAnsi = text.includes(String.fromCharCode(27));
  const plain = hasAnsi ? text.replace(ANSI_SGR, "") : text;
  let redacted = plain;
  for (const row of ROWS) redacted = redacted.replace(row.pattern, row.replace as string);
  return hasAnsi && redacted === plain ? text : redacted;
}
