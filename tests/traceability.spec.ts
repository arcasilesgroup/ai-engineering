// conformance.traceability names each blocking requirement no test title cites.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");

type Report = {
  check: string;
  requirement_count: number;
  blocking_count: number;
  tested_count: number;
  untested: string[];
  outcome: string;
};

function eng(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const home = mkdtempSync(join(tmpdir(), "ai-eng-check-home-"));
  const run = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
    timeout: 20_000,
  });
  rmSync(home, { recursive: true, force: true });
  return {
    status: run.status,
    stdout: stripVTControlCharacters(run.stdout ?? ""),
    stderr: stripVTControlCharacters(run.stderr ?? ""),
  };
}

function writeFixture(requirements: unknown, spec: string): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-trace-"));
  writeFileSync(join(root, ".git"), "");
  mkdirSync(join(root, "spec"));
  mkdirSync(join(root, "tests"));
  writeFileSync(join(root, "spec", "requirements.json"), `${JSON.stringify({ requirements }, null, 2)}\n`);
  writeFileSync(join(root, "tests", "sample.spec.ts"), spec);
  return root;
}

/** Runs the check on a fixture whose expected outcome is written by hand from design 26.3. */
function runFixture(requirements: unknown, spec: string): Report {
  const root = writeFixture(requirements, spec);
  const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
  rmSync(root, { recursive: true, force: true });
  expect(run.stderr).toBe("");
  const report = JSON.parse(run.stdout) as Report;
  expect(run.status).toBe(report.outcome === "pass" ? 0 : 1);
  return report;
}

const BLOCKING = {
  id: "REQ-FIXTURE-001",
  statement: "AI Engineering asks no model.",
  level: "blocking",
  source: { sections: ["7"], decisions: [], tests: [] },
  checked_by: [],
  applies_to: ["ai-engineering"],
  since: "6.0.0",
};

const ADVISORY = {
  ...BLOCKING,
  id: "REQ-FIXTURE-002",
  statement: "Stop runs only the checks whose inputs changed.",
  level: "advisory",
};

