// The check-result record every check emits (design 17.3).
//
// Schema source: `platform-contracts` v1, `schemas/records/check-result.schema.json`
// (commit c59fd9286788be31298bd3de6a26eb9d35c8e5a1, package
// `@arcasiles/platform-contracts` 1.0.0). The package is not published to npm yet, so
// this module mirrors the schema field for field instead of importing generated types;
// `tests/traceability.spec.ts` asserts the emitted record carries exactly the schema's
// required fields and no others. When the package is published, this type is replaced
// by its generated `CheckResult` type and the record must still validate unchanged.

/** The six outcomes a check may report (`schemas/common/check-outcome.schema.json`). */
export type CheckOutcome = "pass" | "fail" | "fixed" | "unverified" | "skipped" | "not_applicable";

/** `CheckFinding` of check-result.schema.json: only `message` is required. */
export type CheckFinding = {
  readonly rule?: string;
  readonly severity?: "error" | "warning" | "info";
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
};

/** `CheckResult` of check-result.schema.json. `reason` is present exactly when the
 *  schema requires it (outcome `skipped`). */
export type CheckResultRecord = {
  readonly schema: "arcasiles.check-result/v1";
  readonly check: string;
  readonly command: string;
  readonly tool: { readonly name: string; readonly version: string };
  readonly outcome: CheckOutcome;
  readonly reason?: string;
  readonly exitCode: number;
  readonly findings: readonly CheckFinding[];
  readonly durationMs: number;
  readonly startedAt: string;
};

/** The schema id of the record, `check-result.schema.json`'s `schema.const`. */
export const CHECK_RESULT_SCHEMA = "arcasiles.check-result/v1";

/** One check-result record, stamped with the tool that wrote it and the moment it
 *  started. `command` is the invocation a reader can re-run verbatim. */
export function checkResultRecord(input: {
  readonly check: string;
  readonly command: string;
  readonly outcome: CheckOutcome;
  readonly exitCode: number;
  readonly findings: readonly CheckFinding[];
  readonly durationMs: number;
  readonly startedAt: string;
  readonly reason?: string;
  readonly toolVersion: string;
}): CheckResultRecord {
  const durationMs = Math.max(0, Math.round(input.durationMs));
  const base = {
    schema: CHECK_RESULT_SCHEMA,
    check: input.check,
    command: input.command,
    tool: { name: "ai-eng", version: input.toolVersion },
    outcome: input.outcome,
    exitCode: input.exitCode,
    findings: input.findings,
    durationMs,
    startedAt: input.startedAt,
  } as const;
  // `skipped` always carries a reason; any other outcome omits the field, because the
  // schema's additionalProperties:false allows it only as the skip's reason.
  if (input.outcome === "skipped") return { ...base, reason: input.reason ?? "no reason given" };
  return base;
}
