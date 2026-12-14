// `ai-eng check run`: the seeded traceability check. Stages and the other
// refusals are later milestones; this verb answers the one check V0 seeds.

import { repoRoot } from "../env.ts";
import { verbUsage } from "../shared-verbs.ts";
import { citedRequirementIds, loadRequirements, traceabilityReport } from "./traceability.ts";

const TRACEABILITY = "conformance.traceability";

function writeReport(report: ReturnType<typeof traceabilityReport>, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `${report.requirement_count} requirements, ${report.tested_count} blocking tested, ${report.untested.length} blocking untested\n`,
  );
  for (const id of report.untested) process.stdout.write(`${id}\n`);
}

/** Exit 1 when a blocking requirement has no citing test. Exit 2 when the command or the record file is wrong. */
export function checkMain(args: readonly string[], options: { readonly json: boolean }): number {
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
  const report = traceabilityReport(loaded.requirements, citedRequirementIds(root));
  writeReport(report, options.json);
  return report.outcome === "pass" ? 0 : 1;
}
