// Intent (one suite run per pull request): a pull request waits for types, lint, layers,
// build, one full Linux run and the secret scan; the other checks run on a schedule and
// before every release; a system run the change needed still blocks.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Step = { name?: string; run?: string };
type Job = { uses?: string; needs?: string | string[]; steps?: Step[] };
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

  test("the scheduled checks include every system", () => {
    expect(workflow("scheduled.yml").jobs["platforms"]?.uses).toBe("./.github/workflows/platforms.yml");
  });
});

describe("platforms.yml: the one required name of the system runs", () => {
  const step = workflow("platforms.yml").jobs["systems"]?.steps?.[0];

  function verdict(scope: string, results: string): number | null {
    const env = { ...process.env, SCOPE_RESULT: scope, RESULTS: results };
    return spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step?.run ?? "exit 9"], { env }).status;
  }

  test("passes when what the change needed passed, and the rest was left out", () => {
    expect(verdict("success", "success skipped skipped skipped success")).toBe(0);
  });

  test("fails when a needed system run failed or was cancelled, or the scope never answered", () => {
    expect(verdict("success", "success success failure success success")).toBe(1);
    expect(verdict("success", "success cancelled skipped skipped success")).toBe(1);
    expect(verdict("failure", "failure skipped skipped skipped skipped")).toBe(1);
  });
});
