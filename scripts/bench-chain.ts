// `bun run bench` — the chain's per-call cost, as a gate.
//
// CPU time, not wall time. The budget that used to live in the test suite was wall clock,
// and it failed whenever the machine was busy, so it was demoted to a measurement that
// printed a number and exited 0. A measurement nobody can fail teaches a reader nothing
// after the first regression. CPU time per call barely moves with load, so it can fail a
// build honestly; the wall clock is printed beside it, never asserted.
//
// Three shapes:
//   bun run bench                                     the chain in process, 200 calls: what the guards cost
//   bun run bench --binary <path> [--overhead-only]   the installed hook line, 200 runs each of
//                                                     `<path> chain PreToolUse` and `<path> --version`:
//                                                     what an agent's tool call pays (process start
//                                                     included) and what the chain adds over bare start,
//                                                     judged on Linux at the reference runner's speed.
//                                                     `--overhead-only` gates the chain-over-bare-start
//                                                     budget while still printing the total breakdown
//   bun run bench --plant-delay-ms 20                 burns 20 ms of CPU inside the measured region, which
//                                                     is how the gate proves it can fail: a budget nobody
//                                                     has watched reject anything is not a gate
//   bun run bench --stage stop                        times the Stop stage on a fixture and prints one JSON
//                                                     line with p95_ms; always exits 0, never a CI gate
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runChain } from "../src/chain/mod.ts";
import { runStopStage } from "../src/stages/stop.ts";

/** Calls measured. With 200 samples, nearest-rank p95 sits at the 190th value, leaving ten
 *  outliers above it so a few scheduler pauses cannot move the gate. */
export const SAMPLE_COUNT = 200;
/** The guards' own budget (design 7.3, stage 1): every tool call. */
export const CPU_BUDGET_MS = 10;
/** What the chain adds over a bare process start (`chain PreToolUse` minus `--version`):
 *  the part this change controls on the compiled binary. */
export const CHAIN_OVER_BARE_BUDGET_MS = 12;
/** CPU p95 of starting Bun on an empty script, on the machine CHAIN_OVER_BARE_BUDGET_MS is
 *  written for: the median CI runner. The CI pool mixes machines whose speeds differ almost
 *  twofold, so one commit read 8.6 ms on one runner and 14.2 ms on another. Bun's own start
 *  runs none of this repository's code, so it moves with the machine and never with the
 *  change. A new Bun version can move it: measure it again then (D-025). */
export const REFERENCE_RUNTIME_START_MS = 5.0;
/** Only Linux is judged at the reference speed, because only there does starting Bun say how
 *  fast the chain runs: a Mac starts Bun in 8.8 ms, slower than the reference, and still runs
 *  the chain faster. Elsewhere the reading is judged as measured. */
const IS_JUDGED_AT_REFERENCE_SPEED = process.platform === "linux";
/** The amended installed-hook ceiling (V0-05, D-021): `ai-eng chain PreToolUse` from the
 *  installed package, process start included (measured 26.8–31.1 ms CPU p95, with bare
 *  process start alone at 12.6 ms median / 15.9 ms p95). */
export const INSTALLED_CPU_BUDGET_MS = 35;

/** Windows process times advance in 15.6 ms ticks, so one call's CPU reads 0 or a whole
 *  tick and its p95 is the tick, not the chain. There the gate reads the mean of the 200
 *  calls, which the ticks do not bias; everywhere else it reads the p95. */
const IS_CPU_CLOCK_COARSE = process.platform === "win32";

/** Nearest-rank p95: with 200 samples, the 190th value, so a few outliers cannot decide. */
export function nearestRankP95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

export function mean(samples: number[]): number {
  return samples.length === 0 ? 0 : samples.reduce((total, sample) => total + sample, 0) / samples.length;
}

/** The CPU statistic this platform's clock can resolve, named for the line that prints it. */
function cpuStatistic(samples: number[]): { name: "p95" | "mean"; value: number } {
  return IS_CPU_CLOCK_COARSE ? { name: "mean", value: mean(samples) } : { name: "p95", value: nearestRankP95(samples) };
}

/** Whether a measured cost fits its budget, and the line that says so. */
export function budgetVerdict(measuredMs: number, budgetMs: number): { within: boolean; verdict: "within" | "OVER" } {
  const within = measuredMs < budgetMs;
  return { within, verdict: within ? "within" : "OVER" };
}

/** What `measuredMs` would have cost on the reference runner, given what starting Bun cost
 *  on this one. */
export function atReferenceSpeed(measuredMs: number, runtimeStartMs: number): number {
  return measuredMs * (REFERENCE_RUNTIME_START_MS / runtimeStartMs);
}

type Timings = { cpuMs: number[]; wallMs: number[] };

/** A busy loop of `ms`, the plant that proves the gate rejects work it should reject. */
function burnCpu(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // The loop is the point: CPU time, not a sleep, so a gate that reads CPU sees it.
  }
}

/** The one payload both shapes send: a Bash call the guards allow, so the measurement is
 *  the chain's cost and not a guard's refusal path. */
