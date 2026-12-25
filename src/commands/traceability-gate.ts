// The seven refusals of `conformance.traceability` (design 26.3), and the design-lock
// drift check the same gate enforces:
//
//   1. a blocking requirement with no citing test
//   2. a test that cites an unknown requirement id
//   3. a cited test that is skipped, unverified or not_applicable without a recorded reason
//   4. a requirement citing a design section or decision that does not exist
//   5. a changed file that no task record lists
//   6. a public command, flag or schema in the code that the contract does not declare
//   7. a new core module or a new dependency that no requirement allows
//
// On top of them, the gate reads the design document and verifies its SHA-256 against
// `spec/design.lock`, failing closed when either file is missing, unreadable or changed.
//
// What this module reads is the repository it is handed, never the process's cwd:
// spec/requirements.json, spec/tasks/*.json, tests/**/*.spec.ts, spec/design.lock,
// docs/v6/design.md, spec/contracts.json, src/** and (with --base) the git diff
// against the common ancestor of that ref and HEAD; the base side of that diff, the src/
// tree and package.json also come from the ancestor. With --task and --base it reads
// spec/tasks/<id>.json and spec/requirements.json from the tip of the base ref. An existing
// base task record is the authority for refusal 5 and cannot be widened; when the base has
// no record, a task record brought by the change is the authority for its inputs.files
// and outputs.files, while the test: paths its spec_ids name still come from the base
// ref's spec/requirements.json.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { isolatedGit } from "../git/run.ts";
import { VERSION } from "../version.ts";
import { checkResultRecord, type CheckFinding, type CheckResultRecord } from "./check-result.ts";
import {
  coverage,
  loadRequirements,
  scanTestSource,
  scanTests,
  type RequirementRecord,
  type TestCitation,
} from "./traceability.ts";

const CHECK_ID = "conformance.traceability";
const LOCK_PATH = "spec/design.lock";
const CONTRACTS_PATH = "spec/contracts.json";
const DEFAULT_DESIGN_PATH = "docs/v6/design.md";
const SAFE_REF = /^[A-Za-z0-9_./~^@{}-]+$/;
const SCHEMA_ID = /arcasiles\.[a-z0-9-]+\/v\d+/g;

/** One error finding of the gate. Every refusal is an error: a warning never blocks. */
export type GateFinding = CheckFinding & {
  readonly rule: string;
  readonly severity: "error";
  readonly message: string;
};

export type DesignReport = {
  readonly path: string;
  readonly sha256: string | null;
  readonly outcome: "match" | "mismatch" | "missing-lock" | "missing" | "invalid";
};

export type ConformanceReport = {
  readonly check: "conformance.traceability";
  readonly requirement_count: number;
  readonly blocking_count: number;
  readonly tested_count: number;
  readonly untested: readonly string[];
  readonly unverified_count: number;
  readonly unverified: readonly string[];
  readonly orphans: readonly string[];
  readonly findings: readonly GateFinding[];
  readonly coverage_scope: "all" | "task" | "changed";
  readonly task: string | null;
  readonly base: string | null;
  readonly design: DesignReport;
  readonly outcome: "pass" | "fail";
  readonly record: CheckResultRecord;
};

export type GateOptions = {
  /** The open task of this run (design 26.7): narrows refusal 1 to its requirements
   *  and switches refusal 5 on, because each changed file must be listed by that task's record (a new record may arrive with its code). */
  readonly task?: string;
  /** The base ref the change is measured against; switches refusals 5 and 7 on. */
  readonly base?: string;
  /** The command line recorded in the check-result record. */
  readonly command?: string;
};

type TaskRecord = {
  readonly id: string;
  readonly spec_ids: readonly string[];
  readonly inputs: { readonly files: readonly string[] };
  readonly outputs: { readonly files: readonly string[] };
};

type Contracts = {
  readonly commands: Readonly<Record<string, readonly string[]>>;
  readonly schemas: readonly string[];
};

type ChangeSet = {
  readonly hasChanges: boolean;
  readonly changed: readonly string[];
  readonly added: readonly string[];
  readonly renameSources: readonly string[];
  readonly baseSrcFiles: readonly string[];
  readonly currentDeps: readonly string[];
  readonly baseDeps: readonly string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || item.trim() === "")) return null;
  return value;
}

function finding(rule: string, message: string, file?: string, line?: number): GateFinding {
  return line === undefined
    ? { rule, severity: "error", message, ...(file === undefined ? {} : { file }) }
    : { rule, severity: "error", message, ...(file === undefined ? {} : { file }), line };
}

function normalizePath(path: string): string {
  return path.split(sep).join("/");
}

/** A repository-relative path that cannot leave the repository. */
function isSafeRelativePath(path: string): boolean {
  if (path.trim() === "" || isAbsolute(path)) return false;
  return path.split(/[\\/]/).every((segment) => segment !== ".." && segment !== "");
}

