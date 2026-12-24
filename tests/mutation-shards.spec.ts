// The nightly campaign runs as shards. These tests pin that the shards cover the core
// exactly once and that their reports add up to one honest score, or to none.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeReports, mutationScore, type Report, splitShards } from "../scripts/mutation-shards.ts";

const SCRIPT = join(import.meta.dir, "..", "scripts", "mutation-shards.ts");
const FILES = ["src/guards/large.ts", "src/guards/medium.ts", "src/chain/small.ts"];

const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function core(): string {
  const root = mkdtempSync(join(tmpdir(), "mutation-shards-"));
  scratchRoots.push(root);
  for (const [index, file] of FILES.entries()) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), "const x = 1;\n".repeat(300 - index * 100));
  }
  writeFileSync(join(root, "stryker.conf.mjs"), "export default { thresholds: { break: 58 } };\n");
  mkdirSync(join(root, "shard-reports"));
  return root;
}

/** A shard report: `statuses` per file, every mutant covered by the one test this run numbered `testId`. */
function shardReport(statuses: Record<string, string[]>, testId: string, testName = "denies"): Report {
  return {
    testFiles: { "tests/guard.spec.ts": { tests: [{ id: testId, name: testName }] } },
    files: Object.fromEntries(
      Object.entries(statuses).map(([path, list]) => [
        path,
        { mutants: list.map((status, index) => ({ id: String(index), status, coveredBy: [testId] })) },
      ]),
    ),
  };
}

function score(root: string, total: number) {
  return spawnSync(process.execPath, [SCRIPT, "score", "--of", String(total), "--reports", "shard-reports", "--out", "reports", FILES.join(",")], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
  });
}

describe("mutation-shards — the shards cover the core", () => {
  test("every file is in exactly one shard, balanced by size, whatever order they arrive in", () => {
    const root = core();

    const shards = splitShards(root, FILES, 2);

    expect(shards).toEqual([["src/guards/large.ts"], ["src/chain/small.ts", "src/guards/medium.ts"]]);
    expect(splitShards(root, [...FILES].reverse(), 2)).toEqual(shards);
  });

  test("the command a shard runs prints its own files", () => {
    const root = core();

    const run = spawnSync(process.execPath, [SCRIPT, "files", "--shard", "2", "--of", "2", FILES.join(",")], { cwd: root, encoding: "utf8" });

    expect({ status: run.status, files: run.stdout.trim() }).toEqual({ status: 0, files: "src/chain/small.ts,src/guards/medium.ts" });
  });
});

describe("mutation-shards — one report from many", () => {
  test("a shard's results for files it does not own are ignored, and its test ids are renumbered", () => {
    const first = shardReport({ "src/a.ts": ["Killed"], "src/b.ts": ["Survived"] }, "0", "first");
    const second = shardReport({ "src/b.ts": ["Killed"] }, "0", "second");

    const merged = mergeReports([
      { report: first, files: ["src/a.ts"] },
      { report: second, files: ["src/b.ts"] },
    ]);

    expect(mutationScore(merged)).toBe(100);
    expect(merged.testFiles?.["tests/guard.spec.ts"]?.tests.map((testCase) => testCase.name)).toEqual(["first", "second"]);
    expect(merged.files["src/b.ts"]?.mutants).toEqual([{ id: "1", status: "Killed", coveredBy: ["1"] }]);
  });

  test("ignored and errored mutants count for neither side of the score", () => {
    const report = shardReport({ "src/a.ts": ["Killed", "Timeout", "Survived", "NoCoverage", "Ignored", "CompileError"] }, "0");

    expect(mutationScore(report)).toBe(50);
  });
});

describe("mutation-shards — the score CI gates on", () => {
  test("shards together at or above the threshold pass, though one alone is below it", () => {
    const root = core();
    writeFileSync(join(root, "shard-reports", "shard-1.json"), JSON.stringify(shardReport({ "src/guards/large.ts": ["Killed", "Killed", "Killed"] }, "0")));
    writeFileSync(join(root, "shard-reports", "shard-2.json"), JSON.stringify(shardReport({ "src/guards/medium.ts": ["Survived"] }, "0")));

    const run = score(root, 2);

    expect(run.status).toBe(0);
    expect(run.stdout).toContain("whole-core mutation score 75.00");
    expect(existsSync(join(root, "reports", "mutation.json"))).toBe(true);
  });

  test("a whole core below the threshold fails", () => {
    const root = core();
    writeFileSync(join(root, "shard-reports", "shard-1.json"), JSON.stringify(shardReport({ "src/guards/large.ts": ["Survived"] }, "0")));
    writeFileSync(join(root, "shard-reports", "shard-2.json"), JSON.stringify(shardReport({ "src/guards/medium.ts": ["Killed"] }, "0")));

    const run = score(root, 2);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("::error::whole-core mutation score 50.00");
  });

  test("a missing shard gives no score, but keeps the finished shard's results for the next campaign", () => {
    const root = core();
    writeFileSync(join(root, "shard-reports", "shard-2.json"), JSON.stringify(shardReport({ "src/guards/medium.ts": ["Killed"] }, "0")));

    const run = score(root, 2);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("shard(s) 1 of 2 left no report");
    expect(run.stdout).not.toContain("mutation score");
    const baseline = JSON.parse(readFileSync(join(root, "reports", "stryker-incremental.json"), "utf8")) as Report;
    expect(Object.keys(baseline.files)).toEqual(["src/guards/medium.ts"]);
  });
});
