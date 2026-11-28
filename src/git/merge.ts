import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { printable } from "../env.ts";
import { assertCheckpointTransition, checkpointFileIdentity, parseCheckpoint, readCheckpoint, serializeCheckpoint, type Checkpoint, type CheckpointContext } from "../workflow/checkpoint.ts";
import { resolveContext } from "./context.ts";
import { MERGED_KEY } from "./lanes.ts";
import { commitIdentityEnv, isolatedGit, runGit } from "./run.ts";
import {
  canonicalize,
  gitOperationState,
  listWorktrees,
  worktreeRoot,
  worktreeStatus,
  type RegisteredWorktree,
  type WorktreeStatus,
} from "./worktree.ts";

interface ReadySource {
  path: string;
  branch: string;
  branchRef: string;
  baseRef: string;
  reviewedBase: string;
  reviewedFeature: string;
  featureTip: string;
  checkpointPath: string;
  checkpointRelative: string;
  checkpoint: Checkpoint;
}

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Leaves the landing proof `ai-eng work` reads: this branch, at this tip, is merged. Best
 *  effort: the merge is already published, and a missing note only costs a slower proof. */
function recordMerged(repo: string, source: ReadySource): void {
  isolatedGit(repo, ["config", `branch.${source.branch}.${MERGED_KEY}`, source.featureTip]);
}

function fullCommit(cwd: string, revision: string): string | null {
  const result = isolatedGit(cwd, ["rev-parse", "--verify", `${revision}^{commit}`]);
  const commit = result.stdout.trim();
  return result.status === 0 && result.stderr.trim() === "" && SHA.test(commit) ? commit : null;
}

function fullObject(cwd: string, revision: string): string | null {
  const result = isolatedGit(cwd, ["rev-parse", "--verify", revision]);
  const object = result.stdout.trim();
  return result.status === 0 && result.stderr.trim() === "" && SHA.test(object) ? object : null;
}

function safeCheckpointPath(path: string, slug: string): string | null {
  const checkpointPath = join(path, ".ai-engineering", "workflow", "checkpoints", `${slug}.json`);
  try {
    if (checkpointFileIdentity(checkpointPath, path) === null) return null;
    return checkpointPath;
  } catch {
    return null;
  }
}

function readySource(entry: RegisteredWorktree, slug: string): ReadySource | null {
  if (entry.branchRef === null || !existsSync(entry.path)) return null;
  const checkpointPath = safeCheckpointPath(entry.path, slug);
  if (checkpointPath === null) return null;
  let context;
  try {
    context = resolveContext(entry.path);
  } catch {
    return null;
  }
  if (context.base === null) return null;
  const baseRef = `refs/heads/${context.base}`;
  const checkpointContext = { repoPath: entry.path, slug, baseRef };
  let checkpoint: Checkpoint;
  try {
    checkpoint = readCheckpoint(checkpointPath, checkpointContext);
  } catch {
    return null;
  }
  if (
    checkpoint.lifecycle.phase !== "ready-to-merge" ||
    checkpoint.lifecycle.plan_approval !== "approved" ||
    checkpoint.lifecycle.app_review !== "approved" ||
    typeof checkpoint.lifecycle.reviewed_base !== "string" ||
    typeof checkpoint.lifecycle.reviewed_feature !== "string"
  ) return null;
  return {
    path: entry.path,
    branch: entry.branchRef.slice("refs/heads/".length),
    branchRef: entry.branchRef,
    baseRef,
    reviewedBase: checkpoint.lifecycle.reviewed_base,
    reviewedFeature: checkpoint.lifecycle.reviewed_feature,
    featureTip: fullCommit(entry.path, "HEAD") ?? "",
    checkpointPath,
    checkpointRelative: `.ai-engineering/workflow/checkpoints/${slug}.json`,
    checkpoint,
  };
}

function reviewedPlanPayload(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const plan = value as Record<string, unknown>;
  if (!Array.isArray(plan.checkpoints)) return null;
  const payload: Record<string, unknown> = { ...plan };
  delete payload.lifecycle;
  payload.checkpoints = plan.checkpoints.map((checkpoint) => {
    if (typeof checkpoint !== "object" || checkpoint === null || Array.isArray(checkpoint)) return checkpoint;
    const item = { ...(checkpoint as Record<string, unknown>) };
    delete item.status;
    if (typeof item.gates === "object" && item.gates !== null && !Array.isArray(item.gates)) {
      item.gates = Object.fromEntries(
        Object.entries(item.gates as Record<string, unknown>).map(([name, gate]) => {
          if (typeof gate !== "object" || gate === null || Array.isArray(gate)) return [name, gate];
          const result = { ...(gate as Record<string, unknown>) };
          delete result.status;
          delete result.attempts;
          delete result.findings;
          return [name, result];
        }),
      );
    }
    return item;
  });
  return payload;
}

