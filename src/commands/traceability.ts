// The requirement record of design section 26.3, and the test-title scanner the
// traceability gate reads. The seven refusals the gate enforces are assembled in
// traceability-gate.ts; this module keeps the record shape and the citation scan.
//
// The scanner blanks comments, string literals, template literals and regex literals
// with their offsets preserved, then looks for real `test(...)` / `it(...)` calls in the
// remaining code. A title that looks like a test inside another string, comment or regex
// therefore never counts, and every call form Bun accepts (`only`, `failing`,
// `concurrent`, `each`, `skip`, `todo`, `skipIf`, `todoIf`, `if`, `runIf`, `onlyIf`) is
// recognised by its modifiers rather than by one fragile expression. The x-forms Bun
// exports (`xdescribe`, `xit`, `xtest`) are skipped forms, enclosing `xdescribe`/`describe.skip`
// suites carry into the tests inside, and `test.failing` is `unverified`, never active coverage.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const LEVELS = new Set(["blocking", "advisory", "unverified"]);
const RECORD_KEYS = new Set(["id", "statement", "level", "source", "checked_by", "applies_to", "since"]);
const SOURCE_KEYS = new Set(["sections", "decisions", "tests"]);
const ID_PATTERN = /^REQ-[A-Z]+-\d{3}$/;
const SINCE_PATTERN = /^\d+\.\d+\.\d+$/;
const DECISION_PATTERN = /^(?:DV|DS)\d+$/;
const CITATION_PATTERN = /\[(REQ-[A-Z]+-\d{3})\]/g;

export type RequirementLevel = "blocking" | "advisory" | "unverified";

/** One record in spec/requirements.json. Field names are the design's, so the file and this type stay one shape. */
export type RequirementRecord = {
  readonly id: string;
  readonly statement: string;
  readonly level: RequirementLevel;
  readonly source: {
    readonly sections: readonly string[];
    readonly decisions: readonly string[];
    readonly tests: readonly string[];
  };
  readonly checked_by: readonly string[];
  readonly applies_to: readonly string[];
  readonly since: string;
};

/** What a citing test is doing: an active test proves its requirement; the other states
 *  never count as proof, and are refused unless the test records why (26.3 refusal 3). */
export type TestState = "active" | "skipped" | "unverified" | "not_applicable";

/** One `test(...)` / `it(...)` call with a literal title, as the scanner found it. */
export type TestCitation = {
  readonly file: string;
  readonly line: number;
  readonly title: string;
  readonly citations: readonly string[];
  readonly state: TestState;
  readonly reason: string | null;
};

type LoadedRequirements = {
  readonly requirements: readonly RequirementRecord[];
  readonly issues: readonly string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || item.trim() === "")) return null;
  return value;
}

function hasOnlyKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key));
}

function sourceIssues(source: unknown, index: number): readonly string[] {
  const where = `requirements[${index}].source`;
  if (!isRecord(source)) return [`${where} must be an object`];
  if (!hasOnlyKnownKeys(source, SOURCE_KEYS)) return [`${where} has a field the record does not define`];
  const sections = stringList(source.sections);
  if (sections === null || sections.length === 0) return [`${where}.sections must name at least one design section`];
  const issues: string[] = [];
  for (const field of ["decisions", "tests"] as const) {
    const values = stringList(source[field]);
    if (values === null) issues.push(`${where}.${field} must be a list of strings`);
    else if (field === "decisions" && values.some((decision) => !DECISION_PATTERN.test(decision))) {
      issues.push(`${where}.decisions must be decision ids`);
    }
  }
  return issues;
}

/** What is wrong with one record, or nothing when it matches section 26.3. */
export function requirementIssues(value: unknown, index: number): readonly string[] {
  const where = `requirements[${index}]`;
  if (!isRecord(value)) return [`${where} must be an object`];
  if (!hasOnlyKnownKeys(value, RECORD_KEYS)) return [`${where} has a field the record does not define`];
  const issues: string[] = [];
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) issues.push(`${where}.id must look like REQ-PIPE-007`);
  if (typeof value.statement !== "string" || value.statement.trim() === "" || value.statement !== value.statement.trim()) {
    issues.push(`${where}.statement must be a non-empty sentence`);
  }
  if (typeof value.level !== "string" || !LEVELS.has(value.level)) issues.push(`${where}.level must be blocking, advisory or unverified`);
  issues.push(...sourceIssues(value.source, index));
  if (stringList(value.checked_by) === null) issues.push(`${where}.checked_by must be a list of strings`);
  const appliesTo = stringList(value.applies_to);
  if (appliesTo === null || appliesTo.length === 0) issues.push(`${where}.applies_to must name at least one product`);
  if (typeof value.since !== "string" || !SINCE_PATTERN.test(value.since)) issues.push(`${where}.since must be a major.minor.patch version`);
  return issues;
}