type DesignFacts = {
  readonly sections: ReadonlySet<string>;
  readonly decisions: ReadonlySet<string>;
  readonly text: string | null;
  readonly decisionsKnown: boolean;
  readonly catalogueIssue: string | null;
};

/** Every numbered heading in the design (`## 26`, `### 26.3`) and every decision row
 *  of section 22 (`| DV31 |`, `| DS1 |`). When the repository ships `spec/decisions.json`,
 *  that catalogue replaces the design's table, as design 26.3 rule 2 names. */
function designFacts(root: string, designPath: string): DesignFacts {
  let text: string | null = null;
  try {
    text = readFileSync(join(root, designPath), "utf8");
  } catch {
    text = null;
  }
  const sections = new Set<string>();
  const decisions = new Set<string>();
  if (text !== null) {
    for (const line of text.split("\n")) {
      const heading = /^#{1,6}\s+(\d+(?:\.\d+)*)(?:\.)?\s/.exec(line);
      if (heading?.[1] !== undefined) sections.add(heading[1]);
      const row = /^\|\s*((?:DV|DS)\d+)\s*\|/.exec(line);
      if (row?.[1] !== undefined) decisions.add(row[1]);
    }
  }
  let decisionsKnown = text !== null;
  let catalogueIssue: string | null = null;
  const catalogue = join(root, "spec", "decisions.json");
  if (existsSync(catalogue)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(catalogue, "utf8"));
      const entries = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.decisions) ? parsed.decisions : null;
      if (entries === null) {
        catalogueIssue = "spec/decisions.json must be a list of decision ids or an object with a decisions list";
      } else {
        decisions.clear();
        for (const entry of entries) {
          const id = typeof entry === "string" ? entry : isRecord(entry) && typeof entry.id === "string" ? entry.id : null;
          if (id !== null) decisions.add(id);
        }
        decisionsKnown = true;
      }
    } catch {
      catalogueIssue = "spec/decisions.json is not JSON";
    }
  }
  return { sections, decisions, text, decisionsKnown, catalogueIssue };
}

type LockCheck = {
  readonly findings: readonly GateFinding[];
  readonly design: DesignReport;
  readonly designPath: string;
};

/** Read spec/design.lock, then hash the document it names. Never passes on absence:
 *  a missing lock, a missing document, a malformed lock and a wrong hash all fail. */
function verifyDesignLock(root: string): LockCheck {
  const lockFile = join(root, LOCK_PATH);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(lockFile, "utf8"));
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    const outcome = missing ? "missing-lock" : "invalid";
    return {
      findings: [
        missing
          ? finding("design-lock-missing", "spec/design.lock is missing", LOCK_PATH)
          : finding("design-lock-invalid", "spec/design.lock is not JSON", LOCK_PATH),
      ],
      design: { path: DEFAULT_DESIGN_PATH, sha256: null, outcome },
      designPath: DEFAULT_DESIGN_PATH,
    };
  }
  const keys = isRecord(parsed) ? Object.keys(parsed) : [];
  const lock = isRecord(parsed) ? parsed : {};
  const lockValid =
    keys.length === 3 &&
    typeof lock.path === "string" &&
    isSafeRelativePath(lock.path) &&
    lock.algorithm === "sha256" &&
    typeof lock.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(lock.sha256);
  if (!lockValid) {
    return {
      findings: [finding("design-lock-invalid", "spec/design.lock must name a relative path, algorithm sha256 and a 64-hex sha256", LOCK_PATH)],
      design: { path: DEFAULT_DESIGN_PATH, sha256: null, outcome: "invalid" },
      designPath: DEFAULT_DESIGN_PATH,
    };
  }
  const designPath = lock.path as string;
  let bytes: Buffer;
  try {
    bytes = readFileSync(join(root, designPath));
  } catch {
    return {
      findings: [finding("design-missing", `the design document ${designPath} named by spec/design.lock is missing or unreadable`, designPath)],
      design: { path: designPath, sha256: lock.sha256 as string, outcome: "missing" },
      designPath,
    };
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== lock.sha256) {
    return {
      findings: [
        finding(
          "design-hash-mismatch",
          `the design document ${designPath} hashes to ${digest}, but spec/design.lock records ${lock.sha256 as string}`,
          designPath,
        ),
      ],
      design: { path: designPath, sha256: digest, outcome: "mismatch" },
      designPath,
    };
  }
  return {
    findings: [],
    design: { path: designPath, sha256: digest, outcome: "match" },
    designPath,
  };
}