export function reviewedFeatureChainProblem(
  repo: string,
  slug: string,
  reviewedBase: string,
  reviewedFeature: string,
  featureTip: string,
  phase: "awaiting-app-review" | "ready-to-merge",
  baseRef: string,
): string | null {
  const ancestry = isolatedGit(repo, ["merge-base", "--is-ancestor", reviewedFeature, featureTip]);
  if (ancestry.status !== 0 || ancestry.stderr.trim() !== "") {
    return `reviewed_feature ${reviewedFeature} is not an ancestor of ${featureTip}`;
  }
  const history = isolatedGit(repo, ["rev-list", "--reverse", `${reviewedFeature}..${featureTip}`]);
  if (history.status !== 0 || history.stderr.trim() !== "") return "feature commits after reviewed_feature are unreadable";
  const commits = history.stdout.split("\n").map((commit) => commit.trim()).filter(Boolean);
  if ((phase === "awaiting-app-review" && commits.length !== 1) ||
    (phase === "ready-to-merge" && commits.length < 2)) {
    return "app-review lifecycle checkpoint commits are missing or duplicated";
  }

  const checkpointPath = `.ai-engineering/workflow/checkpoints/${slug}.json`;
  const reviewedText = isolatedGit(repo, ["show", `${reviewedFeature}:${checkpointPath}`]);
  if (reviewedText.status !== 0 || reviewedText.stderr.trim() !== "") {
    return "reviewed_feature has no readable checkpoint plan";
  }
  let reviewedPlan: Checkpoint;
  try {
    reviewedPlan = parseCheckpoint(reviewedText.stdout, { repoPath: repo, slug, baseRef });
  } catch {
    return "reviewed_feature has a malformed checkpoint plan";
  }
  const reviewedPayload = reviewedPlanPayload(reviewedPlan);
  if (reviewedPayload === null) return "reviewed_feature has no verifiable checkpoint plan";
  let previous = reviewedFeature;
  for (const [index, commit] of commits.entries()) {
    const parents = isolatedGit(repo, ["rev-list", "--parents", "-n", "1", commit]);
    if (parents.status !== 0 || parents.stderr.trim() !== "" ||
      parents.stdout.trim().replace(/\s+/g, " ") !== `${commit} ${previous}`) {
      return `feature has a non-linear commit after reviewed_feature`;
    }
    const changed = isolatedGit(repo, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", "-z", commit]);
    if (changed.status !== 0 || changed.stderr.trim() !== "" ||
      changed.stdout.split("\0").filter(Boolean).join("\0") !== checkpointPath) {
      return `commit ${commit} after reviewed_feature changes paths other than ${checkpointPath}`;
    }
    const checkpointText = isolatedGit(repo, ["show", `${commit}:${checkpointPath}`]);
    if (checkpointText.status !== 0 || checkpointText.stderr.trim() !== "") {
      return `commit ${commit} has no readable lifecycle checkpoint`;
    }
    let checkpoint: Checkpoint;
    try {
      checkpoint = parseCheckpoint(checkpointText.stdout, { repoPath: repo, slug, baseRef });
    } catch {
      return `commit ${commit} has malformed lifecycle checkpoint metadata`;
    }
    const payload = reviewedPlanPayload(checkpoint);
    if (payload === null || !isDeepStrictEqual(reviewedPayload, payload)) {
      return `commit ${commit} changes the reviewed checkpoint plan`;
    }
    const lifecycle = checkpoint.lifecycle;
    const isPendingReview = index === 0;
    if (
      !checkpoint.checkpoints.every((item) => item.status === "passed" &&
        ["behavior", "ui", "review"].every((gate) => {
          const status = item.gates[gate as keyof typeof item.gates].status;
          return status === "passed" || status === "n/a";
        })) ||
      lifecycle.plan_approval !== "approved" ||
      lifecycle.reviewed_base !== reviewedBase ||
      lifecycle.reviewed_feature !== reviewedFeature ||
      lifecycle.phase !== (isPendingReview ? "awaiting-app-review" : "ready-to-merge") ||
      lifecycle.app_review !== (isPendingReview ? "pending" : "approved") ||
      (phase === "awaiting-app-review" && !isPendingReview)
    ) return `commit ${commit} has invalid app-review lifecycle metadata`;
    previous = commit;
  }
  return null;
}

function mergeParents(repo: string, commit: string): string[] | null {
  const result = isolatedGit(repo, ["rev-list", "--parents", "-n", "1", commit]);
  if (result.status !== 0 || result.stderr.trim() !== "") return null;
  return result.stdout.trim().split(/\s+/);
}

function findPublishedMerge(
  repo: string,
  baseRef: string,
  reviewedBase: string,
  featureTip: string,
  expectedTree: string,
): { commit: string } | { detail: string } | null {
  const history = isolatedGit(repo, ["rev-list", "--first-parent", "--merges", baseRef]);
  if (history.status !== 0 || history.stderr.trim() !== "") {
    return { detail: history.stderr.trim() || `git rev-list exited ${history.status}` };
  }
  for (const candidate of history.stdout.split("\n").map((line) => line.trim()).filter(Boolean)) {
    const parents = mergeParents(repo, candidate);
    if (parents === null) return { detail: `cannot read parents of ${candidate}` };
    if (parents.join(" ") !== `${candidate} ${reviewedBase} ${featureTip}`) continue;
    const tree = fullObject(repo, `${candidate}^{tree}`);
    if (tree === null) return { detail: `cannot read tree of ${candidate}` };
    if (tree === expectedTree) return { commit: candidate };
  }
  return null;
}

function changedPaths(repo: string, before: string, after: string): string[] | null {
  const changed = isolatedGit(repo, ["diff", "--no-renames", "--name-only", "-z", before, after]);
  if (changed.status !== 0 || changed.stderr.trim() !== "") return null;
  return [...new Set(changed.stdout.split("\0").filter(Boolean))];
}

function changedWorkingPaths(cwd: string, base: string, incoming: string[]): string[] | null {
  if (incoming.length === 0) return [];
  const pathspecs = incoming.map((file) => `:(literal)${file}`);
  const worktree = isolatedGit(cwd, ["diff", "--no-renames", "--name-only", "-z", base, "--", ...pathspecs]);
  const index = isolatedGit(cwd, ["diff", "--cached", "--no-renames", "--name-only", "-z", base, "--", ...pathspecs]);
  const untracked = isolatedGit(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if ([worktree, index, untracked].some((result) => result.status !== 0 || result.stderr.trim() !== "")) return null;
  return [...new Set([worktree.stdout, index.stdout, untracked.stdout]
    .join("\0")
    .split("\0")
    .filter((path) => path !== "" && incoming.some((file) => intersects(path, file, false))))];
}

function intersects(path: string, incoming: string, ignoreCase: boolean): boolean {
  const left = ignoreCase ? path.toLowerCase() : path;
  const right = ignoreCase ? incoming.toLowerCase() : incoming;
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

function incomingCollisions(repo: string, status: WorktreeStatus, incoming: string[]): string[] | null {
  const config = isolatedGit(repo, ["config", "--bool", "--get", "core.ignorecase"]);
  if ((config.status !== 0 && config.status !== 1) || config.stderr.trim() !== "") return null;
  const ignoreCase = config.stdout.trim() === "true";
  return status.untracked.filter((path) => incoming.some((changed) => intersects(path, changed, ignoreCase)));
}

function atomicallyWrite(path: string, contents: string, mode: number): string | null {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, contents, { flag: "wx", mode: mode & 0o777 });
    renameSync(temporary, path);
    return null;
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The original write error is the useful one.
    }
    return error instanceof Error ? error.message : String(error);
  }
}