function asRequirement(value: Record<string, unknown>): RequirementRecord {
  const source = value.source as Record<string, unknown>;
  return {
    id: value.id as string,
    statement: value.statement as string,
    level: value.level as RequirementLevel,
    source: {
      sections: source.sections as readonly string[],
      decisions: source.decisions as readonly string[],
      tests: source.tests as readonly string[],
    },
    checked_by: value.checked_by as readonly string[],
    applies_to: value.applies_to as readonly string[],
    since: value.since as string,
  };
}

/** Read spec/requirements.json. Issues are empty only when every record matches the schema. */
export function loadRequirements(root: string): LoadedRequirements {
  const path = join(root, "spec", "requirements.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    return { requirements: [], issues: [missing ? "spec/requirements.json is missing" : "spec/requirements.json is not JSON"] };
  }
  if (!isRecord(parsed) || !hasOnlyKnownKeys(parsed, new Set(["requirements"]))) {
    return { requirements: [], issues: ["spec/requirements.json must be an object with a requirements list"] };
  }
  if (!Array.isArray(parsed.requirements)) {
    return { requirements: [], issues: ["spec/requirements.json requirements must be a list"] };
  }
  const issues: string[] = [];
  const requirements: RequirementRecord[] = [];
  const seen = new Set<string>();
  parsed.requirements.forEach((value, index) => {
    const recordIssues = requirementIssues(value, index);
    issues.push(...recordIssues);
    if (recordIssues.length > 0 || !isRecord(value)) return;
    if (seen.has(value.id as string)) issues.push(`requirements[${index}].id repeats ${value.id as string}`);
    seen.add(value.id as string);
    requirements.push(asRequirement(value));
  });
  return { requirements, issues };
}

/** Every `.spec.ts` file under tests/, at any depth, sorted for a stable report. */
function specFiles(directory: string): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return entries
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return specFiles(path);
      return entry.isFile() && entry.name.endsWith(".spec.ts") ? [path] : [];
    })
    .sort((left, right) => left.localeCompare(right));
}

type StringLiteral = { readonly value: string };

const REGEX_PRECEDERS = new Set("([{,;:=!&|?+-*%^~<>".split(""));
const REGEX_KEYWORDS = new Set(["return", "case", "typeof", "in", "of", "new", "delete", "void", "throw", "else", "do", "yield", "await"]);

/** Replace comments and literal bodies with spaces at the same offsets, and remember
 *  where each real string literal started and what it held. Newlines stay in place so
 *  every index still maps to its source line. */
function blankLiterals(source: string): { code: string; strings: Map<number, StringLiteral> } {
  const code: string[] = source.split("");
  const strings = new Map<number, StringLiteral>();
  let lastSignificant = "";
  let lastWord = "";
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) if (code[index] !== "\n") code[index] = " ";
  };
  const isWordChar = (char: string) => /[A-Za-z0-9_$]/.test(char);

  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? "";
    const next = source[index + 1] ?? "";
    if (char === "/" && next === "/") {
      let end = index + 2;
      while (end < source.length && source[end] !== "\n") end += 1;
      blank(index, end);
      index = end;
      continue;
    }
    if (char === "/" && next === "*") {
      const close = source.indexOf("*/", index + 2);
      const end = close === -1 ? source.length : close + 2;
      blank(index, end);
      index = end;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      let end = index + 1;
      while (end < source.length) {
        const current = source[end] ?? "";
        if (current === "\\") {
          end += 2;
          continue;
        }
        if (current === char) break;
        end += 1;
      }
      const close = end < source.length && source[end] === char ? end : source.length;
      const body = source.slice(index + 1, close);
      // A template with interpolation has no single literal title: treat it as code.
      const isInterpolated = char === "`" && body.includes("${");
      if (!isInterpolated) strings.set(index, { value: body });
      blank(index, Math.min(close + 1, source.length));
      lastSignificant = char;
      lastWord = "";
      index = Math.min(close + 1, source.length);
      continue;
    }
    if (char === "/" && (lastSignificant === "" || REGEX_PRECEDERS.has(lastSignificant) || REGEX_KEYWORDS.has(lastWord))) {
      // A regex literal: consume to its unescaped closing slash outside a character class.
      let end = index + 1;
      let inClass = false;
      while (end < source.length) {
        const current = source[end] ?? "";
        if (current === "\\") {
          end += 2;
          continue;
        }
        if (current === "[") inClass = true;
        else if (current === "]") inClass = false;
        else if (current === "/" && !inClass) break;
        else if (current === "\n") break;
        end += 1;
      }
      const close = source[end] === "/" ? end + 1 : end;
      blank(index, close);
      lastSignificant = "/";
      lastWord = "";
      index = close;
      continue;
    }
    if (!/\s/.test(char)) {
      lastSignificant = char;
      if (isWordChar(char)) {
        const previous = index > 0 ? (source[index - 1] ?? "") : "";
        lastWord = isWordChar(previous) ? `${lastWord}${char}` : char;
      } else {
        lastWord = "";
      }
    }
    index += 1;
  }
  return { code: code.join(""), strings };
}

