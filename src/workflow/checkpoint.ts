import { existsSync, lstatSync, readFileSync, realpathSync, type Stats } from "node:fs";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { resolveContext } from "../git/context.ts";
import { canonicalize } from "../git/worktree.ts";
import { isolatedGit } from "../git/run.ts";
import { isCaseInsensitive } from "../shared-project-fs.ts";

export type CheckpointPhase =
  | "awaiting-plan-approval"
  | "implementation"
  | "blocked"
  | "awaiting-app-review"
  | "ready-to-merge";

export interface CheckpointLifecycle {
  phase: string;
  plan_approval: "pending" | "approved";
  app_review: "not-started" | "pending" | "approved";
  base_ref?: string | null;
  reviewed_base?: string | null;
  reviewed_feature?: string | null;
  [key: string]: unknown;
}

export interface CheckpointGate {
  status: string;
  attempts: number;
  findings: string[];
}

export interface CheckpointItem {
  id: number;
  title?: string;
  goal?: string;
  tasks?: string[];
  files?: string[];
  acceptance?: string[];
  verify?: string[];
  ui?: null | { route: string; prototype: string; scope: string; states: string[] };
  status: string;
  changed_files?: string[];
  gates: {
    behavior: CheckpointGate;
    ui: CheckpointGate;
    review: CheckpointGate;
  };
}

/** The files a phase writes (`generates`) and needs (`requires`), as repository-relative paths. */
export interface CheckpointPlanPhase {
  phase: string;
  generates?: string[];
  requires?: string[];
}

export interface Checkpoint {
  slug: string;
  checkpoints: CheckpointItem[];
  lifecycle: CheckpointLifecycle;
  /** 2 marks a plan that declares its artifacts; a checkpoint without it predates them. */
  schema?: number;
  plan?: { phases: CheckpointPlanPhase[] };
  [key: string]: unknown;
}

export interface CheckpointContext {
  repoPath: string;
  slug: string;
  baseRef: string;
}

const SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const GATE_STATUSES = ["pending", "failed", "passed", "n/a", "blocked"];
const CHECKPOINT_STATUSES = ["pending", "in_progress", "passed", "blocked"];
const PLAN_PHASES = ["awaiting-plan-approval", "implementation", "awaiting-app-review", "ready-to-merge"];
// A same-base reset is accepted only from a checkpoint already read or transitioned here.
const verifiedCheckpoints = new WeakSet<object>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(field: string, message: string): never {
  throw new Error(`checkpoint ${field}: ${message}`);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function textList(value: unknown, field: string): value is string[] {
  if (!isTextList(value)) {
    fail(field, "must be an array of strings");
  }
  return true;
}

function baseRefName(context: CheckpointContext): string {
  const prefix = "refs/heads/";
  if (!context.baseRef.startsWith(prefix) || context.baseRef.length === prefix.length) {
    fail("base_ref", `must be a local branch ref, got ${JSON.stringify(context.baseRef)}`);
  }
  return context.baseRef.slice(prefix.length);
}

function baseCommit(context: CheckpointContext): string {
  const branch = baseRefName(context);
  let root: string;
  try {
    root = resolveContext(context.repoPath, { explicitBase: branch }).root;
  } catch (error) {
    fail("base_ref", error instanceof Error ? error.message : String(error));
  }
  const result = isolatedGit(root, ["rev-parse", "--verify", `${context.baseRef}^{commit}`]);
  const commit = result.stdout.trim();
  if (result.status !== 0 || result.stderr.trim() !== "" || !SHA_PATTERN.test(commit)) {
    fail("base_ref", `cannot read ${context.baseRef} as a commit`);
  }
  return commit;
}

function currentFeatureTip(context: CheckpointContext): string {
  const branch = isolatedGit(context.repoPath, ["symbolic-ref", "--quiet", "HEAD"]);
  const ref = branch.stdout.trim();
  if (
    branch.status !== 0 ||
    branch.stderr.trim() !== "" ||
    !ref.startsWith("refs/heads/") ||
    ref === "refs/heads/"
  ) {
    fail("reviewed_feature", "cannot resolve the current feature branch ref");
  }
  const validRef = isolatedGit(context.repoPath, ["check-ref-format", ref]);
  if (validRef.status !== 0 || validRef.stderr.trim() !== "") {
    fail("reviewed_feature", "current feature branch ref is invalid");
  }
  const tip = isolatedGit(context.repoPath, ["rev-parse", "--verify", `${ref}^{commit}`]);
  const sha = tip.stdout.trim();
  if (tip.status !== 0 || tip.stderr.trim() !== "" || !SHA_PATTERN.test(sha)) {
    fail("reviewed_feature", `cannot read current feature tip from ${ref}`);
  }
  return sha;
}

function knownCommit(context: CheckpointContext, sha: string, field: string): void {
  const result = isolatedGit(context.repoPath, ["cat-file", "-e", `${sha}^{commit}`]);
  if (result.status !== 0 || result.stderr.trim() !== "") {
    fail(field, `${sha} is not a known commit`);
  }
}

function requireAncestor(
  context: CheckpointContext,
  ancestor: string,
  descendant: string,
  field: string,
): void {
  const result = isolatedGit(context.repoPath, ["merge-base", "--is-ancestor", ancestor, descendant]);
  if (result.status !== 0 || result.stderr.trim() !== "") {
    fail(field, `${descendant} is not a descendant of reviewed_base ${ancestor}`);
  }
}

function normalizeLifecycle(
  value: unknown,
  context: CheckpointContext,
): CheckpointLifecycle {
  if (!isRecord(value)) fail("lifecycle", "must be an object");
  const keys = Object.keys(value);
  const legacy = Object.hasOwn(value, "reviewed_main");
  const allowed = new Set([
    "phase",
    "plan_approval",
    "app_review",
    "base_ref",
    "reviewed_base",
    "reviewed_main",
    "reviewed_feature",
  ]);
  if (
    keys.some((key) => !allowed.has(key)) ||
    keys.length < 4 ||
    keys.length > 6 ||
    (legacy && Object.hasOwn(value, "reviewed_base"))
  ) {
    fail("lifecycle", "contains missing, duplicate or unsupported fields");
  }

  const phase = value.phase === "complete" ? "ready-to-merge" : value.phase;
  if (
    phase !== "awaiting-plan-approval" &&
    phase !== "implementation" &&
    phase !== "blocked" &&
    phase !== "awaiting-app-review" &&
    phase !== "ready-to-merge"
  ) {
    fail("phase", `${String(value.phase)} is not supported`);
  }
  if (value.plan_approval !== "pending" && value.plan_approval !== "approved") {
    fail("plan_approval", "must be pending or approved");
  }
  if (
    value.app_review !== "not-started" &&
    value.app_review !== "pending" &&
    value.app_review !== "approved"
  ) {
    fail("app_review", "must be not-started, pending or approved");
  }

  const reviewedBase = legacy ? value.reviewed_main : value.reviewed_base;
  const baseRef = typeof value.base_ref === "string"
    ? value.base_ref
    : reviewedBase !== null && reviewedBase !== undefined
      ? context.baseRef
      : null;
  if (baseRef !== null && baseRef !== context.baseRef) {
    fail("base_ref", `must match the detected base ${context.baseRef}`);
  }
  for (const [field, sha] of [
    ["reviewed_base", reviewedBase],
    ["reviewed_feature", value.reviewed_feature],
  ] as const) {
    if (sha !== null && sha !== undefined && (typeof sha !== "string" || !SHA_PATTERN.test(sha))) {
      fail(field, "must be a full lowercase commit SHA");
    }
  }

  const hasReviewedBase = typeof reviewedBase === "string";
  const hasReviewedFeature = typeof value.reviewed_feature === "string";
  const hasNoReview = reviewedBase === null || reviewedBase === undefined
    ? value.reviewed_feature === null || value.reviewed_feature === undefined
    : false;
  if ((phase === "awaiting-plan-approval" && value.plan_approval !== "pending") ||
    (phase !== "awaiting-plan-approval" && value.plan_approval !== "approved" && phase !== "blocked")) {
    fail("plan_approval", `does not match phase ${phase}`);
  }
  if (phase === "implementation" && (hasReviewedBase || hasReviewedFeature)) {
    fail("reviewed_base", "must be cleared in implementation");
  }
  if (phase === "awaiting-plan-approval" || phase === "implementation") {
    const expectedApproval = phase === "awaiting-plan-approval" ? "pending" : "approved";
    if (value.plan_approval !== expectedApproval || value.app_review !== "not-started" || !hasNoReview) {
      fail("app_review", `fields do not match phase ${phase}`);
    }
  }
  if (phase === "awaiting-app-review" || phase === "ready-to-merge") {
    const expectedReview = phase === "awaiting-app-review" ? "pending" : "approved";
    if (value.app_review !== expectedReview) fail("app_review", `must be ${expectedReview} in phase ${phase}`);
    if (!hasReviewedBase || !hasReviewedFeature) {
      fail("reviewed_base", `reviewed_base and reviewed_feature are required in phase ${phase}`);
    }
  }
  if (phase === "blocked" && value.plan_approval === "pending" &&
    (value.app_review !== "not-started" || !hasNoReview)) {
    fail("app_review", "blocked must preserve pending plan approval");
  }
  if (phase === "blocked" && value.plan_approval === "approved" &&
    ((value.app_review === "not-started" && !hasNoReview) ||
      (value.app_review !== "not-started" && (!hasReviewedBase || !hasReviewedFeature)))) {
    fail("reviewed_base", "blocked must preserve earlier review state");
  }
  if (
    (phase === "awaiting-app-review" || phase === "ready-to-merge" ||
      (phase === "blocked" && value.app_review !== "not-started")) &&
    baseRef !== context.baseRef
  ) {
    fail("base_ref", `is required for pinned review state and must match ${context.baseRef}`);
  }

  if (hasReviewedBase && hasReviewedFeature) {
    baseCommit(context);
    knownCommit(context, reviewedBase as string, "reviewed_base");
    knownCommit(context, value.reviewed_feature as string, "reviewed_feature");
    requireAncestor(
      context,
      reviewedBase as string,
      value.reviewed_feature as string,
      "reviewed_feature",
    );
  }
  return {
    phase,
    plan_approval: value.plan_approval,
    app_review: value.app_review,
    base_ref: baseRef,
    reviewed_base: reviewedBase as string | null,
    reviewed_feature: (value.reviewed_feature ?? null) as string | null,
  };
}

function hasOnly(value: Record<string, unknown>, allowed: string[], field: string): void {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown !== undefined) fail(field, `${unknown} is not supported`);
}

