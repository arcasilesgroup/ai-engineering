// Intent (one suite run per pull request): a pull request waits for types, lint, layers,
// build, one full Linux run and the secret scan; the other checks run on a schedule and
// before every release; a system run the change needed still blocks.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Step = { name?: string; run?: string };
type Job = { uses?: string; needs?: string | string[]; steps?: Step[]; secrets?: unknown };
type Workflow = { on: string | string[] | Record<string, unknown>; jobs: Record<string, Job> };

const FOLDER = join(import.meta.dir, "..", ".github", "workflows");

function workflow(file: string): Workflow {
  return Bun.YAML.parse(readFileSync(join(FOLDER, file), "utf8")) as Workflow;
}

function triggersOf({ on }: Workflow): string[] {
  if (typeof on === "string") return [on];
  return Array.isArray(on) ? on : Object.keys(on);
}

function commandsOf(job: Job | undefined): string[] {
  return (job?.steps ?? []).flatMap((step) => (step.run ?? "").split("\n").map((line) => line.trim()));
}

function needsOf(jobs: Record<string, Job>, name: string): string[] {
  const needs = [jobs[name]?.needs ?? []].flat();
  return [...needs, ...needs.flatMap((need) => needsOf(jobs, need))];
}

describe("what a pull request waits for", () => {
  test("only check.yml and platforms.yml start on a pull request", () => {
    const onPullRequest = readdirSync(FOLDER).filter((file) => triggersOf(workflow(file)).includes("pull_request"));
    expect(onPullRequest.sort()).toEqual(["check.yml", "platforms.yml"]);
  });

  test("check.yml is types, lint, layers, build, one run of the suite and the secret scan", () => {
    const { jobs } = workflow("check.yml");
    expect(Object.keys(jobs)).toEqual(["check", "security"]);
    const commands = commandsOf(jobs["check"]);
    for (const command of ["bun run typecheck", "bun run lint", "bun run arch", "bun run build"]) {
      expect(commands).toContain(command);
    }
    expect(commands.filter((line) => /\bbun\b.* test\b/.test(line))).toEqual(["bun test --parallel=1"]);
    expect(commandsOf(jobs["security"]).some((line) => line.startsWith("gitleaks detect"))).toBe(true);
  });
});

describe("what a release waits for", () => {
  test("nothing is published before the scheduled checks and the mutation campaign", () => {
    const { jobs } = workflow("release.yml");
    expect(jobs["scheduled"]?.uses).toBe("./.github/workflows/scheduled.yml");
    expect(jobs["mutation"]?.uses).toBe("./.github/workflows/mutation.yml");
    expect(needsOf(jobs, "publish")).toEqual(expect.arrayContaining(["scheduled", "mutation"]));
  });

  // Intent (nightly run): a release hands the scheduled checks the secrets they read and no other.
  test("the scheduled checks are handed only the secrets they read", () => {
    const text = readFileSync(join(FOLDER, "scheduled.yml"), "utf8");
    const read = [...new Set([...text.matchAll(/\$\{\{ secrets\.(\w+) \}\}/g)].map((match) => match[1]!))].sort();
    const declared = (workflow("scheduled.yml").on as { workflow_call: { secrets: Record<string, unknown> } }).workflow_call.secrets;
    expect(Object.keys(declared).sort()).toEqual(read);
    expect(workflow("release.yml").jobs["scheduled"]?.secrets).toEqual(Object.fromEntries(read.map((name) => [name, `\${{ secrets.${name} }}`])));
  });

  test("the scheduled checks include every system", () => {
    expect(workflow("scheduled.yml").jobs["platforms"]?.uses).toBe("./.github/workflows/platforms.yml");
  });
});

describe("platforms.yml: the one required name of the system runs", () => {
  const step = workflow("platforms.yml").jobs["systems"]?.steps?.[0];

  // `gh` is replaced by a shell function, so the step's own filter reads the job list given here.
  function verdict(scope: string, results: string, gh = "return 1"): { status: number | null; summary: string } {
    const folder = mkdtempSync(join(tmpdir(), "systems-"));
    const summaryFile = join(folder, "summary.md");
    writeFileSync(summaryFile, "");
    const env = { ...process.env, SCOPE_RESULT: scope, RESULTS: results, GITHUB_STEP_SUMMARY: summaryFile };
    const script = `gh() { ${gh}; }\n${step?.run ?? "exit 9"}`;
    const { status } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
      env: { ...env, GITHUB_REPOSITORY: "owner/repo", GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1" },
    });
    const summary = readFileSync(summaryFile, "utf8");
    rmSync(folder, { recursive: true, force: true });
    return { status, summary };
  }

  function listing(...jobs: { name: string; conclusion: string; runner_id: number; status?: string }[]): string {
    const json = JSON.stringify({ jobs: jobs.map((job) => ({ status: "completed", ...job })) });
    return `printf '%s' '${json}'`;
  }

  test("passes when what the change needed passed, and the rest was left out", () => {
    expect(verdict("success", "success skipped skipped skipped success").status).toBe(0);
  });

  test("fails when a needed system run failed or was cancelled, or the scope never answered", () => {
    expect(verdict("success", "success success failure success success").status).toBe(1);
    expect(verdict("success", "success cancelled skipped skipped success").status).toBe(1);
    expect(verdict("failure", "failure skipped skipped skipped skipped").status).toBe(1);
  });

  test("fails on any other answer, such as the one for a job that got no runner", () => {
    expect(verdict("success", "success abandoned success success success").status).toBe(1);
    expect(verdict("success", "success neutral skipped skipped success").status).toBe(1);
    expect(verdict("success", "").status).toBe(1);
  });

  test("names in the summary only the jobs that never got a runner", () => {
    const jobs = listing(
      { name: "init-doctor-uninstall (macos-latest)", conclusion: "cancelled", runner_id: 0 },
      { name: "agy-hook-windows", conclusion: "failure", runner_id: 7 },
      { name: "left-out", conclusion: "skipped", runner_id: 0 },
      { name: "systems", conclusion: "", runner_id: 0, status: "in_progress" },
    );
    const { status, summary } = verdict("success", "success abandoned success failure success", jobs);
    expect(status).toBe(1);
    expect(summary.match(/^- .*$/gm)).toEqual(["- init-doctor-uninstall (macos-latest)"]);
  });

  test("says so when the job list cannot be read, and still fails", () => {
    const { status, summary } = verdict("success", "success abandoned skipped skipped success");
    expect(status).toBe(1);
    expect(summary).toContain("could not be read");
  });
});
