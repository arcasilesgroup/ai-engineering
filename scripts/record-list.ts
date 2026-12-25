// The weekly list of design 0.10 (DV62): merged changes without a complete task record,
// and what conformance.traceability finds on main. It never refuses a merge. Everything
// goes into one issue, so there is at most one open task for the whole list; closing
// that issue settles what it named, and the next list starts from that moment.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runTraceabilityGate, uncoveredFiles } from "../src/commands/traceability-gate.ts";
import { loadRequirements } from "../src/commands/traceability.ts";
import { isolatedGit } from "../src/git/run.ts";

export const ISSUE_TITLE = "Merged changes without a complete task record";
/** Every change merged before this moment passed the gate that used to refuse it. */
const FIRST_LISTED_MOMENT = "2026-12-25T00:00:00Z";
/** A GitHub issue body holds 65,536 characters. */
const MAX_LISTED_CHANGES = 200;
const MAX_NAMED_FILES = 3;
const AUTOMATED_BRANCH_BY_AUTHOR: Readonly<Record<string, string>> = {
  "app/github-actions": "changeset-release/",
  "app/dependabot": "dependabot/",
  "app/renovate": "renovate/",
};
const TASK_KEYS = ["id", "title", "milestone", "role", "why", "spec_ids", "inputs", "outputs", "acceptance", "depends_on", "done_when"];
const PATH_OR_GLOB = /^[A-Za-z0-9_.@*-]+(?:\/[A-Za-z0-9_.@*?-]+)*\/?$/;

export type MergedChange = {
  readonly sha: string;
  readonly subject: string;
  /** Empty when the commit reached main without a pull request. */
  readonly branch: string;
  readonly files: readonly string[];
};

export type ListedChange = MergedChange & { readonly missing: string };

export type PullRequest = {
  readonly headRefName: string;
  readonly isCrossRepository: boolean;
  readonly author: { readonly login: string };
  readonly mergeCommit: { readonly oid: string };
};

type Issue = { readonly number: number; readonly title: string; readonly state: string; readonly closedAt: string | null };

export type Gh = (args: readonly string[]) => string;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}

function isText(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function isPathList(value: unknown): boolean {
  return isStringList(value) && value.every((entry) => PATH_OR_GLOB.test(entry));
}

/** What keeps one spec/tasks/<id>.json from being the task record of design 25.1. */
export function taskRecordIssues(
  id: string,
  record: unknown,
  requirementIds: ReadonlySet<string>,
  taskIds: ReadonlySet<string>,
): readonly string[] {
  if (!isRecord(record)) return ["is not a JSON object"];
  const inputs = isRecord(record.inputs) ? record.inputs : {};
  const outputs = isRecord(record.outputs) ? record.outputs : {};
  const specIds = isStringList(record.spec_ids) ? record.spec_ids : null;
  const dependencies = isStringList(record.depends_on) ? record.depends_on : null;
  const holds: Readonly<Record<string, boolean>> = {
    "fields are not the eleven of design 25.1": Object.keys(record).sort().join() === [...TASK_KEYS].sort().join(),
    "id is not the file name": record.id === id,
    "milestone is not the id's prefix": record.milestone === id.split("-")[0],
    "role is not implementer or verifier": record.role === "implementer" || record.role === "verifier",
    "title is empty": isText(record.title),
    "why is empty": isText(record.why),
    "done_when is not text": typeof record.done_when === "string",
    "acceptance is empty": isStringList(record.acceptance) && record.acceptance.length > 0,
    "spec_ids names an unknown requirement": specIds?.every((specId) => requirementIds.has(specId)) === true,
    "depends_on names an unknown task": dependencies?.every((other) => other !== id && taskIds.has(other)) === true,
    "inputs.sections is empty": isStringList(inputs.sections) && inputs.sections.length > 0,
    "inputs.files is not a list of paths": isPathList(inputs.files),
    "inputs.commands is not a list": isStringList(inputs.commands),
    "outputs.files is not a list of paths": isPathList(outputs.files),
    "outputs.records is not a list": Array.isArray(outputs.records),
  };
  return Object.entries(holds)
    .filter(([, isHeld]) => !isHeld)
    .map(([issue]) => issue);
}

function taskIdsIn(root: string): readonly string[] {
  return readdirSync(join(root, "spec", "tasks"))
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length));
}

/** The record a change belongs to: the longest task id its branch names on a word
 *  boundary, or else the records the change itself brought. */