function sourceFindings(requirements: readonly RequirementRecord[], facts: DesignFacts): GateFinding[] {
  const findings: GateFinding[] = [];
  if (facts.catalogueIssue !== null) findings.push(finding("missing-source", facts.catalogueIssue, "spec/decisions.json"));
  for (const requirement of requirements) {
    if (facts.text !== null) {
      for (const section of requirement.source.sections) {
        if (!facts.sections.has(section)) {
          findings.push(
            finding("missing-source", `requirement ${requirement.id} cites design section ${section}, which the design does not have`, "spec/requirements.json"),
          );
        }
      }
    }
    if (!facts.decisionsKnown) continue;
    for (const decision of requirement.source.decisions) {
      if (!facts.decisions.has(decision)) {
        findings.push(
          finding("missing-source", `requirement ${requirement.id} cites decision ${decision}, which the decision catalogue does not have`, "spec/requirements.json"),
        );
      }
    }
  }
  return findings;
}

function citationFindings(requirements: readonly RequirementRecord[], tests: readonly TestCitation[]): {
  readonly findings: readonly GateFinding[];
  readonly orphans: readonly string[];
} {
  const known = new Set(requirements.map((requirement) => requirement.id));
  const orphanIds = new Set<string>();
  const findings: GateFinding[] = [];
  for (const test of tests) {
    for (const id of test.citations) {
      if (known.has(id)) continue;
      orphanIds.add(id);
      findings.push(
        finding("unknown-requirement", `test at ${test.file}:${test.line} cites unknown requirement ${id} ("${test.title}")`, test.file, test.line),
      );
    }
    if (test.state === "active" || test.reason !== null || test.citations.length === 0) continue;
    findings.push(
      finding(
        "unrecorded-skip",
        `cited test at ${test.file}:${test.line} is ${test.state} without a recorded reason (cites ${test.citations.join(", ")})`,
        test.file,
        test.line,
      ),
    );
  }
  return { findings, orphans: [...orphanIds].sort((left, right) => left.localeCompare(right)) };
}

const WIDENED_SCOPE_WAY_OUT = "a follow-up brings a new record with a longer id";

function parseTaskRecord(value: unknown, taskId: string, path: string): { readonly task: TaskRecord | null; readonly finding: GateFinding | null } {
  if (!isRecord(value)) {
    return { task: null, finding: finding("missing-task", `open task ${taskId} at ${path} is not a task record`, path) };
  }
  if (typeof value.id !== "string" || value.id !== taskId) {
    return { task: null, finding: finding("missing-task", `open task ${taskId} at ${path} must carry id ${taskId}`, path) };
  }
  const specIds = stringList(value.spec_ids);
  const inputs = isRecord(value.inputs) ? stringList(value.inputs.files) : null;
  const outputs = isRecord(value.outputs) ? stringList(value.outputs.files) : null;
  if (specIds === null || inputs === null || outputs === null) {
    return { task: null, finding: finding("missing-task", `open task ${taskId} at ${path} lacks spec_ids, inputs.files or outputs.files`, path) };
  }
  return { task: { id: value.id, spec_ids: specIds, inputs: { files: inputs }, outputs: { files: outputs } }, finding: null };
}

function readWorkingTask(root: string, taskId: string, path: string): { readonly found: boolean; readonly task: TaskRecord | null; readonly finding: GateFinding | null } {
  let text: string;
  try {
    text = readFileSync(join(root, "spec", "tasks", `${taskId}.json`), "utf8");
  } catch {
    return { found: false, task: null, finding: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { found: true, task: null, finding: finding("missing-task", `open task ${taskId} at ${path} is not a task record`, path) };
  }
  return { found: true, ...parseTaskRecord(parsed, taskId, path) };
}

function readBaseTask(root: string, taskId: string, baseRef: string, path: string): { readonly found: boolean; readonly task: TaskRecord | null; readonly finding: GateFinding | null } {
  const shown = isolatedGit(root, ["show", `${baseRef}:${path}`]);
  if (shown.status !== 0) return { found: false, task: null, finding: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(shown.stdout);
  } catch {
    return { found: true, task: null, finding: finding("missing-task", `open task ${taskId} at ${path} in ${baseRef} is not a task record`, path) };
  }
  return { found: true, ...parseTaskRecord(parsed, taskId, path) };
}

type TaskRead = {
  readonly task: TaskRecord | null;
  readonly findings: readonly GateFinding[];
};

type RequirementChecks = Pick<RequirementRecord, "id" | "checked_by">;

function checkedByTestPatterns(requirement: RequirementChecks): readonly string[] {
  return requirement.checked_by
    .filter((entry) => entry.startsWith("test:"))
    .map((entry) => entry.slice("test:".length));
}

function allowedTaskPatterns(taskId: string, task: TaskRecord, requirements: readonly RequirementChecks[]): readonly string[] {
  const patterns = new Set<string>([...task.inputs.files, ...task.outputs.files, `spec/tasks/${taskId}.json`]);
  for (const id of task.spec_ids) {
    const requirement = requirements.find((candidate) => candidate.id === id);
    if (requirement === undefined) continue;
    for (const pattern of checkedByTestPatterns(requirement)) patterns.add(pattern);
  }
  return [...patterns];
}

function readBaseRequirements(root: string, baseRef: string): readonly RequirementChecks[] {
  const shown = isolatedGit(root, ["show", `${baseRef}:spec/requirements.json`]);
  if (shown.status !== 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(shown.stdout);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.requirements)) return [];
  const records: RequirementChecks[] = [];
  for (const value of parsed.requirements) {
    if (!isRecord(value) || typeof value.id !== "string" || !Array.isArray(value.checked_by)) continue;
    if (value.checked_by.some((entry) => typeof entry !== "string")) continue;
    records.push({ id: value.id, checked_by: value.checked_by });
  }
  return records;
}