function cleanupTemporary(repo: string, path: string, base: string, feature: string, allowedCommit?: string): string | null {
  const listed = listWorktrees(repo);
  if ("detail" in listed) return `cannot verify temporary worktree registration (${listed.detail})`;
  const matches = listed.worktrees.filter((entry) => canonicalize(entry.path) === canonicalize(path));
  if (matches.length === 0) return existsSync(path) ? `${path} is not registered in Git` : null;
  if (matches.length !== 1 || matches[0]?.branchRef !== null) return `${path} is not the expected detached transaction worktree`;
  const mergeHead = isolatedGit(path, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]);
  if (mergeHead.status === 0 && mergeHead.stderr.trim() === "") {
    if (mergeHead.stdout.trim() !== feature) return `${path} has an unexpected merge in progress`;
    const aborted = isolatedGit(path, ["merge", "--abort"]);
    if (aborted.status !== 0) return `could not abort the temporary merge in ${path}: ${aborted.stderr.trim()}`;
  } else if (mergeHead.status !== 1 || mergeHead.stderr.trim() !== "") {
    return `cannot verify temporary merge state in ${path}`;
  }
  const head = fullCommit(path, "HEAD");
  if (head === null || (head !== base && head !== allowedCommit)) return `${path} has an unexpected transaction commit`;
  const status = worktreeStatus(path);
  if (status.detail !== undefined || status.paths.length > 0) {
    return `${path} is not clean${status.detail ? ` (${status.detail})` : ` (${status.paths.map(printable).join(", ")})`}`;
  }
  const removed = isolatedGit(repo, ["worktree", "remove", path]);
  if (removed.status !== 0) return `could not remove temporary worktree ${path}: ${removed.stderr.trim()}`;
  if (existsSync(path)) return `temporary worktree path ${path} remains`;
  return null;
}