function payloadFor(index: number): string {
  return JSON.stringify({
    tool_name: "Bash",
    tool_input: { command: `echo ${index}` },
    tool_use_id: `bench-${index}`,
    session_id: "bench",
  });
}

/** A governed scratch repository with the machine home as a sibling outside the repo:
 *  src/env.ts rejects AI_ENG_HOME inside repoRoot() and falls back to ~/.ai-engineering,
 *  so placing repo and home side by side under a canonical temp dir keeps every run isolated. */
function governedScratch(): { scratch: string; repo: string; home: string } {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-bench-"));
  const repo = join(scratch, "repo");
  const home = join(scratch, "home");
  mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  return { scratch, repo, home };
}

/** The chain called in process: the guards' cost with no process start and no host in the way. */
export function measureInProcess(plantMs: number): Timings {
  const { scratch, repo, home } = governedScratch();
  const homeBefore = process.env.AI_ENG_HOME;
  const cwdBefore = process.cwd();
  const measurement: Timings = { cpuMs: [], wallMs: [] };
  try {
    process.env.AI_ENG_HOME = home;
    process.chdir(repo);

    for (let index = 0; index < SAMPLE_COUNT; index++) {
      const before = process.cpuUsage();
      const startedAt = performance.now();
      if (plantMs > 0) burnCpu(plantMs);
      runChain(JSON.parse(payloadFor(index)) as Record<string, unknown>, "PreToolUse", { inProcess: true });
      const cpu = process.cpuUsage(before);
      measurement.cpuMs.push((cpu.user + cpu.system) / 1000);
      measurement.wallMs.push(performance.now() - startedAt);
    }
  } finally {
    process.chdir(cwdBefore);
    if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
    else process.env.AI_ENG_HOME = homeBefore;
    rmSync(scratch, { recursive: true, force: true });
  }
  return measurement;
}

type BinaryTimings = { hook: Timings; bare: Timings; runtime: Timings; failure: string | null };

/** The installed hook line, bare process start and, where the reference speed needs it, Bun's
 *  own start, interleaved across 200 samples so load and frequency scaling hit them equally.
 *  Each child's CPU comes from its own rusage, so the start it pays is charged and the
 *  machine's other load is not. A run that exits non-zero never completed its work, and its
 *  cost would only flatter the gate: the first one is returned as a failure. */