/** Read the open task. With --base the task record is the authority for refusal 5.
 *  When the base commit already holds the task record, it cannot be widened: any added
 *  input or output pattern not already allowed by the base task is refused as
 *  widened-task-scope, and head task changes never expand the allow-list. When the base
 *  commit has no record and the change brings one, the head record itself is the authority,
 *  so a task record may arrive in the same pull request as its code; the test: paths its
 *  spec_ids name still come from the base commit's spec/requirements.json, never from a
 *  requirement edited in the same change. */
function readTask(
  root: string,
  taskId: string,
  baseRef: string | undefined,
  requirements: readonly RequirementRecord[],
  baseRequirements: readonly RequirementChecks[],
): TaskRead {
  const path = `spec/tasks/${taskId}.json`;
  if (!/^[A-Za-z0-9-]+$/.test(taskId)) {
    return { task: null, findings: [finding("missing-task", `the open task id ${JSON.stringify(taskId)} is not a task id`, path)] };
  }
  if (baseRef === undefined) {
    const head = readWorkingTask(root, taskId, path);
    if (!head.found) {
      return { task: null, findings: [finding("missing-task", `open task ${taskId} is missing or unreadable at ${path}`, path)] };
    }
    return { task: head.task, findings: head.finding === null ? [] : [head.finding] };
  }
  const base = readBaseTask(root, taskId, baseRef, path);
  const head = readWorkingTask(root, taskId, path);
  if (!base.found) {
    if (!head.found) {
      return { task: null, findings: [finding("missing-task", `open task ${taskId} is missing at ${path}`, path)] };
    }
    if (head.task === null) return { task: null, findings: head.finding === null ? [] : [head.finding] };
    return { task: head.task, findings: head.finding === null ? [] : [head.finding] };
  }
  if (base.task === null) return { task: null, findings: base.finding === null ? [] : [base.finding] };
  const findings: GateFinding[] = [];
  if (head.finding !== null) findings.push(head.finding);
  const headInputs = head.task?.inputs.files ?? [];
  const headOutputs = head.task?.outputs.files ?? [];
  const baseAllowed = allowedTaskPatterns(taskId, base.task, baseRequirements);
  for (const pattern of headInputs) {
    if (patternsCover(pattern, baseAllowed)) continue;
    findings.push(
      finding(
        "widened-task-scope",
        `task ${taskId} widens inputs.files with "${pattern}" against base ${baseRef}; ${WIDENED_SCOPE_WAY_OUT}`,
        path,
      ),
    );
  }
  for (const pattern of headOutputs) {
    if (patternsCover(pattern, baseAllowed)) continue;
    findings.push(
      finding(
        "widened-task-scope",
        `task ${taskId} widens outputs.files with "${pattern}" against base ${baseRef}; ${WIDENED_SCOPE_WAY_OUT}`,
        path,
      ),
    );
  }
  const headById = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  for (const id of base.task.spec_ids) {
    const headRequirement = headById.get(id);
    if (headRequirement === undefined) continue;
    for (const pattern of checkedByTestPatterns(headRequirement)) {
      if (patternsCover(pattern, baseAllowed)) continue;
      findings.push(
        finding(
          "widened-task-scope",
          `requirement ${id} widens checked_by with "test:${pattern}" against base ${baseRef}; ${WIDENED_SCOPE_WAY_OUT}`,
          "spec/requirements.json",
        ),
      );
    }
  }
  return { task: base.task, findings };
}

/** Representative file paths the added pattern admits, so a base pattern covers it only
 *  when every witness matches one of the base patterns. */