describe("conformance.traceability", () => {
  test("[REQ-CONF-003] conformance.traceability names each blocking requirement with no citing test", () => {
    const seeded = JSON.parse(readFileSync(join(ROOT, "spec", "requirements.json"), "utf8")) as {
      requirements: { id: string; level: string }[];
    };
    const blocking = seeded.requirements.filter((item) => item.level === "blocking").map((item) => item.id);

    const run = eng(ROOT, ["check", "run", "--json", "conformance.traceability"]);
    expect(run.stderr).toBe("");
    const report = JSON.parse(run.stdout) as Report;

    expect(report.check).toBe("conformance.traceability");
    expect(report.requirement_count).toBe(seeded.requirements.length);
    expect(report.blocking_count).toBe(blocking.length);
    expect(report.tested_count + report.untested.length).toBe(blocking.length);
    expect(report.untested.every((id) => blocking.includes(id))).toBe(true);
    for (const cited of ["REQ-CONF-001", "REQ-CONF-002", "REQ-CONF-003", "REQ-CONF-004", "REQ-TASK-001"]) {
      expect(report.untested).not.toContain(cited);
    }
    expect(report.outcome).toBe(report.untested.length === 0 ? "pass" : "fail");
    expect(run.status).toBe(report.outcome === "pass" ? 0 : 1);
  });

  test("a cited blocking requirement passes, and an uncited advisory one does not fail the check", () => {
    const report = runFixture([BLOCKING, ADVISORY], 'test("[REQ-FIXTURE-001] asks no model", () => {});\n');
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
    expect(report.requirement_count).toBe(2);
    expect(report.blocking_count).toBe(1);
  });

  test("an uncited blocking requirement is the only id named", () => {
    const report = runFixture([BLOCKING, ADVISORY], 'test("covers something else", () => {});\n');
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a double-quoted title with an apostrophe still cites its requirement", () => {
    const spec = ['test("[REQ-FIXTURE-001] the design\'s hash matches", () => {});', ""].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
  });

  test("a backtick title with an apostrophe and a double quote still cites its requirement", () => {
    const spec = ['it(`[REQ-FIXTURE-001] the payload\'s "shape" holds`, () => {});', ""].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
  });

  test("test.only counts as a citing test", () => {
    const spec = ['test.only("[REQ-FIXTURE-001] asks no model", () => {});', ""].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
  });

  test("test.each, test.failing and test.concurrent titles are cited", () => {
    const spec = [
      "test.each([",
      '  ["a", 1],',
      '  ["b", 2],',
      '])("[REQ-FIXTURE-001] covers %s", () => {});',
      'it.each([1, 2])("[REQ-FIXTURE-001] takes %i", () => {});',
      'test.failing("[REQ-FIXTURE-001] fails as expected", () => {});',
      'it.failing("[REQ-FIXTURE-001] fails as expected", () => {});',
      'test.concurrent("[REQ-FIXTURE-001] runs concurrently", async () => {});',
      'it.concurrent("[REQ-FIXTURE-001] runs concurrently", async () => {});',
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
  });

  test("test.todo, test.skip, test.skipIf, test.todoIf and their it forms leave the requirement untested", () => {
    const spec = [
      'test.todo("[REQ-FIXTURE-001] asks no model");',
      'it.todo("[REQ-FIXTURE-001] asks no model");',
      'test.skip("[REQ-FIXTURE-001] asks no model", () => {});',
      'it.skip("[REQ-FIXTURE-001] asks no model", () => {});',
      'test.skipIf(true)("[REQ-FIXTURE-001] asks no model", () => {});',
      'it.skipIf(true)("[REQ-FIXTURE-001] asks no model", () => {});',
      'test.todoIf(true)("[REQ-FIXTURE-001] asks no model", () => {});',
      'it.todoIf(true)("[REQ-FIXTURE-001] asks no model", () => {});',
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a quoted snippet that looks like a test title is not a citation", () => {
    const spec = [
      'const example = \'test("[REQ-FIXTURE-001] inside a string")\';',
      'const other = "it(\\"[REQ-FIXTURE-001] inside a string\\")";',
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a citation inside a split() call is not a test title", () => {
    const spec = ['const parts = "x".split("[REQ-FIXTURE-001]");', ""].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a commented-out test does not cite its requirement", () => {
    const spec = ['// test("[REQ-FIXTURE-001] asks no model", () => {});', ""].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a member call named test is not a test title", () => {
    const spec = [
      'const ID_PATTERN = /^[A-Z]+$/;',
      'expect(ID_PATTERN.test("[REQ-FIXTURE-001]")).toBe(true);',
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a test inside a block comment is not a test title", () => {
    const spec = [
      '/* test("[REQ-FIXTURE-001] disabled for now", () => {}); */',
      "/*",
      'test("[REQ-FIXTURE-001] also disabled", () => {});',
      "*/",
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("a block comment that opens after code is still a comment", () => {
    const spec = [
      "const retries = 3; /*",
      'test("[REQ-FIXTURE-001] disabled", () => {});',
      "*/",
      "",
    ].join("\n");
    const report = runFixture([BLOCKING], spec);
    expect(report.untested).toEqual(["REQ-FIXTURE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("an unknown check id exits 2", () => {
    const run = eng(ROOT, ["check", "run", "conformance.missing"]);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("unknown check: conformance.missing");
    expect(run.stdout).toBe("");
  });

  test("a requirement with an empty statement exits 2", () => {
    const root = writeFixture([{ ...BLOCKING, statement: "" }], 'test("nothing", () => {});\n');
    const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
    rmSync(root, { recursive: true, force: true });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("statement");
    expect(run.stdout).toBe("");
  });
});
