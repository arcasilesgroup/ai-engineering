// `ai-eng check run hygiene.diff --base <ref>`: the commit hook's added-line scan,
// available to CI against the pull request base. It emits one finding line per
// suppression marker or home-directory path that the change adds.

import { governedRoots } from "../env.ts";
import { overrideActive, readRootOverrides } from "../chain/dialect.ts";
import { isolatedGit } from "../git/run.ts";
import { formatHygieneFinding, scanAddedLines, type HygieneFinding } from "../shared-hygiene.ts";
import { VERSION } from "../version.ts";
import { checkResultRecord, type CheckResultRecord } from "./check-result.ts";

export const HYGIENE_DIFF = "hygiene.diff";
const SAFE_REF = /^[A-Za-z0-9_./~^@{}-]+$/;

export type HygieneDiffReport = {
  readonly check: typeof HYGIENE_DIFF;
  readonly base: string;
  readonly findings: readonly HygieneFinding[];
  readonly excused: boolean;
  readonly outcome: "pass" | "fail";
  readonly record: CheckResultRecord;
};

export type HygieneDiffResult =
  | { readonly ok: true; readonly report: HygieneDiffReport }
  | { readonly ok: false; readonly error: string };

export function runHygieneDiff(root: string, baseRef: string, command: string): HygieneDiffResult {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  if (!SAFE_REF.test(baseRef) || baseRef.startsWith("-")) {
    return { ok: false, error: `base ref ${JSON.stringify(baseRef)} is not a plain git ref` };
  }
  const verify = isolatedGit(root, ["rev-parse", "--verify", `${baseRef}^{commit}`]);
  if (verify.status !== 0) {
    return {
      ok: false,
      error: `cannot resolve base ref ${baseRef}: ${verify.stderr.trim() || `git exited ${verify.status}`}`,
    };
  }
  const baseCommit = verify.stdout.trim();
  const mergeBase = isolatedGit(root, ["merge-base", baseCommit, "HEAD"]);
  const compare = mergeBase.status === 0 && mergeBase.stdout.trim() !== "" ? mergeBase.stdout.trim() : baseCommit;
  const diff = isolatedGit(
    root,
    ["-c", "core.quotePath=false", "diff", "--unified=0", "--no-color", "--no-ext-diff", "--find-renames", compare],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  if (diff.status !== 0) {
    return {
      ok: false,
      error: `cannot read the diff against ${baseRef}: ${diff.stderr.trim() || `git exited ${diff.status}`}`,
    };
  }
  const findings = scanAddedLines(diff.stdout);
  const entries = findings.length === 0 ? [] : readRootOverrides(governedRoots(root)).flatMap((entry) => entry.entries);
  const excused = findings.length > 0 && overrideActive(entries, "no-verify") !== null;
  const outcome = findings.length === 0 || excused ? "pass" : "fail";
  const exitCode = outcome === "pass" ? 0 : 1;
  const record = checkResultRecord({
    check: HYGIENE_DIFF,
    command,
    outcome,
    exitCode,
    findings: findings.map((finding) => ({
      rule: finding.rule,
      severity: excused ? "warning" : "error",
      message: formatHygieneFinding(finding),
      file: finding.file,
      line: finding.line,
    })),
    durationMs: Date.now() - started,
    startedAt,
    toolVersion: VERSION,
  });
  return { ok: true, report: { check: HYGIENE_DIFF, base: baseRef, findings, excused, outcome, record } };
}
