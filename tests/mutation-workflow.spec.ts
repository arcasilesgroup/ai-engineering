// mutation.yml is the mutation tier's whole contract: what it mutates on a
// branch, what it mutates nightly, and the ceiling each campaign runs under. The
// failure this file exists to prevent is quiet: a ceiling below the work cancels the
// job, and a cancelled check reads like coverage.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Step = { name?: string; id?: string; uses?: string; run?: string; if?: string; env?: Record<string, unknown>; with?: Record<string, unknown> };
type Job = { if?: string; "timeout-minutes"?: number; strategy?: { matrix?: { shard?: number[] } }; steps?: Step[] };
type Workflow = { jobs?: Record<string, Job> };

const REPO = join(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO, ".github", "workflows", "mutation.yml");
const WORKFLOW = readFileSync(WORKFLOW_PATH, "utf8");
const workflow = Bun.YAML.parse(WORKFLOW) as Workflow;
const jobs: Record<string, Job> = workflow.jobs ?? {};

const PR_JOB = "changed-files";
const FULL_JOB = "full";
const SCORE_JOB = "score";

function stepsOf(jobName: string): Step[] {
  const job = jobs[jobName];
  if (!job) throw new Error(`mutation.yml has no \`${jobName}\` job`);
  return job.steps ?? [];
}

function findStep(jobName: string, matches: (step: Step) => boolean, label: string): Step {
  const step = stepsOf(jobName).find(matches);
  if (!step) throw new Error(`the \`${jobName}\` job has no step that ${label}`);
  return step;
}

function preflightStep(jobName: string): Step {
  return findStep(jobName, (step) => (step.run ?? "").includes("scripts/mutation-plan.ts"), "runs the mutation plan");
}

function campaignStep(jobName: string): Step {
  return findStep(jobName, (step) => /\bbunx stryker run\b/.test(step.run ?? ""), "runs the campaign");
}

function indexOfStep(jobName: string, step: Step): number {
  return stepsOf(jobName).indexOf(step);
}

const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), "mutation-workflow-"));
  scratchRoots.push(root);
  return root;
}

function isolatedGitEnv(root: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[name];
  const globalConfig = join(root, "gitconfig");
  writeFileSync(globalConfig, "");
  return {
    ...env,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "mutation-test",
    GIT_AUTHOR_EMAIL: "mutation-test@example.invalid",
    GIT_COMMITTER_NAME: "mutation-test",
    GIT_COMMITTER_EMAIL: "mutation-test@example.invalid",
  };
}

