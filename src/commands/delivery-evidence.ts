// What a project's own files prove about each delivery rule. Only the proof lives here: a
// rule's words, its kinds and whether it holds a release come from the pinned catalogue.
// Nothing runs and nothing is asked over the network.

import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isolatedGit } from "../git/run.ts";
import { pathIsWithin } from "../shared-project-fs.ts";

export type Verdict = { readonly status: "met" | "missing" | "cannot tell"; readonly proof: string };

const met = (proof: string): Verdict => ({ status: "met", proof });
const missing = (proof: string): Verdict => ({ status: "missing", proof });
const cannotTell = (proof: string): Verdict => ({ status: "cannot tell", proof });

type Mapping = Record<string, unknown>;

const mapping = (value: unknown): Mapping => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Mapping) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

type Step = { readonly name: string; readonly run: string; readonly uses: string; readonly declared: Mapping };
type Job = { readonly id: string; readonly needs: readonly string[]; readonly uses: string; readonly steps: readonly Step[]; readonly declared: Mapping };
type Workflow = { readonly path: string; readonly declared: Mapping; readonly triggers: Mapping; readonly jobs: readonly Job[] };

/** The tree as one run reads it: tracked and new files, never the ignored ones. */
export type Tree = {
  readonly root: string;
  readonly files: readonly string[];
  readonly base: string;
  readonly ceiling: string | undefined;
  readonly read: (path: string) => string;
  readonly workflows: readonly Workflow[];
  /** Files that are there and could not be read; filled as the rules read. */
  readonly unreadable: Set<string>;
};

export const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

function triggersOf(on: unknown): Mapping {
  if (typeof on === "string") return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((name) => [String(name), null]));
  return mapping(on);
}

function jobsOf(jobs: unknown): Job[] {
  return Object.entries(mapping(jobs)).map(([id, value]) => {
    const declared = mapping(value);
    const needs = typeof declared["needs"] === "string" ? [declared["needs"]] : list(declared["needs"]).map(String);
    const steps = list(declared["steps"]).map((step) => {
      const fields = mapping(step);
      return {
        name: textOf(fields["name"]),
        run: textOf(fields["run"]),
        uses: textOf(fields["uses"]),
        declared: fields,
      };
    });
    return { id, needs, uses: textOf(declared["uses"]), steps, declared };
  });
}

/** Bytes of `git ls-files` output: Bun's 1 MiB default would cut a large tree's list short. */
const MAX_FILE_LIST_BYTES = 32 * 1024 * 1024;

/** A project file's text. A link that leads out of the project is refused: the report quotes
 *  what it reads, and another file's contents are not the project's own. */
export function readInside(root: string, path: string): string {
  const real = realpathSync(join(root, path));
  if (!pathIsWithin(realpathSync(root), real)) throw new Error(`${path} leads out of the project`);
  return readFileSync(real, "utf8");
}

export function readTree(root: string, base: string, ceiling: string | undefined): Tree | { error: string } {
  const listed = isolatedGit(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { maxBuffer: MAX_FILE_LIST_BYTES });
  if (listed.status !== 0) return { error: `git cannot list the files: ${listed.stderr.trim() || `git exited ${listed.status}`}` };
  const files = listed.stdout.split("\0").filter((path) => path !== "").sort();
  const unreadable = new Set<string>();
  const read = (path: string): string => {
    try {
      return readInside(root, path);
    } catch (error) {
      // An absent file says nothing; one that is there and cannot be read is named in the report.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable.add(path);
      return "";
    }
  };
  const workflows = files
    .filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path))
    .map((path) => {
      let declared: Mapping = {};
      try {
        declared = mapping(Bun.YAML.parse(read(path)));
      } catch {
        unreadable.add(path);
      }
      return { path, declared, triggers: triggersOf(declared["on"]), jobs: jobsOf(declared["jobs"]) };
    });
  return { root, files, base, ceiling, read, workflows, unreadable };
}

/** `path:line` of the first line that matches, or the path alone. */
function at(tree: Tree, path: string, pattern: RegExp): string {
  const index = tree.read(path).split("\n").findIndex((line) => pattern.test(line));
  return index === -1 ? path : `${path}:${index + 1}`;
}