function declaredPath(path: string, field: string, context: CheckpointContext): void {
  const inside = relative(context.repoPath, resolve(context.repoPath, path));
  if (path === "" || isAbsolute(path) || inside === "" || inside === ".." ||
    inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    fail(field, `${JSON.stringify(path)} must be a path inside the repository`);
  }
}

/** A checkpoint with neither `schema` nor `plan` was written before plans declared their
 *  artifacts and is left as it was; otherwise both must be there and well formed. */
function checkPlanDeclaration(value: Record<string, unknown>, context: CheckpointContext): void {
  if (value.schema === undefined && value.plan === undefined) return;
  if (value.schema !== 2) fail("schema", "must be 2 beside a plan");
  if (!isRecord(value.plan)) fail("plan", "is required when schema is 2");
  hasOnly(value.plan, ["phases"], "plan");
  const phases = value.plan.phases;
  if (!Array.isArray(phases) || phases.length === 0) fail("plan.phases", "must be a non-empty array");
  let declared = 0;
  for (const [index, entry] of phases.entries()) {
    const prefix = `plan.phases[${index}]`;
    if (!isRecord(entry)) fail(prefix, "must be an object");
    hasOnly(entry, ["phase", "generates", "requires"], prefix);
    if (!PLAN_PHASES.includes(String(entry.phase))) fail(`${prefix}.phase`, "is not a phase a plan declares");
    for (const list of ["generates", "requires"] as const) {
      if (entry[list] === undefined) continue;
      textList(entry[list], `${prefix}.${list}`);
      for (const path of entry[list] as string[]) declaredPath(path, `${prefix}.${list}`, context);
      declared += (entry[list] as string[]).length;
    }
  }
  if (declared === 0) fail("plan.phases", "must declare at least one artifact");
}

/** Every artifact the plan declares that the working tree does not hold. */
export function missingPlanArtifacts(checkpoint: Checkpoint, repoPath: string): string[] {
  const declared = (checkpoint.plan?.phases ?? [])
    .flatMap((entry) => [...(entry.generates ?? []), ...(entry.requires ?? [])]);
  return [...new Set(declared)].filter((path) => !existsSync(resolve(repoPath, path)));
}

/** The two tags a task may open with: `[P]` (it can run in parallel: other files, no
 *  dependency) and `[depends-on: 2,3]` (it waits for those checkpoints). Both are read the
 *  same way, in any case and only at the start, so neither spelling gets a pass the other
 *  does not; anything else shaped like a tag is reported instead of read as ordinary text. */
const PARALLEL_TAG = /^\s*\[P\]\s*/i;
const DEPENDS_ON_TAG = /^\s*\[depends-on:([^\]]*)\]\s*/i;
const TAG_LIKE = /\[\s*(?:p|depends[-_.\s]?on)\b[^\]]*\]/i;

interface TaskMarkers {
  parallel: boolean;
  /** The ids as written, so a malformed one is quoted back unchanged. */
  dependsOn: string[];
  /** A tag-like token the two tags did not read, quoted as written. */
  unread: string | null;
  /** A `depends-on` that names no checkpoint, quoted as written. */
  empty: string | null;
}

function readTaskMarkers(task: string): TaskMarkers {
  let rest = task;
  let parallel = false;
  let empty: string | null = null;
  const dependsOn: string[] = [];
  for (;;) {
    const parallelTag = PARALLEL_TAG.exec(rest);
    if (parallelTag !== null) {
      parallel = true;
      rest = rest.slice(parallelTag[0].length);
      continue;
    }
    const dependsOnTag = DEPENDS_ON_TAG.exec(rest);
    if (dependsOnTag === null) break;
    const ids = (dependsOnTag[1] ?? "").split(/[,\s]+/).filter((id) => id !== "");
    if (ids.length === 0) empty ??= dependsOnTag[0].trim();
    dependsOn.push(...ids);
    rest = rest.slice(dependsOnTag[0].length);
  }
  return { parallel, dependsOn, unread: TAG_LIKE.exec(rest)?.[0] ?? null, empty };
}

/** A declared file as the repository-relative form the overlap check compares — `/`
 *  separators, and case folded where the filesystem folds it — or null when it names no file
 *  inside the repository. */