function patternWitnesses(pattern: string): readonly string[] {
  const clean = pattern.replace(/^\.\//, "");
  if (clean.endsWith("/")) return [`${clean}witness`, `${clean}witness/deep`];
  if (!/[*?]/.test(clean)) return [clean, `${clean}/witness`, `${clean}/witness/deep`];
  const fill = (star: string, globstar: string, question: string): string => {
    let out = "";
    for (let index = 0; index < clean.length; index += 1) {
      const char = clean[index] ?? "";
      if (char === "*" && clean[index + 1] === "*") {
        out += globstar;
        index += 1;
      } else if (char === "*") {
        out += star;
      } else if (char === "?") {
        out += question;
      } else {
        out += char;
      }
    }
    return out;
  };
  return [
    fill("witness", "witness/deep", "w"),
    fill("", "", ""),
    fill("witness", "witness", "w"),
  ];
}

function patternsCover(added: string, bases: readonly string[]): boolean {
  const clean = added.replace(/^\.\//, "");
  if (bases.some((base) => base.replace(/^\.\//, "") === clean)) return true;
  return patternWitnesses(clean).every((witness) => bases.some((base) => patternMatches(base, witness)));
}

/** Convert one task-file pattern to a matcher. A trailing `/` is a folder prefix; `*`
 *  stays inside one path segment and `**` spans them, the glob dialect task records use. */
function patternMatches(pattern: string, file: string): boolean {
  const clean = pattern.replace(/^\.\//, "");
  if (clean.endsWith("/")) return file.startsWith(clean);
  if (!/[*?]/.test(clean)) return file === clean || file.startsWith(`${clean}/`);
  let expression = "";
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index] ?? "";
    if (char === "*") {
      if (clean[index + 1] === "*") {
        expression += ".*";
        index += 1;
      } else {
        expression += "[^/]*";
      }
    } else if (char === "?") {
      expression += "[^/]";
    } else {
      expression += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${expression}$`).test(file);
}

function gitLines(root: string, args: readonly string[]): { readonly ok: boolean; readonly lines: readonly string[]; readonly error: string } {
  const done = isolatedGit(root, [...args]);
  if (done.status !== 0) return { ok: false, lines: [], error: done.stderr.trim() || `git exited ${done.status}` };
  return {
    ok: true,
    lines: done.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== ""),
    error: "",
  };
}

function packageDeps(text: string | null): readonly string[] | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return null;
    const names = new Set<string>();
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      const block = parsed[field];
      if (isRecord(block)) for (const name of Object.keys(block)) names.add(name);
    }
    return [...names].sort((left, right) => left.localeCompare(right));
  } catch {
    return null;
  }
}

type ChangeRead = {
  readonly changes: ChangeSet;
  readonly mergeBase: string | undefined;
  readonly findings: readonly GateFinding[];
};

function readChanges(root: string, baseRef: string | undefined): ChangeRead {
  const empty: ChangeSet = { hasChanges: false, changed: [], added: [], renameSources: [], baseSrcFiles: [], currentDeps: [], baseDeps: [] };
  if (baseRef === undefined) return { changes: empty, mergeBase: undefined, findings: [] };
  if (!SAFE_REF.test(baseRef) || baseRef.startsWith("-")) {
    return { changes: empty, mergeBase: undefined, findings: [finding("git-diff-unavailable", `base ref ${JSON.stringify(baseRef)} is not a plain git ref`)] };
  }
  const verify = isolatedGit(root, ["rev-parse", "--verify", `${baseRef}^{commit}`]);
  if (verify.status !== 0) {
    return {
      changes: empty,
      mergeBase: undefined,
      findings: [finding("git-diff-unavailable", `cannot resolve base ref ${baseRef}: ${verify.stderr.trim() || `git exited ${verify.status}`}`)],
    };
  }
  // The branch answers for what it changed since it diverged. A commit that landed on
  // the base afterward is not one of those files, modules, or dependencies.
  const ancestor = isolatedGit(root, ["merge-base", baseRef, "HEAD"]);
  const mergeBase = ancestor.status === 0 ? ancestor.stdout.trim() : "";
  if (mergeBase === "") {
    const why = ancestor.stderr.trim() || (ancestor.status !== 0 ? `git merge-base exited ${ancestor.status}` : "git merge-base returned no commit");
    return {
      changes: empty,
      mergeBase: undefined,
      findings: [finding("git-diff-unavailable", `cannot find a common ancestor of ${baseRef} and HEAD: ${why}`)],
    };
  }
  const changed = gitLines(root, ["diff", "--name-status", "-M", mergeBase]);
  if (!changed.ok) {
    return {
      changes: empty,
      mergeBase: undefined,
      findings: [finding("git-diff-unavailable", `cannot read the changed files against the common ancestor of ${baseRef} and HEAD: ${changed.error}`)],
    };
  }
  const changedPaths: string[] = [];
  const addedPaths: string[] = [];
  const renameSources: string[] = [];
  for (const line of changed.lines) {
    const fields = line.split("\t");
    const status = fields[0] ?? "";
    const first = fields[1];
    if (first === undefined) continue;
    if (status.startsWith("R") || status.startsWith("C")) {
      const destination = normalizePath(fields[2] ?? first);
      changedPaths.push(destination);
      addedPaths.push(destination);
      if (status.startsWith("R")) renameSources.push(normalizePath(first));
    } else {
      changedPaths.push(normalizePath(first));
      if (status.startsWith("A")) addedPaths.push(normalizePath(first));
    }
  }
  const baseSrc = gitLines(root, ["ls-tree", "-r", "--name-only", mergeBase, "--", "src"]);
  const basePackage = isolatedGit(root, ["show", `${mergeBase}:package.json`]);
  const currentPackage = existsSync(join(root, "package.json")) ? readFileSync(join(root, "package.json"), "utf8") : null;
  const baseDeps = packageDeps(basePackage.status === 0 ? basePackage.stdout : null) ?? [];
  const currentDeps = packageDeps(currentPackage) ?? [];
  return {
    changes: {
      hasChanges: true,
      changed: changedPaths,
      added: addedPaths,
      renameSources,
      baseSrcFiles: baseSrc.ok ? baseSrc.lines.map(normalizePath) : [],
      currentDeps,
      baseDeps,
    },
    mergeBase,
    findings: [],
  };
}

export function uncoveredFiles(taskId: string, task: TaskRecord, requirements: readonly RequirementChecks[], changed: readonly string[]): readonly GateFinding[] {
  const allowed = allowedTaskPatterns(taskId, task, requirements);
  return changed
    .filter((file) => !allowed.some((pattern) => patternMatches(pattern, file)))
    .map((file) =>
      finding("uncovered-file", `changed file "${file}" is not allowed by the task record for task ${task.id}`, file),
    );
}

/** New top-level modules under src/ and new package dependencies, each refused unless a
 *  requirement's checked_by names it (`module:src/<name>` or `dep:<package>`). */
function growthFindings(root: string, requirements: readonly RequirementRecord[], changes: ChangeSet): readonly GateFinding[] {
  if (!changes.hasChanges) return [];
  const allowed = new Set<string>();
  for (const requirement of requirements) {
    for (const entry of requirement.checked_by) allowed.add(entry.replace(/\/$/, ""));
  }
  const findings: GateFinding[] = [];
  const modules = new Set<string>();
  for (const file of changes.added) {
    const match = /^src\/([^/]+)\/.+/.exec(file);
    if (match?.[1] !== undefined) modules.add(`src/${match[1]}`);
  }
  for (const module of [...modules].sort((left, right) => left.localeCompare(right))) {
    if (changes.baseSrcFiles.some((file) => file.startsWith(`${module}/`))) continue;
    if (allowed.has(`module:${module}`)) continue;
    findings.push(
      finding(
        "unallowed-growth",
        `new core module "${module}" is allowed by no requirement (name module:${module} in a requirement's checked_by)`,
        module,
      ),
    );
  }
  const base = new Set(changes.baseDeps);
  for (const dependency of changes.currentDeps) {
    if (base.has(dependency) || allowed.has(`dep:${dependency}`)) continue;
    findings.push(
      finding(
        "unallowed-growth",
        `new dependency "${dependency}" is allowed by no requirement (name dep:${dependency} in a requirement's checked_by)`,
        "package.json",
      ),
    );
  }
  return findings;
}

function readContracts(root: string): { readonly contracts: Contracts; readonly findings: readonly GateFinding[] } {
  const empty: Contracts = { commands: {}, schemas: [] };
  const path = join(root, CONTRACTS_PATH);
  if (!existsSync(path)) return { contracts: empty, findings: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return { contracts: empty, findings: [finding("contract-declaration-invalid", "spec/contracts.json is not JSON", CONTRACTS_PATH)] };
  }
  if (!isRecord(parsed)) {
    return { contracts: empty, findings: [finding("contract-declaration-invalid", "spec/contracts.json must be an object", CONTRACTS_PATH)] };
  }
  const commands: Record<string, readonly string[]> = {};
  if (parsed.commands !== undefined) {
    if (!isRecord(parsed.commands)) {
      return { contracts: empty, findings: [finding("contract-declaration-invalid", "spec/contracts.json commands must be an object", CONTRACTS_PATH)] };
    }
    for (const [verb, flags] of Object.entries(parsed.commands)) {
      const list = stringList(flags);
      if (list === null) {
        return {
          contracts: empty,
          findings: [finding("contract-declaration-invalid", `spec/contracts.json commands.${verb} must be a list of flags`, CONTRACTS_PATH)],
        };
      }
      commands[verb] = list;
    }
  }
  let schemas: readonly string[] = [];
  if (parsed.schemas !== undefined) {
    const list = stringList(parsed.schemas);
    if (list === null) {
      return { contracts: empty, findings: [finding("contract-declaration-invalid", "spec/contracts.json schemas must be a list of schema ids", CONTRACTS_PATH)] };
    }
    schemas = list;
  }
  return { contracts: { commands, schemas }, findings: [] };
}

type CodeSurface = {
  readonly commands: ReadonlyMap<string, readonly string[]>;
  readonly schemas: ReadonlyMap<string, string>;
};

function sourceFiles(directory: string, extensions: readonly string[]): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path, extensions);
      return entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
    })
    .sort((left, right) => left.localeCompare(right));
}