function linkedTaskIds(change: MergedChange, taskIds: readonly string[]): readonly string[] {
  const branch = `-${change.branch.toLowerCase().replace(/[^a-z0-9]/g, "-")}-`;
  const named = taskIds
    .filter((id) => branch.includes(`-${id.toLowerCase()}-`))
    .sort((left, right) => right.length - left.length);
  if (named[0] !== undefined) return [named[0]];
  return taskIds.filter((id) => change.files.includes(`spec/tasks/${id}.json`));
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** The changes whose record is absent, malformed or silent about a changed file. */
export function incompleteChanges(root: string, changes: readonly MergedChange[]): readonly ListedChange[] {
  const requirements = loadRequirements(root).requirements;
  const requirementIds = new Set(requirements.map((requirement) => requirement.id));
  const taskIds = taskIdsIn(root);
  const knownTaskIds = new Set(taskIds);

  function missingFor(change: MergedChange): string {
    const linked = linkedTaskIds(change, taskIds);
    if (linked.length === 0) return "no task record";
    let unlisted = change.files;
    for (const id of linked) {
      const record = readJson(join(root, "spec", "tasks", `${id}.json`));
      const issues = taskRecordIssues(id, record, requirementIds, knownTaskIds);
      if (issues.length > 0) return `record ${id}: ${issues.join(", ")}`;
      const task = record as Parameters<typeof uncoveredFiles>[1];
      unlisted = uncoveredFiles(id, task, requirements, unlisted).map((finding) => finding.file ?? "");
    }
    if (unlisted.length === 0) return "";
    const rest = unlisted.length - MAX_NAMED_FILES;
    const named = unlisted.slice(0, MAX_NAMED_FILES).join(", ");
    return `record ${linked.join(", ")} does not list ${named}${rest > 0 ? ` and ${rest} more` : ""}`;
  }

  return changes.flatMap((change) => {
    const missing = missingFor(change);
    return missing === "" ? [] : [{ ...change, missing }];
  });
}

function git(root: string, args: readonly string[]): readonly string[] {
  const run = isolatedGit(root, [...args]);
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.trim()}`);
  return run.stdout.split("\n").filter((line) => line !== "");
}

/** The commits main gained since a moment, newest first. Release and dependency pull
 *  requests are left out: a bot opens them and no task asked for them. */
export function mergedChanges(root: string, since: string, pullRequests: readonly PullRequest[]): readonly MergedChange[] {
  const pullRequestBySha = new Map(pullRequests.map((pullRequest) => [pullRequest.mergeCommit.oid, pullRequest]));
  return git(root, ["log", "--first-parent", `--since=${since}`, "--format=%H%x09%s", "HEAD"]).flatMap((line) => {
    const [sha = "", subject = ""] = line.split("\t");
    const pullRequest = pullRequestBySha.get(sha);
    const branch = pullRequest?.headRefName ?? "";
    const botPrefix = pullRequest === undefined ? undefined : AUTOMATED_BRANCH_BY_AUTHOR[pullRequest.author.login];
    if (botPrefix !== undefined && branch.startsWith(botPrefix) && pullRequest?.isCrossRepository === false) return [];
    const files = git(root, ["diff", "--name-only", "-M", `${sha}^1`, sha]);
    return [{ sha, subject, branch, files }];
  });
}

export function listBody(since: string, changes: readonly ListedChange[], gaps: readonly string[]): string {
  const hidden = changes.length - MAX_LISTED_CHANGES;
  return [
    `Written each week by \`scripts/record-list.ts\`. Nothing here stops a merge. Close this issue once the list is dealt with; the next one starts from then. This one covers changes merged since ${since}.`,
    "",
    `## Merged changes without a complete task record (${changes.length})`,
    "",
    ...(changes.length === 0 ? ["None."] : []),
    ...changes.slice(0, MAX_LISTED_CHANGES).map((change) => `- ${change.sha.slice(0, 8)} ${change.subject}: ${change.missing}`),
    ...(hidden > 0 ? [`- and ${hidden} older changes`] : []),
    "",
    `## Gaps in the requirement record on main (${gaps.length})`,
    "",
    ...(gaps.length === 0 ? ["None."] : gaps.map((gap) => `- ${gap}`)),
    "",
  ].join("\n");
}

/** Only the workflow's own issues count: anyone can open one with the same title. */
function listIssues(gh: Gh): readonly Issue[] {
  const found = gh([
    "issue", "list", "--state", "all", "--author", "app/github-actions",
    "--search", `in:title "${ISSUE_TITLE}"`, "--limit", "100", "--json", "number,title,state,closedAt",
  ]);
  return (JSON.parse(found) as Issue[]).filter((issue) => issue.title === ISSUE_TITLE);
}

export function writeList(root: string, gh: Gh, options: { readonly isDryRun?: boolean; readonly since?: string } = {}): string {
  const issues = listIssues(gh);
  const open = issues.find((issue) => issue.state === "OPEN");
  const closings = issues.flatMap((issue) => (issue.state === "CLOSED" && issue.closedAt !== null ? [issue.closedAt] : []));
  const since = options.since ?? closings.sort().at(-1) ?? FIRST_LISTED_MOMENT;
  const pullRequests = JSON.parse(
    gh([
      "pr", "list", "--state", "merged", "--base", "main", "--search", `merged:>=${since.slice(0, 10)}`,
      "--limit", "1000", "--json", "headRefName,isCrossRepository,author,mergeCommit",
    ]),
  ) as PullRequest[];
  const changes = incompleteChanges(root, mergedChanges(root, since, pullRequests));
  const gaps = runTraceabilityGate(root).report.findings.map((finding) => finding.message);
  const body = listBody(since, changes, gaps);

  if (options.isDryRun === true) return body;
  if (open !== undefined) gh(["issue", "edit", String(open.number), "--body", body]);
  else if (changes.length > 0 || gaps.length > 0) gh(["issue", "create", "--title", ISSUE_TITLE, "--body", body]);
  return body;
}

function runGh(args: readonly string[]): string {
  const run = Bun.spawnSync(["gh", ...args]);
  if (run.exitCode !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")}: ${run.stderr.toString().trim()}`);
  return run.stdout.toString();
}

if (import.meta.main) {
  const sinceAt = process.argv.indexOf("--since");
  const since = sinceAt === -1 ? undefined : process.argv[sinceAt + 1];
  process.stdout.write(
    writeList(join(import.meta.dir, ".."), runGh, {
      isDryRun: process.argv.includes("--dry-run"),
      ...(since === undefined ? {} : { since }),
    }),
  );
}
