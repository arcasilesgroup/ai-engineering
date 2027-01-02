// `ai-eng check run delivery`: what a project's delivery meets, misses or excepts. The rules
// are the pinned catalogue's rules that name kinds of project; the proof is read from the
// project's own files. Written rules guide and never stop a daily change: only `--release`,
// run by a release step, exits 1, and only for a rule that holds a release.

import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import { isProjectKind, PROJECT_KINDS, type ProjectKind } from "../shared-project-kinds.ts";
import { VERSION } from "../version.ts";
import { checkResultRecord, type CheckFinding } from "./check-result.ts";
import { EVIDENCE, readInside, readTree, type Tree, type Verdict, textOf } from "./delivery-evidence.ts";

export const DELIVERY = "delivery";

type DeliveryRule = {
  readonly id: string;
  readonly kinds?: readonly string[];
  readonly "applies-when": string;
  readonly "holds-release"?: boolean;
  readonly "unchecked-because"?: string;
};

export type DeliveryResult = {
  readonly id: string;
  readonly status: Verdict["status"] | "excepted";
  readonly holdsRelease: boolean;
  readonly proof: string;
};

type Exception = { readonly rule: string; readonly reason: string; readonly until?: string; readonly ownerDecision?: string };

const OVERRIDES_PATH = ".ai-engineering/overrides.toml";
const CONFIG_PATH = ".ai-engineering/config.toml";

const table = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
/** A real day written YYYY-MM-DD: `Date.parse` alone reads 31 February as 3 March. */
function dateOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const day = new Date(value);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) ? value : undefined;
}

/** A file's TOML tables; none when it is absent, an error when it cannot be read. */
function tomlOf(root: string, path: string): { doc: Record<string, unknown> } | { error: string } {
  let text: string;
  try {
    text = readInside(root, path);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { doc: {} } : { error: `${path} cannot be read` };
  }
  try {
    return { doc: table(Bun.TOML.parse(text)) };
  } catch {
    return { error: `${path} is not valid TOML` };
  }
}

/** The `[[delivery.except]]` entries that count today, and why each other one does not. */
function readExceptions(root: string, ruleIds: ReadonlySet<string>, today: string): { standing: Map<string, Exception>; warnings: string[] } {
  const standing = new Map<string, Exception>();
  const read = tomlOf(root, OVERRIDES_PATH);
  if ("error" in read) return { standing, warnings: [`${read.error}: no exception counts`] };
  const entries = table(read.doc["delivery"])["except"];
  const warnings: string[] = [];
  for (const value of Array.isArray(entries) ? entries : []) {
    const entry = table(value);
    const rule = textOf(entry["rule"]);
    const reason = textOf(entry["reason"]).trim();
    const until = dateOf(entry["until"]);
    const ownerDecision = dateOf(entry["owner-decision"]);
    const refuse = (why: string) => warnings.push(`the exception for "${rule}" in ${OVERRIDES_PATH} counts for nothing: ${why}`);
    if (!ruleIds.has(rule)) refuse("no delivery rule has that id");
    else if (reason === "") refuse("it gives no reason");
    else if (entry["until"] !== undefined && until === undefined) refuse('until is not a date written "YYYY-MM-DD"');
    else if (until !== undefined && until < today) refuse(`it ended on ${until}`);
    else if (until === undefined && ownerDecision === undefined) refuse('it has no end date (until = "YYYY-MM-DD") and no owner-decision date');
    else standing.set(rule, { rule, reason, ...(until === undefined ? { ownerDecision: ownerDecision! } : { until }) });
  }
  return { standing, warnings };
}

/** The rules read from workflows: one that cannot be parsed may hold what would change a "met". */
const READS_WORKFLOWS = new Set(["supply-chain.ci-hardening", "build.check-time", "release.tested-commit", "release.live-check"]);

function verdictOf(rule: DeliveryRule, tree: Tree): Verdict {
  const evidence = EVIDENCE[rule.id];
  if (evidence !== undefined) {
    const verdict = evidence(tree);
    const broken = [...tree.unreadable].filter((path) => path.startsWith(".github/workflows/"));
    if (verdict.status !== "met" || broken.length === 0 || !READS_WORKFLOWS.has(rule.id)) return verdict;
    return { status: "cannot tell", proof: `${broken.join(", ")} cannot be read, so this is not the whole answer. ${verdict.proof}` };
  }
  return { status: "cannot tell", proof: `no file answers it. ${rule["unchecked-because"] ?? ""}`.trim() };
}

export type DeliveryReport = {
  readonly kind: ProjectKind;
  readonly rulesVersion: string;
  readonly rules: readonly DeliveryResult[];
  readonly notApplicable: readonly string[];
  readonly warnings: readonly string[];
};

