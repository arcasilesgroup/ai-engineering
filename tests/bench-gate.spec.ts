// The chain's gate: CPU time, never wall time. The old gate was wall clock, and it failed
// whenever the machine was busy, so it was demoted to a measurement that always exited 0.
// These cases pin what makes it a gate again: it measures the right clock, the budget
// arithmetic is nearest-rank p95, and it actually rejects work it must reject.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  budgetVerdict,
  CPU_BUDGET_MS,
  HOOK_WORK_BUDGET_MS,
  median,
  nearestRankP95,
  SAMPLE_COUNT,
} from "../scripts/bench-chain.ts";

const ROOT = join(import.meta.dir, "..");
const BENCH = join(ROOT, "scripts", "bench-chain.ts");
const IS_WINDOWS = process.platform === "win32";

const staging: string[] = [];
afterAll(() => {
  for (const directory of staging.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function runBench(args: string[]) {
  const done = Bun.spawnSync({ cmd: [process.execPath, BENCH, ...args], cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  return { status: done.exitCode, stdout: done.stdout.toString(), stderr: done.stderr.toString() };
}

/** A stand-in for the installed command, so the binary shape is exercised without building
 *  a 90 MB executable: it answers both `--version` and `chain <event>` and exits 0. With
 *  `delayMs` it also waits that long on the `chain` path only — the planted regression the
 *  gate has to catch, and the one place a parent can see it: between two process starts. */
function standInBinary(prefix: string, delayMs: number): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  staging.push(directory);
  const path = join(directory, "ai-eng");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      ...(delayMs === 0 ? [] : [`if [ "$1" = chain ]; then sleep ${(delayMs / 1000).toFixed(3)}; fi`]),
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(path, 0o755);
  return path;
}

describe("the arithmetic a gate has to get right", () => {
  test("p95 is nearest rank: 200 samples put it on the 190th, not on a mean of outliers", () => {
    const samples = Array.from({ length: SAMPLE_COUNT }, (_unused, index) => index + 1);
    expect(nearestRankP95(samples)).toBe(190);
    expect(nearestRankP95([1, 2, 3])).toBe(3);
    expect(nearestRankP95([])).toBe(0);
  });

  test("a sample that arrives unsorted is sorted before it is ranked", () => {
    expect(nearestRankP95([9, 1, 5, 3, 7])).toBe(9);
  });

  test("the median is the middle value, and the mean of the two middles when the count is even", () => {
    // The binary gate reads this one: a 200-sample p95 of wall clock follows the machine's
    // load, and a gate that fails on a neighbour's build is not a gate.
    expect(median([5, 1, 9])).toBe(5);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  test("the verdict is a comparison against the budget, named in both directions", () => {
    expect(budgetVerdict(9.99, 10)).toEqual({ within: true, verdict: "within" });
    expect(budgetVerdict(10, 10)).toEqual({ within: false, verdict: "OVER" });
    expect(budgetVerdict(20, CPU_BUDGET_MS)).toEqual({ within: false, verdict: "OVER" });
  });
});

describe("the in-process gate", () => {
  test("measures CPU time and passes the guards' own cost", () => {
    const result = runBench([]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    // The shape of the line is the contract: what was measured, against what budget.
    expect(result.stdout).toMatch(/^chain CPU p95 \d+\.\d\d ms \(budget 10\.0 ms\): within/);
    expect(result.stdout).toContain(`wall p95`);
    expect(result.stdout).toContain(`${SAMPLE_COUNT} in-process calls`);
  }, 60_000);

  test("fails on a planted 20 ms delay in the measured region", () => {
    const result = runBench(["--plant-delay-ms", "20"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/\(budget 10\.0 ms\): OVER/);
  }, 60_000);

  test("refuses a plant that is not a positive delay", () => {
    // `--plant-delay-ms=-1`: the separate-argument form reads `-1` as a flag of its own.
    const result = runBench(["--plant-delay-ms=-1"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--plant-delay-ms takes a positive number");
  }, 60_000);
});

describe.skipIf(IS_WINDOWS)("the installed command's gate", () => {
  test("charges the chain for what it adds to a bare start", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-fast-", 0)]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("chain over a bare start (medians)");
    expect(result.stdout).toContain(`budget ${HOOK_WORK_BUDGET_MS.toFixed(1)} ms): within`);
    expect(result.stdout).toContain(`${SAMPLE_COUNT} runs of`);
    expect(result.stdout).toContain("p95");
    expect(result.stdout).toContain("median");
    // The whole-machine ceiling is printed and never asserted: load moves process start.
    expect(result.stdout).toContain("reported, never asserted");
  }, 60_000);

  test("fails when the chain itself gains 20 ms", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-slow-", 20)]);
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(new RegExp(`budget ${HOOK_WORK_BUDGET_MS.toFixed(1)} ms\\): OVER`));
  }, 60_000);

  test("the plant is refused beside --binary, where it could not reach the child", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-plant-", 0), "--plant-delay-ms", "20"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--plant-delay-ms measures the in-process shape only");
  }, 60_000);
});