const TEST_IDENTIFIER = /(?<![A-Za-z0-9_$.])(x?test|x?it)\b/g;
const DESCRIBE_IDENTIFIER = /(?<![A-Za-z0-9_$.])x?describe\b/g;
const MODIFIERS_WITH_ARGS = new Set(["each", "skipIf", "todoIf", "onlyIf", "if", "runIf"]);
const KNOWN_MODIFIERS = new Set([
  "only",
  "failing",
  "concurrent",
  "serial",
  "skip",
  "todo",
  "skipIf",
  "todoIf",
  "if",
  "runIf",
  "each",
  "onlyIf",
]);
const SKIP_MODIFIERS = new Set(["skip", "todo", "skipIf", "todoIf", "if", "runIf", "onlyIf"]);
const STATE_MARKER = /^(?:\s*\[REQ-[A-Z]+-\d{3}\])*\s*\[(unverified|not_applicable)(?:\s*:\s*([^\]]*))?\]/i;
const TITLE_REASON = /\breason:\s*(\S[^\n]*)/i;

function skipBalanced(code: string, open: number): number {
  let depth = 0;
  for (let index = open; index < code.length; index += 1) {
    const char = code[index];
    if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return code.length;
}

function readModifiers(code: string, from: number): { readonly modifiers: readonly string[]; readonly cursor: number; readonly isCall: boolean } {
  let cursor = from;
  const modifiers: string[] = [];
  for (;;) {
    while (cursor < code.length && /\s/.test(code[cursor] ?? "")) cursor += 1;
    if (code[cursor] !== ".") return { modifiers, cursor, isCall: true };
    const nameMatch = /^\.([A-Za-z_$][A-Za-z0-9_$]*)/.exec(code.slice(cursor));
    if (nameMatch === null) return { modifiers, cursor, isCall: false };
    const modifier = nameMatch[1] ?? "";
    if (!KNOWN_MODIFIERS.has(modifier)) return { modifiers, cursor, isCall: false };
    modifiers.push(modifier);
    cursor += nameMatch[0].length;
    while (cursor < code.length && /\s/.test(code[cursor] ?? "")) cursor += 1;
    if (MODIFIERS_WITH_ARGS.has(modifier) && code[cursor] === "(") {
      cursor = skipBalanced(code, cursor);
    }
  }
}

type DescribeRange = {
  readonly open: number;
  readonly close: number;
  readonly isSkipped: boolean;
};

function describeRanges(code: string): readonly DescribeRange[] {
  const ranges: DescribeRange[] = [];
  for (const match of code.matchAll(DESCRIBE_IDENTIFIER)) {
    const start = match.index;
    if (start === undefined) continue;
    const parsed = readModifiers(code, start + match[0].length);
    if (!parsed.isCall) continue;
    let cursor = parsed.cursor;
    while (cursor < code.length && /\s/.test(code[cursor] ?? "")) cursor += 1;
    if (code[cursor] !== "(") continue;
    ranges.push({
      open: cursor,
      close: skipBalanced(code, cursor),
      isSkipped: match[0].startsWith("x") || parsed.modifiers.some((modifier) => SKIP_MODIFIERS.has(modifier)),
    });
  }
  return ranges;
}

/** A reason recorded inside the title (`[not_applicable: …]` or `reason: …`) or in a
 *  `//` comment on the test's own line or the line above it. */
function recordedReason(title: string, markerReason: string | undefined, sourceLines: readonly string[], line: number): string | null {
  if (markerReason !== undefined && markerReason.trim() !== "") return markerReason.trim();
  const inTitle = TITLE_REASON.exec(title);
  if (inTitle?.[1] !== undefined && inTitle[1].trim() !== "") return inTitle[1].trim();
  const ownLine = sourceLines[line - 1];
  if (ownLine !== undefined) {
    const comment = ownLine.indexOf("//");
    if (comment !== -1) {
      const match = TITLE_REASON.exec(ownLine.slice(comment));
      if (match?.[1] !== undefined && match[1].trim() !== "") return match[1].trim();
    }
  }
  const aboveLine = sourceLines[line - 2];
  if (aboveLine !== undefined && aboveLine.trimStart().startsWith("//")) {
    const match = TITLE_REASON.exec(aboveLine.slice(aboveLine.indexOf("//")));
    if (match?.[1] !== undefined && match[1].trim() !== "") return match[1].trim();
  }
  return null;
}

/** Every `test(...)` / `it(...)` call with a literal title in one file. */
export function scanTestSource(file: string, source: string): TestCitation[] {
  const { code, strings } = blankLiterals(source);
  const lines = source.split("\n");
  const describes = describeRanges(code);
  const found: TestCitation[] = [];
  for (const match of code.matchAll(TEST_IDENTIFIER)) {
    const start = match.index;
    if (start === undefined) continue;
    const parsed = readModifiers(code, start + match[0].length);
    if (!parsed.isCall) continue;
    let cursor = parsed.cursor;
    while (cursor < code.length && /\s/.test(code[cursor] ?? "")) cursor += 1;
    if (code[cursor] !== "(") continue;
    cursor += 1;
    while (cursor < code.length && /\s/.test(code[cursor] ?? "") && !strings.has(cursor)) cursor += 1;
    const literal = strings.get(cursor);
    if (literal === undefined) continue;
    const title = literal.value;
    const line = code.slice(0, start).split("\n").length;
    const citations = [...title.matchAll(CITATION_PATTERN)].map((citation) => citation[1] ?? "").filter((id) => id !== "");
    const marker = STATE_MARKER.exec(title);
    const declared = marker?.[1]?.toLowerCase() as TestState | undefined;
    const isSkipped =
      match[0].startsWith("x") ||
      parsed.modifiers.some((modifier) => SKIP_MODIFIERS.has(modifier)) ||
      describes.some((range) => range.isSkipped && start > range.open && start < range.close);
    const isFailing = parsed.modifiers.includes("failing");
    const state: TestState = isSkipped ? "skipped" : isFailing ? "unverified" : (declared ?? "active");
    const reason = state === "active" ? null : recordedReason(title, marker?.[2], lines, line);
    found.push({ file, line, title, citations, state, reason });
  }
  return found;
}

/** Every test call with a literal title under tests/, with the file path relative to
 *  the repository root and forward slashes on every platform. */
export function scanTests(root: string): TestCitation[] {
  const tests: TestCitation[] = [];
  for (const path of specFiles(join(root, "tests"))) {
    const file = relative(root, path).split(sep).join("/");
    tests.push(...scanTestSource(file, readFileSync(path, "utf8")));
  }
  return tests;
}

/** The coverage facts of one requirement set: blocking ids with no active citing test,
 *  restricted to `scope` when a task or a change narrows what this run refuses. */
export function coverage(requirements: readonly RequirementRecord[], tests: readonly TestCitation[], scope?: ReadonlySet<string>): {
  readonly blockingCount: number;
  readonly testedCount: number;
  readonly untested: readonly string[];
} {
  const activeCitations = new Set<string>();
  for (const test of tests) {
    if (test.state !== "active") continue;
    for (const id of test.citations) activeCitations.add(id);
  }
  const blocking = requirements.filter((requirement) => requirement.level === "blocking");
  const scoped = scope === undefined ? blocking : blocking.filter((requirement) => scope.has(requirement.id));
  const untested = scoped.filter((requirement) => !activeCitations.has(requirement.id)).map((requirement) => requirement.id);
  const testedCount = scoped.filter((requirement) => activeCitations.has(requirement.id)).length;
  return { blockingCount: scoped.length, testedCount, untested };
}
