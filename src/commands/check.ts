// `ai-eng check run`: the registered checks and the pipeline stages. `conformance.traceability`
// refuses the seven things of design 26.3 and verifies the design's SHA-256 against
// spec/design.lock; every run writes its `conformance.json` artefact (default
// `.ai-engineering/cache/conformance.json`, or `--out <path>`). `skills.lint` checks the
// shipped SKILL.md headers and budgets, and its `--json` prints one `arcasiles.check-result/v1`
// record; conformance.traceability prints its report with the same record under `record`.
// `hygiene.diff` scans the added lines of a change against --base for linter suppressions and
// home-directory paths. `delivery` reports the delivery rules (delivery-check.ts). `--stage stop` runs the Stop stage of design 7.2 by hand, the same
// stage the Stop hook calls, and prints its one check-result record with `--json`.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { repoRoot } from "../env.ts";
import { verbUsage } from "../shared-verbs.ts";
import { VERSION } from "../version.ts";
import { formatHygieneFinding } from "../shared-hygiene.ts";
import { checkResultRecord, type CheckFinding } from "./check-result.ts";
import { DELIVERY, runDeliveryCheck } from "./delivery-check.ts";
import { HYGIENE_DIFF, runHygieneDiff } from "./hygiene-check.ts";
import { skillsLint, type SkillsLintReport } from "./skills-lint.ts";
import { loadRequirements } from "./traceability.ts";
import { runStopStage } from "../stages/stop.ts";
import { runTraceabilityGate, type ConformanceReport, type GateOptions } from "./traceability-gate.ts";

const TRACEABILITY = "conformance.traceability";
const SKILLS_LINT = "skills.lint";
const STOP_STAGE = "stage.stop";
const DEFAULT_ARTIFACT = join(".ai-engineering", "cache", "conformance.json");

export type CheckOptions = {
  readonly json: boolean;
  readonly release?: boolean;
  readonly task?: string;
  readonly base?: string;
  readonly out?: string;
  readonly stage?: string;
};

function stopCommand(options: CheckOptions): string {
  return `ai-eng check run --stage stop${options.json ? " --json" : ""}`;
}

function commandOf(checkId: string, options: CheckOptions): string {
  const flags: string[] = [];
  if (options.task !== undefined) flags.push(`--task ${options.task}`);
  if (options.base !== undefined) flags.push(`--base ${options.base}`);
  if (options.out !== undefined) flags.push(`--out ${options.out}`);
  if (options.release === true) flags.push("--release");
  if (options.json) flags.push("--json");
  return `ai-eng check run${flags.length > 0 ? ` ${flags.join(" ")}` : ""} ${checkId}`;
}

function writeArtifact(root: string, path: string, report: ConformanceReport): string | null {
  const target = isAbsolute(path) ? path : resolve(root, path);
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
    return null;
  } catch (error) {
    return `ai-eng check: cannot write ${target}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function writeTraceabilityReport(report: ConformanceReport, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `${report.requirement_count} requirements, ${report.tested_count} blocking tested, ${report.untested.length} blocking untested, ${report.unverified_count} unverified\n`,
  );
  for (const id of report.untested) process.stdout.write(`${id}\n`);
  for (const finding of report.findings) {
    if (finding.rule === "untested-requirement") continue;
    process.stdout.write(`${finding.rule}: ${finding.message}\n`);
  }
}

function writeSkillsReport(report: SkillsLintReport): void {
  process.stdout.write(`${report.skillCount} skills, ${report.passingCount} passing, ${report.findings.length} findings\n`);
  for (const finding of report.findings) {
    process.stdout.write(`${finding.file}: ${finding.rule}: ${finding.message}\n`);
  }
}

function runTraceability(root: string, options: CheckOptions): number {
  const loaded = loadRequirements(root);
  if (loaded.issues.length > 0) {
    for (const issue of loaded.issues) process.stderr.write(`${issue}\n`);
    return 2;
  }
  const gateOptions: GateOptions = {
    command: commandOf(TRACEABILITY, options),
    ...(options.task === undefined ? {} : { task: options.task }),
    ...(options.base === undefined ? {} : { base: options.base }),
  };
  const { report } = runTraceabilityGate(root, gateOptions);
  const artifactPath = options.out ?? DEFAULT_ARTIFACT;
  const writeError = writeArtifact(root, artifactPath, report);
  if (writeError !== null) {
    process.stderr.write(`${writeError}\n`);
    return 2;
  }
  writeTraceabilityReport(report, options.json);
  return report.outcome === "pass" ? 0 : 1;
}

function runHygieneDiffCheck(root: string, options: CheckOptions): number {
  if (options.base === undefined) {
    process.stderr.write(`${HYGIENE_DIFF}: --base <ref> names the commit the change is measured against\n`);
    return 2;
  }
  const result = runHygieneDiff(root, options.base, commandOf(HYGIENE_DIFF, options));
  if (!result.ok) {
    process.stderr.write(`ai-eng check run ${HYGIENE_DIFF}: ${result.error}\n`);
    return 2;
  }
  const { report } = result;
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report.record, null, 2)}\n`);
    return report.record.exitCode;
  }
  if (report.findings.length === 0) {
    process.stdout.write("0 hygiene findings in added lines\n");
    return 0;
  }
  const prefix = report.excused ? "warning: " : "";
  for (const finding of report.findings) process.stdout.write(`${prefix}${formatHygieneFinding(finding)}\n`);
  return report.record.exitCode;
}