export function measureBinary(binary: string): BinaryTimings {
  const { scratch, repo, home } = governedScratch();
  const measurement: BinaryTimings = {
    hook: { cpuMs: [], wallMs: [] },
    bare: { cpuMs: [], wallMs: [] },
    runtime: { cpuMs: [], wallMs: [] },
    failure: null,
  };
  const env = { ...process.env, AI_ENG_HOME: home };
  const sample = (timings: Timings, cmd: string[], stdin = ""): void => {
    const startedAt = performance.now();
    const run = Bun.spawnSync({ cmd, cwd: repo, stdin: Buffer.from(stdin), env, stdout: "pipe", stderr: "pipe" });
    timings.wallMs.push(performance.now() - startedAt);
    timings.cpuMs.push(Number(run.resourceUsage.cpuTime.total) / 1000);
    if (run.exitCode !== 0) {
      measurement.failure ??= `run ${timings.cpuMs.length}: ${cmd.join(" ")} exited ${String(run.exitCode)}: ${run.stderr.toString().trim()}`;
    }
  };
  try {
    for (let index = 0; index < SAMPLE_COUNT; index++) {
      if (IS_JUDGED_AT_REFERENCE_SPEED) sample(measurement.runtime, [process.execPath, "-e", "0"]);
      sample(measurement.bare, [binary, "--version"]);
      sample(measurement.hook, [binary, "chain", "PreToolUse"], payloadFor(index));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return measurement;
}

/** Samples the Stop stage takes on its fixture: enough for a nearest-rank p95 while staying
 *  well under the hook bench's own runtime. */
export const STOP_STAGE_SAMPLES = 20;

/** Time the Stop stage on a scratch repository with one committed file and one changed
 *  script: the fixture pays git, the settings comparison and whichever stack check applies. */
export function measureStopStage(): { p95_ms: number; samples: number } {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-bench-stop-"));
  const repo = join(scratch, "repo");
  const wallMs: number[] = [];
  try {
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, "planted.sh"), "#!/bin/sh\necho $UNQUOTED\n");
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
    spawnSync("git", ["init", "-q"], { cwd: repo, env });
    spawnSync("git", ["add", "-A"], { cwd: repo, env });
    spawnSync(
      "git",
      ["-c", "user.name=bench", "-c", "user.email=bench@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "fixture"],
      { cwd: repo, env },
    );
    writeFileSync(join(repo, "planted.sh"), "#!/bin/sh\necho $CHANGED\n");
    for (let index = 0; index < STOP_STAGE_SAMPLES; index++) {
      const started = performance.now();
      runStopStage(repo);
      wallMs.push(performance.now() - started);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return { p95_ms: Number(nearestRankP95(wallMs).toFixed(2)), samples: STOP_STAGE_SAMPLES };
}

/** The one line a gate prints: what was measured, against what ceiling, the verdict, and the
 *  wall clock beside it for the reader. */
function report(label: string, measured: Timings, budgetMs: number): { text: string; within: boolean; cpu: { name: "p95" | "mean"; value: number } } {
  const cpu = cpuStatistic(measured.cpuMs);
  const { within, verdict } = budgetVerdict(cpu.value, budgetMs);
  const text =
    `${label} CPU ${cpu.name} ${cpu.value.toFixed(2)} ms (budget ${budgetMs.toFixed(1)} ms): ${verdict} · ` +
    `wall p95 ${nearestRankP95(measured.wallMs).toFixed(2)} ms (reported, never asserted)`;
  return { text, within, cpu };
}

/** Which clock the assertion reads, and why: printed under every gate so a reader of a red
 *  build knows what moved. */
const CLOCK_NOTE =
  "The assertion reads CPU time because the machine's load moves the wall clock and not the CPU a call spends" +
  (IS_CPU_CLOCK_COARSE ? "; it reads the mean here because Windows process times tick every 15.6 ms." : ".");

function main(): void {
  const { values } = parseArgs({
    options: {
      binary: { type: "string" },
      "overhead-only": { type: "boolean", default: false },
      "plant-delay-ms": { type: "string" },
      stage: { type: "string" },
    },
  });
  const plantMs = Number(values["plant-delay-ms"] ?? 0);
  if (!Number.isFinite(plantMs) || plantMs < 0) {
    process.stderr.write("bench: --plant-delay-ms takes a positive number of milliseconds\n");
    process.exitCode = 2;
    return;
  }
  const isOverheadOnly = values["overhead-only"] === true;
  // Absolute before anything runs: each sample is spawned with the scratch repo as its
  // working directory, where a path relative to this one would not resolve.
  const binary = values.binary === undefined ? undefined : resolve(values.binary);
  if (values.stage !== undefined) {
    if (values.stage !== "stop" || binary !== undefined || plantMs > 0) {
      process.stderr.write("bench: --stage takes stop on its own, with no --binary or --plant-delay-ms\n");
      process.exitCode = 2;
      return;
    }
    process.stdout.write(`${JSON.stringify(measureStopStage())}\n`);
    process.exitCode = 0;
    return;
  }
  if (isOverheadOnly && binary === undefined) {
    process.stderr.write("bench: --overhead-only requires --binary <path>\n");
    process.exitCode = 2;
    return;
  }
  if (binary !== undefined && plantMs > 0) {
    process.stderr.write(
      "bench: --plant-delay-ms measures the in-process shape only: to prove the binary shape,\n" +
        "  point --binary at a wrapper that burns the delay on `chain` and passes everything on.\n",
    );
    process.exitCode = 2;
    return;
  }

  if (binary === undefined) {
    const gate = report("chain", measureInProcess(plantMs), CPU_BUDGET_MS);
    process.stdout.write(`${gate.text}, ${SAMPLE_COUNT} in-process calls\n${CLOCK_NOTE}\n`);
    process.exitCode = gate.within ? 0 : 1;
    return;
  }

  const measured = measureBinary(binary);
  const hookGate = report("installed hook", measured.hook, INSTALLED_CPU_BUDGET_MS);
  const bareCpu = cpuStatistic(measured.bare.cpuMs);
  const runtimeCpu = cpuStatistic(measured.runtime.cpuMs);
  const chainOverBareHereMs = Math.max(0, hookGate.cpu.value - bareCpu.value);
  const chainOverBareMs = IS_JUDGED_AT_REFERENCE_SPEED ? atReferenceSpeed(chainOverBareHereMs, runtimeCpu.value) : chainOverBareHereMs;
  const overheadGate = budgetVerdict(chainOverBareMs, CHAIN_OVER_BARE_BUDGET_MS);
  process.stdout.write(
    `${hookGate.text}, ${SAMPLE_COUNT} runs of \`${binary} chain PreToolUse\`\n` +
      `bare start CPU ${bareCpu.name} ${bareCpu.value.toFixed(2)} ms · ` +
      `chain over bare start ${chainOverBareMs.toFixed(2)} ms (budget ${CHAIN_OVER_BARE_BUDGET_MS.toFixed(1)} ms): ${overheadGate.verdict}, ` +
      `${SAMPLE_COUNT} runs of \`${binary} --version\`\n` +
      (IS_JUDGED_AT_REFERENCE_SPEED
        ? `chain over bare start is judged at the reference speed: ${chainOverBareHereMs.toFixed(2)} ms on this machine, ` +
          `where Bun starts in ${runtimeCpu.value.toFixed(2)} ms against the reference ${REFERENCE_RUNTIME_START_MS.toFixed(2)} ms\n`
        : "") +
      `${CLOCK_NOTE}\n`,
  );
  if (measured.failure !== null) process.stderr.write(`bench: ${measured.failure}\n`);
  const passed = isOverheadOnly ? overheadGate.within : hookGate.within && overheadGate.within;
  process.exitCode = passed && measured.failure === null ? 0 : 1;
}

if (import.meta.main) main();
