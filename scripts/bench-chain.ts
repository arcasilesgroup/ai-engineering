// `bun run bench` — the chain's per-call cost, as a gate.
//
// CPU time, not wall time. The budget that used to live in the test suite was wall clock,
// and it failed whenever the machine was busy, so it was demoted to a measurement that
// printed a number and exited 0. A measurement nobody can fail teaches a reader nothing
// after the first regression. CPU time per call barely moves with load, so it can fail a
// build honestly; the wall clock is printed beside it, never asserted.
//
// Three shapes:
//   bun run bench                      the chain in process, 200 calls: what the guards cost
//   bun run bench --binary <path>      the installed command, 200 runs of
//                                      `<path> chain PreToolUse`: what an agent's tool call
//                                      actually pays, start included
//   bun run bench --plant-delay-ms 20  burns 20 ms of CPU inside the measured region, which
//                                      is how the gate proves it can fail: a budget nobody
//                                      has watched reject anything is not a gate
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runChain } from "../src/chain/mod.ts";

/** Calls measured. 200 makes a nearest-rank p95 the mean of the top ten, so one scheduler
 *  pause cannot move it. */
export const SAMPLE_COUNT = 200;
/** The guards' own budget (design 7.3, stage 1): every tool call. */
export const CPU_BUDGET_MS = 10;
/** What the chain may add to a bare process start (design 7.3, stage 1). Measured at
 *  7-8 ms on a reference Mac: the design's 2.6 ms of guards, plus the cold JIT and the
 *  receipt and cache writes a fresh process pays. 12 ms is half again — the room a change
 *  has before it must explain itself — and a planted 20 ms trips it. */
export const HOOK_WORK_BUDGET_MS = 12;
/** Where the design puts the whole stage-1 ceiling, printed for the reader: process start
 *  is what a machine's load moves, not the chain, so it is reported and budgeted apart. */
export const REFERENCE_CEILING_MS = 15;

/** Nearest-rank p95: with 200 samples, the 190th value, so a few outliers cannot decide. */
export function nearestRankP95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

/** The middle value: what the binary gate reads, because a 200-sample p95 of a wall clock
 *  follows whatever else the machine is doing, and a gate that fails on a neighbour's
 *  build is the wall-clock budget this file exists to replace. */
