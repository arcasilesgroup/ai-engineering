/**
 * A plan declares the artifacts of each phase, and ready-to-merge needs every one of them in
 * the working tree. Its tasks may also carry `[P]` and `[depends-on: …]` tags, which the plan
 * itself has to hold up: a shared file or a dependency that cannot be satisfied is refused.
 * These run through the public CLI, `ai-eng chain PreToolUse`, because that is the path a real
 * checkpoint write takes: the refusal a person reads is the guard's own. The closing block
 * reads the same verdict in process, where one table can cover every shape a tag takes.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCheckpoint, taskMarkerProblems } from "../src/workflow/checkpoint.ts";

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

type PlanTask = { tasks: string[]; files: string[] };

/** One pending checkpoint carrying the tasks and files a case gives it. */
function markedItem(id: number, item: PlanTask): Json {
  return {
    id,
    title: `Checkpoint ${id}`,
    goal: `Checkpoint ${id}`,
    tasks: item.tasks,
    files: item.files,
    acceptance: [],
    verify: [],
    ui: null,
    status: "pending",
    changed_files: [],
    gates: {
      behavior: { status: "pending", attempts: 0, findings: [] },
      ui: { status: "n/a", attempts: 0, findings: [] },
      review: { status: "pending", attempts: 0, findings: [] },
    },
  };
}

/** A plan of two or three pending checkpoints, each with its own tasks and files. */
function marked(fixture: Fixture, ...items: PlanTask[]): Json {
  const checkpoints = items.map((item, index) => markedItem(index + 1, item));
  return checkpointJson(fixture, "implementation", "not-started", { schema: 2, plan: PLAN, checkpoints });
}