function firstMatch(tree: Tree, paths: readonly string[], pattern: RegExp): string | undefined {
  const path = paths.find((candidate) => tree.read(candidate).split("\n").some((line) => pattern.test(line)));
  return path === undefined ? undefined : at(tree, path, pattern);
}

function some(items: readonly string[]): string {
  const shown = items.slice(0, 3).join(", ");
  return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown;
}

/** A manifest's tables; none when it is absent, and named in the report when it does not parse. */
function parsed(tree: Tree, path: string, parse: (text: string) => unknown): Mapping {
  const text = tree.read(path);
  if (text === "") return {};
  try {
    return mapping(parse(text));
  } catch {
    tree.unreadable.add(path);
    return {};
  }
}

const parsedJson = (tree: Tree, path: string): Mapping => parsed(tree, path, JSON.parse);
const parsedToml = (tree: Tree, path: string): Mapping => parsed(tree, path, Bun.TOML.parse);

/** The version the project gives itself, and the manifest that says it. */
function declaredVersion(tree: Tree): { version: string; path: string } | undefined {
  const sources: ReadonlyArray<readonly [string, () => unknown]> = [
    ["package.json", () => parsedJson(tree, "package.json")["version"]],
    ["Cargo.toml", () => mapping(parsedToml(tree, "Cargo.toml")["package"])["version"]],
    ["pyproject.toml", () => mapping(parsedToml(tree, "pyproject.toml")["project"])["version"]],
    ["VERSION", () => tree.read("VERSION").trim()],
  ];
  for (const [path, read] of sources) {
    const version = read();
    if (typeof version === "string" && version !== "" && version !== "0.0.0") return { version, path };
  }
  return undefined;
}

// ── Releases ────────────────────────────────────────────────────────────────

const PUBLISH_COMMAND =
  /\b(npm|bun|pnpm|yarn|cargo) publish\b|\btwine upload\b|\bgh release (create|upload)\b|\bwrangler (pages )?deploy\b|\bvercel\b[^\n]*--prod|\bnetlify deploy\b|\bfirebase deploy\b|\bdocker push\b|\bfastlane\b|\bgradlew?\b[^\n]*\bpublish(?!\w*Listing)\w*|\b(npm|bun|pnpm|yarn)( run)? (publish|deploy|release)\b|scripts\/(publish|deploy)[\w-]*\./;
const PUBLISH_ACTION = /^(softprops\/action-gh-release|ncipollo\/release-action|actions\/deploy-pages|pypa\/gh-action-pypi-publish|cloudflare\/wrangler-action|changesets\/action)@/;
const TEST_COMMAND =
  /\b(bun|npm|pnpm|yarn)( run)? (test(:[\w-]+)?|(check|verify)(:(all|ci))?)(?![\w:-])|\b(cargo|go|swift|dotnet) test\b|\bpytest\b|\bvitest\b|\bjest\b|\bplaywright test\b|\bxcodebuild\b[^\n]*\btest\b|\bgradlew?\b[^\n]*[\s:]test\w*|\bmake (test|check)(?![\w:-])|check-runs|gh run list[^\n]*--commit/;
const LIVE_CHECK =
  /smoke|health.?check|\bhealthz?\b|post.?(publish|release|deploy)(ment)?[ -](check|test|verif|smoke)|(fetch|download|read)(ed)?( the \w+)? back|\b(check|verify|confirm)\w*\b[^\n]*\b(live|published|released|deployed)\b|\blive.?check\b/i;

/** A printed line's quoted text and redirections, which chain no second command. */
const PRINTED_EXTRAS = /"[^"]*"|'[^']*'|\d?>&[\d-]?|&>/g;