function git(cwd: string, env: NodeJS.ProcessEnv, args: string[]): string {
  const result = spawnSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd, env, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

/** A repository whose `origin/main` is the base commit and whose branch is the pull request. */
function pullRequestRepo(root: string, env: NodeJS.ProcessEnv): string {
  const repo = join(root, "repo");
  mkdirSync(join(repo, "src", "guards"), { recursive: true });
  mkdirSync(join(repo, "src", "chain"), { recursive: true });
  git(repo, env, ["init", "-q", "-b", "main"]);
  writeFileSync(join(repo, "src/guards/kept.ts"), "export const kept = 1;\n");
  writeFileSync(join(repo, "src/guards/gone.ts"), "export const gone = 1;\n");
  writeFileSync(join(repo, "README.md"), "base\n");
  git(repo, env, ["add", "-A"]);
  git(repo, env, ["commit", "-q", "-m", "base"]);
  git(repo, env, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(repo, env, ["checkout", "-q", "-b", "feature"]);
  writeFileSync(join(repo, "src/guards/kept.ts"), "export const kept = 2;\n");
  writeFileSync(join(repo, "src/chain/fresh.ts"), "export const fresh = 1;\n");
  rmSync(join(repo, "src/guards/gone.ts"));
  writeFileSync(join(repo, "README.md"), "changed\n");
  git(repo, env, ["add", "-A"]);
  git(repo, env, ["commit", "-q", "-m", "change"]);
  return repo;
}

function runStepScript(step: Step, cwd: string, env: NodeJS.ProcessEnv, scratchRoot: string) {
  const script = join(scratchRoot, "step.sh");
  writeFileSync(script, step.run ?? "");
  const output = join(scratchRoot, "github-output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", script], {
    cwd,
    env: { ...env, GITHUB_OUTPUT: output },
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, output: readFileSync(output, "utf8") };
}

function surfaceOf(output: string): string[] {
  const value = output.split("\n").find((line) => line.startsWith("surface="))?.slice("surface=".length) ?? "";
  return value === "" ? [] : value.split(",");
}

describe("mutation.yml — each job runs under the ceiling its preflight was told", () => {
  test("the preflight's ceiling is the job's own timeout, in both jobs", () => {
    for (const jobName of [PR_JOB, FULL_JOB]) {
      const job = jobs[jobName];
      if (!job) throw new Error(`mutation.yml has no \`${jobName}\` job`);
      const timeout = job["timeout-minutes"];
      expect({ jobName, hasTimeout: typeof timeout }).toEqual({ jobName, hasTimeout: "number" });
      expect({ jobName, ceiling: preflightStep(jobName).env?.["MUTATION_CEILING"] }).toEqual({
        jobName,
        ceiling: String(timeout),
      });
    }
  });

  test("the ceilings sit above the campaign each was measured against", () => {
    // Run 46158284106 (2026-11-28, schedule, green): 12,033 mutants instrumented, 10,655
    // scored, the whole set through in 153m40s — 154 rounded up. The preflight planned 183
    // minutes for that same campaign, so the nightly ceiling has to clear both numbers.
    const measuredFullMinutes = 154;
    const plannedFullMinutes = 183;
    const fullTimeout = jobs[FULL_JOB]?.["timeout-minutes"] ?? 0;
    expect(fullTimeout).toBe(240);
    expect(fullTimeout).toBeGreaterThan(measuredFullMinutes);
    expect(fullTimeout).toBeGreaterThan(plannedFullMinutes);
    // The largest governance file in that run's report, self-protect.ts at 2,569 mutants,
    // estimates 47 minutes at the conservative rate. The measured pull-request surfaces:
    // run 46222922688 rewrote policy, no-verify, floor and self-protect together — 5,161
    // mutants over four files, 91 planned minutes against the restored report and 5,544
    // mutants / 97 minutes without one. Run 46232586772 (2026-11-29) then consolidated the
    // guard verdict union across ten governance files — 7,019 mutants, 121 planned minutes —
    // which is the widest surface a pull request can carry here, and the ceiling holds it.
    const plannedPrMinutes = 121;
    // Run 50649718819 (2026-12-20, green) ran 2,511 fresh mutants in 123 minutes, 21 a minute,
    // and two later runs of 2,888 fresh mutants reached the old 150-minute wall and were cancelled.
    const measuredPrMinutes = 123;
    const cancelledAtOldWallMinutes = 150;
    const prTimeout = jobs[PR_JOB]?.["timeout-minutes"] ?? 0;
    expect(prTimeout).toBe(240);
    expect(prTimeout).toBeGreaterThan(plannedPrMinutes);
    expect(prTimeout).toBeGreaterThan(measuredPrMinutes);
    expect(prTimeout).toBeGreaterThan(cancelledAtOldWallMinutes);
  });

  test("the preflight runs after the results are restored and before the campaign, in both jobs", () => {
    for (const jobName of [PR_JOB, FULL_JOB]) {
      const restore = indexOfStep(jobName, findStep(jobName, (step) => step.uses?.startsWith("actions/cache") ?? false, "restores the cache"));
      const preflight = indexOfStep(jobName, preflightStep(jobName));
      const campaign = indexOfStep(jobName, campaignStep(jobName));
      expect({ jobName, ordered: restore < preflight && preflight < campaign }).toEqual({ jobName, ordered: true });
    }
  });
});

describe("mutation.yml — a branch mutates its own surface, the nightly mutates the core", () => {
  test("each job passes its own surface to Stryker", () => {
    for (const jobName of [PR_JOB, FULL_JOB]) {
      expect(campaignStep(jobName).run).toContain("--mutate");
      expect(campaignStep(jobName).env?.["MUTATION_SURFACE"]).toBe("${{ steps.surface.outputs.surface }}");
    }
  });

  test("the nightly's shards are exactly the ones the score waits for", () => {
    const shards = jobs[FULL_JOB]?.strategy?.matrix?.shard ?? [];
    const scoreStep = findStep(SCORE_JOB, (step) => (step.run ?? "").includes("mutation-shards.ts score"), "scores the shards");
    expect(shards).toEqual(shards.map((_, index) => index + 1));
    expect(scoreStep.env?.["MUTATION_SHARDS"]).toBe(String(shards.length));
  });

  test("no run step pastes a step output into shell source", () => {
    // A filename is written by whoever opened the pull request, and `${{ … }}` inside a
    // `run:` block is shell source: `src/guards/$(…).ts` would execute on the runner before
    // any campaign started. Outputs reach a script through `env:`, which is a value.
    for (const jobName of [PR_JOB, FULL_JOB, SCORE_JOB]) {
      for (const step of stepsOf(jobName)) {
        const label = `${jobName}/${step.name ?? "?"}`;
        expect({ label, interpolates: (step.run ?? "").includes("${{") }).toEqual({ label, interpolates: false });
      }
    }
  });

  test("both campaigns are skipped when there is no surface to mutate", () => {
    expect(campaignStep(PR_JOB).if).toContain("steps.surface.outputs.surface != ''");
    expect(preflightStep(PR_JOB).if).toContain("steps.surface.outputs.surface != ''");
  });

  const cacheStep = (jobName: string) => findStep(jobName, (step) => step.uses?.startsWith("actions/cache") ?? false, "uses the cache");

  test("the campaigns only restore the baseline, the score job alone writes it", () => {
    for (const jobName of [PR_JOB, FULL_JOB]) {
      expect((cacheStep(jobName).uses ?? "").startsWith("actions/cache/restore@")).toBe(true);
    }
    expect((cacheStep(SCORE_JOB).uses ?? "").startsWith("actions/cache/save@")).toBe(true);
  });

  test("the nightly writes a fresh baseline each run, so the report it restores can advance", () => {
    // A key without the run id is an exact hit on the previous entry, and `actions/cache`
    // does not save over the key it just restored: the report would sit at its first write.
    expect(String(cacheStep(SCORE_JOB).with?.["key"])).toContain("github.run_id");
    expect(String(cacheStep(FULL_JOB).with?.["restore-keys"])).toContain("stryker-incremental-");
  });

  // Intent (one suite run per pull request): mutation runs on a schedule and before every
  // release, and no pull request waits for it.
  test("it runs nightly, on demand and when called, never on a pull request", () => {
    expect(WORKFLOW).toContain('cron: "17 3 * * *"');
    const { on } = Bun.YAML.parse(WORKFLOW) as { on: Record<string, unknown> };
    expect(Object.keys(on).sort()).toEqual(["schedule", "workflow_call", "workflow_dispatch"]);
  });
});

describe("mutation.yml — the comments carry measurements, not a calibration", () => {
  test("the measured runs are named and the laptop calibration is gone", () => {
    // The three green nightlies the rate was measured from, the run that proved the
    // 90-minute ceiling too low, the run that completed the campaign in 153m40s, and the pull
    // request whose four-file surface the pull-request ceiling has to hold.
    for (const run of ["44730630181", "44898202664", "45018016173", "46146987123", "46158284106", "46222922688"]) expect(WORKFLOW).toContain(run);
    expect(WORKFLOW).not.toContain("laptop");
    expect(WORKFLOW).not.toContain("4m29s");
    expect(WORKFLOW).not.toContain("11m21s");
  });
});

describe("mutation.yml — the surface step lists what the branch changed", () => {
  test("governance files that still exist are listed, a deletion never is, and other paths never are", () => {
    const root = scratch();
    const env = isolatedGitEnv(root);
    const repo = pullRequestRepo(root, env);

    const result = runStepScript(findStep(PR_JOB, (step) => step.id === "surface", "computes the surface"), repo, { ...env, BASE_REF: "main" }, root);

    expect(result.status).toBe(0);
    expect(surfaceOf(result.output).sort()).toEqual(["src/chain/fresh.ts", "src/guards/kept.ts"].sort());
  });

  test("a pull request that only deletes governance files has no surface, and that is not an error", () => {
    const root = scratch();
    const env = isolatedGitEnv(root);
    const repo = pullRequestRepo(root, env);
    git(repo, env, ["checkout", "-q", "main"]);
    git(repo, env, ["checkout", "-q", "-b", "deletions-only"]);
    rmSync(join(repo, "src/guards/gone.ts"));
    git(repo, env, ["add", "-A"]);
    git(repo, env, ["commit", "-q", "-m", "delete"]);

    const result = runStepScript(findStep(PR_JOB, (step) => step.id === "surface", "computes the surface"), repo, { ...env, BASE_REF: "main" }, root);

    expect({ status: result.status, surface: surfaceOf(result.output) }).toEqual({ status: 0, surface: [] });
    // A governance deletion is not a campaign, but it must not disappear without a word.
    expect(result.stdout).toContain("::warning::");
    expect(result.stdout).toContain("src/guards/gone.ts");
  });

  test("a diff that cannot be computed fails the step instead of reporting an empty surface", () => {
    const root = scratch();
    const env = isolatedGitEnv(root);
    const repo = pullRequestRepo(root, env);

    const result = runStepScript(
      findStep(PR_JOB, (step) => step.id === "surface", "computes the surface"),
      repo,
      { ...env, BASE_REF: "no-such-base" },
      root,
    );

    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("::error::");
  });
});
