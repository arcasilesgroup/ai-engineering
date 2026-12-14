// The chain's gate: CPU time, never wall time. The old gate was wall clock, and it failed
// whenever the machine was busy, so it was demoted to a measurement that always exited 0.
// These cases pin what makes it a gate again: it measures the right clock, the budget
// arithmetic is nearest-rank p95, and it actually rejects work it must reject.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  budgetVerdict,
  CPU_BUDGET_MS,
  INSTALLED_CPU_BUDGET_MS,
  mean,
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

/** A stand-in for the installed hook binary, so the binary shape is exercised without
 *  building a 90 MB executable: it answers `chain <event>` with `exitCode`. With `delayMs` it
 *  burns that much CPU on the `chain` path first — the planted regression the gate has to
 *  catch. A busy loop, not a sleep: the gate reads the child's CPU, and a sleep spends none. */
function standInBinary(prefix: string, { delayMs = 0, exitCode = 0 }: { delayMs?: number; exitCode?: number } = {}): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  staging.push(directory);
  const path = join(directory, "ai-eng");
  writeFileSync(
    path,
    [
      "#!/usr/bin/env perl",
      "use Time::HiRes qw(time);",
      `if (($ARGV[0] // "") eq "chain") { my $until = time + ${delayMs / 1000}; 1 while time < $until; }`,
      `exit ${exitCode};`,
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

  test("the mean is what a coarse CPU clock can still resolve: ticks of 0 and 15.6 average out", () => {
    // Windows process times tick every 15.6 ms: a 4 ms call reads 0 three times in four and
    // 15.6 once, so its p95 is the tick while its mean is the call.
    const ticks = Array.from({ length: SAMPLE_COUNT }, (_unused, index) => (index % 4 === 0 ? 15.6 : 0));
    expect(nearestRankP95(ticks)).toBe(15.6);
    expect(mean(ticks)).toBeCloseTo(3.9, 5);
    expect(mean([])).toBe(0);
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
    expect(result.stdout).toMatch(/^chain CPU (?:p95|mean) \d+\.\d\d ms \(budget 10\.0 ms\): within/);
    expect(result.stdout).toContain("wall p95");
    expect(result.stdout).toContain("The assertion reads CPU time");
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

describe.skipIf(IS_WINDOWS)("the installed hook line's gate", () => {
  const budget = `budget ${INSTALLED_CPU_BUDGET_MS.toFixed(1)} ms`;

  test("charges each run's own CPU, process start included, against the 15 ms ceiling", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-fast-")]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`^installed hook CPU p95 \\d+\\.\\d\\d ms \\(${budget}\\): within`));
    expect(result.stdout).toContain("wall p95");
    expect(result.stdout).toContain(`${SAMPLE_COUNT} runs of`);
    expect(result.stdout).toContain("The assertion reads CPU time");
  }, 60_000);

  test("fails when the chain itself burns 20 ms more", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-slow-", { delayMs: 20 })]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`(${budget}): OVER`);
  }, 60_000);

  test("fails when the command never ran the chain, however cheap that was", () => {
    // A binary that dies at startup costs less than one that works: its speed is no pass.
    const result = runBench(["--binary", standInBinary("ai-eng-bench-broken-", { exitCode: 1 })]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`(${budget}): within`);
    expect(result.stderr).toContain("chain PreToolUse exited 1");
  }, 60_000);

  test("the plant is refused beside --binary, where it could not reach the child", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-plant-"), "--plant-delay-ms", "20"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--plant-delay-ms measures the in-process shape only");
  }, 60_000);
});
