// The Snyk Code step used to pipe `printf` into `grep -q`. Under the runner's
// pipefail that races (shellcheck SC2337), and the line number moves whenever
// the workflow does. actionlint is the locator: it names the rule, and the
// step is found by the command `snyk code test`, never by a line.
// SC2337 needs actionlint on PATH and a shellcheck new enough to know the rule.
// `scripts/toolchain.sh` pins both and the check workflow installs both, so CI runs
// this; a machine missing either skips instead of passing on an empty lint.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHECK = resolve(import.meta.dir, "..", ".github", "workflows", "scheduled.yml");

type Step = { run?: string };
type Job = { steps?: Step[] };
type Workflow = { jobs?: Record<string, Job> };

/** The availability gate, found by the command it runs. */
function snykCodeScript(): string {
  const workflow = Bun.YAML.parse(readFileSync(CHECK, "utf8")) as Workflow;
  for (const job of Object.values(workflow.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      const script = step.run ?? "";
      if (script.includes("snyk code test")) return script;
    }
  }
  return "";
}

/** A one-job workflow, so actionlint can lint this script on its own. */
function workflowWith(script: string): string {
  const body = script
    .split("\n")
    .map((line) => (line.length === 0 ? "" : `          ${line}`))
    .join("\n");
  return [
    "name: snyk-code-availability",
    "on: [push]",
    "jobs:",
    "  gate:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - name: Snyk Code availability",
    "        run: |",
    body,
    "",
  ].join("\n");
}

function lint(workflow: string): { status: number | null; report: string } {
  const directory = mkdtempSync(join(tmpdir(), "snyk-code-availability-"));
  const fixture = join(directory, "snyk-code-availability.yml");
  try {
    writeFileSync(fixture, workflow);
    const run = spawnSync("actionlint", [fixture], { encoding: "utf8" });
    return { status: run.status, report: `${run.stdout ?? ""}${run.stderr ?? ""}` };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const PIPED_GREP = [
  "out=$(true)",
  "if printf '%s' \"$out\" | grep -qiE 'test limit'; then",
  "  exit 0",
  "fi",
].join("\n");

const canSeeSC2337 = lint(workflowWith(PIPED_GREP)).report.includes("SC2337");

test.skipIf(!canSeeSC2337)("actionlint is clean on the Snyk Code step, and SC2337 does not return", () => {
  const script = snykCodeScript();
  expect(script, "the step is found by `snyk code test`, not by line").toContain("snyk code test");

  const step = lint(workflowWith(script));
  expect(step.status, step.report).toBe(0);
  expect(step.report).not.toContain("SC2337");

  const workflow = spawnSync("actionlint", [CHECK], { encoding: "utf8" });
  const report = `${workflow.stdout ?? ""}${workflow.stderr ?? ""}`;
  expect(workflow.status, report).toBe(0);
  expect(report).not.toContain("SC2337");
});
