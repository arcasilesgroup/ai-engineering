// The requirement record of design section 26.3, and the one refusal V0 can
// already prove: a blocking requirement whose id no test title cites.
// The other six refusals belong to the later traceability gate.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LEVELS = new Set(["blocking", "advisory", "unverified"]);
const RECORD_KEYS = new Set(["id", "statement", "level", "source", "checked_by", "applies_to", "since"]);
const SOURCE_KEYS = new Set(["sections", "decisions", "tests"]);
const ID_PATTERN = /^REQ-[A-Z]+-\d{3}$/;
const SINCE_PATTERN = /^\d+\.\d+\.\d+$/;
const DECISION_PATTERN = /^(?:DV|DS)\d+$/;
const CITATION_PATTERN = /\[(REQ-[A-Z]+-\d{3})\]/g;

// A trailing // comment that follows code on the same line is not stripped: the known limit.
const TITLE_PATTERN =
  /(?<!["'`.])\b(?:test|it)(?:\.each\([\s\S]*?\)\(|(?:\.(?:only|failing|concurrent))?\()\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`)/g;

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

export type TraceabilityReport = {
  readonly check: "conformance.traceability";
  readonly requirement_count: number;
  readonly blocking_count: number;
  readonly tested_count: number;
  readonly untested: readonly string[];
  readonly outcome: "pass" | "fail";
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

function specFiles(directory: string): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return entries.flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return specFiles(path);
    return entry.isFile() && entry.name.endsWith(".spec.ts") ? [path] : [];
  });
}

function withoutComments(source: string): string {
  const kept: string[] = [];
  let inBlockComment = false;
  for (const line of source.split("\n")) {
    let rest = line;
    if (inBlockComment) {
      const end = rest.indexOf("*/");
      if (end === -1) continue;
      inBlockComment = false;
      rest = rest.slice(end + 2);
    }
    rest = rest.replace(/\/\*[^\n]*?\*\//g, "");
    const opener = rest.indexOf("/*");
    if (opener !== -1) {
      inBlockComment = true;
      rest = rest.slice(0, opener);
    }
    kept.push(rest);
  }
  return kept.filter((line) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*")).join("\n");
}

/** Requirement ids cited in a test title under tests/. A citation anywhere else does not count. */
export function citedRequirementIds(root: string): Set<string> {
  const cited = new Set<string>();
  for (const path of specFiles(join(root, "tests"))) {
    const source = withoutComments(readFileSync(path, "utf8"));
    for (const title of source.matchAll(TITLE_PATTERN)) {
      const titleText = title[1] ?? title[2] ?? title[3] ?? "";
      for (const citation of titleText.matchAll(CITATION_PATTERN)) cited.add(citation[1] ?? "");
    }
  }
  cited.delete("");
  return cited;
}

/** Names each blocking requirement that no test title cites. Advisory and unverified requirements do not fail this check. */
export function traceabilityReport(
  requirements: readonly RequirementRecord[],
  citedIds: ReadonlySet<string>,
): TraceabilityReport {
  const blocking = requirements.filter((requirement) => requirement.level === "blocking");
  const untested = blocking.filter((requirement) => !citedIds.has(requirement.id)).map((requirement) => requirement.id);
  const testedCount = blocking.length - untested.length;
  return {
    check: "conformance.traceability",
    requirement_count: requirements.length,
    blocking_count: blocking.length,
    tested_count: testedCount,
    untested,
    outcome: untested.length === 0 ? "pass" : "fail",
  };
}