function comparableFile(path: string, caseInsensitive: boolean): string | null {
  const slashed = path.trim().replaceAll("\\", "/");
  const normalized = posix.normalize(slashed);
  if (isAbsolute(slashed) || normalized === ".." || normalized.startsWith("../")) {
    return null;
  }
  // posix.normalize keeps at most one trailing slash, and one is what a directory declares.
  const trimmed = normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  if (trimmed === "" || trimmed === ".") return null;
  return caseInsensitive ? trimmed.toLowerCase() : trimmed;
}

/** The wording for two declared paths that meet: the same file, or a declared directory and a
 *  file inside it. Null when they are apart. */
function fileOverlap(left: string, right: string): string | null {
  if (left === right) return left;
  if (left.startsWith(`${right}/`)) return `${right} and ${left}`;
  if (right.startsWith(`${left}/`)) return `${left} and ${right}`;
  return null;
}

/** Why an id a task `depends-on` names cannot be honoured — not a number, its own checkpoint,
 *  one the plan does not have, or a later one, which this checkpoint can never wait for
 *  because checkpoints run in order — or null when it can. */
function dependencyProblem(where: string, declared: string, item: CheckpointItem, known: Set<number>): string | null {
  if (!/^\d+$/.test(declared)) {
    return `${where} depends-on ${declared}, which is not a checkpoint id`;
  }
  const id = Number(declared);
  if (id === item.id) {
    return `${where} depends-on ${declared}, its own checkpoint`;
  }
  if (!known.has(id)) {
    return `${where} depends-on ${declared}, which is not a checkpoint in this plan`;
  }
  if (id > item.id) {
    return `${where} depends-on ${declared}, but checkpoints run in order, so CP${item.id} cannot wait for a later one`;
  }
  return null;
}

/** One task's tags, judged against the plan's ids: what it declares, the problems it raises on
 *  its own, and the dependencies the checkpoint it belongs to waits for. */
function taskProblems(item: CheckpointItem, index: number, task: string, known: Set<number>): { markers: TaskMarkers; problems: string[]; waits: string[] } {
  const where = `CP${item.id} task ${index + 1}`;
  const markers = readTaskMarkers(task);
  const problems: string[] = [];
  const waits: string[] = [];
  if (markers.unread !== null) {
    problems.push(`${where} carries ${markers.unread}, which is not a tag the plan reads: open the task with [P] or [depends-on: 2]`);
  }
  if (markers.empty !== null) {
    problems.push(`${where} carries ${markers.empty}, which names no checkpoint`);
  }
  for (const declared of markers.dependsOn) {
    if (markers.parallel) {
      problems.push(`${where} carries [P] and depends-on ${declared}, but a task that runs in parallel waits on nothing`);
    } else {
      waits.push(`task ${index + 1} depends-on ${declared}`);
    }
    const problem = dependencyProblem(where, declared, item, known);
    if (problem !== null) problems.push(problem);
  }
  return { markers, problems, waits };
}

interface MarkerScan {
  problems: string[];
  /** The checkpoints carrying at least one [P] task. */
  parallel: Set<number>;
  /** What each checkpoint waits for, worded, from tasks that are not themselves [P]. */
  waits: Map<number, string[]>;
}

/** Every task tag in the plan, read against the plan's own checkpoint ids. */
function scanTaskTags(items: CheckpointItem[]): MarkerScan {
  const known = new Set(items.map((item) => item.id));
  const scan: MarkerScan = { problems: [], parallel: new Set(), waits: new Map() };
  for (const item of items) {
    for (const [index, task] of (item.tasks ?? []).entries()) {
      const judged = taskProblems(item, index, task, known);
      scan.problems.push(...judged.problems);
      if (judged.markers.parallel) scan.parallel.add(item.id);
      if (judged.waits.length > 0) {
        scan.waits.set(item.id, [...(scan.waits.get(item.id) ?? []), ...judged.waits]);
      }
    }
  }
  return scan;
}

/** A checkpoint that runs in parallel waits on nothing, whatever else its tasks say. */
function parallelWaitsProblems(scan: MarkerScan): string[] {
  const problems: string[] = [];
  for (const [id, declared] of scan.waits) {
    if (!scan.parallel.has(id)) continue;
    problems.push(`CP${id} declares a [P] task and ${declared.join(", ")}, but a checkpoint that runs in parallel waits on nothing`);
  }
  return problems;
}

/** The files every [P] checkpoint says it will touch, in comparable form — and a problem for the
 *  one that names no file inside the repository or no file at all, because such a checkpoint
 *  shows nothing it runs beside, which is the whole claim a [P] tag makes. */
function parallelFileEvidence(items: CheckpointItem[], parallel: Set<number>, caseInsensitive: boolean): { evidence: Map<number, Set<string>>; problems: string[] } {
  const evidence = new Map<number, Set<string>>();
  const problems: string[] = [];
  for (const item of items) {
    if (!parallel.has(item.id)) continue;
    const files = new Set<string>();
    const rejected: string[] = [];
    for (const path of item.files ?? []) {
      const comparable = comparableFile(path, caseInsensitive);
      if (comparable === null) rejected.push(path);
      else files.add(comparable);
    }
    if (rejected.length > 0) {
      problems.push(`CP${item.id} declares a [P] task and a files entry that names no file inside the repository: ${rejected.join(", ")}`);
      continue;
    }
    if (files.size === 0) {
      problems.push(`CP${item.id} declares a [P] task and no files, so the plan cannot show what it runs beside`);
      continue;
    }
    evidence.set(item.id, files);
  }
  return { evidence, problems };
}

