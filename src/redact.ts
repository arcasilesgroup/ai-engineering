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
type Row =
  | { readonly pattern: RegExp; readonly replace: Replace }
  | { readonly transform: (text: string) => string };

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
const HEADER_NAMES = [
  "authorization", "proxy-authorization", "cookie", "set-cookie",
  "x-api-key", "x-auth-token", "x-access-token",
];
const HEADER_NAME = HEADER_NAMES.join("|");
const AUTH_HEADER = /^(?:proxy-)?authorization$/i;
const AUTH_SCHEME_ONLY = /^(?:basic|bearer|digest|negotiate|ntlm|oauth|token|apikey|api-key)$/i;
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
  return HEADER_NAMES.includes(name.toLowerCase());
}

export function redactHeaderValue(name: string, value: string): string {
  if (value.trim().length === 0 || isSchemeOnlyAuthHeader(name, value)) return value;
  return REDACTED;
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

type StringToken = {
  readonly start: number;
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly end: number;
  readonly opener: string;
  readonly closer: string;
};

function readPlainStringToken(text: string, start: number): StringToken | null {
  const quote = text.charAt(start);
  if (quote !== '"' && quote !== "'") return null;
  let index = start + 1;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === quote) {
      return { start, contentStart: start + 1, contentEnd: index, end: index + 1, opener: quote, closer: quote };
    }
    index++;
  }
  return null;
}

function readEscapedStringToken(text: string, start: number, quote: string): StringToken | null {
  if (text.charAt(start) !== "\\" || text.charAt(start + 1) !== quote) return null;
  let index = start + 2;
  while (index < text.length) {
    if (text.charAt(index) !== "\\") {
      index++;
      continue;
    }
    let runEnd = index;
    while (text.charAt(runEnd) === "\\") runEnd++;
    if (text.charAt(runEnd) === quote) {
      if (runEnd - index === 1) {
        return {
          start,
          contentStart: start + 2,
          contentEnd: index,
          end: runEnd + 1,
          opener: `\\${quote}`,
          closer: `\\${quote}`,
        };
      }
      index = runEnd + 1;
      continue;
    }
    index = runEnd;
  }
  return null;
}

function isStringTokenStart(text: string, index: number, escaped: boolean, quote: string): boolean {
  if (escaped) return text.charAt(index) === "\\" && text.charAt(index + 1) === quote;
  const char = text.charAt(index);
  return char === '"' || char === "'";
}

function findJsonContainerEnd(text: string, start: number, escaped: boolean, quote: string): number {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    if (isStringTokenStart(text, index, escaped, quote)) {
      const token = escaped ? readEscapedStringToken(text, index, quote) : readPlainStringToken(text, index);
      if (token === null) return -1;
      index = token.end;
      continue;
    }
    const char = text.charAt(index);
    if (char === "[" || char === "{") depth++;
    else if (char === "]" || char === "}") {
      depth--;
      if (depth === 0) return index + 1;
    }
    index++;
  }
  return -1;
}

function redactJsonHeaderSpan(span: string, escaped: boolean, quote: string): string {
  const parts: string[] = [];
  let copiedUntil = 0;
  let index = 0;
  while (index < span.length) {
    if (!isStringTokenStart(span, index, escaped, quote)) {
      index++;
      continue;
    }
    const token = escaped ? readEscapedStringToken(span, index, quote) : readPlainStringToken(span, index);
    if (token === null) break;
    let afterToken = token.end;
    while (afterToken < span.length && /\s/.test(span.charAt(afterToken))) afterToken++;
    const isKey = span.charAt(afterToken) === ":";
    const content = span.slice(token.contentStart, token.contentEnd);
    if (!isKey && content.trim().length > 0) {
      parts.push(span.slice(copiedUntil, token.start), token.opener, REDACTED, token.closer);
      copiedUntil = token.end;
    }
    index = token.end;
  }
  parts.push(span.slice(copiedUntil));
  return parts.join("");
}

type HeaderQuote = { readonly end: number; readonly quote: string; readonly escaped: boolean };

function readHeaderQuote(text: string, index: number): HeaderQuote | null {
  let cursor = index;
  while (text.charAt(cursor) === "\\") cursor++;
  const quote = text.charAt(cursor);
  if (quote !== '"' && quote !== "'") return null;
  return { end: cursor + 1, quote, escaped: cursor > index };
}