/** The public surface the code exposes: verbs and flags declared by the command tree,
 *  and every `arcasiles.<name>/v<n>` schema identifier a source file emits. */
function codeSurface(root: string): CodeSurface {
  const commands = new Map<string, readonly string[]>();
  const verbsFile = join(root, "src", "shared-verbs.ts");
  if (existsSync(verbsFile)) {
    const source = readFileSync(verbsFile, "utf8");
    const verbs = [...source.matchAll(/verb:\s*"([^"]+)"/g)];
    verbs.forEach((match, index) => {
      const verb = match[1] ?? "";
      const start = match.index ?? 0;
      const end = verbs[index + 1]?.index ?? source.length;
      const block = source.slice(start, end);
      const flags = [...block.matchAll(/\bflag:\s*"(--[^"]+)"/g)].map((flag) => flag[1] ?? "");
      commands.set(verb, flags);
    });
  }
  const schemas = new Map<string, string>();
  for (const path of sourceFiles(join(root, "src"), [".ts", ".tsx", ".js", ".mjs", ".cjs"])) {
    const file = normalizePath(relative(root, path));
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(SCHEMA_ID)) {
      if (!schemas.has(match[0])) schemas.set(match[0], file);
    }
  }
  return { commands, schemas };
}

function contractFindings(surface: CodeSurface, contracts: Contracts): readonly GateFinding[] {
  const findings: GateFinding[] = [];
  for (const [verb, flags] of surface.commands) {
    const declared = contracts.commands[verb];
    if (declared === undefined) {
      findings.push(
        finding("undeclared-contract", `public command "${verb}" is not declared in spec/contracts.json`, "src/shared-verbs.ts"),
      );
      continue;
    }
    for (const flag of flags) {
      if (declared.includes(flag)) continue;
      findings.push(
        finding("undeclared-contract", `flag "${flag}" of public command "${verb}" is not declared in spec/contracts.json`, "src/shared-verbs.ts"),
      );
    }
  }
  for (const [schema, file] of surface.schemas) {
    if (contracts.schemas.includes(schema)) continue;
    findings.push(finding("undeclared-contract", `schema "${schema}" emitted in code is not declared in spec/contracts.json`, file));
  }
  return findings;
}

function canonicalValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort((left, right) => left.localeCompare(right))
      .map((key) => `${JSON.stringify(key)}:${canonicalValue(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function requirementRecordsById(text: string): ReadonlyMap<string, string> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.requirements)) return null;
  const records = new Map<string, string>();
  for (const value of parsed.requirements) {
    if (isRecord(value) && typeof value.id === "string") records.set(value.id, canonicalValue(value));
  }
  return records;
}

function changedRequirementIds(
  root: string,
  requirements: readonly RequirementRecord[],
  tests: readonly TestCitation[],
  changes: ChangeSet,
  mergeBase: string | undefined,
): Set<string> {
  const changedSet = new Set(changes.changed);
  const renameSourceSet = new Set(changes.renameSources);
  const touched = new Set<string>();
  for (const test of tests) {
    if (changedSet.has(test.file)) for (const id of test.citations) touched.add(id);
  }
  const basePaths = new Set([...changes.changed, ...changes.renameSources]);
  for (const file of basePaths) {
    if (!file.endsWith(".spec.ts") || mergeBase === undefined) continue;
    const old = isolatedGit(root, ["show", `${mergeBase}:${file}`]);
    if (old.status !== 0) continue;
    for (const test of scanTestSource(file, old.stdout)) {
      for (const id of test.citations) touched.add(id);
    }
  }
  for (const requirement of requirements) {
    for (const entry of requirement.checked_by) {
      if (!entry.startsWith("test:")) continue;
      const testPath = entry.slice("test:".length).replace(/^\.\//, "");
      if (changedSet.has(testPath) || renameSourceSet.has(testPath)) touched.add(requirement.id);
    }
  }
  if (changedSet.has("spec/requirements.json") && mergeBase !== undefined) {
    const baseFile = isolatedGit(root, ["show", `${mergeBase}:spec/requirements.json`]);
    const baseRecords = baseFile.status === 0 ? requirementRecordsById(baseFile.stdout) : null;
    for (const requirement of requirements) {
      if (baseRecords === null || baseRecords.get(requirement.id) !== canonicalValue(requirement)) touched.add(requirement.id);
    }
  }
  return touched;
}

/** Which requirements refusal 1 refuses in this run: every blocking one by default; the
 *  open task's own on --task (design 26.7); the requirements the change touches on --base
 *  (a changed test file cites them, a changed file is one of their checked_by tests, or
 *  spec/requirements.json adds or edits them). */
function coverageScope(
  root: string,
  requirements: readonly RequirementRecord[],
  tests: readonly TestCitation[],
  task: TaskRecord | null,
  changes: ChangeSet,
  mergeBase: string | undefined,
  findings: GateFinding[],
): { readonly scope: ReadonlySet<string> | undefined; readonly label: "all" | "task" | "changed" } {
  const touched = changes.hasChanges ? changedRequirementIds(root, requirements, tests, changes, mergeBase) : new Set<string>();
  if (task !== null) {
    const known = new Set(requirements.map((requirement) => requirement.id));
    for (const id of task.spec_ids) {
      if (known.has(id)) continue;
      findings.push(finding("unknown-requirement", `open task ${task.id} cites unknown requirement ${id}`, `spec/tasks/${task.id}.json`));
    }
    return { scope: new Set([...task.spec_ids, ...touched].filter((id) => known.has(id))), label: "task" };
  }
  if (!changes.hasChanges) return { scope: undefined, label: "all" };
  return { scope: touched, label: "changed" };
}

function sortFindings(findings: readonly GateFinding[]): readonly GateFinding[] {
  return [...findings].sort(
    (left, right) =>
      left.rule.localeCompare(right.rule) ||
      (left.file ?? "").localeCompare(right.file ?? "") ||
      (left.line ?? 0) - (right.line ?? 0) ||
      left.message.localeCompare(right.message),
  );
}

export type GateResult = {
  readonly report: ConformanceReport;
  readonly record: CheckResultRecord;
};

/** Run `conformance.traceability` against a repository root and build its report and
 *  check-result record. Malformed requirements.json is the caller's exit-2 case; every
 *  refusal here is an error finding with outcome fail and exit code 1. */
export function runTraceabilityGate(root: string, options: GateOptions = {}): GateResult {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const findings: GateFinding[] = [];

  const loaded = loadRequirements(root);
  const requirements = loaded.requirements;

  const lock = verifyDesignLock(root);
  findings.push(...lock.findings);
  const facts = designFacts(root, lock.designPath);
  findings.push(...sourceFindings(requirements, facts));

  const tests = scanTests(root);
  const citations = citationFindings(requirements, tests);

  const changeRead = readChanges(root, options.base);
  findings.push(...changeRead.findings);
  const changes = changeRead.changes;

  const taskBaseRef = changes.hasChanges ? options.base : undefined;
  const authorityRequirements = taskBaseRef === undefined ? requirements : readBaseRequirements(root, taskBaseRef);
  const taskRead = options.task === undefined ? null : readTask(root, options.task, taskBaseRef, requirements, authorityRequirements);
  const task = taskRead?.task ?? null;
  if (taskRead !== null) findings.push(...taskRead.findings);

  const scope = coverageScope(root, requirements, tests, task, changes, changeRead.mergeBase, findings);
  const covered = coverage(requirements, tests, scope.scope);
  for (const id of covered.untested) {
    findings.push(finding("untested-requirement", `blocking requirement ${id} has no citing test`, "spec/requirements.json"));
  }
  const unverified = requirements
    .filter((requirement) => requirement.level === "unverified")
    .map((requirement) => requirement.id)
    .sort((left, right) => left.localeCompare(right));

  if (task !== null && changes.hasChanges) findings.push(...uncoveredFiles(options.task ?? task.id, task, authorityRequirements, changes.changed));
  findings.push(...growthFindings(root, requirements, changes));
  findings.push(...citations.findings);

  const contracts = readContracts(root);
  findings.push(...contracts.findings);
  findings.push(...contractFindings(codeSurface(root), contracts.contracts));

  const ordered = sortFindings(findings);
  const outcome = ordered.length === 0 ? "pass" : "fail";
  const exitCode = outcome === "pass" ? 0 : 1;
  const record = checkResultRecord({
    check: CHECK_ID,
    command: options.command ?? "ai-eng check run conformance.traceability",
    outcome,
    exitCode,
    findings: ordered,
    durationMs: Date.now() - started,
    startedAt,
    toolVersion: VERSION,
  });
  const report: ConformanceReport = {
    check: CHECK_ID,
    requirement_count: requirements.length,
    blocking_count: covered.blockingCount,
    tested_count: covered.testedCount,
    untested: covered.untested,
    unverified_count: unverified.length,
    unverified,
    orphans: citations.orphans,
    findings: ordered,
    coverage_scope: scope.label,
    task: task?.id ?? null,
    base: options.base ?? null,
    design: lock.design,
    outcome,
    record,
  };
  return { report, record };
}