function invalidateReview(repo: string, source: ReadySource, context: CheckpointContext): string {
  const lifecycle = source.checkpoint.lifecycle;
  const next: Checkpoint = {
    ...source.checkpoint,
    lifecycle: {
      ...lifecycle,
      phase: "implementation",
      app_review: "not-started",
      base_ref: null,
      reviewed_base: null,
      reviewed_feature: null,
    },
  };
  assertCheckpointTransition(source.checkpoint, next, context);
  const identity = commitIdentityEnv(repo);
  if (identity instanceof Error) return `cannot commit the review invalidation: ${identity.message}`;
  const root = worktreeRoot(repo);
  mkdirSync(root, { recursive: true });
  const transaction = join(root, `.ai-eng-review-${randomUUID()}`);
  const added = isolatedGit(repo, ["worktree", "add", "--detach", transaction, source.featureTip]);
  if (added.status !== 0) return `could not prepare review invalidation at ${transaction}: ${printable(added.stderr.trim())}`;
  const transactionCheckpoint = join(transaction, source.checkpointRelative);
  let mode = 0;
  try {
    const stat = lstatSync(transactionCheckpoint);
    const contents = readFileSync(transactionCheckpoint, "utf8");
    if (!stat.isFile() || stat.isSymbolicLink() ||
      !isDeepStrictEqual(parseCheckpoint(contents, context), source.checkpoint)) {
      throw new Error("checkpoint differs from the captured review");
    }
    mode = stat.mode;
  } catch (error) {
    const cleanup = cleanupTemporary(repo, transaction, source.featureTip, source.featureTip);
    return `cannot verify checkpoint for review invalidation at ${transaction} (${error instanceof Error ? error.message : String(error)})${cleanup ? `; ${cleanup}` : ""}`;
  }
  const writeError = atomicallyWrite(transactionCheckpoint, serializeCheckpoint(next), mode);
  const staged = isolatedGit(transaction, ["add", "--", source.checkpointRelative]);
  const stagedPaths = isolatedGit(transaction, ["diff", "--cached", "--name-only", "--no-renames", "-z"]);
  if (writeError !== null || staged.status !== 0 || staged.stderr.trim() !== "" ||
    stagedPaths.status !== 0 || stagedPaths.stderr.trim() !== "" ||
    stagedPaths.stdout.split("\0").filter(Boolean).join("\0") !== source.checkpointRelative) {
    const cleanup = cleanupTemporary(repo, transaction, source.featureTip, source.featureTip);
    return `could not stage only ${source.checkpointPath}${writeError ? ` (${writeError})` : ""}${cleanup ? `; ${cleanup}` : ""}`;
  }
  const committed = runGit(["commit", "-m", `chore(${source.branch}): invalidate stale review`], { cwd: transaction, isolated: true, env: identity });
  const transition = fullCommit(transaction, "HEAD");
  const parents = transition === null ? null : mergeParents(repo, transition);
  const changed = transition === null
    ? null
    : isolatedGit(repo, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", "-z", transition]);
  let parsed: Checkpoint | null = null;
  try {
    const text = isolatedGit(transaction, ["show", `${transition}:${source.checkpointRelative}`]);
    if (transition !== null && text.status === 0 && text.stderr.trim() === "") parsed = parseCheckpoint(text.stdout, context);
  } catch {
    parsed = null;
  }
  if (
    committed.status !== 0 ||
    transition === null ||
    parents?.join(" ") !== `${transition} ${source.featureTip}` ||
    changed?.status !== 0 ||
    changed.stderr.trim() !== "" ||
    changed.stdout.split("\0").filter(Boolean).join("\0") !== source.checkpointRelative ||
    !isDeepStrictEqual(parsed, next)
  ) {
    const cleanup = cleanupTemporary(repo, transaction, source.featureTip, source.featureTip, transition ?? undefined);
    return `could not verify checkpoint-only review invalidation${cleanup ? `; ${cleanup}` : ""}`;
  }
  const updated = isolatedGit(repo, ["update-ref", source.branchRef, transition, source.featureTip]);
  if (updated.status !== 0) {
    const cleanup = cleanupTemporary(repo, transaction, source.featureTip, source.featureTip, transition);
    const current = fullCommit(repo, source.branchRef) ?? "unreadable";
    return `feature branch compare-and-swap lost; ${source.branchRef} is ${current}, expected ${source.featureTip}${cleanup ? `; ${cleanup}` : ""}`;
  }
  const synced = isolatedGit(source.path, ["restore", `--source=${transition}`, "--staged", "--worktree", "--", source.checkpointRelative]);
  const sourceStatus = worktreeStatus(source.path);
  const syncProblem = synced.status !== 0 || synced.stderr.trim() !== "" ||
    sourceStatus.detail !== undefined || sourceStatus.paths.length > 0
    ? `could not synchronize ${source.checkpointPath}; run \`git -C ${source.path} restore --source=${transition} --staged --worktree -- ${source.checkpointRelative}\``
    : null;
  const cleanup = cleanupTemporary(repo, transaction, source.featureTip, source.featureTip, transition);
  if (syncProblem !== null || cleanup !== null) {
    return `${syncProblem ?? "review checkpoint updated"}${cleanup ? `; ${cleanup}` : ""}`;
  }
  return `review invalidated; ${source.branchRef} now points to ${transition}`;
}

function refreshBaseCheckouts(
  repo: string,
  entries: RegisteredWorktree[],
  baseRef: string,
  reviewedBase: string,
  mergeCommit: string,
  incoming: string[],
  invokingPath: string,
): string[] {
  const notes: string[] = [];
  for (const entry of entries.filter((candidate) => candidate.branchRef === baseRef)) {
    const path = canonicalize(entry.path);
    if (!existsSync(path)) {
      notes.push(`${path}: base checkout is missing`);
      continue;
    }
    if (fullCommit(repo, baseRef) !== mergeCommit || fullCommit(path, "HEAD") !== mergeCommit) {
      notes.push(`${path}: left untouched (base checkout no longer matches ${mergeCommit})`);
      continue;
    }
    const status = worktreeStatus(path);
    const changed = status.detail === undefined ? changedWorkingPaths(path, reviewedBase, incoming) : null;
    if (status.detail !== undefined || changed === null || changed.length > 0) {
      const reason = status.detail ?? (changed === null ? "cannot revalidate incoming paths" : changed.map(printable).join(", "));
      notes.push(`${path}: left untouched (${reason})`);
      continue;
    }
    const restored = incoming.length === 0
      ? { status: 0, stdout: "", stderr: "" }
      : isolatedGit(path, [
        "restore",
        `--source=${mergeCommit}`,
        "--staged",
        "--worktree",
        "--",
        ...incoming.map((file) => `:(literal)${file}`),
      ]);
    const after = worktreeStatus(path);
    if (restored.status !== 0 || restored.stderr.trim() !== "" || after.detail !== undefined ||
      after.paths.some((changed) => incoming.some((file) => intersects(changed, file, false)))) {
      notes.push(`${path}: could not safely refresh incoming paths${after.detail ? ` (${after.detail})` : ""}`);
      continue;
    }
    if (fullCommit(repo, baseRef) !== mergeCommit || fullCommit(path, "HEAD") !== mergeCommit) {
      notes.push(`${path}: HEAD does not resolve to ${mergeCommit}`);
      continue;
    }
    if (path === invokingPath) notes.push(`${path}: advanced to ${mergeCommit}`);
  }
  return notes;
}

export function worktreeMerge(slug: string, cwd = process.cwd()): { code: number; out: string; err: string } {
  let context;
  try {
    context = resolveContext(cwd);
  } catch (error) {
    return { code: 2, out: "", err: `worktree merge: ${error instanceof Error ? error.message : String(error)}\n` };
  }
  const repo = context.root;
  const listed = listWorktrees(repo);
  if ("detail" in listed) {
    return { code: 1, out: "", err: `worktree merge: cannot list Git worktrees (${listed.detail}); run \`ai-eng worktree list\`.\n` };
  }
  const candidates = listed.worktrees
    .map((entry) => readySource(entry, slug))
    .filter((source): source is ReadySource => source !== null);
  if (candidates.length === 0) {
    return {
      code: 1,
      out: "",
      err: `worktree merge: no Git-registered checkout has a ready-to-merge checkpoint for ${slug}; run \`ai-eng worktree new ${slug}\` or \`ai-eng worktree list\` and resume there.\n`,
    };
  }
  if (candidates.length > 1) {
    return {
      code: 1,
      out: "",
      err: `worktree merge: multiple ready-to-merge sources for ${slug}; choose one:\n${candidates.map((source) => `  ${source.path}`).join("\n")}\n`,
    };
  }
  const source = candidates[0]!;
  const sourcePath = canonicalize(source.path);
  const sourceHead = fullCommit(sourcePath, "HEAD");
  const branchHead = fullCommit(repo, source.branchRef);
  if (sourceHead === null || sourceHead !== source.featureTip || branchHead !== source.featureTip) {
    return { code: 1, out: "", err: `worktree merge: ${sourcePath} HEAD does not match ${source.branchRef}; preserve the source and rerun \`ai-eng worktree list\`.\n` };
  }
  const sourceBranch = isolatedGit(sourcePath, ["symbolic-ref", "--quiet", "HEAD"]);
  if (sourceBranch.status !== 0 || sourceBranch.stderr.trim() !== "" ||
    sourceBranch.stdout.trim() !== source.branchRef || source.branchRef === source.baseRef) {
    return { code: 1, out: "", err: `worktree merge: ${sourcePath} is not checked out on a distinct feature branch; preserve it and rerun \`ai-eng worktree list\`.\n` };
  }
  const operation = gitOperationState(sourcePath);
  if (operation !== null) {
    return { code: 1, out: "", err: `worktree merge: ${sourcePath} ${operation}; finish or resolve that operation before rerunning \`ai-eng worktree merge ${slug}\`.\n` };
  }
  const checkpointContext: CheckpointContext = { repoPath: sourcePath, slug, baseRef: source.baseRef };
  const chainProblem = reviewedFeatureChainProblem(
    repo,
    slug,
    source.reviewedBase,
    source.reviewedFeature,
    source.featureTip,
    "ready-to-merge",
    source.baseRef,
  );
  if (chainProblem !== null) {
    return { code: 1, out: "", err: `worktree merge: ${chainProblem}; request a new review, then rerun \`ai-eng worktree merge ${slug}\`.\n` };
  }
  const expectedTree = fullObject(repo, `${source.featureTip}^{tree}`);
  if (expectedTree === null) {
    return { code: 1, out: "", err: `worktree merge: expected tree for ${source.featureTip} is unreadable; rerun \`ai-eng worktree list\`.\n` };
  }
  const currentBase = fullCommit(repo, source.baseRef);
  if (currentBase === null) {
    return { code: 1, out: "", err: `worktree merge: ${source.baseRef} is unreadable; check it with \`git -C ${repo} rev-parse ${source.baseRef}\`.\n` };
  }
  if (currentBase !== source.reviewedBase) {
    const published = findPublishedMerge(
      repo,
      source.baseRef,
      source.reviewedBase,
      source.featureTip,
      expectedTree,
    );
    if (published !== null && "detail" in published) {
      return { code: 1, out: "", err: `worktree merge: published merge history is unreadable (${published.detail}); preserve the feature checkout.\n` };
    }
    const publishedMerge = published?.commit ?? null;
    if (publishedMerge !== null) {
      const incoming = changedPaths(repo, source.reviewedBase, source.featureTip);
      if (incoming === null) {
        return { code: 1, out: "", err: `worktree merge: incoming paths for published merge ${publishedMerge} are unreadable; preserve the feature checkout.\n` };
      }
      const currentBase = fullCommit(repo, source.baseRef);
      const refreshed = currentBase === publishedMerge
        ? refreshBaseCheckouts(
          repo,
          listed.worktrees,
          source.baseRef,
          source.reviewedBase,
          currentBase,
          incoming,
          canonicalize(context.root),
        )
        : [`${canonicalize(context.root)}: left untouched (base advanced from ${publishedMerge} to ${currentBase ?? "unreadable"})`];
      recordMerged(repo, source);
      return {
        code: 0,
        out: `✓ merged ${slug} at ${publishedMerge} into ${source.baseRef}; the feature checkout remains at ${source.path}. When ready, remove it with \`ai-eng worktree rm ${slug}\`.\n`,
        err: refreshed.length > 0 ? `${refreshed.join("\n")}\n` : "",
      };
    }
    const invalidation = invalidateReview(repo, source, checkpointContext);
    return {
      code: 1,
      out: "",
      err: `worktree merge: reviewed base ${source.reviewedBase} moved to ${currentBase}; ${invalidation}. Rerun affected gates and app review before \`ai-eng worktree merge ${slug}\`.\n`,
    };
  }
  const status = worktreeStatus(sourcePath);
  if (status.detail !== undefined || status.paths.length > 0) {
    return {
      code: 1,
      out: "",
      err: `worktree merge: source ${sourcePath} is not clean${status.detail ? ` (${status.detail})` : ` (${status.paths.map(printable).join(", ")})`}; preserve the work and rerun \`ai-eng worktree merge ${slug}\` after committing or resolving it.\n`,
    };
  }
  const incoming = changedPaths(repo, source.reviewedBase, source.featureTip);
  if (incoming === null) {
    return { code: 1, out: "", err: `worktree merge: incoming paths from ${source.reviewedBase} to ${source.featureTip} are unreadable; rerun \`ai-eng worktree list\`.\n` };
  }
  const entries = listed.worktrees;
  const invokingPath = canonicalize(context.root);
  const initialStatuses = new Map(
    entries
      .filter((entry) => entry.branchRef === source.baseRef)
      .map((entry) => {
        const path = canonicalize(entry.path);
        return [path, existsSync(path) ? worktreeStatus(path) : { paths: [], untracked: [], detail: "worktree path is missing" }] as const;
      }),
  );
  const invokingEntry = entries.find((entry) => canonicalize(entry.path) === invokingPath);
  if (invokingEntry?.branchRef === source.baseRef) {
    const destinationStatus = initialStatuses.get(invokingPath) ?? worktreeStatus(invokingPath);
    if (destinationStatus.detail !== undefined) {
      return { code: 1, out: "", err: `worktree merge: ${invokingPath} status is unreadable (${destinationStatus.detail}); preserve it and rerun \`ai-eng worktree merge ${slug}\`.\n` };
    }
    const collisions = incomingCollisions(repo, destinationStatus, incoming);
    if (collisions === null) {
      return { code: 1, out: "", err: `worktree merge: cannot determine incoming path collisions in ${invokingPath}; preserve it and rerun \`ai-eng worktree merge ${slug}\`.\n` };
    }
    if (collisions.length > 0) {
      return {
        code: 1,
        out: "",
        err: `worktree merge: untracked paths collide with incoming changes in ${invokingPath} (${collisions.map(printable).join(", ")}); move or commit those files, then rerun \`ai-eng worktree merge ${slug}\`.\n`,
      };
    }
    const trackedCollisions = destinationStatus.paths.filter((path) => !destinationStatus.untracked.includes(path) &&
      incoming.some((file) => intersects(path, file, false)));
    if (trackedCollisions.length > 0) {
      return {
        code: 1,
        out: "",
        err: `worktree merge: local changes collide with incoming paths in ${invokingPath} (${trackedCollisions.map(printable).join(", ")}); commit or resolve them, then rerun \`ai-eng worktree merge ${slug}\`.\n`,
      };
    }
  }

  const identity = commitIdentityEnv(repo);
  if (identity instanceof Error) {
    return { code: 1, out: "", err: `worktree merge: cannot commit the merge: ${identity.message}; then rerun \`ai-eng worktree merge ${slug}\`.\n` };
  }
  const root = worktreeRoot(repo);
  mkdirSync(root, { recursive: true });
  const transaction = join(root, `.ai-eng-merge-${randomUUID()}`);
  const added = isolatedGit(repo, ["worktree", "add", "--detach", transaction, source.reviewedBase]);
  if (added.status !== 0) {
    return { code: 1, out: "", err: `worktree merge: could not create detached transaction at ${transaction}: ${printable(added.stderr.trim())}; preserve the feature checkout.\n` };
  }
  const merged = runGit(["merge", "--no-commit", "--no-ff", source.featureTip], { cwd: transaction, isolated: true, env: identity });
  if (merged.status !== 0) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip);
    return { code: 1, out: "", err: `worktree merge: no-ff merge failed: ${printable(merged.stderr.trim())}${cleanup ? `; ${cleanup}` : ""}; rerun \`ai-eng worktree merge ${slug}\` after resolving the conflict.\n` };
  }
  const mergeHead = isolatedGit(transaction, ["rev-parse", "--verify", "MERGE_HEAD"]);
  const mergeTree = isolatedGit(transaction, ["write-tree"]);
  const mergeTreeId = mergeTree.stdout.trim();
  if (mergeHead.status !== 0 || mergeHead.stderr.trim() !== "" ||
    mergeHead.stdout.trim() !== source.featureTip || mergeTree.status !== 0 ||
    mergeTree.stderr.trim() !== "" || !SHA.test(mergeTreeId) || mergeTreeId !== expectedTree) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip);
    return { code: 1, out: "", err: `worktree merge: temporary merge tree or parent differs from the reviewed feature${cleanup ? `; ${cleanup}` : ""}; rerun \`ai-eng worktree merge ${slug}\` after review.\n` };
  }
  const committed = runGit(["commit", "-m", `chore(${slug}): merge ${source.branch}`], { cwd: transaction, isolated: true, env: identity });
  const mergeCommit = fullCommit(transaction, "HEAD");
  const parents = mergeCommit === null ? null : mergeParents(repo, mergeCommit);
  const committedTree = mergeCommit === null ? null : fullObject(repo, `${mergeCommit}^{tree}`);
  if (
    committed.status !== 0 ||
    mergeCommit === null ||
    parents?.join(" ") !== `${mergeCommit} ${source.reviewedBase} ${source.featureTip}` ||
    committedTree !== expectedTree
  ) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit ?? undefined);
    return { code: 1, out: "", err: `worktree merge: temporary commit failed exact-parent or merge tree verification${cleanup ? `; ${cleanup}` : ""}; preserve the feature checkout and rerun \`ai-eng worktree merge ${slug}\` after review.\n` };
  }
  const temporaryStatus = worktreeStatus(transaction);
  if (temporaryStatus.detail !== undefined || temporaryStatus.paths.length > 0 || gitOperationState(transaction) !== null) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit);
    return { code: 1, out: "", err: `worktree merge: temporary checkout ${transaction} is not clean after commit${cleanup ? `; ${cleanup}` : ""}; preserve the feature checkout.\n` };
  }
  const latestFeature = fullCommit(repo, source.branchRef);
  if (latestFeature !== source.featureTip) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit);
    return { code: 1, out: "", err: `worktree merge: ${source.branchRef} moved from reviewed tip ${source.featureTip} to ${latestFeature ?? "unreadable"}; request a new review before rerunning \`ai-eng worktree merge ${slug}\`${cleanup ? `; ${cleanup}` : ""}.\n` };
  }
  const published = isolatedGit(repo, ["update-ref", source.baseRef, mergeCommit, source.reviewedBase]);
  if (published.status !== 0) {
    const changedBase = fullCommit(repo, source.baseRef) ?? "unreadable";
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit);
    return { code: 1, out: "", err: `worktree merge: compare-and-swap lost; ${source.baseRef} changed from ${source.reviewedBase} to ${changedBase}. Preserve the feature and rerun synchronization, gates and app review.${cleanup ? ` ${cleanup}` : ""}\n` };
  }
  const publishedParents = mergeParents(repo, mergeCommit);
  const publishedTree = fullObject(repo, `${mergeCommit}^{tree}`);
  if (
    fullCommit(repo, source.baseRef) !== mergeCommit ||
    publishedParents?.join(" ") !== `${mergeCommit} ${source.reviewedBase} ${source.featureTip}` ||
    publishedTree !== expectedTree
  ) {
    const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit);
    return { code: 1, out: "", err: `worktree merge: published merge ${mergeCommit} failed final verification; preserve the feature checkout${cleanup ? `; ${cleanup}` : ""}.\n` };
  }
  const refreshed = refreshBaseCheckouts(
    repo,
    entries,
    source.baseRef,
    source.reviewedBase,
    mergeCommit,
    incoming,
    invokingPath,
  );
  const cleanup = cleanupTemporary(repo, transaction, source.reviewedBase, source.featureTip, mergeCommit);
  if (cleanup !== null) {
    return { code: 1, out: "", err: `worktree merge: ${mergeCommit} is published, but ${cleanup}; preserve the feature checkout.\n` };
  }
  recordMerged(repo, source);
  return {
    code: 0,
    out: `✓ merged ${slug} at ${mergeCommit} into ${source.baseRef}; the feature checkout remains at ${source.path}. When ready, remove it with \`ai-eng worktree rm ${slug}\`.\n`,
    err: refreshed.length > 0 ? `${refreshed.join("\n")}\n` : "",
  };
}