function redactHeaders(text: string): string {
  const finder = new RegExp(HEADER_NAME, "gi");
  const parts: string[] = [];
  let copiedUntil = 0;
  let match: RegExpExecArray | null;
  while ((match = finder.exec(text)) !== null) {
    const name = match[0] ?? "";
    const nameStart = match.index;
    let afterName = nameStart + name.length;
    const quoteAfter = readHeaderQuote(text, afterName);
    if (quoteAfter !== null) afterName = quoteAfter.end;
    let colonAt = afterName;
    if (quoteAfter !== null) {
      while (/\s/.test(text.charAt(colonAt))) colonAt++;
    } else {
      while (text.charAt(colonAt) === " " || text.charAt(colonAt) === "\t") colonAt++;
    }
    if (text.charAt(colonAt) !== ":") continue;
    const isQuotedKey = quoteAfter !== null;
    const keyQuote = quoteAfter?.quote ?? '"';
    const escapedKey = quoteAfter?.escaped === true;
    if (isQuotedKey) {
      let valueStart = colonAt + 1;
      while (/\s/.test(text.charAt(valueStart))) valueStart++;
      if (valueStart >= text.length) continue;
      const valueQuote = text.charAt(valueStart);
      const isPlainString = !escapedKey && (valueQuote === '"' || valueQuote === "'");
      const isEscapedString =
        escapedKey && text.charAt(valueStart) === "\\" && text.charAt(valueStart + 1) === keyQuote;
      if (isPlainString || isEscapedString) {
        const token = escapedKey
          ? readEscapedStringToken(text, valueStart, keyQuote)
          : readPlainStringToken(text, valueStart);
        if (token === null) {
          finder.lastIndex = text.length;
          continue;
        }
        const content = text.slice(token.contentStart, token.contentEnd);
        if (content.trim().length === 0 || isSchemeOnlyAuthHeader(name, content)) {
          finder.lastIndex = token.end;
          continue;
        }
        parts.push(text.slice(copiedUntil, token.start), token.opener, REDACTED, token.closer);
        copiedUntil = token.end;
        finder.lastIndex = token.end;
        continue;
      }
      const valueChar = text.charAt(valueStart);
      if (valueChar === "[" || valueChar === "{") {
        const valueEnd = findJsonContainerEnd(text, valueStart, escapedKey, keyQuote);
        if (valueEnd < 0) {
          finder.lastIndex = text.length;
          continue;
        }
        const span = text.slice(valueStart, valueEnd);
        const redactedSpan = redactJsonHeaderSpan(span, escapedKey, keyQuote);
        if (redactedSpan !== span) {
          parts.push(text.slice(copiedUntil, valueStart), redactedSpan);
          copiedUntil = valueEnd;
        }
        finder.lastIndex = valueEnd;
        continue;
      }
      continue;
    }
    const charBefore = nameStart > 0 ? text.charAt(nameStart - 1) : "";
    const shellQuote = charBefore === '"' || charBefore === "'" ? charBefore : null;
    let valueStart = colonAt + 1;
    while (text.charAt(valueStart) === " " || text.charAt(valueStart) === "\t") valueStart++;
    const firstChar = text.charAt(valueStart);
    if (valueStart >= text.length || firstChar === "\n" || firstChar === "\r") continue;
    let valueEnd = valueStart;
    if (shellQuote !== null) {
      while (valueEnd < text.length) {
        const char = text.charAt(valueEnd);
        if (char === "\\") {
          valueEnd += 2;
          continue;
        }
        if (char === shellQuote || char === "\n" || char === "\r") break;
        valueEnd++;
      }
    } else {
      while (valueEnd < text.length) {
        const char = text.charAt(valueEnd);
        if (char === "\n" || char === "\r") break;
        valueEnd++;
      }
    }
    const value = text.slice(valueStart, valueEnd);
    if (value.trim().length === 0 || isSchemeOnlyAuthHeader(name, value)) {
      finder.lastIndex = valueEnd;
      continue;
    }
    parts.push(text.slice(copiedUntil, valueStart), REDACTED);
    copiedUntil = valueEnd;
    finder.lastIndex = valueEnd;
  }
  parts.push(text.slice(copiedUntil));
  return parts.join("");
}

const ROWS: ReadonlyArray<Row> = [
  { pattern: PEM_ROW, replace: REDACTED },
  { pattern: JWT_ROW, replace: REDACTED },
  { pattern: TOKEN_ROW, replace: REDACTED },
  {
    pattern: URL_ROW,
    replace: (match, password) => `${match.slice(0, match.length - 1 - password.length)}${REDACTED}@`,
  },
  { transform: redactHeaders },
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
  for (const row of ROWS) {
    redacted = "transform" in row ? row.transform(redacted) : redacted.replace(row.pattern, row.replace as string);
  }
  return hasAnsi && redacted === plain ? text : redacted;
}
