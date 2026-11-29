/**
 * A plan declares the artifacts of each phase, and ready-to-merge needs every one of them in
 * the working tree. These run through the public CLI, `ai-eng chain PreToolUse`, because that
 * is the path a real checkpoint write takes: the refusal a person reads is the guard's own.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SLUG = "plan-artifacts";
const CHECKPOINT = `.ai-engineering/workflow/checkpoints/${SLUG}.json`;

type Json = Record<string, unknown>;
interface Run {
  status: number;
  stdout: string;
  stderr: string;
}
/** One throwaway governed repository on a feature branch, with both reviewed SHAs known. */
interface Fixture {
  repo: string;
  real: string;
  base: string;
  feature: string;
}

let scratch = "";
let machineHome = "";
let emptyGitConfig = "";

function run(command: string, args: string[], cwd: string, input?: string): Run {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    input,
    env: {
      ...process.env,
      AI_ENG_HOME: machineHome,
      GIT_CONFIG_GLOBAL: emptyGitConfig,
      GIT_CONFIG_SYSTEM: emptyGitConfig,
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function git(args: string[], cwd: string): string {
  const result = run("git", args, cwd);
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function createFixture(name: string): Fixture {
  const repo = join(scratch, name);
  mkdirSync(repo);
  git(["init", "-q", "-b", "main"], repo);
  git(["config", "user.name", "Plan Artifacts Test"], repo);
  git(["config", "user.email", "plan-artifacts@example.invalid"], repo);
  git(["config", "commit.gpgsign", "false"], repo);
  writeFileSync(join(repo, "base.txt"), "base\n");
  git(["add", "base.txt"], repo);
  git(["commit", "-q", "-m", "base"], repo);
  const base = git(["rev-parse", "HEAD"], repo);
  git(["switch", "-q", "-c", `feat/${SLUG}`], repo);
  writeFileSync(join(repo, "feature.txt"), "feature\n");
  git(["add", "feature.txt"], repo);
  git(["commit", "-q", "-m", "feature"], repo);
  const feature = git(["rev-parse", "HEAD"], repo);
  mkdirSync(join(repo, ".ai-engineering", "workflow", "checkpoints"), { recursive: true });
  writeFileSync(
    join(repo, ".ai-engineering", "config.toml"),
    `[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "main"\n`,
  );
  return { repo, real: realpathSync.native(repo), base, feature };
}

const PLAN: Json = {
  phases: [
    { phase: "implementation", generates: ["src/added.ts", "src/added.test.ts"] },
    { phase: "ready-to-merge", requires: ["src/added.ts"] },
  ],
};

/** The checkpoint a session writes: one passed checkpoint, a plan, and the lifecycle asked for. */
function checkpointJson(fixture: Fixture, phase: string, appReview: string, extra: Json = { schema: 2, plan: PLAN }): Json {
  const pinned = phase !== "implementation";
  return {
    slug: SLUG,
    checkpoints: [
      {
        id: 1,
        title: "Add the adder",
        goal: "one exported add()",
        tasks: [],
        files: ["src/added.ts"],
        acceptance: [],
        verify: [],
        ui: null,
        status: "passed",
        changed_files: ["src/added.ts"],
        gates: {
          behavior: { status: "passed", attempts: 1, findings: [] },
          ui: { status: "n/a", attempts: 0, findings: [] },
          review: { status: "passed", attempts: 1, findings: [] },
        },
      },
    ],
    lifecycle: {
      phase,
      plan_approval: "approved",
      app_review: appReview,
      base_ref: pinned ? "refs/heads/main" : null,
      reviewed_base: pinned ? fixture.base : null,
      reviewed_feature: pinned ? fixture.feature : null,
    },
    ...extra,
  };
}

function text(value: Json): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The write a host sends before it replaces the checkpoint file. */
function writeCheckpoint(fixture: Fixture, contents: string): Run {
  return run(
    process.execPath,
    [join(ROOT, "src", "cli.ts"), "chain", "PreToolUse", "--surface", "claude-code"],
    fixture.repo,
    JSON.stringify({
      session_id: `plan-artifacts-${fixture.base}`,
      hook_event_name: "PreToolUse",
      cwd: fixture.real,
      tool_name: "Write",
      tool_input: { file_path: join(fixture.real, CHECKPOINT), content: contents },
    }),
  );
}

/** Put a checkpoint on disk as an earlier, already accepted write left it. */
function seed(fixture: Fixture, contents: string): void {
  writeFileSync(join(fixture.repo, CHECKPOINT), contents);
}

function writeArtifacts(fixture: Fixture, ...paths: string[]): void {
  mkdirSync(join(fixture.repo, "src"), { recursive: true });
  for (const path of paths) writeFileSync(join(fixture.repo, path), "export const added = 1;\n");
}

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "ai-eng-plan-artifacts-"));
  machineHome = join(scratch, "home");
  mkdirSync(machineHome);
  emptyGitConfig = join(scratch, "empty-gitconfig");
  writeFileSync(emptyGitConfig, "");
});

