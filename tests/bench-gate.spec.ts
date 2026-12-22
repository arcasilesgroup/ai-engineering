// The chain's gate: CPU time, never wall time. The old gate was wall clock, and it failed
// whenever the machine was busy, so it was demoted to a measurement that always exited 0.
// These cases pin what makes it a gate again: it measures the right clock, the budget
// arithmetic is nearest-rank p95, and it actually rejects work it must reject.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  atReferenceSpeed,
  budgetVerdict,
  CHAIN_OVER_BARE_BUDGET_MS,
  CPU_BUDGET_MS,
  INSTALLED_CPU_BUDGET_MS,
  mean,
  nearestRankP95,
  REFERENCE_RUNTIME_START_MS,
  SAMPLE_COUNT,
} from "../scripts/bench-chain.ts";

const ROOT = join(import.meta.dir, "..");
const BENCH = join(ROOT, "scripts", "bench-chain.ts");
const IS_WINDOWS = process.platform === "win32";

const staging: string[] = [];
afterAll(() => {
  for (const directory of staging.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function runBench(args: string[], env: Record<string, string | undefined> = process.env) {
  const done = Bun.spawnSync({ cmd: [process.execPath, BENCH, ...args], cwd: ROOT, env, stdout: "pipe", stderr: "pipe" });
  return { status: done.exitCode, stdout: done.stdout.toString(), stderr: done.stderr.toString() };
}

/** A stand-in for the installed hook binary, so the binary shape is exercised without
 *  building a 90 MB executable: it answers `chain <event>` with `exitCode`. With `delayMs` it
 *  burns that much CPU on the `chain` path first — the planted regression the gate has to
 *  catch. It loops on its own CPU clock: the gate reads the child's CPU, a sleep spends none,
 *  and on a busy machine a loop on the wall clock spends less than it was asked to. */
function standInBinary(
  prefix: string,
  { delayMs = 0, bareDelayMs = 0, exitCode = 0 }: { delayMs?: number; bareDelayMs?: number; exitCode?: number } = {},
): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  staging.push(directory);
  const path = join(directory, "ai-eng");
  writeFileSync(
    path,
    [
      "#!/usr/bin/env perl",
      "use Time::HiRes qw(clock);",
      `my $total = ${bareDelayMs / 1000} + (($ARGV[0] // "") eq "chain" ? ${delayMs / 1000} : 0);`,
      "if ($total > 0) { my $until = clock() + $total; 1 while clock() < $until; }",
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

// Intent: D-025. The gate answers for the change and not for the runner it landed on. Each pair
// was read on a GitHub runner on 2026-12-22: what the chain added over bare start, and what
// starting Bun cost there.
describe("the runner's speed does not decide the verdict", () => {
  const verdictFor = ({ chainMs, bunStartMs }: { chainMs: number; bunStartMs: number }) =>
    budgetVerdict(atReferenceSpeed(chainMs, bunStartMs), CHAIN_OVER_BARE_BUDGET_MS).verdict;

  test("one commit passes on the slowest runner, where it read over 12 ms, and on the fastest", () => {
    expect(verdictFor({ chainMs: 13.76, bunStartMs: 6.33 })).toBe("within");
    expect(verdictFor({ chainMs: 7.6, bunStartMs: 3.25 })).toBe("within");
  });

  test("a chain slowed down on purpose fails on a slow runner, and on a fast one where it read under 12 ms", () => {
    expect(verdictFor({ chainMs: 19.0, bunStartMs: 5.65 })).toBe("OVER");
    expect(verdictFor({ chainMs: 10.21, bunStartMs: 4.18 })).toBe("OVER");
  });

  test("a reading taken at the reference speed is left as it is", () => {
    expect(atReferenceSpeed(7.49, REFERENCE_RUNTIME_START_MS)).toBeCloseTo(7.49, 5);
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

  test("--stage stop times the Stop stage on a fixture and prints p95_ms as JSON", () => {
    const result = runBench(["--stage", "stop"]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout) as { p95_ms: number; samples: number };
    expect(report.p95_ms).toBeGreaterThanOrEqual(0);
    expect(report.p95_ms).toBeLessThan(20_000);
    expect(report.samples).toBeGreaterThan(0);
  }, 60_000);

  test("--stage refuses a stage it does not know", () => {
    const result = runBench(["--stage", "commit"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--stage takes stop");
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

  test("keeps AI_ENG_HOME outside the scratch repo so the real home directory is never written", () => {
    const fakeHome = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-bench-home-"));
    staging.push(fakeHome);
    const canonicalTmp = realpathSync(tmpdir());
    const result = runBench([], {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      TMPDIR: canonicalTmp,
      TEMP: canonicalTmp,
      TMP: canonicalTmp,
    });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(existsSync(join(fakeHome, ".ai-engineering"))).toBe(false);
  }, 60_000);
});

describe.skipIf(IS_WINDOWS)("the installed hook line's gate", () => {
  const installedBudget = `budget ${INSTALLED_CPU_BUDGET_MS.toFixed(1)} ms`;
  const overheadBudget = `budget ${CHAIN_OVER_BARE_BUDGET_MS.toFixed(1)} ms`;

  test("charges each run's own CPU against the 35 ms installed ceiling and 12 ms chain-over-bare-start gate", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-fast-")]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`^installed hook CPU p95 \\d+\\.\\d\\d ms \\(${installedBudget}\\): within`));
    expect(result.stdout).toMatch(new RegExp(`bare start CPU p95 \\d+\\.\\d\\d ms · chain over bare start \\d+\\.\\d\\d ms \\(${overheadBudget}\\): within`));
    expect(result.stdout).toContain("wall p95");
    expect(result.stdout).toContain(`${SAMPLE_COUNT} runs of`);
    expect(result.stdout).toContain("The assertion reads CPU time");
  }, 60_000);

  // Intent: D-025. The verdict on the line is the one for the corrected reading, and the line
  // shows the reading it came from.
  test.skipIf(process.platform !== "linux")("judges the chain at the reference speed and prints what it read here", () => {
    const { stdout } = runBench(["--binary", standInBinary("ai-eng-bench-corrected-", { delayMs: 40 })]);
    const judgedMs = Number(/chain over bare start (\d+\.\d\d) ms \(/.exec(stdout)?.[1]);
    const [, readHereMs, bunStartMs] = /judged at the reference speed: (\d+\.\d\d) ms on this machine, where Bun starts in (\d+\.\d\d) ms/.exec(stdout)!.map(Number);
    expect(readHereMs!).toBeGreaterThan(30);
    expect(judgedMs / readHereMs!).toBeCloseTo(REFERENCE_RUNTIME_START_MS / bunStartMs!, 2);
  }, 60_000);

  test.skipIf(process.platform === "linux")("judges the chain as measured where Bun's start does not follow the machine's speed", () => {
    const { stdout } = runBench(["--binary", standInBinary("ai-eng-bench-measured-", { delayMs: 40 })]);
    const p95 = (label: string) => Number(new RegExp(`${label} CPU p95 (\\d+\\.\\d\\d) ms`).exec(stdout)?.[1]);
    const judgedMs = Number(/chain over bare start (\d+\.\d\d) ms \(/.exec(stdout)?.[1]);
    expect(judgedMs).toBeCloseTo(p95("installed hook") - p95("bare start"), 1);
    expect(stdout).not.toContain("reference speed");
  }, 60_000);

  // 40 ms and not a budget's worth: the stand-in burns the same time on any runner, so a slow
  // one, whose time counts for less, still has to read well over 12 ms.
  test("fails both default and --overhead-only when the chain itself burns 40 ms more", () => {
    const slow = standInBinary("ai-eng-bench-slow-", { delayMs: 40 });
    for (const args of [["--binary", slow], ["--binary", slow, "--overhead-only"]]) {
      const result = runBench(args);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain(`(${overheadBudget}): OVER`);
    }
  }, 60_000);

  test("a slow bare start fails the full installed-path gate while --overhead-only stays green and prints the breakdown", () => {
    const slowStart = standInBinary("ai-eng-bench-slow-start-", { bareDelayMs: 38 });
    const full = runBench(["--binary", slowStart]);
    expect(full.status).toBe(1);
    expect(full.stdout).toContain(`(${installedBudget}): OVER`);
    expect(full.stdout).toContain(`(${overheadBudget}): within`);

    const overheadOnly = runBench(["--binary", slowStart, "--overhead-only"]);
    expect(overheadOnly.status).toBe(0);
    expect(overheadOnly.stdout).toContain(`(${installedBudget}): OVER`);
    expect(overheadOnly.stdout).toContain(`(${overheadBudget}): within`);
  }, 120_000);

  test("fails when the command never ran the chain, however cheap that was", () => {
    // A binary that dies at startup costs less than one that works: its speed is no pass.
    const broken = standInBinary("ai-eng-bench-broken-", { exitCode: 1 });
    for (const args of [["--binary", broken], ["--binary", broken, "--overhead-only"]]) {
      const result = runBench(args);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain(`(${installedBudget}): within`);
      expect(result.stderr).toContain("exited 1");
    }
  }, 60_000);

  test("runs the binary with AI_ENG_HOME as a sibling outside the governed scratch repo", () => {
    const directory = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-bench-isolation-"));
    staging.push(directory);
    const probe = join(directory, "ai-eng");
    writeFileSync(
      probe,
      [
        "#!/usr/bin/env perl",
        "use Cwd qw(getcwd abs_path);",
        "my $cwd = abs_path(getcwd());",
        "my $home = $ENV{AI_ENG_HOME} // '';",
        "die 'missing config.toml in cwd' unless -f \"$cwd/.ai-engineering/config.toml\";",
        "die 'missing AI_ENG_HOME' if $home eq '';",
        "die \"AI_ENG_HOME ($home) is inside repo ($cwd)\" if $home eq $cwd || index($home, \"$cwd/\") == 0;",
        "exit 0;",
        "",
      ].join("\n"),
    );
    chmodSync(probe, 0o755);

    const result = runBench(["--binary", probe]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  }, 60_000);

  test("the plant is refused beside --binary, and --overhead-only requires --binary", () => {
    const result = runBench(["--binary", standInBinary("ai-eng-bench-plant-"), "--plant-delay-ms", "20"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--plant-delay-ms measures the in-process shape only");

    const orphanOverhead = runBench(["--overhead-only"]);
    expect(orphanOverhead.status).toBe(2);
    expect(orphanOverhead.stderr).toContain("--overhead-only requires --binary");
  }, 60_000);
});