/** The files two [P] checkpoints both declare, once each, as the overlap report names them. */
function sharedFiles(left: Set<string>, right: Set<string> | undefined): string[] {
  if (right === undefined) return [];
  const shared = new Set<string>();
  for (const first of left) {
    for (const second of right) {
      const overlap = fileOverlap(first, second);
      if (overlap !== null) shared.add(overlap);
    }
  }
  return [...shared];
}

/** Two [P] checkpoints cannot share a file, because they are claimed to run at the same time. */
function overlapProblems(items: CheckpointItem[], evidence: Map<number, Set<string>>): string[] {
  const problems: string[] = [];
  for (const [index, first] of items.entries()) {
    const firstFiles = evidence.get(first.id);
    if (firstFiles === undefined) continue;
    for (const second of items.slice(index + 1)) {
      const shared = sharedFiles(firstFiles, evidence.get(second.id));
      if (shared.length === 0) continue;
      problems.push(`CP${first.id} and CP${second.id} both declare a [P] task and share ${shared.join(", ")}, so they cannot run in parallel`);
    }
  }
  return problems;
}

/** What the tasks' own tags claim, read against the plan they sit in — because a tag is an
 *  assertion and the plan is the reality: a tag the plan does not read, a `[P]` checkpoint that
 *  shares a file with another `[P]` one or names no file inside the repository, a `[P]` checkpoint
 *  that also waits on something, and a dependency on a checkpoint the plan does not have or that
 *  does not run before this one. An empty list means every tag holds. */
export function taskMarkerProblems(checkpoint: Checkpoint, repoPath: string): string[] {
  const items = checkpoint.checkpoints;
  const scan = scanTaskTags(items);
  const files = parallelFileEvidence(items, scan.parallel, isCaseInsensitive(repoPath));
  return [
    ...scan.problems,
    ...parallelWaitsProblems(scan),
    ...files.problems,
    ...overlapProblems(items, files.evidence),
  ];
}

function normalizeCheckpoint(value: unknown, context: CheckpointContext): Checkpoint {
  if (!SLUG_PATTERN.test(context.slug) || /\p{C}/u.test(context.slug)) {
    fail("slug", "context must contain a valid feature slug");
  }
  if (!isRecord(value)) fail("JSON", "must contain an object");
  if (value.slug !== context.slug) {
    fail("slug", `expected ${JSON.stringify(context.slug)}, got ${JSON.stringify(value.slug)}`);
  }
  if (!Array.isArray(value.checkpoints) || value.checkpoints.length === 0) {
    fail("checkpoints", "must be a non-empty array");
  }
  const legacyShape = !isRecord(value.lifecycle) || Object.hasOwn(value.lifecycle, "reviewed_main");
  for (const [index, checkpoint] of value.checkpoints.entries()) {
    const prefix = `checkpoints[${index}]`;
    if (!isRecord(checkpoint)) fail(prefix, "must be an object");
    if (!Number.isSafeInteger(checkpoint.id) || (checkpoint.id as number) < 1) {
      fail(`${prefix}.id`, "must be a positive finite integer");
    }
    if (!isRecord(checkpoint.gates)) fail(`${prefix}.gates`, "must be an object");
    for (const name of ["behavior", "ui", "review"] as const) {
      const gate = checkpoint.gates[name];
      if (!isRecord(gate)) fail(`${prefix}.gates.${name}`, "must be an object");
      if (!GATE_STATUSES.includes(String(gate.status))) {
        fail(`${prefix}.gates.${name}.status`, "is not supported");
      }
      if (!Number.isSafeInteger(gate.attempts) || (gate.attempts as number) < 0) {
        fail(`${prefix}.gates.${name}.attempts`, "must be a non-negative integer");
      }
      textList(gate.findings, `${prefix}.gates.${name}.findings`);
    }
    if (
      checkpoint.status === "passed" &&
      ["behavior", "ui", "review"].some((name) => {
        const status = (checkpoint.gates as Record<string, Record<string, unknown>>)[name]?.status;
        return status !== "passed" && status !== "n/a";
      })
    ) {
      fail(`${prefix}.status`, "passed requires every gate to be passed or n/a");
    }
    if (!CHECKPOINT_STATUSES.includes(String(checkpoint.status))) {
      fail(`${prefix}.status`, "is not supported");
    }
    for (const field of ["title", "goal"] as const) {
      if ((!legacyShape && typeof checkpoint[field] !== "string") ||
        (checkpoint[field] !== undefined && typeof checkpoint[field] !== "string")) {
        fail(`${prefix}.${field}`, "must be text");
      }
    }
    for (const field of ["tasks", "files", "acceptance", "verify", "changed_files"] as const) {
      if (!legacyShape && checkpoint[field] === undefined) {
        fail(`${prefix}.${field}`, "is required");
      }
      if (checkpoint[field] !== undefined) textList(checkpoint[field], `${prefix}.${field}`);
    }
    if (!legacyShape && checkpoint.ui === undefined) fail(`${prefix}.ui`, "is required");
    if (checkpoint.ui !== undefined && checkpoint.ui !== null) {
      if (!isRecord(checkpoint.ui)) fail(`${prefix}.ui`, "must be null or an object");
      const ui = checkpoint.ui;
      // Older committed plans hold scope as a list; it reads as the text it is now.
      if (isTextList(ui.scope)) ui.scope = ui.scope.join(", ");
      for (const field of ["route", "prototype", "scope"] as const) {
        if (typeof ui[field] !== "string") fail(`${prefix}.ui.${field}`, "must be text");
      }
      textList(ui.states, `${prefix}.ui.states`);
    }
  }
  if (value.halted !== undefined && value.halted !== null) {
    if (!isRecord(value.halted) || typeof value.halted.reason !== "string" ||
      !Number.isSafeInteger(value.halted.checkpoint)) {
      fail("halted", "must be null or include a reason and checkpoint number");
    }
  }
  for (const field of ["assumptions", "notes"] as const) {
    if (value[field] !== undefined) textList(value[field], field);
  }
  checkPlanDeclaration(value, context);
  const lifecycle = normalizeLifecycle(value.lifecycle, context);
  const checkpoints = value.checkpoints.map((checkpoint) => {
    if (!legacyShape || !isRecord(checkpoint)) return checkpoint;
    return {
      title: "",
      goal: "",
      tasks: [],
      files: [],
      acceptance: [],
      verify: [],
      changed_files: [],
      ui: null,
      ...checkpoint,
    };
  });
  return { ...value, slug: context.slug, checkpoints: checkpoints as CheckpointItem[], lifecycle } as Checkpoint;
}