afterAll(() => {
  if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
});

describe("ready-to-merge needs every artifact the plan declares", () => {
  test("a claim with declared artifacts missing is refused, and the refusal lists them", () => {
    const fixture = createFixture("missing");
    seed(fixture, text(checkpointJson(fixture, "awaiting-app-review", "pending")));
    writeArtifacts(fixture, "src/added.ts");

    const result = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("cannot be ready-to-merge");
    expect(result.stderr).toContain("declares src/added.test.ts, which is not in the working tree");
  });

  test("with several missing, the refusal names each one", () => {
    const fixture = createFixture("all-missing");
    seed(fixture, text(checkpointJson(fixture, "awaiting-app-review", "pending")));

    const result = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("declares src/added.ts, src/added.test.ts, which are not in the working tree");
  });

  test("the same claim passes once every declared artifact is in the tree", () => {
    const fixture = createFixture("present");
    seed(fixture, text(checkpointJson(fixture, "awaiting-app-review", "pending")));
    writeArtifacts(fixture, "src/added.ts", "src/added.test.ts");

    const result = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));

    expect(result.stderr).not.toContain("plan artifacts");
    expect(result.status).toBe(0);
  });

  test("a blocked checkpoint can be written without them, and resumes only once they exist", () => {
    const fixture = createFixture("blocked");
    seed(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));

    const parked = writeCheckpoint(fixture, text(checkpointJson(fixture, "blocked", "approved")));
    expect(parked.status).toBe(0);

    seed(fixture, text(checkpointJson(fixture, "blocked", "approved")));
    const early = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));
    expect(early.status).toBe(2);
    expect(early.stderr).toContain("src/added.test.ts");

    writeArtifacts(fixture, "src/added.ts", "src/added.test.ts");
    const resumed = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved")));
    expect(resumed.status).toBe(0);
  });
});

describe("a plan cannot be left out to get around the check", () => {
  test("a new plan without schema 2 and a plan is refused", () => {
    const fixture = createFixture("new-without-plan");

    const result = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", {})));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("must declare schema 2");
  });

  test("a plan already declared cannot be removed, with its schema or without it", () => {
    const fixture = createFixture("dropped");
    seed(fixture, text(checkpointJson(fixture, "implementation", "not-started")));

    const bare = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", {})));
    const schemaOnly = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", { schema: 2 })));

    expect(bare.status).toBe(2);
    expect(bare.stderr).toContain("must declare schema 2");
    expect(schemaOnly.status).toBe(2);
    expect(schemaOnly.stderr).toContain("plan: is required when schema is 2");
  });

  test("a declaration that names an unsupported field or a path outside the repository is refused", () => {
    const fixture = createFixture("malformed");
    const measured = { phases: [{ phase: "ready-to-merge", requires: ["src/added.ts"] }], must_haves: [] };
    const escaping = { phases: [{ phase: "ready-to-merge", requires: ["../elsewhere.ts"] }] };
    const empty = { phases: [{ phase: "implementation" }] };

    const extraField = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", { schema: 2, plan: measured })));
    const outside = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", { schema: 2, plan: escaping })));
    const nothing = writeCheckpoint(fixture, text(checkpointJson(fixture, "implementation", "not-started", { schema: 2, plan: empty })));

    expect(extraField.status).toBe(2);
    expect(extraField.stderr).toContain("must_haves is not supported");
    expect(outside.status).toBe(2);
    expect(outside.stderr).toContain("must be a path inside the repository");
    expect(nothing.status).toBe(2);
    expect(nothing.stderr).toContain("at least one artifact");
  });
});

describe("a checkpoint written before plans declared artifacts finishes under the old rules", () => {
  test("it reaches ready-to-merge with no schema and no plan", () => {
    const fixture = createFixture("legacy");
    seed(fixture, text(checkpointJson(fixture, "awaiting-app-review", "pending", {})));

    const result = writeCheckpoint(fixture, text(checkpointJson(fixture, "ready-to-merge", "approved", {})));

    expect(result.stderr).not.toContain("plan artifacts");
    expect(result.status).toBe(0);
  });
});