export function median(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Whether a measured cost fits its budget, and the line that says so. */
export function budgetVerdict(measuredMs: number, budgetMs: number): { within: boolean; verdict: "within" | "OVER" } {
  const within = measuredMs < budgetMs;
  return { within, verdict: within ? "within" : "OVER" };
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

/** The chain called in process, in a governed scratch repository, with the machine home
 *  redirected: the guards' cost with no process start and no host in the way. */
export function measureInProcess(plantMs: number): Timings {
  const scratch = mkdtempSync(join(tmpdir(), "ai-eng-bench-"));
  const homeBefore = process.env.AI_ENG_HOME;
  const cwdBefore = process.cwd();
  const measurement: Timings = { cpuMs: [], wallMs: [] };
  try {
    mkdirSync(join(scratch, ".ai-engineering"), { recursive: true });
    writeFileSync(join(scratch, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    // The loop guard keeps session state in the machine home: never the real one.
    process.env.AI_ENG_HOME = join(scratch, "home");
    process.chdir(scratch);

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

/** The installed command, spawned the way a host spawns a hook: 200 processes, each handed
 *  one payload on stdin, and 200 bare starts beside them for the floor the chain is
 *  charged against. Wall clock is all a parent can see of a child, so this shape gates the
 *  chain for what it adds to a process start and reports the total for the reader. */
export function measureBinary(binary: string): { chainWallMs: number[]; startWallMs: number[] } {
  const scratch = mkdtempSync(join(tmpdir(), "ai-eng-bench-"));
  const chainWallMs: number[] = [];
  const startWallMs: number[] = [];
  try {
    mkdirSync(join(scratch, ".ai-engineering"), { recursive: true });
    writeFileSync(join(scratch, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    const env = { ...process.env, AI_ENG_HOME: join(scratch, "home") };

    for (let index = 0; index < SAMPLE_COUNT; index++) {
      const startedAt = performance.now();
      const run = Bun.spawnSync({
        cmd: [binary, "chain", "PreToolUse"],
        cwd: scratch,
        stdin: Buffer.from(payloadFor(index)),
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      chainWallMs.push(performance.now() - startedAt);
      if (run.exitCode !== 0 && index === 0) {
        process.stderr.write(`bench: ${binary} chain PreToolUse exited ${String(run.exitCode)}: ${run.stderr.toString()}\n`);
      }
      const startAt = performance.now();
      Bun.spawnSync({ cmd: [binary, "--version"], cwd: scratch, env, stdout: "pipe", stderr: "pipe" });
      startWallMs.push(performance.now() - startAt);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return { chainWallMs, startWallMs };
}

/** The one line a budget prints: what was measured, against what ceiling, and the verdict. */
function line(label: string, measuredMs: number, budgetMs: number): { text: string; within: boolean } {
  const { within, verdict } = budgetVerdict(measuredMs, budgetMs);
  return { text: `${label} ${measuredMs.toFixed(2)} ms (budget ${budgetMs.toFixed(1)} ms): ${verdict}`, within };
}

function main(): void {
  const { values } = parseArgs({
    options: { binary: { type: "string" }, "plant-delay-ms": { type: "string" } },
  });
  const plantMs = Number(values["plant-delay-ms"] ?? 0);
  if (!Number.isFinite(plantMs) || plantMs < 0) {
    process.stderr.write("bench: --plant-delay-ms takes a positive number of milliseconds\n");
    process.exitCode = 2;
    return;
  }
  // Absolute before anything runs: each sample is spawned with the scratch repo as its
  // working directory, where a path relative to this one would not resolve.
  const binary = values.binary === undefined ? undefined : resolve(values.binary);
  if (binary !== undefined && plantMs > 0) {
    process.stderr.write(
      "bench: --plant-delay-ms measures the in-process shape only: to prove the binary shape,\n" +
        "  point --binary at a wrapper that adds the delay to `chain` and passes everything on.\n",
    );
    process.exitCode = 2;
    return;
  }

  const lines: string[] = [];
  let withinAll = true;
  if (binary === undefined) {
    const measured = measureInProcess(plantMs);
    const cpu = line("chain CPU p95", nearestRankP95(measured.cpuMs), CPU_BUDGET_MS);
    const wall = nearestRankP95(measured.wallMs);
    lines.push(`${cpu.text} · wall p95 ${wall.toFixed(2)} ms (reported, never asserted), ${SAMPLE_COUNT} in-process calls`);
    withinAll = cpu.within;
  } else {
    const measured = measureBinary(binary);
    const chainP95 = nearestRankP95(measured.chainWallMs);
    const startP95 = nearestRankP95(measured.startWallMs);
    const chainMedian = median(measured.chainWallMs);
    const startMedian = median(measured.startWallMs);
    const work = line("chain over a bare start (medians)", chainMedian - startMedian, HOOK_WORK_BUDGET_MS);
    lines.push(
      `${work.text} · ${SAMPLE_COUNT} runs of \`${binary} chain PreToolUse\`: p95 ${chainP95.toFixed(2)} ms, ` +
        `median ${chainMedian.toFixed(2)} ms; a bare start p95 ${startP95.toFixed(2)} ms, median ` +
        `${startMedian.toFixed(2)} ms. The gate reads medians because a 200-sample p95 follows whatever else the ` +
        `machine is doing; the ${REFERENCE_CEILING_MS} ms stage-1 ceiling is whole-machine and is reported, never asserted.`,
    );
    withinAll = work.within;
  }

  process.stdout.write(`${lines.join("\n")}\n`);
  process.exitCode = withinAll ? 0 : 1;
}

if (import.meta.main) main();
