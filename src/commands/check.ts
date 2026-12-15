// `ai-eng check run`: the registered checks. Each check is a command with an
// exit code and a JSON result; the catalogue names every one this binary runs.

import { repoRoot } from "../env.ts";
import { verbUsage } from "../shared-verbs.ts";
import { skillsLint, type SkillsLintReport } from "./skills-lint.ts";
import { citedRequirementIds, loadRequirements, traceabilityReport } from "./traceability.ts";

const TRACEABILITY = "conformance.traceability";
const SKILLS_LINT = "skills.lint";

/** Every check `ai-eng check run` knows, in help order. */
export const CHECK_CATALOGUE = [
  {
    id: TRACEABILITY,
    summary: "names each blocking requirement with no citing test",
  },
  {
    id: SKILLS_LINT,
    summary: "validates every SKILL.md frontmatter, body budget and licence header",
  },
] as const;

function writeTraceabilityReport(report: ReturnType<typeof traceabilityReport>, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `${report.requirement_count} requirements, ${report.tested_count} blocking tested, ${report.untested.length} blocking untested\n`,
  );
  for (const id of report.untested) process.stdout.write(`${id}\n`);
}

function writeSkillsReport(report: SkillsLintReport, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `${report.skill_count} skills, ${report.passing_count} passing, ${report.findings.length} findings\n`,
  );
  for (const finding of report.findings) {
    process.stdout.write(`${finding.file}: ${finding.rule}: ${finding.message}\n`);
  }
}

/** Exit 1 when a check refuses, 2 when the command or the record file is wrong. */
export function checkMain(args: readonly string[], options: { readonly json: boolean }): number {
  if (args[0] !== "run" || args.length !== 2) {
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const checkId = args[1] ?? "";
  if (!CHECK_CATALOGUE.some((entry) => entry.id === checkId)) {
    process.stderr.write(`unknown check: ${checkId}\n`);
    process.stderr.write(`${verbUsage("check")}\n`);
    return 2;
  }
  const root = repoRoot();
  if (root === null) {
    process.stderr.write("ai-eng check: not in a repository\n");
    return 2;
  }
  if (checkId === SKILLS_LINT) {
    const report = skillsLint(root);
    writeSkillsReport(report, options.json);
    return report.outcome === "pass" ? 0 : 1;
  }
  const loaded = loadRequirements(root);
  if (loaded.issues.length > 0) {
    for (const issue of loaded.issues) process.stderr.write(`${issue}\n`);
    return 2;
  }
  const report = traceabilityReport(loaded.requirements, citedRequirementIds(root));
  writeTraceabilityReport(report, options.json);
  return report.outcome === "pass" ? 0 : 1;
}
