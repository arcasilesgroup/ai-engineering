// `ai-eng check run`: the conformance checks. `conformance.traceability` is the one
// this milestone wires: it refuses the seven things of design 26.3 and verifies the
// design's SHA-256 against spec/design.lock. Every run writes its `conformance.json`
// artefact (default `.ai-engineering/cache/conformance.json`, or `--out <path>`).

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { repoRoot } from "../env.ts";
import { verbUsage } from "../shared-verbs.ts";
import { loadRequirements } from "./traceability.ts";
import { runTraceabilityGate, type ConformanceReport, type GateOptions } from "./traceability-gate.ts";

const TRACEABILITY = "conformance.traceability";
const DEFAULT_ARTIFACT = join(".ai-engineering", "cache", "conformance.json");

export type CheckOptions = {
  readonly json: boolean;
  readonly task?: string;
  readonly base?: string;
  readonly out?: string;
};

function commandOf(options: CheckOptions): string {
  const flags: string[] = [];
  if (options.task !== undefined) flags.push(`--task ${options.task}`);
  if (options.base !== undefined) flags.push(`--base ${options.base}`);
  if (options.out !== undefined) flags.push(`--out ${options.out}`);
  if (options.json) flags.push("--json");
  return `ai-eng check run${flags.length > 0 ? ` ${flags.join(" ")}` : ""} ${TRACEABILITY}`;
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

function writeReport(report: ConformanceReport, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `${report.requirement_count} requirements, ${report.tested_count} blocking tested, ${report.untested.length} blocking untested\n`,
  );
  for (const id of report.untested) process.stdout.write(`${id}\n`);
  for (const finding of report.findings) {
    if (finding.rule === "untested-requirement") continue;
    process.stdout.write(`${finding.rule}: ${finding.message}\n`);
  }
}

/** Exit 1 when the gate refuses, 2 when the command or the record file is wrong. */
export function checkMain(args: readonly string[], options: CheckOptions): number {
  if (args[0] !== "run" || args.length !== 2) {
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const checkId = args[1] ?? "";
  if (checkId !== TRACEABILITY) {
    process.stderr.write(`unknown check: ${checkId}\n`);
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const root = repoRoot();
  if (root === null) {
    process.stderr.write("ai-eng check: not in a repository\n");
    return 2;
  }
  const loaded = loadRequirements(root);
  if (loaded.issues.length > 0) {
    for (const issue of loaded.issues) process.stderr.write(`${issue}\n`);
    return 2;
  }
  const gateOptions: GateOptions = {
    command: commandOf(options),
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
  writeReport(report, options.json);
  return report.outcome === "pass" ? 0 : 1;
}