export function parseCheckpoint(
  contents: string,
  context: CheckpointContext,
  options: { forWrite?: boolean } = {},
): Checkpoint {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (error) {
    fail("JSON", error instanceof Error ? error.message : String(error));
  }
  if (
    options.forWrite &&
    isRecord(value) &&
    isRecord(value.lifecycle) &&
    value.lifecycle.phase === "complete"
  ) {
    fail("phase", "complete is a legacy read-only phase");
  }
  const checkpoint = normalizeCheckpoint(value, context);
  verifiedCheckpoints.add(checkpoint);
  return checkpoint;
}

/** Trusted checkpoint identity: lstat'd (never through links) as a regular file strictly
 *  inside worktreeRoot — reparenting or symlinked checkpoints yield null; throws unreadable. */
export function checkpointFileIdentity(checkpointPath: string, worktreeRoot: string): Stats | null {
  const stat = lstatSync(checkpointPath);
  const relativePath = relative(canonicalize(worktreeRoot), realpathSync.native(checkpointPath));
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    relativePath === "" ||
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) return null;
  return stat;
}

export function readCheckpointText(
  path: string,
  context: CheckpointContext,
  allowMissing = false,
): string | null {
  try {
    const repoRoot = realpathSync.native(context.repoPath);
    const absolutePath = isAbsolute(path) ? resolve(path) : resolve(repoRoot, path);
    const relativePath = relative(repoRoot, absolutePath);
    const expectedPath = join(repoRoot, ".ai-engineering", "workflow", "checkpoints", `${context.slug}.json`);
    if (
      relativePath === "" ||
      relativePath === ".." ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath) ||
      absolutePath !== expectedPath
    ) {
      fail("path", "is not the repository-local checkpoint file for this slug");
    }
    let currentPath = repoRoot;
    const components = relativePath.split(sep);
    for (const [index, component] of components.entries()) {
      currentPath = join(currentPath, component);
      let stat;
      try {
        stat = lstatSync(currentPath);
      } catch (error) {
        if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
      if (stat.isSymbolicLink()) fail("path", "must not contain a symbolic link");
      if (index < components.length - 1 && !stat.isDirectory()) {
        fail("path", "contains a non-directory component");
      }
      if (index === components.length - 1 && !stat.isFile()) {
        fail("path", "is not a regular file");
      }
    }
    return readFileSync(absolutePath, "utf8");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("checkpoint ")) throw error;
    fail("path", error instanceof Error ? error.message : String(error));
  }
}

export function readCheckpoint(path: string, context: CheckpointContext): Checkpoint {
  const contents = readCheckpointText(path, context);
  if (contents === null) fail("path", "does not exist");
  return parseCheckpoint(contents, context);
}

export function serializeCheckpoint(checkpoint: Checkpoint): string {
  return `${JSON.stringify(checkpoint, null, 2)}\n`;
}