/** A script's lines that can do something: neither a comment nor text that is only printed. */
const commandsOf = (script: string): string =>
  script
    .split("\n")
    .filter((line) => !/^\s*(#|$)|^\s*(echo|printf)\b[^|&;]*$/.test(line.replace(PRINTED_EXTRAS, "")))
    .join("\n");
const publishes = (step: Step): boolean => PUBLISH_COMMAND.test(commandsOf(step.run)) || PUBLISH_ACTION.test(step.uses);

type Release = { readonly workflow: Workflow; readonly job: Job; readonly stepIndex: number };

/** The publishing jobs of the release workflows; where none is named a release, of every
 *  workflow. A documentation site's publish never speaks for the product's release. */
function releases(tree: Tree): { found: Release[]; leftOut: string } {
  const publishing = tree.workflows.filter((workflow) => workflow.jobs.some((job) => job.steps.some(publishes)));
  const named = publishing.filter((workflow) => /release[^/]*$/.test(workflow.path));
  const read = named.length > 0 ? named : publishing;
  const others = publishing.filter((workflow) => !read.includes(workflow)).map((workflow) => workflow.path);
  const found = read.flatMap((workflow) =>
    workflow.jobs.flatMap((job) => {
      const stepIndex = job.steps.findIndex(publishes);
      return stepIndex === -1 ? [] : [{ workflow, job, stepIndex }];
    }),
  );
  return { found, leftOut: others.length === 0 ? "" : `; not read as a release: ${some(others)}` };
}

const NO_RELEASE_WORKFLOW = "no workflow in .github/workflows publishes anything, so a release made elsewhere is not seen";

const isIgnored = (declared: Mapping): boolean => declared["continue-on-error"] !== undefined && declared["continue-on-error"] !== false;

/** Whether an `if:` runs its job or step even after the tests before it failed. */
const runsAfterFailure = (declared: Mapping): boolean => {
  const condition = textOf(declared["if"]);
  return /\balways\(\)|!\s*cancelled\(\)|\bfailure\(\)/.test(condition) && !/success|!\s*failure\(\)/.test(condition);
};

/** Whether a job runs tests, itself or through the local workflow it calls. */
function runsTests(tree: Tree, job: Job, steps: readonly Step[], seen: Set<string>): boolean {
  if (isIgnored(job.declared)) return false;
  if (steps.some((step) => !isIgnored(step.declared) && TEST_COMMAND.test(commandsOf(step.run)))) return true;
  const called = tree.workflows.find((workflow) => job.uses === `./${workflow.path}`);
  if (called === undefined || seen.has(called.path)) return false;
  seen.add(called.path);
  return called.jobs.some((inner) => runsTests(tree, inner, inner.steps, seen));
}

/** Whether the publish waits for another workflow's tests: it starts when that one finishes
 *  and, before publishing, reads that it succeeded. */
function waitsForTestedRun({ workflow, job, stepIndex }: Release, tree: Tree): boolean {
  const names = list(mapping(workflow.triggers["workflow_run"])["workflows"]);
  const before = JSON.stringify([job.declared["if"], list(job.declared["steps"]).slice(0, stepIndex)]);
  if (!/workflow_run\.conclusion/.test(before) || !before.includes("success")) return false;
  return (
    names.length > 0 &&
    names.every((name) =>
      tree.workflows.some((other) => other.declared["name"] === name && other.jobs.some((inner) => runsTests(tree, inner, inner.steps, new Set()))),
    )
  );
}

function ancestorsOf(workflow: Workflow, job: Job): Job[] {
  const found = new Map<string, Job>();
  const queue = [...job.needs];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    const needed = workflow.jobs.find((candidate) => candidate.id === id);
    if (needed === undefined || found.has(id)) continue;
    found.set(id, needed);
    queue.push(...needed.needs);
  }
  return [...found.values()];
}

function isTestedRelease(tree: Tree, release: Release): boolean {
  const { workflow, job, stepIndex } = release;
  if (runsAfterFailure(job.declared) || runsAfterFailure(job.steps[stepIndex]!.declared)) return false;
  return (
    runsTests(tree, job, job.steps.slice(0, stepIndex), new Set()) ||
    ancestorsOf(workflow, job).some((needed) => runsTests(tree, needed, needed.steps, new Set())) ||
    waitsForTestedRun(release, tree)
  );
}

function testedCommit(tree: Tree): Verdict {
  const { found, leftOut } = releases(tree);
  if (found.length === 0) return cannotTell(NO_RELEASE_WORKFLOW);
  const untested = found.filter((release) => !isTestedRelease(tree, release));
  if (untested.length > 0) return missing(`no test has to pass before ${some(untested.map(({ workflow, job }) => `${workflow.path} job ${job.id}`))} publishes${leftOut}`);
  const [{ workflow, job }] = found as [Release, ...Release[]];
  return met(`tests run before ${workflow.path} job ${job.id} publishes${leftOut}`);
}

// A step named as a check counts even when a publish script does its reading.
const proves = (step: Step): boolean => LIVE_CHECK.test(step.name) || (!publishes(step) && LIVE_CHECK.test(commandsOf(step.run)));
/** Actions that only prepare a job or carry its files, so none of them can be the check. */
const PLUMBING_ACTION = /^(actions\/(checkout|setup-[\w-]+|cache|upload-artifact|download-artifact)|step-security\/harden-runner)@/;
const couldCheck = (step: Step): boolean => !publishes(step) && !PLUMBING_ACTION.test(step.uses) && (step.uses !== "" || commandsOf(step.run) !== "");

/** A publishing step's name proves a check only for what it says after the publish. */
function namesLaterCheck(step: Step): boolean {
  const publishing = /\b(publish|deploy|release)\w*/i.exec(step.name);
  return publishing !== null && LIVE_CHECK.test(step.name.slice(publishing.index + publishing[0].length));
}

/** Every release workflow owes its own check after it publishes: one never speaks for another. */
function liveCheck(tree: Tree): Verdict {
  const { found, leftOut } = releases(tree);
  if (found.length === 0) return cannotTell(NO_RELEASE_WORKFLOW);
  const followersOf = ({ workflow, job }: Release): Job[] =>
    workflow.jobs.filter((candidate) => ancestorsOf(workflow, candidate).some((needed) => needed.id === job.id));
  const lastPublishOf = ({ job }: Release): number => job.steps.findLastIndex(publishes);
  const checkAfter = (release: Release): string | undefined => {
    const { workflow, job } = release;
    const last = lastPublishOf(release);
    if (namesLaterCheck(job.steps[last]!) || job.steps.slice(last + 1).some(proves)) return `${workflow.path} job ${job.id} checks after it publishes`;
    const follower = followersOf(release).find((candidate) => LIVE_CHECK.test(candidate.id) || candidate.steps.some(proves));
    return follower === undefined ? undefined : `${workflow.path} job ${follower.id} checks after ${job.id} publishes`;
  };
  // A check that runs before the last publish cannot speak for it, and is named with the rest.
  const unrecognised = (release: Release): string[] =>
    [
      ...release.job.steps.slice(release.stepIndex, lastPublishOf(release)).filter((step) => (publishes(step) ? namesLaterCheck(step) : proves(step))),
      ...release.job.steps.slice(lastPublishOf(release) + 1).filter(couldCheck),
      ...followersOf(release).flatMap((follower) => follower.steps).filter(couldCheck),
    ]
      .map((step) => step.name || step.uses || commandsOf(step.run).trim().split("\n")[0]!);
  const proofs = [...Map.groupBy(found, ({ workflow }) => workflow.path)].map(([path, own]) => ({
    path,
    proof: own.map(checkAfter).find((proof) => proof !== undefined),
    later: own.flatMap(unrecognised),
  }));
  const unchecked = proofs.filter(({ proof }) => proof === undefined);
  if (unchecked.length === 0) return met(`${some(proofs.map(({ proof }) => proof!))}${leftOut}`);
  const bare = unchecked.filter(({ later }) => later.length === 0).map(({ path }) => path);
  return bare.length > 0
    ? missing(`nothing checks after publishing in ${some(bare)}${leftOut}`)
    : cannotTell(`no step after the last publish is recognised as a check: ${some(unchecked.map(({ path, later }) => `${path} (${some(later)})`))}${leftOut}`);
}

const NOTES_FILE = /^(docs\/)?(CHANGELOG|RELEASE[-_]NOTES)[^/]*\.md$/i;

function releaseNotes(tree: Tree): Verdict {
  const notes = tree.files.filter((path) => NOTES_FILE.test(path));
  const version = declaredVersion(tree);
  if (notes.length > 0) {
    if (version === undefined) return cannotTell(`${notes[0]} exists, and no manifest names the version being released`);
    const escaped = version.version.replaceAll(".", "\\.").replaceAll("+", "\\+");
    const entry = firstMatch(tree, notes, new RegExp(`^#{1,4} (.*[^\\d.])?${escaped}(?![.+-]?\\w)`));
    return entry === undefined
      ? missing(`${notes.join(", ")} has no heading for ${version.version}, the version in ${version.path}`)
      : met(`${entry} has notes for ${version.version}`);
  }
  const generated = firstMatch(tree, tree.workflows.map((workflow) => workflow.path), /^[^#]*(--generate-notes|generate_release_notes:\s*true|--notes-file)/);
  return generated === undefined ? missing("no CHANGELOG or release notes file, and no workflow writes notes") : met(`${generated} writes the release's notes`);
}

/** Folders whose files are samples or somebody else's, never the project's own word. */
const THIRD_PARTY = /(^|\/)(fixtures|node_modules|vendor)\//;
const WAY_BACK_FILES = /^[^/]+\.md$|(^|\/)README\.md$|^docs\/.*(release|rollback|deploy|operat|runbook)[^/]*\.md$/i;
const WAY_BACK_HEADING = /^#{1,6} .*(roll(ing)?[ -]?back|way back|\bgo(ing)? back\b|withdraw(ing|al)?( of)?( a| an| the)?( bad)? (release|version|package|deploy|build)|revert(ing)? a (release|deploy)|downgrad)/i;

function wayBack(tree: Tree): Verdict {
  const documents = tree.files.filter((path) => WAY_BACK_FILES.test(path) && !NOTES_FILE.test(path) && !THIRD_PARTY.test(path));
  const found = firstMatch(tree, documents, WAY_BACK_HEADING);
  return found === undefined
    ? missing("no heading for a way back (roll back, way back, go back, withdraw a release, downgrade) in a root document, a README or a release document under docs/")
    : met(`${found} writes the way back; whether it was tried is not read here`);
}

function filesNeverReplaced(tree: Tree): Verdict {
  const replaced = firstMatch(tree, tree.workflows.map((workflow) => workflow.path), /^(?!\s*#).*(--clobber|overwrite_files:\s*true|allowUpdates:\s*true|replacesArtifacts:\s*true)/);
  return replaced === undefined
    ? cannotTell("no workflow asks to replace a published file; no command compares what was published")
    : missing(`${replaced} replaces a published file`);
}

function ownVersion(tree: Tree): Verdict {
  const version = declaredVersion(tree);
  return version === undefined
    ? missing("no version in package.json, Cargo.toml, pyproject.toml or VERSION")
    : cannotTell(`${version.path} says ${version.version}; whether that number is the project's own is for review`);
}

const COMMITS_READ = 50;
const COMMIT_FORM = /^([a-z][\w-]*(\([^)]*\))?!?|[\w./-]+): \S|^Revert "/;

function commitForm(tree: Tree): Verdict {
  const ref = [`origin/${tree.base}`, tree.base, "HEAD"].find((candidate) => isolatedGit(tree.root, ["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`]).status === 0);
  const log = ref === undefined ? "" : isolatedGit(tree.root, ["log", "--no-merges", `-${COMMITS_READ}`, "--format=%h %s", ref]).stdout;
  const commits = log.split("\n").filter((line) => line !== "");
  if (commits.length === 0) return cannotTell("git has no commit to read");
  const off = commits.filter((line) => !COMMIT_FORM.test(line.slice(line.indexOf(" ") + 1)));
  return off.length === 0
    ? met(`the last ${commits.length} commits of ${ref} are "type(scope): summary" or "area: summary"`)
    : missing(`${off.length} of the last ${commits.length} commits of ${ref} are not "type(scope): summary" or "area: summary", such as ${off[0]}`);
}

// ── Reports, tests and checks ───────────────────────────────────────────────

function disclosure(tree: Tree): Verdict {
  const places = tree.files.filter((path) => /^(\.github\/|docs\/)?SECURITY\.md$|(^|\/)\.well-known\/security\.txt$/i.test(path));
  if (places.length === 0) return missing("no SECURITY.md and no .well-known/security.txt");
  const versions = firstMatch(tree, places, /\bversions?\b|\breleases?\b/i);
  return versions === undefined ? missing(`${places.join(", ")} does not say which versions still receive fixes`) : cannotTell(`${versions} mentions versions or releases; whether it names where to report and which versions still receive fixes is not read here`);
}

const TEST_CONFIG = /(^|\/)(playwright|vitest|jest)[\w.-]*\.config\.[cm]?[jt]s$|(^|\/)\.config\/nextest\.toml$|^bunfig\.toml$/;

function flakyTests(tree: Tree): Verdict {
  const configs = tree.files.filter((path) => TEST_CONFIG.test(path) && !THIRD_PARTY.test(path));
  const inConfig = firstMatch(tree, configs, /^(?!\s*(\/\/|#)).*(\bretr(y|ies)\s*[:=]\s*(?!0\b|false\b)[\w(]|retryTimes\(\s*[1-9])/);
  const inScripts = firstMatch(tree, ["package.json"], /\b(test|vitest|jest|playwright)\b.*--retr(y|ies)(-times)?[= ][1-9]/);
  const inWorkflows = firstMatch(tree, tree.workflows.map((workflow) => workflow.path), /nick-fields\/retry|\b(test|vitest|jest|playwright)\b[^#]*--retr(y|ies)(-times)?[= ][1-9]/);
  const retry = inConfig ?? inScripts ?? inWorkflows;
  const unread = [...tree.unreadable].filter((path) => configs.includes(path) || path === "package.json" || path.startsWith(".github/workflows/"));
  if (retry === undefined && unread.length > 0) return cannotTell(`${some(unread)} cannot be read, so a retry there is not seen`);
  return retry === undefined
    ? met("no retry setting in the test configuration, package.json or the workflows; whether each flaky test has an owner is not read here") : missing(`${retry} retries a failed test`);
}

const LINTER = /\b(actionlint|zizmor)\b/;

function ciHardening(tree: Tree): Verdict {
  const unpinned: string[] = [];
  const open: string[] = [];
  for (const workflow of tree.workflows) {
    const refs = workflow.jobs.flatMap((job) => [job.uses, ...job.steps.map((step) => step.uses)]);
    for (const ref of refs) {
      if (ref === "" || ref.startsWith("./") || /@[0-9a-f]{40}$|@sha256:[0-9a-f]{64}$/.test(ref)) continue;
      unpinned.push(at(tree, workflow.path, new RegExp(ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))));
    }
    if (workflow.declared["permissions"] === undefined && workflow.jobs.some((job) => job.declared["permissions"] === undefined)) open.push(workflow.path);
  }
  if (unpinned.length > 0) return missing(`an outside action not pinned to a commit: ${some(unpinned)}`);
  if (open.length > 0) return missing(`no permissions declared: ${some(open)}`);
  // A job or step that is only named after a linter runs none: what it runs or uses says so.
  const linting = tree.workflows.filter((workflow) => workflow.jobs.some((job) => job.steps.some((step) => LINTER.test(step.uses) || LINTER.test(commandsOf(step.run)))));
  const linter = firstMatch(tree, linting.map((workflow) => workflow.path), /^(?!\s*#|\s*(- )?name:|\s*[\w-]+:\s*$).*\b(actionlint|zizmor)\b/);
  return linter === undefined
    ? cannotTell("actions are pinned and permissions declared; no workflow runs actionlint or zizmor")
    : met(`actions pinned, permissions declared, linted by ${linter}`);
}

const cancels = (declared: Mapping): boolean => {
  const cancel = mapping(declared["concurrency"])["cancel-in-progress"];
  return cancel !== undefined && cancel !== false;
};

function checkTime(tree: Tree): Verdict {
  const faults: string[] = [];
  for (const workflow of tree.workflows) {
    const untimed = workflow.jobs.filter((job) => job.uses === "" && job.declared["timeout-minutes"] === undefined);
    if (untimed.length > 0) faults.push(`${workflow.path} job ${untimed[0]!.id} has no timeout-minutes`);
    const push = mapping(workflow.triggers["push"]);
    const isTagOnly = push["tags"] !== undefined && push["branches"] === undefined;
    const isPerChange = "pull_request" in workflow.triggers || ("push" in workflow.triggers && !isTagOnly);
    // A run that publishes is never cancelled half way: only checks owe a cancel.
    if (!isPerChange || workflow.jobs.some((job) => job.steps.some(publishes))) continue;
    if (!cancels(workflow.declared) && !workflow.jobs.every((job) => cancels(job.declared))) faults.push(`${workflow.path} never cancels an older run`);
    if ("pull_request" in workflow.triggers && "push" in workflow.triggers && !isTagOnly) faults.push(`${workflow.path} runs on push and on pull_request`);
  }
  if (faults.length > 0) return missing(some(faults));
  return tree.ceiling === undefined
    ? cannotTell("every job is timed, cancelled and run once; name the monthly ceiling as [delivery] github-ceiling in config.toml if the repository is private")
    : met(`every job is timed, cancelled and run once; .ai-engineering/config.toml names the ceiling: ${tree.ceiling}`);
}

const MIN_WAIT_DAYS = 3;

/** Each place a package manager or an updater reads a wait from, in the unit it reads. */
const WAIT_SETTINGS: ReadonlyArray<{ files: RegExp; pattern: RegExp; perDay: number }> = [
  { files: /^bunfig\.toml$/, pattern: /^\s*minimumReleaseAge\s*=\s*(\d+)/, perDay: 86_400 },
  { files: /^\.npmrc$/, pattern: /^\s*min-release-age\s*=\s*(\d+)/, perDay: 1 },
  { files: /^(pnpm-workspace\.yaml)$/, pattern: /^\s*minimumReleaseAge:\s*(\d+)/, perDay: 1_440 },
  { files: /^\.yarnrc\.yml$/, pattern: /^\s*npmMinimalAgeGate:\s*"?(\d+)(?!d)/, perDay: 1_440 },
  { files: /^\.yarnrc\.yml$/, pattern: /^\s*npmMinimalAgeGate:\s*"?(\d+)d/, perDay: 1 },
  { files: /^(pyproject|uv)\.toml$/, pattern: /^\s*exclude-newer\s*=\s*"(\d+) days?"/, perDay: 1 },
  { files: /^\.github\/dependabot\.ya?ml$/, pattern: /^\s*default-days:\s*(\d+)/, perDay: 1 },
  { files: /^(\.github\/)?renovate\.json5?$/, pattern: /"?minimumReleaseAge"?\s*:\s*["'](\d+) days?["']/, perDay: 1 },
];

function hasOutsidePackages(tree: Tree): boolean {
  const manifest = parsedJson(tree, "package.json");
  const named = ["dependencies", "devDependencies", "optionalDependencies"].some((field) => Object.keys(mapping(manifest[field])).length > 0);
  return (
    named ||
    /^\[(dev-|build-)?dependencies[\].]/m.test(tree.read("Cargo.toml")) ||
    /^require\b/m.test(tree.read("go.mod")) ||
    /^\s*dependencies\s*=\s*\[\s*["']/m.test(tree.read("pyproject.toml")) ||
    /\.package\(\s*(url|id):/.test(tree.read("Package.swift"))
  );
}

function packageWait(tree: Tree): Verdict {
  const short: string[] = [];
  for (const setting of WAIT_SETTINGS) {
    for (const path of tree.files.filter((candidate) => setting.files.test(candidate))) {
      for (const line of tree.read(path).split("\n")) {
        const value = setting.pattern.exec(line)?.[1];
        if (value === undefined) continue;
        const proof = `${at(tree, path, setting.pattern)} waits ${line.trim()}`;
        if (Number(value) >= MIN_WAIT_DAYS * setting.perDay) return met(proof);
        short.push(proof);
      }
    }
  }
  if (short.length > 0) return missing(`under ${MIN_WAIT_DAYS} days: ${some(short)}`);
  return hasOutsidePackages(tree)
    ? missing("no release-age wait in bunfig.toml, .npmrc, pnpm-workspace.yaml, .yarnrc.yml, uv, dependabot or renovate")
    : cannotTell("no root package.json, Cargo.toml, go.mod, pyproject.toml or Package.swift names an outside package, and no wait is set; other manifests are not read");
}

/** The rules a file can speak for. A rule with no entry is one only a reader can judge. */
export const EVIDENCE: Readonly<Record<string, (tree: Tree) => Verdict>> = {
  "supply-chain.ci-hardening": ciHardening,
  "supply-chain.package-wait": packageWait,
  "release.vulnerability-disclosure": disclosure,
  "release.own-version": ownVersion,
  "release.commit-form": commitForm,
  "release.notes": releaseNotes,
  "release.tested-commit": testedCommit,
  "release.files-never-replaced": filesNeverReplaced,
  "release.way-back": wayBack,
  "release.live-check": liveCheck,
  "quality.flaky-tests": flakyTests,
  "build.check-time": checkTime,
};