function runSkillsLint(root: string, options: CheckOptions): number {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const report = skillsLint(root);
  const exitCode = report.outcome === "pass" ? 0 : 1;
  if (!options.json) {
    writeSkillsReport(report);
    return exitCode;
  }
  const record = checkResultRecord({
    check: SKILLS_LINT,
    command: commandOf(SKILLS_LINT, options),
    outcome: report.outcome,
    exitCode,
    findings: report.findings,
    durationMs: Date.now() - started,
    startedAt,
    toolVersion: VERSION,
  });
  process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
  return exitCode;
}

function runStopStageCheck(root: string, options: CheckOptions): number {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const result = runStopStage(root);
  const exitCode = result.outcome === "pass" ? 0 : 1;
  const findings: readonly CheckFinding[] = [
    ...result.problems.map((message) => ({ severity: "error" as const, message })),
    ...result.skipped.map((message) => ({ severity: "warning" as const, message })),
  ];
  if (options.json) {
    const record = checkResultRecord({
      check: STOP_STAGE,
      command: stopCommand(options),
      outcome: result.outcome,
      exitCode,
      findings,
      durationMs: Date.now() - started,
      startedAt,
      toolVersion: VERSION,
    });
    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
    return exitCode;
  }
  if (result.outcome === "pass") {
    process.stdout.write("stop stage: pass\n");
    return 0;
  }
  for (const problem of result.problems) process.stdout.write(`${problem}\n`);
  for (const skipped of result.skipped) process.stdout.write(`${skipped}\n`);
  process.stdout.write(`stop stage: ${result.outcome} (${result.problems.length} problems, ${result.skipped.length} not run)\n`);
  return exitCode;
}

function runDelivery(root: string, options: CheckOptions): number {
  return runDeliveryCheck(root, { json: options.json, release: options.release === true, command: commandOf(DELIVERY, options) });
}

type CheckRunner = (root: string, options: CheckOptions) => number;

/** Every check `ai-eng check run` knows, in help order, with the runner its id dispatches to. */
export const CHECK_CATALOGUE: readonly { readonly id: string; readonly run: CheckRunner }[] = [
  { id: TRACEABILITY, run: runTraceability },
  { id: SKILLS_LINT, run: runSkillsLint },
  { id: HYGIENE_DIFF, run: runHygieneDiffCheck },
  { id: DELIVERY, run: runDelivery },
];

/** Exit 1 when a check refuses or stays unverified, 2 when the command or the record file is wrong. */
export function checkMain(args: readonly string[], options: CheckOptions): number {
  if (args[0] !== "run") {
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const rest = args.slice(1);
  if (options.stage !== undefined) {
    if (options.stage !== "stop" || rest.length !== 0) {
      process.stderr.write(`unknown stage: ${options.stage}\n`);
      process.stderr.write(`${verbUsage("check")}\n`);
      return 2;
    }
    const root = repoRoot();
    if (root === null) {
      process.stderr.write("ai-eng check: not in a repository\n");
      return 2;
    }
    return runStopStageCheck(root, options);
  }
  if (rest.length !== 1) {
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const checkId = rest[0] ?? "";
  const entry = CHECK_CATALOGUE.find((candidate) => candidate.id === checkId);
  if (entry === undefined) {
    process.stderr.write(`unknown check: ${checkId}\n`);
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const root = repoRoot();
  if (root === null) {
    process.stderr.write("ai-eng check: not in a repository\n");
    return 2;
  }
  return entry.run(root, options);
}