/** One checkpoint is complete when it passed and every gate passed or does not apply. */
export function checkpointComplete(item: CheckpointItem): boolean {
  return item.status === "passed" &&
    (["behavior", "ui", "review"] as const).every((name) => {
      const status = item.gates[name].status;
      return status === "passed" || status === "n/a";
    });
}

export function gatesComplete(checkpoint: Checkpoint): boolean {
  return checkpoint.checkpoints.every(checkpointComplete);
}

function sameReview(left: CheckpointLifecycle, right: CheckpointLifecycle): boolean {
  return left.plan_approval === right.plan_approval &&
    left.app_review === right.app_review &&
    left.base_ref === right.base_ref &&
    left.reviewed_base === right.reviewed_base &&
    left.reviewed_feature === right.reviewed_feature;
}

export function assertCheckpointTransition(
  previous: Checkpoint,
  next: Checkpoint,
  context: CheckpointContext,
): void {
  if (isRecord(next.lifecycle) && next.lifecycle.phase === "complete") {
    fail("phase", "complete is a legacy read-only phase");
  }
  const before = normalizeCheckpoint(previous, context);
  const after = normalizeCheckpoint(next, context);
  const hasVerifiedPrevious = verifiedCheckpoints.has(previous);
  const oldState = before.lifecycle;
  const newState = after.lifecycle;
  if (before.slug !== after.slug || before.slug !== context.slug) fail("slug", "cannot change during a transition");

  if (newState.phase === "blocked") {
    if (!sameReview(oldState, newState)) fail("lifecycle", "blocked must preserve earlier approvals");
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "awaiting-plan-approval" && newState.phase === "implementation") {
    if (newState.plan_approval !== "approved") fail("plan_approval", "must be approved before implementation");
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "implementation" && newState.phase === "awaiting-app-review") {
    if (!gatesComplete(after)) fail("gates", "all checkpoints must pass before app review");
    if (newState.reviewed_base !== baseCommit(context)) {
      fail("reviewed_base", "must pin the current base before app review");
    }
    if (currentFeatureTip(context) !== newState.reviewed_feature) {
      fail("reviewed_feature", "must pin the current feature tip before app review");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "awaiting-app-review" && newState.phase === "implementation") {
    if (newState.app_review !== "not-started" ||
      newState.reviewed_base !== null ||
      newState.reviewed_feature !== null) {
      fail("reviewed_base", "request-changes must clear the reviewed SHAs");
    }
    if (baseCommit(context) === oldState.reviewed_base && !hasVerifiedPrevious) {
      fail("base_ref", "review invalidation requires a lost base compare-and-swap");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "ready-to-merge" && newState.phase === "implementation") {
    if (
      newState.app_review !== "not-started" ||
      newState.base_ref !== null ||
      newState.reviewed_base !== null ||
      newState.reviewed_feature !== null
    ) {
      fail("reviewed_base", "lost compare-and-swap must clear the reviewed SHAs");
    }
    if (baseCommit(context) === oldState.reviewed_base) {
      fail("base_ref", "review invalidation requires a lost base compare-and-swap");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "blocked" && newState.phase === "implementation") {
    if (oldState.app_review !== "not-started" || !sameReview(oldState, newState)) {
      fail("lifecycle", "blocked state may resume implementation only with its preserved approval");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "awaiting-app-review" && newState.phase === "ready-to-merge") {
    if (!gatesComplete(after)) fail("gates", "all checkpoints must pass before approval");
    if (
      newState.app_review !== "approved" ||
      newState.reviewed_base !== oldState.reviewed_base ||
      newState.reviewed_feature !== oldState.reviewed_feature ||
      newState.base_ref !== oldState.base_ref ||
      baseCommit(context) !== oldState.reviewed_base ||
      currentFeatureTip(context) !== oldState.reviewed_feature
    ) {
      fail("app_review", "approval must preserve the current reviewed base and feature SHAs");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  if (oldState.phase === "blocked" && newState.phase === "ready-to-merge") {
    if (
      oldState.app_review !== "approved" ||
      !sameReview(oldState, newState) ||
      !gatesComplete(after)
    ) {
      fail("lifecycle", "blocked state may resume only with its preserved approval");
    }
    verifiedCheckpoints.add(next);
    return;
  }
  fail("phase", `${oldState.phase} cannot transition to ${newState.phase}`);
}

function htmlAttributes(source: string): Record<string, string> | null {
  const attributes: Record<string, string> = {};
  const attribute = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let cursor = 0;
  for (const match of source.matchAll(attribute)) {
    if (source.slice(cursor, match.index).trim() !== "") return null;
    const name = match[1]?.toLowerCase();
    const value = match[2] ?? match[3];
    if (name === undefined || value === undefined || Object.hasOwn(attributes, name)) return null;
    attributes[name] = value;
    cursor = (match.index ?? 0) + match[0].length;
  }
  return source.slice(cursor).replace(/\/\s*$/, "").trim() === "" ? attributes : null;
}

function htmlIsWellFormed(html: string): boolean {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/gu, "");
  if (/<!--|-->/u.test(withoutComments)) return false;
  const withoutRawText = withoutComments.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, "");
  if (/<(?:script|style)\b/iu.test(withoutRawText)) return false;
  const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
  const openTags: string[] = [];
  let htmlRoots = 0;
  for (const match of withoutRawText.matchAll(/<\/?([a-z][\w:-]*)\b[^>]*>/giu)) {
    const tag = (match[1] ?? "").toLowerCase();
    const isClosing = match[0]?.startsWith("</") === true;
    if (tag === "html" && !isClosing) htmlRoots += 1;
    if (isClosing) {
      if (openTags.pop() !== tag) return false;
    } else if (!voidTags.has(tag) && !match[0]?.endsWith("/>")) {
      openTags.push(tag);
    }
  }
  return htmlRoots === 1 && openTags.length === 0;
}

function decodedStatusLine(html: string): string[] {
  const lines: string[] = [];
  const container =
    /<([a-z][\w:-]*)\b(?=[^>]*\bclass\s*=\s*(?:"[^"]*\bmeta\b[^"]*"|'[^']*\bmeta\b[^']*'))[^>]*>([\s\S]*?)<\/\1\s*>/giu;
  for (const match of html.matchAll(container)) {
    const line = (match[2] ?? "").split(/<br\b[^>]*>/iu, 1)[0] ?? "";
    lines.push(
      line.replace(/<[^>]*>/gu, "")
        .replace(/&middot;|&#183;|&#x0*b7;/giu, "·")
        .replace(/&nbsp;|&#160;|&#x0*a0;/giu, " ")
        .replace(/&amp;/giu, "&")
        .replace(/&lt;/giu, "<")
        .replace(/&gt;/giu, ">")
        .replace(/&quot;/giu, '"')
        .replace(/&#39;|&apos;/giu, "'")
        .replace(/\s+/gu, " ")
        .trim(),
    );
  }
  return lines;
}

function brainstormApprovalResult(
  html: string,
  slug: string,
  now: Date,
): { approval: { slug: string; approvedOn: string } | null; problem: string | null } {
  if ((slug !== "" && (!SLUG_PATTERN.test(slug) || /\p{C}/u.test(slug)))) {
    return { approval: null, problem: "brainstorm feature slug is missing or ambiguous" };
  }
  if (!htmlIsWellFormed(html)) return { approval: null, problem: "brainstorm is malformed" };
  const metadata: Record<string, string[]> = { "ai-feature": [], "ai-approved": [] };
  for (const match of html.matchAll(/<meta\b([^>]*)>/giu)) {
    const attributes = htmlAttributes(match[1] ?? "");
    if (attributes === null) return { approval: null, problem: "brainstorm metadata is malformed" };
    const name = attributes.name;
    if (name === "ai-feature" || name === "ai-approved") {
      metadata[name]?.push(attributes.content ?? "");
    }
  }
  const feature = metadata["ai-feature"] ?? [];
  const approved = metadata["ai-approved"] ?? [];
  if (feature.length !== 1) {
    return { approval: null, problem: "brainstorm feature slug is missing or ambiguous" };
  }
  if (approved.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(approved[0] ?? "")) {
    return { approval: null, problem: "brainstorm approval date is missing or ambiguous" };
  }
  const featureSlug = feature[0] ?? "";
  if (!SLUG_PATTERN.test(featureSlug) || /\p{C}/u.test(featureSlug)) {
    return { approval: null, problem: "brainstorm feature slug is missing or ambiguous" };
  }
  if (slug !== "" && featureSlug !== slug) {
    return { approval: null, problem: `brainstorm belongs to ${featureSlug}, not ${slug}` };
  }
  const approvedOn = approved[0] ?? "";
  const [year, month, day] = approvedOn.split("-").map(Number);
  const approvedDate = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 0));
  if (
    approvedDate.getUTCFullYear() !== year ||
    approvedDate.getUTCMonth() + 1 !== month ||
    approvedDate.getUTCDate() !== day
  ) {
    return { approval: null, problem: "brainstorm approval date is malformed" };
  }
  const statusLines = decodedStatusLine(html);
  const expected = `complete · ${approvedOn}`;
  if (statusLines.length !== 1) {
    return { approval: null, problem: `brainstorm has ${statusLines.length} .meta blocks; expected one whose first line is "${expected}"` };
  }
  if (statusLines[0] !== expected) {
    return { approval: null, problem: `brainstorm status line reads "${statusLines[0]}"; expected "${expected}" alone on the first line of .meta` };
  }
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageDays = (todayStart - approvedDate.getTime()) / 86_400_000;
  if (ageDays < 0 || ageDays > 14) {
    return { approval: null, problem: "brainstorm approval is expired or future-dated" };
  }
  return { approval: { slug: featureSlug, approvedOn }, problem: null };
}

export function parseBrainstormApproval(
  html: string,
  slug: string,
  now: Date,
): { slug: string; approvedOn: string } | null {
  return brainstormApprovalResult(html, slug, now).approval;
}

export function brainstormApprovalProblem(html: string, slug: string, now: Date): string | null {
  return brainstormApprovalResult(html, slug, now).problem;
}