export function deliveryReport(root: string, today: string): DeliveryReport | { error: string } {
  const config = tomlOf(root, CONFIG_PATH);
  if ("error" in config) return config;
  const delivery = table(config.doc["delivery"]);
  const kind = delivery["kind"];
  if (!isProjectKind(kind)) {
    const found = kind === undefined ? "names no kind of project" : `names ${JSON.stringify(kind)}, which is not a kind`;
    return { error: `${CONFIG_PATH} ${found}: set kind under [delivery] to ${PROJECT_KINDS.join(", ")}, or run ai-eng init --kind <kind>` };
  }
  const base = table(config.doc["git"])["base"];
  const ceiling = delivery["github-ceiling"];
  const tree = readTree(root, typeof base === "string" ? base : "main", typeof ceiling === "string" && ceiling.trim() !== "" ? ceiling : undefined);
  if ("error" in tree) return tree;
  const ofKind = (catalogue.rules as readonly DeliveryRule[]).filter((rule) => rule.kinds?.includes(kind) === true);
  const isApplicable = (rule: DeliveryRule): boolean => rule["applies-when"] !== "ci.github-actions" || tree.workflows.length > 0;
  const allIds = new Set((catalogue.rules as readonly DeliveryRule[]).filter((rule) => rule.kinds !== undefined).map((rule) => rule.id));
  const { standing, warnings } = readExceptions(root, allIds, today);
  const rules = ofKind.filter(isApplicable).map((rule): DeliveryResult => {
    const verdict = verdictOf(rule, tree);
    const holdsRelease = rule["holds-release"] === true;
    const exception = standing.get(rule.id);
    if (exception === undefined || verdict.status === "met") return { id: rule.id, holdsRelease, ...verdict };
    const term = exception.until === undefined ? `by the owner's decision of ${exception.ownerDecision}` : `until ${exception.until}`;
    return { id: rule.id, holdsRelease, status: "excepted", proof: `${OVERRIDES_PATH}, ${term}: ${exception.reason}` };
  });
  warnings.push(...[...tree.unreadable].sort().map((path) => `${path} is there and cannot be read, so no rule read it`));
  return { kind, rulesVersion: catalogue.version, rules, notApplicable: ofKind.filter((rule) => !isApplicable(rule)).map((rule) => rule.id), warnings };
}

/** The rules that stop a release: holding ones the files do not show as met, unless excepted. */
export const heldBack = (report: DeliveryReport): DeliveryResult[] =>
  report.rules.filter((rule) => rule.holdsRelease && rule.status !== "met" && rule.status !== "excepted");

function writeText(report: DeliveryReport, isRelease: boolean): void {
  const idColumn = Math.max(...report.rules.map((rule) => rule.id.length)) + 2;
  const out = (line: string) => process.stdout.write(`${line}\n`);
  out(`delivery: ${report.kind}, engineering-rules ${report.rulesVersion}`);
  for (const rule of report.rules) out(`${rule.status.padEnd(13)}${rule.id.padEnd(idColumn)}${rule.holdsRelease ? "[holds a release] " : ""}${rule.proof}`);
  if (report.notApplicable.length > 0) out(`not applicable without GitHub Actions: ${report.notApplicable.join(", ")}`);
  for (const warning of report.warnings) out(`warning: ${warning}`);
  const counts = (["met", "missing", "excepted", "cannot tell"] as const).map((status) => `${report.rules.filter((rule) => rule.status === status).length} ${status}`);
  out(`${report.rules.length} rules: ${counts.join(", ")}. "ai-eng rules explain <id>" prints a rule.`);
  if (!isRelease) return;
  const held = heldBack(report);
  out(held.length === 0 ? "release: nothing holds it" : `release: held by ${held.map((rule) => rule.id).join(", ")}. Meet each, or record a dated exception in ${OVERRIDES_PATH}.`);
}

export function runDeliveryCheck(root: string, options: { readonly json: boolean; readonly release: boolean; readonly command: string }): number {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const report = deliveryReport(root, startedAt.slice(0, 10));
  if ("error" in report) {
    process.stderr.write(`ai-eng check run ${DELIVERY}: ${report.error}\n`);
    return 2;
  }
  const held = options.release ? heldBack(report) : [];
  const exitCode = held.length === 0 ? 0 : 1;
  if (!options.json) {
    writeText(report, options.release);
    return exitCode;
  }
  const findings: CheckFinding[] = [
    ...report.rules
      .filter((rule) => rule.status !== "met" && rule.status !== "excepted")
      .map((rule) => ({ rule: rule.id, severity: held.includes(rule) ? ("error" as const) : ("warning" as const), message: `${rule.status}: ${rule.proof}` })),
    ...report.warnings.map((message) => ({ severity: "warning" as const, message })),
  ];
  const record = checkResultRecord({
    check: DELIVERY,
    command: options.command,
    outcome: exitCode === 0 ? "pass" : "fail",
    exitCode,
    findings,
    durationMs: Date.now() - started,
    startedAt,
    toolVersion: VERSION,
  });
  process.stdout.write(`${JSON.stringify({ ...report, record }, null, 2)}\n`);
  return exitCode;
}