describe("task markers are checked against the plan, not believed", () => {
  test("two [P] checkpoints that name the same file are refused", () => {
    const fixture = createFixture("parallel-shared-file");
    const plan = marked(
      fixture,
      { tasks: ["[P] add the lexer"], files: ["src/lexer.ts"] },
      { tasks: ["[P] add the parser"], files: ["src/lexer.ts", "src/parser.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP1 and CP2 both declare a [P] task and share src/lexer.ts");
    expect(result.stderr).toContain("cannot run in parallel");
  });

  test("the same tags pass once the parallel tasks touch different files", () => {
    const fixture = createFixture("parallel-apart");
    const plan = marked(
      fixture,
      { tasks: ["[P] add the lexer"], files: ["src/lexer.ts"] },
      { tasks: ["[P] add the parser"], files: ["src/parser.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.stderr).not.toContain("plan task markers");
    expect(result.status).toBe(0);
  });

  test("the same file written two ways is still one file", () => {
    const fixture = createFixture("parallel-same-file-two-ways");
    const plan = marked(
      fixture,
      { tasks: ["[p] add the lexer"], files: ["./src/lexer.ts"] },
      { tasks: ["[P] add the parser"], files: ["src/parser.ts", "src/lexer/../lexer.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP1 and CP2 both declare a [P] task and share src/lexer.ts");
  });

  test("the same file written with a backslash, padding, a directory or the root is one file", () => {
    const fixture = createFixture("parallel-slash-and-directory");
    const slashed = marked(
      fixture,
      { tasks: ["[P] add the discount"], files: ["src\\pricing.ts"] },
      { tasks: ["[P] add the display"], files: ["src/pricing.ts"] },
    );
    seed(fixture, text(slashed));

    const backslash = writeCheckpoint(fixture, text(slashed));

    expect(backslash.status).toBe(2);
    expect(backslash.stderr).toContain("CP1 and CP2 both declare a [P] task and share src/pricing.ts");

    const directory = marked(
      fixture,
      { tasks: ["[P] add the discount"], files: ["src/pricing"] },
      { tasks: ["[P] add the display"], files: ["src/pricing/display.ts"] },
    );

    const nested = writeCheckpoint(fixture, text(directory));

    expect(nested.status).toBe(2);
    expect(nested.stderr).toContain("share src/pricing and src/pricing/display.ts");

    const padded = marked(
      fixture,
      { tasks: ["[P] add the discount"], files: ["src/pricing.ts "] },
      { tasks: ["[P] add the display"], files: ["src/pricing.ts"] },
    );

    const spaces = writeCheckpoint(fixture, text(padded));

    expect(spaces.status).toBe(2);
    expect(spaces.stderr).toContain("CP1 and CP2 both declare a [P] task and share src/pricing.ts");

    const root = marked(
      fixture,
      { tasks: ["[P] add the discount"], files: ["./"] },
      { tasks: ["[P] add the display"], files: ["src/pricing.ts"] },
    );

    const whole = writeCheckpoint(fixture, text(root));

    expect(whole.status).toBe(2);
    expect(whole.stderr).toContain("CP1 declares a [P] task and a files entry that names no file inside the repository: ./");
  });

  test("a file differs by case only where the filesystem folds it", () => {
    const fixture = createFixture("parallel-case-fold");
    writeArtifacts(fixture, "src/pricing.ts");
    const folds = existsSync(join(fixture.repo, "src", "PRICING.TS"));
    const plan = marked(
      fixture,
      { tasks: ["[P] add the discount"], files: ["src/pricing.ts"] },
      { tasks: ["[P] add the display"], files: ["src/PRICING.TS"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    if (!folds) {
      expect(result.status).toBe(0);
      return;
    }
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("share src/pricing.ts");
  });

  test("a files entry outside the repository is accepted until a [P] task rests on it", () => {
    const fixture = createFixture("parallel-file-outside");
    const untagged = marked(fixture, { tasks: ["add the lexer"], files: ["/Users/someone/src/lexer.ts", "./src/lexer.ts"] });
    seed(fixture, text(untagged));

    const accepted = writeCheckpoint(fixture, text(untagged));

    expect(accepted.stderr).not.toContain("plan task markers");
    expect(accepted.status).toBe(0);

    const tagged = marked(fixture, { tasks: ["[P] add the lexer"], files: ["/Users/someone/src/lexer.ts"] });
    const refused = writeCheckpoint(fixture, text(tagged));

    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain("CP1 declares a [P] task and a files entry that names no file inside the repository: /Users/someone/src/lexer.ts");
    expect(refused.stderr).not.toContain("checkpoint schema");
  });

  test("a marker denial names the way out once app review has frozen the tasks", () => {
    const fixture = createFixture("frozen-marker");
    const frozen = checkpointJson(fixture, "awaiting-app-review", "pending", {
      schema: 2,
      plan: PLAN,
      checkpoints: (marked(fixture, { tasks: ["- [P] add the lexer"], files: ["src/lexer.ts"] }).checkpoints as Json[]),
    });
    seed(fixture, text(frozen));

    const result = writeCheckpoint(fixture, text(frozen));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("is not a tag the plan reads");
    expect(result.stderr).toContain("ai-eng worktree request-changes");
  });

  test("two [P] checkpoints that name no file are refused for lack of evidence", () => {
    const fixture = createFixture("parallel-no-files");
    const plan = marked(
      fixture,
      { tasks: ["[P] add the lexer"], files: [] },
      { tasks: ["[P] add the parser"], files: [] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP1 declares a [P] task and no files, so the plan cannot show what it runs beside");
    expect(result.stderr).toContain("CP2 declares a [P] task and no files");
  });

  test("both tags are read in any case", () => {
    const fixture = createFixture("marker-case");
    const plan = marked(
      fixture,
      { tasks: ["[p] add the lexer"], files: ["src/lexer.ts"] },
      { tasks: ["[Depends-On: 1] wire the lexer"], files: ["src/app.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.stderr).not.toContain("plan task markers");
    expect(result.status).toBe(0);
  });

  test("a tag the plan does not read is refused instead of treated as text", () => {
    const fixture = createFixture("unread-tag");
    const unread = [
      "- [P] add the lexer",
      "add the lexer [P]",
      "[P ] add the lexer",
      "[depends on: 1] add the lexer",
      "[depends_on: 1] add the lexer",
      "[depends.on: 1] add the lexer",
    ];

    for (const task of unread) {
      const result = writeCheckpoint(fixture, text(marked(fixture, { tasks: [task], files: ["src/lexer.ts"] })));
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("which is not a tag the plan reads: open the task with [P] or [depends-on: 2]");
    }

    const empty = writeCheckpoint(fixture, text(marked(fixture, { tasks: ["[depends-on:] add the lexer"], files: ["src/lexer.ts"] })));
    expect(empty.status).toBe(2);
    expect(empty.stderr).toContain("CP1 task 1 carries [depends-on:], which names no checkpoint");
  });

  test("a task marked [P] that also waits on a checkpoint is refused", () => {
    const fixture = createFixture("parallel-with-dependency");
    const plan = marked(
      fixture,
      { tasks: ["add the lexer"], files: ["src/lexer.ts"] },
      { tasks: ["[P] add the parser", "[depends-on: 1] wire the parser"], files: ["src/parser.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP2 declares a [P] task and task 2 depends-on 1, but a checkpoint that runs in parallel waits on nothing");
  });

  test("a dependency on a checkpoint the plan does not have is refused, and a real one is accepted", () => {
    const fixture = createFixture("unknown-dependency");
    const written = { tasks: ["add the lexer"], files: ["src/lexer.ts"] };
    const wired = { tasks: ["[depends-on: 1] wire the lexer"], files: ["src/app.ts"] };

    const unknown = marked(fixture, written, { ...wired, tasks: ["[depends-on: 7] wire the lexer"] });
    seed(fixture, text(marked(fixture, written, wired)));
    const refusedWrite = writeCheckpoint(fixture, text(unknown));
    expect(refusedWrite.status).toBe(2);
    expect(refusedWrite.stderr).toContain("CP2 task 1 depends-on 7, which is not a checkpoint in this plan");

    const accepted = writeCheckpoint(fixture, text(marked(fixture, written, wired)));
    expect(accepted.status).toBe(0);
  });

  test("a dependency on a later checkpoint is refused without any cycle", () => {
    const fixture = createFixture("forward-dependency");
    const plan = marked(
      fixture,
      { tasks: ["add the lexer"], files: ["src/lexer.ts"] },
      { tasks: ["[depends-on: 3] add the parser"], files: ["src/parser.ts"] },
      { tasks: ["add the app"], files: ["src/app.ts"] },
    );
    seed(fixture, text(plan));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP2 task 1 depends-on 3, but checkpoints run in order, so CP2 cannot wait for a later one");
    expect(result.stderr).not.toContain("dependency cycle");
  });

  test("a task that waits on its own checkpoint is refused", () => {
    const fixture = createFixture("dependency-self");
    seed(fixture, text(marked(fixture, { tasks: ["add the lexer"], files: ["src/lexer.ts"] })));
    const own = marked(
      fixture,
      { tasks: ["[depends-on: 1] add the lexer"], files: ["src/lexer.ts"] },
    );
    const self = writeCheckpoint(fixture, text(own));
    expect(self.status).toBe(2);
    expect(self.stderr).toContain("CP1 task 1 depends-on 1, its own checkpoint");
  });

  test("an id that is not a number is refused instead of read as text", () => {
    const fixture = createFixture("malformed-dependency");
    const plan = marked(
      fixture,
      { tasks: ["[depends-on: first] add the lexer"], files: ["src/lexer.ts"] },
    );
    seed(fixture, text(marked(fixture, { tasks: ["add the lexer"], files: ["src/lexer.ts"] })));

    const result = writeCheckpoint(fixture, text(plan));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("CP1 task 1 depends-on first, which is not a checkpoint id");
  });
});

/** The marker verdict for a plan, read the way a write reads one: parsed against the plan's
 *  context, then judged. No host sits in between, so the whole shape table runs in one place. */
function markerVerdict(items: PlanTask[], repoPath = ROOT): string[] {
  const plan: Json = {
    slug: SLUG,
    lifecycle: { phase: "implementation", plan_approval: "approved", app_review: "not-started", base_ref: null },
    schema: 2,
    plan: PLAN,
    checkpoints: items.map((item, index) => markedItem(index + 1, item)),
  };
  const checkpoint = parseCheckpoint(text(plan), { repoPath, slug: SLUG, baseRef: "refs/heads/main" });
  return taskMarkerProblems(checkpoint, repoPath);
}

describe("the marker verdict, read in process", () => {
  const cases: Array<{ what: string; items: PlanTask[]; problems: string[] }> = [
    {
      what: "every tag the plan can honour passes: apart files, earlier ids, a list, any case",
      items: [
        { tasks: ["[P] add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["[p] add the parser"], files: ["src/parser.ts"] },
        { tasks: ["[Depends-On: 1, 2] show both"], files: ["src/app.ts"] },
      ],
      problems: [],
    },
    {
      what: "two [P] checkpoints that name the same file",
      items: [
        { tasks: ["[P] add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["[P] add the parser"], files: ["src/lexer.ts"] },
      ],
      problems: ["CP1 and CP2 both declare a [P] task and share src/lexer.ts, so they cannot run in parallel"],
    },
    {
      what: "the same file spelled with padding, a backslash, a detour or a trailing slash",
      items: [
        { tasks: ["[P] add the discount"], files: ["src/pricing.ts"] },
        { tasks: ["[P] add the display"], files: [" src/pricing.ts ", "src\\pricing.ts", "src/pricing/../pricing.ts", "src/pricing.ts/"] },
      ],
      problems: ["CP1 and CP2 both declare a [P] task and share src/pricing.ts, so they cannot run in parallel"],
    },
    {
      what: "a declared directory and a file inside it, named from either side",
      items: [
        { tasks: ["[P] add the discount"], files: ["src/pricing"] },
        { tasks: ["[P] add the display"], files: ["src/pricing/display.ts"] },
        { tasks: ["[P] add the label"], files: ["src/pricing"] },
      ],
      problems: [
        "CP1 and CP2 both declare a [P] task and share src/pricing and src/pricing/display.ts, so they cannot run in parallel",
        "CP1 and CP3 both declare a [P] task and share src/pricing, so they cannot run in parallel",
        "CP2 and CP3 both declare a [P] task and share src/pricing and src/pricing/display.ts, so they cannot run in parallel",
      ],
    },
    {
      what: "a tag that waits inside the parallel task itself",
      items: [
        { tasks: ["add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["[P] [depends-on: 1] add the parser"], files: ["src/parser.ts"] },
      ],
      problems: ["CP2 task 1 carries [P] and depends-on 1, but a task that runs in parallel waits on nothing"],
    },
    {
      what: "a [P] task beside one that waits: the checkpoint cannot both run in parallel and wait",
      items: [
        { tasks: ["add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["[P] add the parser", "[depends-on: 1] wire it in"], files: ["src/parser.ts"] },
      ],
      problems: ["CP2 declares a [P] task and task 2 depends-on 1, but a checkpoint that runs in parallel waits on nothing"],
    },
    {
      what: "a tag written where the plan does not read one",
      items: [{ tasks: ["- [P] add the lexer", "add the parser [P]", "[P ] add the app", "[depends on: 1] wire it in"], files: ["src/lexer.ts"] }],
      problems: [
        "CP1 task 1 carries [P], which is not a tag the plan reads: open the task with [P] or [depends-on: 2]",
        "CP1 task 2 carries [P], which is not a tag the plan reads: open the task with [P] or [depends-on: 2]",
        "CP1 task 3 carries [P ], which is not a tag the plan reads: open the task with [P] or [depends-on: 2]",
        "CP1 task 4 carries [depends on: 1], which is not a tag the plan reads: open the task with [P] or [depends-on: 2]",
      ],
    },
    {
      what: "a depends-on that names nothing",
      items: [{ tasks: ["[depends-on:] add the lexer"], files: ["src/lexer.ts"] }],
      problems: ["CP1 task 1 carries [depends-on:], which names no checkpoint"],
    },
    {
      what: "ids the plan cannot honour: its own, not a number, not in the plan, or later",
      items: [
        { tasks: ["[depends-on: 1] add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["[depends-on: one] add the parser", "[depends-on: 9] add the app", "[depends-on: 3] add the label"], files: ["src/parser.ts"] },
        { tasks: ["add the viewer"], files: ["src/viewer.ts"] },
      ],
      problems: [
        "CP1 task 1 depends-on 1, its own checkpoint",
        "CP2 task 1 depends-on one, which is not a checkpoint id",
        "CP2 task 2 depends-on 9, which is not a checkpoint in this plan",
        "CP2 task 3 depends-on 3, but checkpoints run in order, so CP2 cannot wait for a later one",
      ],
    },
    {
      what: "[P] checkpoints with no file the plan can hold them to",
      items: [
        { tasks: ["[P] add the lexer"], files: [] },
        { tasks: ["[P] add the parser"], files: ["/Users/someone/src/lexer.ts", "./", "../elsewhere.ts"] },
      ],
      problems: [
        "CP1 declares a [P] task and no files, so the plan cannot show what it runs beside",
        "CP2 declares a [P] task and a files entry that names no file inside the repository: /Users/someone/src/lexer.ts, ./, ../elsewhere.ts",
      ],
    },
    {
      what: "an untagged checkpoint is held to nothing: its files may be odd or shared",
      items: [
        { tasks: ["[P] add the lexer"], files: ["src/lexer.ts"] },
        { tasks: ["add the parser"], files: ["src/lexer.ts", "/Users/someone/src/parser.ts"] },
      ],
      problems: [],
    },
  ];

  test.each(cases)("$what", ({ items, problems }) => {
    expect(markerVerdict(items)).toEqual(problems);
  });
});
