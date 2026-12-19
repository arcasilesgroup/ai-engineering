// conformance.traceability, design 26.3: the seven refusals, the design lock and the
// seeded set. Every refusal has one planted fixture that turns it red, and the seeded
// fixture passes. The record shape is asserted field by field against platform-contracts
// v1 (`schemas/records/check-result.schema.json`).
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { checkMain, type CheckOptions } from "../src/commands/check.ts";
import { CHECK_RESULT_SCHEMA, type CheckResultRecord } from "../src/commands/check-result.ts";
import { loadRequirements, scanTestSource } from "../src/commands/traceability.ts";
import { runTraceabilityGate, type ConformanceReport, type GateFinding } from "../src/commands/traceability-gate.ts";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");

type Files = Record<string, string>;

const DESIGN = [
  "# v6 design (traceability fixture)",
  "",
  "## 7. The pipeline",
  "### 7.2 The eight stages",
  "",
  "## 22. Decisions",
  "| DV31 | who runs stage 5 |",
  "| DV37 | the traceability gate |",
  "",
  "## 26. Conformance",
  "### 26.2 The four layers",
  "### 26.3 L1: traceability",
  "",
].join("\n");

const REQUIREMENT = {
  id: "REQ-FIX-001",
  statement: "A blocking sentence the fixture proves.",
  level: "blocking",
  source: { sections: ["7.2"], decisions: [], tests: [] },
  checked_by: [],
  applies_to: ["ai-engineering"],
  since: "6.0.0",
};

const ADVISORY = {
  ...REQUIREMENT,
  id: "REQ-FIX-002",
  statement: "An advisory sentence no test cites.",
  level: "advisory",
};

const CITES_FIX = 'test("[REQ-FIX-001] the fixture proves its sentence", () => {});\n';
const DESIGN_HASH = createHash("sha256").update(DESIGN).digest("hex");

function designFiles(design = DESIGN): Files {
  const sha256 = createHash("sha256").update(design).digest("hex");
  return {
    "docs/v6/design.md": design,
    "spec/design.lock": `${JSON.stringify({ path: "docs/v6/design.md", algorithm: "sha256", sha256 }, null, 2)}\n`,
  };
}

function requirementFile(requirements: readonly unknown[]): string {
  return `${JSON.stringify({ requirements }, null, 2)}\n`;
}

function seededFiles(overrides: Files = {}, requirements: readonly unknown[] = [REQUIREMENT]): Files {
  return {
    ...designFiles(),
    "spec/requirements.json": requirementFile(requirements),
    "tests/fixture.spec.ts": CITES_FIX,
    ...overrides,
  };
}

function writeTree(root: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** A plain fixture checkout: a `.git` marker plus the files, with no repository history. */
function checkout(files: Files): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-"));
  writeTree(root, { ".git": "", ...files });
  return root;
}

function gitRun(cwd: string, args: readonly string[]): void {
  const done = spawnSync(
    "git",
    ["-c", "user.name=Traceability Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
  );
  if (done.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${done.stderr}`);
}

/** A fixture repository with a base commit and a head commit, so --base has history. */
function gitCheckout(base: Files, head: Files, removed: readonly string[] = []): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-git-"));
  writeTree(root, base);
  gitRun(root, ["init", "-q"]);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "base"]);
  for (const path of removed) rmSync(join(root, path), { force: true });
  writeTree(root, head);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "head"]);
  return root;
}

function inProcess(cwd: string, args: readonly string[], options: CheckOptions): { status: number; stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const writeOut = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  const previousCwd = process.cwd();
  process.stdout.write = ((chunk: unknown) => (out.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => (err.push(String(chunk)), true)) as typeof process.stderr.write;
  try {
    process.chdir(cwd);
    return { status: checkMain(args, options), stdout: out.join(""), stderr: err.join("") };
  } finally {
    process.chdir(previousCwd);
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

/** Run the gate on a fixture through checkMain and return its parsed report. */
function runGate(root: string, options: Partial<CheckOptions> = {}): { status: number; report: ConformanceReport; stderr: string } {
  const run = inProcess(root, ["run", "conformance.traceability"], { json: true, ...options });
  expect(run.stderr).toBe("");
  const report = JSON.parse(run.stdout) as ConformanceReport;
  expect(run.status).toBe(report.outcome === "pass" ? 0 : 1);
  return { status: run.status, report, stderr: run.stderr };
}

function withFixture(
  files: Files,
  assertion: (root: string) => void,
): void {
  const root = checkout(files);
  try {
    assertion(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function withGitFixture(base: Files, head: Files, assertion: (root: string) => void, removed: readonly string[] = []): void {
  const root = gitCheckout(base, head, removed);
  try {
    assertion(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

type Divergence = {
  readonly ancestor: Files;
  readonly onBase: Files;
  readonly onHead: Files;
  readonly baseRemoved?: readonly string[];
  readonly headRemoved?: readonly string[];
};

/** Ancestor, then the base tip and the branch each commit their own files. `main` is the base ref. */
function divergedCheckout(divergence: Divergence): { readonly root: string; readonly baseRef: string } {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-diverged-"));
  writeTree(root, divergence.ancestor);
  gitRun(root, ["init", "-q", "-b", "main"]);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "ancestor"]);
  gitRun(root, ["branch", "feature"]);
  for (const path of divergence.baseRemoved ?? []) rmSync(join(root, path), { force: true });
  writeTree(root, divergence.onBase);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "base tip"]);
  gitRun(root, ["checkout", "-q", "feature"]);
  for (const path of divergence.headRemoved ?? []) rmSync(join(root, path), { force: true });
  writeTree(root, divergence.onHead);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "feature"]);
  return { root, baseRef: "main" };
}

function withDivergedFixture(divergence: Divergence, assertion: (root: string, baseRef: string) => void): void {
  const { root, baseRef } = divergedCheckout(divergence);
  try {
    assertion(root, baseRef);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Two root commits with the same tree and no common ancestor. HEAD is `feature`; `main` is the base ref. */
function unrelatedHistories(): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-unrelated-"));
  writeTree(root, seededFiles());
  gitRun(root, ["init", "-q", "-b", "main"]);
  gitRun(root, ["add", "-A"]);
  gitRun(root, ["commit", "-q", "-m", "main root"]);
  gitRun(root, ["checkout", "-q", "--orphan", "feature"]);
  gitRun(root, ["commit", "-q", "-m", "feature root"]);
  return root;
}

function rulesOf(report: ConformanceReport): string[] {
  return report.findings.map((finding) => finding.rule);
}

function findingsOf(report: ConformanceReport, rule: string): GateFinding[] {
  return report.findings.filter((finding) => finding.rule === rule);
}

function eng(cwd: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const home = mkdtempSync(join(tmpdir(), "ai-eng-check-home-"));
  const run = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
    timeout: 20_000,
  });
  rmSync(home, { recursive: true, force: true });
  return {
    status: run.status,
    stdout: stripVTControlCharacters(run.stdout ?? ""),
    stderr: stripVTControlCharacters(run.stderr ?? ""),
  };
}

// platform-contracts v1, schemas/records/check-result.schema.json: the required fields,
// the outcome enum and the finding keys. The emitted record must match this and nothing
// else, because the schema sets additionalProperties: false.
const RECORD_KEYS = ["check", "command", "durationMs", "exitCode", "findings", "outcome", "schema", "startedAt", "tool"] as const;
const OUTCOMES = new Set(["pass", "fail", "fixed", "unverified", "skipped", "not_applicable"]);
const FINDING_KEYS = new Set(["rule", "severity", "message", "file", "line", "column"]);

function expectRecordShape(record: CheckResultRecord, check: string): void {
  expect(Object.keys(record).sort()).toEqual([...RECORD_KEYS].sort());
  expect(record.schema).toBe(CHECK_RESULT_SCHEMA);
  expect(record.check).toBe(check);
  expect(record.command.startsWith("ai-eng check run")).toBe(true);
  expect(Object.keys(record.tool).sort()).toEqual(["name", "version"]);
  expect(record.tool.name).toBe("ai-eng");
  expect(record.tool.version.length).toBeGreaterThan(0);
  expect(OUTCOMES.has(record.outcome)).toBe(true);
  expect(Number.isInteger(record.exitCode)).toBe(true);
  expect(Number.isInteger(record.durationMs)).toBe(true);
  expect(record.durationMs).toBeGreaterThanOrEqual(0);
  expect(record.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
  for (const finding of record.findings) {
    expect(finding.message.length).toBeGreaterThan(0);
    for (const key of Object.keys(finding)) expect(FINDING_KEYS.has(key)).toBe(true);
  }
}

describe("conformance.traceability: the seeded set passes", () => {
  test("[REQ-CONF-003] a seeded set where every blocking requirement has a citing test passes", () => {
    withFixture(seededFiles({}, [REQUIREMENT, ADVISORY]), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(0);
      expect(report.outcome).toBe("pass");
      expect(report.findings).toEqual([]);
      expect(report.requirement_count).toBe(2);
      expect(report.blocking_count).toBe(1);
      expect(report.tested_count).toBe(1);
      expect(report.untested).toEqual([]);
      expect(report.unverified_count).toBe(0);
      expect(report.unverified).toEqual([]);
      expect(report.orphans).toEqual([]);
      expect(report.coverage_scope).toBe("all");
      expect(report.design).toEqual({ path: "docs/v6/design.md", sha256: DESIGN_HASH, outcome: "match" });
      expectRecordShape(report.record, "conformance.traceability");
      expect(report.record.outcome).toBe("pass");
      expect(report.record.exitCode).toBe(0);
      expect(report.record.findings).toEqual([]);

      const artifact = JSON.parse(readFileSync(join(root, ".ai-engineering", "cache", "conformance.json"), "utf8")) as ConformanceReport;
      expect(artifact).toEqual(report);
    });
  });

  test("[REQ-CONF-003] an unverified requirement is reported honestly and never counted as tested or refused", () => {
    const pending = { ...REQUIREMENT, id: "REQ-FIX-003", statement: "A sentence whose check cannot run yet.", level: "unverified" };
    withFixture(seededFiles({}, [REQUIREMENT, pending]), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(0);
      expect(report.outcome).toBe("pass");
      expect(report.blocking_count).toBe(1);
      expect(report.tested_count).toBe(1);
      expect(report.untested).toEqual([]);
      expect(report.unverified_count).toBe(1);
      expect(report.unverified).toEqual(["REQ-FIX-003"]);
      expect(report.findings).toEqual([]);
    });
  });

  test("[REQ-CONF-003] the real seeded spec/requirements.json passes a full-scope run and reports its unverified count", () => {
    const expectedUnverified = [
      "REQ-COMP-001",
      "REQ-COMP-002",
      "REQ-DEC-011",
      "REQ-DEC-031",
      "REQ-DEC-032",
      "REQ-DEC-033",
      "REQ-DEC-040",
      "REQ-PERF-004",
      "REQ-PIPE-001",
      "REQ-PIPE-002",
      "REQ-PIPE-007",
      "REQ-PIPE-008",
      "REQ-PIPE-009",
      "REQ-PIPE-010",
      "REQ-RULE-001",
      "REQ-RULE-004",
      "REQ-SEC-001",
      "REQ-SEC-002",
      "REQ-SEC-003",
      "REQ-SEC-004",
    ];
    const loaded = loadRequirements(ROOT);
    const { report } = runTraceabilityGate(ROOT);
    expect(loaded.issues).toEqual([]);
    expect(loaded.requirements).toHaveLength(28);
    expect(expectedUnverified).toHaveLength(20);
    expect(report.outcome).toBe("pass");
    expect(report.findings).toEqual([]);
    expect(report.requirement_count).toBe(28);
    expect(report.blocking_count).toBe(8);
    expect(report.tested_count).toBe(8);
    expect(report.untested).toEqual([]);
    expect(report.unverified_count).toBe(20);
    expect(report.unverified).toEqual(expectedUnverified);
  });

  test("--out writes the artefact where it is told and the command records itself", () => {
    withFixture(seededFiles(), (root) => {
      const out = join(root, "proof", "conformance.json");
      const run = inProcess(root, ["run", "conformance.traceability"], { json: true, out });
      expect(run.status).toBe(0);
      const artifact = JSON.parse(readFileSync(out, "utf8")) as ConformanceReport;
      expect(artifact.outcome).toBe("pass");
      expect(artifact.record.command).toContain(`--out ${out}`);
      expect(artifact.record.command).toContain("conformance.traceability");
    });
  });
});

describe("conformance.traceability: the seven refusals", () => {
  test("[REQ-CONF-003] refusal 1: a blocking requirement with no citing test fails and is named", () => {
    withFixture(seededFiles({ "tests/fixture.spec.ts": 'test("covers something else", () => {});\n' }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.outcome).toBe("fail");
      expect(report.untested).toEqual(["REQ-FIX-001"]);
      expect(report.tested_count).toBe(0);
      const findings = findingsOf(report, "untested-requirement");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("REQ-FIX-001");
      expect(report.record.outcome).toBe("fail");
      expect(report.record.exitCode).toBe(1);
    });
  });

  test("[REQ-DEC-037] refusal 1 refuses a merge when a blocking requirement loses its test, while an uncited advisory one passes", () => {
    withFixture(seededFiles({}, [REQUIREMENT, ADVISORY]), (root) => {
      expect(runGate(root).status).toBe(0);
    });
    withFixture(seededFiles({ "tests/fixture.spec.ts": "// no test at all\n" }, [REQUIREMENT, ADVISORY]), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
  });

  test("[REQ-CONF-003] refusal 2: a test citing an unknown requirement id is an orphan and fails", () => {
    const tests = `${CITES_FIX}test("[REQ-NOPE-001] an orphan proof", () => {});\n`;
    withFixture(seededFiles({ "tests/orphan.spec.ts": tests }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.orphans).toEqual(["REQ-NOPE-001"]);
      const findings = findingsOf(report, "unknown-requirement");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("REQ-NOPE-001");
      expect(findings[0]?.file).toBe("tests/orphan.spec.ts");
      expect(findings[0]?.line).toBe(2);
    });
  });

  test("[REQ-CONF-003] refusal 2: an unknown id is reported even when the real requirement is covered", () => {
    const tests = `${CITES_FIX}test("[REQ-GHOST-999] typo", () => {});\n`;
    withFixture(seededFiles({ "tests/typo.spec.ts": tests }), (root) => {
      const { report } = runGate(root);
      expect(report.untested).toEqual([]);
      expect(report.orphans).toEqual(["REQ-GHOST-999"]);
      expect(rulesOf(report)).toEqual(["unknown-requirement"]);
    });
  });

  test("[REQ-CONF-003] refusal 3: a skipped citation with no recorded reason fails", () => {
    const tests = `${CITES_FIX}test.skip("[REQ-FIX-001] skipped proof", () => {});\n`;
    withFixture(seededFiles({ "tests/skipped.spec.ts": tests }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.untested).toEqual([]);
      const findings = findingsOf(report, "unrecorded-skip");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("skipped");
      expect(findings[0]?.message).toContain("REQ-FIX-001");
      expect(findings[0]?.file).toBe("tests/skipped.spec.ts");
      expect(findings[0]?.line).toBe(2);
    });
  });

  test("[REQ-CONF-003] refusal 3: todo, skipIf, todoIf and their it forms are refused without a reason", () => {
    const forms = [
      'test.todo("[REQ-FIX-001] todo proof");',
      'it.todo("[REQ-FIX-001] it todo proof");',
      'test.skip("[REQ-FIX-001] skip proof", () => {});',
      'it.skip("[REQ-FIX-001] it skip proof", () => {});',
      'test.skipIf(true)("[REQ-FIX-001] skipIf proof", () => {});',
      'it.skipIf(true)("[REQ-FIX-001] it skipIf proof", () => {});',
      'test.todoIf(true)("[REQ-FIX-001] todoIf proof", () => {});',
      'it.todoIf(true)("[REQ-FIX-001] it todoIf proof", () => {});',
    ];
    const tests = `${CITES_FIX}${forms.join("\n")}\n`;
    withFixture(seededFiles({ "tests/skipped-forms.spec.ts": tests }), (root) => {
      const { report } = runGate(root);
      expect(findingsOf(report, "unrecorded-skip")).toHaveLength(forms.length);
    });
  });

  test("[REQ-CONF-003] refusal 3: a skipped citation with a recorded reason is not refused, but never counts as coverage", () => {
    const tests = `${CITES_FIX}test.skip("[REQ-FIX-001] skipped proof reason: tracked in #12", () => {});\n`;
    withFixture(seededFiles({ "tests/skipped.spec.ts": tests }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(0);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
    });
    const onlySkipped = 'test.skip("[REQ-FIX-001] skipped proof", () => {}); // reason: waiting on the API\n';
    withFixture(seededFiles({ "tests/fixture.spec.ts": onlySkipped }), (root) => {
      const { report } = runGate(root);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
  });

  test("[REQ-CONF-003] refusal 3: a not_applicable citation without a reason fails, and with one it passes", () => {
    const missing = `${CITES_FIX}test("[REQ-FIX-001] [not_applicable] needs a browser", () => {});\n`;
    withFixture(seededFiles({ "tests/not-applicable.spec.ts": missing }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      const findings = findingsOf(report, "unrecorded-skip");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("not_applicable");
    });
    const recorded = `${CITES_FIX}test("[REQ-FIX-001] [not_applicable: applies only to a browser]", () => {});\n`;
    withFixture(seededFiles({ "tests/not-applicable.spec.ts": recorded }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(0);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 3: an unverified citation without a reason fails, and with one it passes", () => {
    const missing = `${CITES_FIX}test("[REQ-FIX-001] [unverified] no harness yet", () => {});\n`;
    withFixture(seededFiles({ "tests/unverified.spec.ts": missing }), (root) => {
      expect(findingsOf(runGate(root).report, "unrecorded-skip")).toHaveLength(1);
    });
    const recorded = `${CITES_FIX}test("[REQ-FIX-001] [unverified: no harness yet]", () => {});\n`;
    withFixture(seededFiles({ "tests/unverified.spec.ts": recorded }), (root) => {
      expect(findingsOf(runGate(root).report, "unrecorded-skip")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 3: an inline reason on one skipped test does not excuse the next", () => {
    const tests = [
      CITES_FIX.trimEnd(),
      'test.skip("[REQ-FIX-001] a", () => {}); // reason: tracked in #7',
      'test.skip("[REQ-FIX-001] b", () => {});',
      "// reason: waiting on the API",
      'test.skip("[REQ-FIX-001] c", () => {});',
      "",
    ].join("\n");
    withFixture(seededFiles({ "tests/skipped.spec.ts": tests }), (root) => {
      const findings = findingsOf(runGate(root).report, "unrecorded-skip");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("skipped");
      expect(findings[0]?.line).toBe(3);
    });
  });

  test("[REQ-CONF-003] refusal 3: conditional test modifiers and skipped suites fail without a reason", () => {
    const conditional = [
      'test.if(false)("[REQ-FIX-001] if", () => {});',
      'test.runIf(false)("[REQ-FIX-001] runIf", () => {});',
      'test.onlyIf(false)("[REQ-FIX-001] onlyIf", () => {});',
      "",
    ].join("\n");
    withFixture(seededFiles({ "tests/fixture.spec.ts": conditional }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(findingsOf(report, "unrecorded-skip")).toHaveLength(3);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
    const suite = [
      'describe.skipIf(true)("skipped suite", () => {',
      '  test("[REQ-FIX-001] guarded", () => {});',
      "});",
      "",
    ].join("\n");
    withFixture(seededFiles({ "tests/fixture.spec.ts": suite }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(findingsOf(report, "unrecorded-skip")).toHaveLength(1);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
  });

  test("[REQ-CONF-003] refusal 3: xdescribe hides no coverage, whether or not the disabled suite records a reason", () => {
    const withoutReason = [
      'xdescribe("[REQ-FIX-001] disabled suite", () => {',
      '  test("[REQ-FIX-001] inside xdescribe", () => {});',
      "});",
      "",
    ].join("\n");
    withFixture(seededFiles({ "tests/fixture.spec.ts": withoutReason }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(findingsOf(report, "unrecorded-skip")).toHaveLength(1);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
    const withReason = [
      'xdescribe("[REQ-FIX-001] disabled suite", () => {',
      '  test("[REQ-FIX-001] inside xdescribe", () => {}); // reason: waits on the browser harness',
      "});",
      "",
    ].join("\n");
    withFixture(seededFiles({ "tests/fixture.spec.ts": withReason }), (root) => {
      const { report } = runGate(root);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
  });

  test("[REQ-CONF-003] refusal 3: xit and xtest are skipped forms and never count as coverage", () => {
    for (const [form, source] of [
      ["xit", 'xit("[REQ-FIX-001] xit proof", () => {});\n'],
      ["xtest", 'xtest("[REQ-FIX-001] xtest proof", () => {});\n'],
    ] as const) {
      withFixture(seededFiles({ "tests/fixture.spec.ts": source }), (root) => {
        const { status, report } = runGate(root);
        expect(status, form).toBe(1);
        expect(findingsOf(report, "unrecorded-skip"), form).toHaveLength(1);
        expect(report.untested, form).toEqual(["REQ-FIX-001"]);
      });
    }
  });

  test("[REQ-CONF-003] refusal 3: test.failing is unverified, never active coverage", () => {
    const withoutReason = 'test.failing("[REQ-FIX-001] expected to fail", () => {});\n';
    withFixture(seededFiles({ "tests/fixture.spec.ts": withoutReason }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
      const findings = findingsOf(report, "unrecorded-skip");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("unverified");
    });
    const withReason = 'test.failing("[REQ-FIX-001] expected to fail reason: tracked in #42", () => {});\n';
    withFixture(seededFiles({ "tests/fixture.spec.ts": withReason }), (root) => {
      const { report } = runGate(root);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
      expect(report.untested).toEqual(["REQ-FIX-001"]);
    });
  });

  test("[REQ-CONF-003] refusal 3: marker-like prose in a title does not change a test's state", () => {
    const tests = 'test("[REQ-FIX-001] prose mentions [skipped] and [unverified] and [not_applicable]", () => {});\n';
    withFixture(seededFiles({ "tests/fixture.spec.ts": tests }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(0);
      expect(findingsOf(report, "unrecorded-skip")).toEqual([]);
      expect(report.untested).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 4: a requirement citing a missing design section or decision fails", () => {
    const requirement = {
      ...REQUIREMENT,
      source: { sections: ["7.2", "99.9"], decisions: ["DV37", "DV999"], tests: [] },
    };
    withFixture(seededFiles({}, [requirement]), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      const findings = findingsOf(report, "missing-source");
      expect(findings).toHaveLength(2);
      expect(findings.map((finding) => finding.message).join(" ")).toContain("99.9");
      expect(findings.map((finding) => finding.message).join(" ")).toContain("DV999");
    });
    const valid = { ...REQUIREMENT, source: { sections: ["7.2"], decisions: ["DV37"], tests: [] } };
    withFixture(seededFiles({}, [valid]), (root) => {
      expect(runGate(root).status).toBe(0);
    });
  });

  test("[REQ-CONF-003] refusal 5: a changed file that no task record lists fails", () => {
    const task = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    const base = seededFiles({
      "spec/tasks/V9-01.json": task,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "src/allowed.ts": "export const allowed = 2;\n",
      "src/forbidden.ts": "export const forbidden = true;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      expect(report.coverage_scope).toBe("task");
      expect(report.task).toBe("V9-01");
      expect(report.base).toBe("HEAD~1");
      expect(report.untested).toEqual([]);
      const findings = findingsOf(report, "uncovered-file");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("src/forbidden.ts");
    });
  });

  test("[REQ-CONF-003] refusal 5: a changed file the open task declares passes", () => {
    const task = taskRecord({ outputsFiles: ["src/allowed.ts", "src/soon.ts"] });
    const base = seededFiles({
      "spec/tasks/V9-01.json": task,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "src/allowed.ts": "export const allowed = 2;\n",
      "src/soon.ts": "export const soon = true;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: a PR cannot widen its own task inputs.files against the base task record", () => {
    const baseTask = taskRecord({ inputsFiles: ["spec/requirements.json", "tests/"], outputsFiles: ["src/allowed.ts"] });
    const headTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/", "src/elsewhere/"],
      outputsFiles: ["src/allowed.ts"],
    });
    const base = seededFiles({
      "spec/tasks/V9-01.json": baseTask,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "src/elsewhere/evil.ts": "export const evil = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const widened = findingsOf(report, "widened-task-scope");
      expect(widened).toHaveLength(1);
      expect(widened[0]?.message).toContain("inputs.files");
      expect(widened[0]?.message).toContain("src/elsewhere/");
      expect(findingsOf(report, "uncovered-file").some((item) => item.message.includes("src/elsewhere/evil.ts"))).toBe(true);
    });
  });

  test("[REQ-CONF-003] refusal 5: an added task output is a widened scope and cannot authorize its own file", () => {
    const baseTask = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    const headTask = taskRecord({ outputsFiles: ["src/allowed.ts", "src/commands/"] });
    const base = seededFiles({
      "spec/tasks/V9-01.json": baseTask,
      "src/allowed.ts": "export const allowed = 1;\n",
      "src/commands/check.ts": "export const check = 1;\n",
    });
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "src/commands/evil.ts": "export const evil = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const widened = findingsOf(report, "widened-task-scope");
      expect(widened).toHaveLength(1);
      expect(widened[0]?.message).toContain("outputs.files");
      expect(widened[0]?.message).toContain("src/commands/");
      expect(findingsOf(report, "uncovered-file").some((item) => item.message.includes("src/commands/evil.ts"))).toBe(true);
      expect(findingsOf(report, "unallowed-growth")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: an added task output already allowed by the base task is not a widening", () => {
    const baseTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/"],
      outputsFiles: ["src/allowed.ts"],
    });
    const headTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/"],
      outputsFiles: ["src/allowed.ts", "tests/**"],
    });
    const base = seededFiles({
      "spec/tasks/V9-01.json": baseTask,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "tests/fixture.spec.ts": `${CITES_FIX}// changed\n`,
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "widened-task-scope")).toEqual([]);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: an added input pattern already covered by a base pattern is not a widening", () => {
    const cases = [
      { baseInputs: ["spec/requirements.json", "tests/"], extra: "tests/fixture.spec.ts", file: "tests/fixture.spec.ts", content: `${CITES_FIX}// changed\n` },
      { baseInputs: ["spec/requirements.json", "tests/"], extra: "tests/**", file: "tests/fixture.spec.ts", content: `${CITES_FIX}// changed\n` },
      { baseInputs: ["spec/requirements.json", "tests/", "skills/*/SKILL.md"], extra: "skills/foo*/SKILL.md", file: "skills/foobar/SKILL.md", content: "name: foobar\n" },
      { baseInputs: ["spec/requirements.json", "tests/", "skills/*"], extra: "skills/demo*", file: "skills/demox", content: "demo\n" },
      { baseInputs: ["spec/requirements.json", "tests/", "src/*.ts"], extra: "src/example*.ts", file: "src/example.ts", content: "export const example = 1;\n" },
      { baseInputs: ["spec/requirements.json", "tests/"], extra: "src/allowed.ts", file: "src/allowed.ts", content: "export const allowed = 2;\n" },
    ];
    for (const item of cases) {
      const baseTask = taskRecord({ inputsFiles: item.baseInputs, outputsFiles: ["src/allowed.ts"] });
      const headTask = taskRecord({
        inputsFiles: [...item.baseInputs, item.extra],
        outputsFiles: ["src/allowed.ts"],
      });
      const base = seededFiles({
        "spec/tasks/V9-01.json": baseTask,
        "src/allowed.ts": "export const allowed = 1;\n",
      });
      const head = {
        "spec/tasks/V9-01.json": headTask,
        [item.file]: item.content,
      };
      withGitFixture(base, head, (root) => {
        const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
        expect(status, item.extra).toBe(0);
        expect(findingsOf(report, "widened-task-scope"), item.extra).toEqual([]);
        expect(findingsOf(report, "uncovered-file"), item.extra).toEqual([]);
      });
    }
  });

  test("[REQ-CONF-003] refusal 5: an exact added input pattern that admits deeper files than a base glob is a widening", () => {
    const baseTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/", "skills/*/SKILL.md"],
      outputsFiles: ["src/allowed.ts"],
    });
    const headTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/", "skills/*/SKILL.md", "skills/foo/SKILL.md"],
      outputsFiles: ["src/allowed.ts"],
    });
    const base = seededFiles({
      "spec/tasks/V9-01.json": baseTask,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "skills/foo/SKILL.md/payload.ts": "export const payload = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const widened = findingsOf(report, "widened-task-scope");
      expect(widened).toHaveLength(1);
      expect(widened[0]?.message).toContain("skills/foo/SKILL.md");
      expect(findingsOf(report, "uncovered-file").some((item) => item.message.includes("skills/foo/SKILL.md/payload.ts"))).toBe(true);
    });
  });

  test("[REQ-CONF-003] refusal 5: an added input pattern covered by a base spec_id's checked_by test is not a widening", () => {
    const requirement = { ...REQUIREMENT, checked_by: ["test:docs/proof.md"] };
    const baseTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/"],
      outputsFiles: ["src/allowed.ts"],
      specIds: ["REQ-FIX-001"],
    });
    const headTask = taskRecord({
      inputsFiles: ["spec/requirements.json", "tests/", "docs/proof.md"],
      outputsFiles: ["src/allowed.ts"],
      specIds: ["REQ-FIX-001"],
    });
    const base = seededFiles(
      {
        "spec/tasks/V9-01.json": baseTask,
        "src/allowed.ts": "export const allowed = 1;\n",
      },
      [requirement],
    );
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "docs/proof.md": "proof\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "widened-task-scope")).toEqual([]);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: a head checked_by addition is a widened scope and cannot authorize files", () => {
    const requirement = { ...REQUIREMENT, checked_by: [] as string[] };
    const widenedRequirement = { ...requirement, checked_by: ["test:**"] };
    const baseTask = taskRecord({ specIds: ["REQ-FIX-001"] });
    const base = seededFiles(
      {
        "spec/tasks/V9-01.json": baseTask,
        "src/allowed.ts": "export const allowed = 1;\n",
      },
      [requirement],
    );
    const head = {
      "spec/requirements.json": requirementFile([widenedRequirement]),
      "src/anything.ts": "export const anything = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const widened = findingsOf(report, "widened-task-scope");
      expect(widened).toHaveLength(1);
      expect(widened[0]?.message).toContain("checked_by");
      expect(widened[0]?.message).toContain("test:**");
      expect(findingsOf(report, "uncovered-file").some((item) => item.message.includes("src/anything.ts"))).toBe(true);
    });
  });

  test("[REQ-CONF-003] refusal 5: a task record whose id mismatches its file cannot authorize another task", () => {
    const base = seededFiles({ "src/allowed.ts": "export const allowed = 1;\n" });
    const head = {
      "spec/tasks/V9-01.json": taskRecord({ id: "V9-02", inputsFiles: [], outputsFiles: [] }),
      "spec/tasks/V9-02.json": taskRecord({ id: "V9-02", inputsFiles: [], outputsFiles: [] }),
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      expect(findingsOf(report, "missing-task")).toHaveLength(1);
      expect(report.task).toBeNull();
    });
  });

  test("[REQ-CONF-003] refusal 5: a task record added only in head may land alone", () => {
    const base = seededFiles({ "src/allowed.ts": "export const allowed = 1;\n" });
    const head = { "spec/tasks/V9-01.json": taskRecord() };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(report.findings).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: a new task record with its code in the same change passes", () => {
    const base = seededFiles({ "src/allowed.ts": "export const allowed = 1;\n" });
    const head = {
      "spec/tasks/V9-01.json": taskRecord({
        inputsFiles: ["spec/requirements.json", "tests/", "src/extra.ts"],
        outputsFiles: ["src/allowed.ts", "src/soon.ts"],
      }),
      "src/extra.ts": "export const extra = 1;\n",
      "src/allowed.ts": "export const allowed = 2;\n",
      "src/soon.ts": "export const soon = true;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "widened-task-scope")).toEqual([]);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: a new task record with one unlisted file fails and names it", () => {
    const base = seededFiles({ "src/allowed.ts": "export const allowed = 1;\n" });
    const head = {
      "spec/tasks/V9-01.json": taskRecord({
        inputsFiles: ["spec/requirements.json", "tests/"],
        outputsFiles: ["src/allowed.ts"],
      }),
      "src/allowed.ts": "export const allowed = 2;\n",
      "src/unlisted.ts": "export const unlisted = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const uncovered = findingsOf(report, "uncovered-file");
      expect(uncovered).toHaveLength(1);
      expect(uncovered[0]?.message).toContain("src/unlisted.ts");
    });
  });

  test("[REQ-CONF-003] refusal 5: a new task record cannot authorize a test path its requirement adds in the same change", () => {
    const requirement = { ...REQUIREMENT, checked_by: [] as string[] };
    const widenedRequirement = { ...requirement, checked_by: ["test:tests/self-added.spec.ts"] };
    const base = seededFiles({}, [requirement]);
    const head = {
      "spec/tasks/V9-01.json": taskRecord({ specIds: ["REQ-FIX-001"], inputsFiles: ["spec/requirements.json"], outputsFiles: [] }),
      "spec/requirements.json": requirementFile([widenedRequirement]),
      "tests/self-added.spec.ts": 'test("[REQ-FIX-001] self added", () => {});\n',
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const uncovered = findingsOf(report, "uncovered-file");
      expect(uncovered.some((item) => item.message.includes("tests/self-added.spec.ts"))).toBe(true);
    });
  });

  test("[REQ-CONF-003] refusal 5: a head-only task record's outputs authorize its own changed file", () => {
    const base = seededFiles({ "src/allowed.ts": "export const allowed = 1;\n" });
    const head = {
      "spec/tasks/V9-01.json": taskRecord({ inputsFiles: [], outputsFiles: ["src/allowed.ts"] }),
      "src/allowed.ts": "export const allowed = 2;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: a head-only task record's spec_ids authorize the base requirement's test path", () => {
    const requirement = { ...REQUIREMENT, checked_by: ["test:tests/authorized.spec.ts"] };
    const base = seededFiles({}, [requirement]);
    const head = {
      "spec/tasks/V9-01.json": taskRecord({ specIds: ["REQ-FIX-001"], inputsFiles: [], outputsFiles: [] }),
      "tests/authorized.spec.ts": 'test("[REQ-FIX-001] authorized", () => {});\n',
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "uncovered-file")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 5: widening a task record on main still fails and names the way out", () => {
    const baseTask = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    const headTask = taskRecord({ outputsFiles: ["src/allowed.ts", "src/extra.ts"] });
    const base = seededFiles({
      "spec/tasks/V9-01.json": baseTask,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = {
      "spec/tasks/V9-01.json": headTask,
      "src/extra.ts": "export const extra = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      const widened = findingsOf(report, "widened-task-scope");
      expect(widened).toHaveLength(1);
      expect(widened[0]?.message.endsWith("a follow-up brings a new record with a longer id")).toBe(true);
    });
  });

  test("[REQ-CONF-003] refusal 6: an undeclared public command, flag or schema fails", () => {
    const verbs = [
      "export const VERBS = [",
      "  {",
      '    verb: "check",',
      '    usage: "ai-eng check run [--json] <check-id>",',
      "    flags: [",
      '      { flag: "--json", helps: "print the report as JSON" },',
      "    ],",
      "  },",
      "];",
      "",
    ].join("\n");
    const contracts = (commands: Record<string, string[]>, schemas: string[]): string =>
      `${JSON.stringify({ source: { package: "fixture" }, commands, schemas }, null, 2)}\n`;
    const code = {
      "src/shared-verbs.ts": verbs,
      "src/emit.ts": 'export const RECORD = "arcasiles.check-result/v1";\n',
    };
    const files = (nextContracts: string): Files => seededFiles({ ...code, "spec/contracts.json": nextContracts });

    withFixture(files(contracts({ check: ["--json"] }, ["arcasiles.check-result/v1"])), (root) => {
      expect(runGate(root).status).toBe(0);
    });
    withFixture(files(contracts({}, ["arcasiles.check-result/v1"])), (root) => {
      const report = runGate(root).report;
      const findings = findingsOf(report, "undeclared-contract");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain('command "check"');
    });
    withFixture(files(contracts({ check: [] }, ["arcasiles.check-result/v1"])), (root) => {
      const findings = findingsOf(runGate(root).report, "undeclared-contract");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain('flag "--json"');
    });
    withFixture(files(contracts({ check: ["--json"] }, [])), (root) => {
      const findings = findingsOf(runGate(root).report, "undeclared-contract");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("arcasiles.check-result/v1");
      expect(findings[0]?.file).toBe("src/emit.ts");
    });
    withFixture(files("{ not json"), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(findingsOf(report, "contract-declaration-invalid")).toHaveLength(1);
    });
  });

  test("[REQ-CONF-003] refusal 7: a new core module or a new dependency no requirement allows fails", () => {
    const base = seededFiles({
      "package.json": `${JSON.stringify({ name: "fixture", dependencies: { present: "1.0.0" } }, null, 2)}\n`,
      "src/commands/run.ts": "export const run = 1;\n",
    });
    const head = {
      "package.json": `${JSON.stringify({ name: "fixture", dependencies: { present: "1.0.0", "left-pad": "1.3.0" } }, null, 2)}\n`,
      "src/core/thing.ts": "export const thing = 1;\n",
      "src/commands/extra.ts": "export const extra = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(1);
      const findings = findingsOf(report, "unallowed-growth");
      expect(findings).toHaveLength(2);
      const messages = findings.map((finding) => finding.message).join(" ");
      expect(messages).toContain("src/core");
      expect(messages).toContain("left-pad");
      expect(messages).not.toContain("src/commands");
    });
    const allowing = { ...REQUIREMENT, checked_by: ["module:src/core", "dep:left-pad"] };
    const allowingBase = seededFiles(
      {
        "package.json": `${JSON.stringify({ name: "fixture", dependencies: { present: "1.0.0" } }, null, 2)}\n`,
      },
      [allowing],
    );
    const allowingHead = {
      "package.json": `${JSON.stringify({ name: "fixture", dependencies: { present: "1.0.0", "left-pad": "1.3.0" } }, null, 2)}\n`,
      "src/core/thing.ts": "export const thing = 1;\n",
    };
    withGitFixture(allowingBase, allowingHead, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(0);
      expect(findingsOf(report, "unallowed-growth")).toEqual([]);
    });
  });

  test("[REQ-CONF-003] refusal 7: a rename into a new core module is refused as unallowed growth", () => {
    const source = "export function thing(): number {\n  return 1;\n}\n";
    const base = seededFiles({ "src/legacy/thing.ts": source });
    const head = { "src/kernel/thing.ts": source };
    withGitFixture(
      base,
      head,
      (root) => {
        const { status, report } = runGate(root, { base: "HEAD~1" });
        expect(status).toBe(1);
        const findings = findingsOf(report, "unallowed-growth");
        expect(findings).toHaveLength(1);
        expect(findings[0]?.message).toContain("src/kernel");
      },
      ["src/legacy/thing.ts"],
    );
  });
});

describe("conformance.traceability: the design lock fails closed", () => {
  function withoutLock(files: Files): Files {
    const { "spec/design.lock": _removed, ...rest } = files;
    return rest;
  }

  test("[REQ-CONF-001] a missing spec/design.lock fails closed and never passes", () => {
    withFixture(withoutLock(seededFiles()), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.outcome).toBe("fail");
      expect(report.design.outcome).toBe("missing-lock");
      const findings = findingsOf(report, "design-lock-missing");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("spec/design.lock");
    });
  });

  test("[REQ-CONF-001] a malformed or escaping design lock fails closed", () => {
    withFixture(seededFiles({ "spec/design.lock": "{ not json" }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.design.outcome).toBe("invalid");
      expect(findingsOf(report, "design-lock-invalid")).toHaveLength(1);
    });
    for (const path of ["../outside.md", "..\\outside.md"]) {
      const escaping = `${JSON.stringify({ path, algorithm: "sha256", sha256: "a".repeat(64) })}\n`;
      withFixture(seededFiles({ "spec/design.lock": escaping }), (root) => {
        const { status, report } = runGate(root);
        expect(status).toBe(1);
        expect(report.design.outcome).toBe("invalid");
        expect(findingsOf(report, "design-lock-invalid")).toHaveLength(1);
      });
    }
  });

  test("[REQ-CONF-001] a missing design document fails closed even when the lock names it", () => {
    const { "docs/v6/design.md": _removed, ...rest } = seededFiles();
    withFixture(rest, (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.design.outcome).toBe("missing");
      const findings = findingsOf(report, "design-missing");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("docs/v6/design.md");
    });
  });

  test("[REQ-CONF-001] a design document whose hash moved fails with the mismatch named", () => {
    withFixture(seededFiles({ "docs/v6/design.md": `${DESIGN}tampered\n` }), (root) => {
      const { status, report } = runGate(root);
      expect(status).toBe(1);
      expect(report.design.outcome).toBe("mismatch");
      const findings = findingsOf(report, "design-hash-mismatch");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("docs/v6/design.md");
    });
  });
});

describe("conformance.traceability: task and change scoping", () => {
  test("[REQ-CONF-003] --task narrows refusal 1 to the open task's own requirements", () => {
    const untested = { ...REQUIREMENT, id: "REQ-FIX-002", statement: "A second blocking sentence." };
    const taskOnCovered = taskRecord({ specIds: ["REQ-FIX-001"] });
    withFixture(seededFiles({ "spec/tasks/V9-01.json": taskOnCovered }, [REQUIREMENT, untested]), (root) => {
      const { status, report } = runGate(root, { task: "V9-01" });
      expect(status).toBe(0);
      expect(report.untested).toEqual([]);
      expect(report.coverage_scope).toBe("task");
    });
    const taskOnUntested = taskRecord({ specIds: ["REQ-FIX-002"] });
    withFixture(seededFiles({ "spec/tasks/V9-01.json": taskOnUntested }, [REQUIREMENT, untested]), (root) => {
      const { status, report } = runGate(root, { task: "V9-01" });
      expect(status).toBe(1);
      expect(report.untested).toEqual(["REQ-FIX-002"]);
    });
  });

  test("[REQ-CONF-003] a missing open task fails closed", () => {
    withFixture(seededFiles(), (root) => {
      const { status, report } = runGate(root, { task: "V9-99" });
      expect(status).toBe(1);
      expect(findingsOf(report, "missing-task")).toHaveLength(1);
    });
  });

  test("[REQ-CONF-003] a task citing an unknown requirement fails", () => {
    const task = taskRecord({ specIds: ["REQ-FIX-001", "REQ-NOPE-404"] });
    withFixture(seededFiles({ "spec/tasks/V9-01.json": task }), (root) => {
      const { status, report } = runGate(root, { task: "V9-01" });
      expect(status).toBe(1);
      expect(findingsOf(report, "unknown-requirement").some((finding) => finding.message.includes("REQ-NOPE-404"))).toBe(true);
    });
  });

  test("[REQ-CONF-003] --base narrows refusal 1 to requirements the changed tests touch", () => {
    const base = seededFiles({}, [
      REQUIREMENT,
      { ...REQUIREMENT, id: "REQ-FIX-002", statement: "Second blocking sentence." },
    ]);
    const baseFiles = {
      ...base,
      "tests/fixture.spec.ts": `${CITES_FIX}test("[REQ-FIX-002] second proof", () => {});\n`,
    };
    const head = {
      "tests/fixture.spec.ts": `${CITES_FIX}test("second proof lost its citation", () => {});\n`,
    };
    withGitFixture(baseFiles, head, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(1);
      expect(report.coverage_scope).toBe("changed");
      expect(report.untested).toEqual(["REQ-FIX-002"]);
    });
  });

  test("[REQ-CONF-003] a scoped run counts only the requirements inside its scope", () => {
    const untested = { ...REQUIREMENT, id: "REQ-FIX-002", statement: "A second blocking sentence." };
    const task = taskRecord({ specIds: ["REQ-FIX-001"] });
    withFixture(seededFiles({ "spec/tasks/V9-01.json": task }, [REQUIREMENT, untested]), (root) => {
      const { report } = runGate(root, { task: "V9-01" });
      expect(report.coverage_scope).toBe("task");
      expect(report.blocking_count).toBe(1);
      expect(report.tested_count).toBe(1);
      expect(report.untested).toEqual([]);
    });
  });

  test("[REQ-CONF-003] a changed-scope run counts touched requirements and keeps untouched ones exempt", () => {
    const seededUntested = { ...REQUIREMENT, id: "REQ-FIX-002", statement: "Seeded and not yet built." };
    const base = seededFiles({}, [REQUIREMENT, seededUntested]);
    const head = { "tests/fixture.spec.ts": `${CITES_FIX}test("[REQ-FIX-001] another proof", () => {});\n` };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(0);
      expect(report.coverage_scope).toBe("changed");
      expect(report.blocking_count).toBe(1);
      expect(report.tested_count).toBe(1);
      expect(report.untested).toEqual([]);
    });
  });

  test("[REQ-CONF-003] --task with --base catches a citation dropped by a renamed test file", () => {
    const task = taskRecord({ specIds: ["REQ-FIX-001"] });
    const second = { ...REQUIREMENT, id: "REQ-FIX-002", statement: "Second blocking sentence." };
    const base = seededFiles(
      {
        "spec/tasks/V9-01.json": task,
        "tests/a.spec.ts": 'import { test } from "bun:test";\ntest("[REQ-FIX-002] the second requirement is proven", () => {});\n',
      },
      [REQUIREMENT, second],
    );
    const head = { "tests/b.spec.ts": 'import { test } from "bun:test";\ntest("the second requirement is proven", () => {});\n' };
    withGitFixture(
      base,
      head,
      (root) => {
        const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
        expect(status).toBe(1);
        expect(report.untested).toEqual(["REQ-FIX-002"]);
      },
      ["tests/a.spec.ts"],
    );
  });

  test("[REQ-CONF-003] --task with --base refuses a blocking requirement the change adds without a test", () => {
    const task = taskRecord({ specIds: ["REQ-FIX-001"] });
    const added = { ...REQUIREMENT, id: "REQ-NEW-002", statement: "A new blocking sentence." };
    const base = seededFiles({ "spec/tasks/V9-01.json": task }, [REQUIREMENT]);
    const head = { "spec/requirements.json": requirementFile([REQUIREMENT, added]) };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { task: "V9-01", base: "HEAD~1" });
      expect(status).toBe(1);
      expect(report.coverage_scope).toBe("task");
      expect(report.untested).toEqual(["REQ-NEW-002"]);
    });
  });

  test("[REQ-CONF-003] --base refuses a blocking requirement the change adds in spec/requirements.json without a test", () => {
    const added = { ...REQUIREMENT, id: "REQ-NEW-002", statement: "A new blocking sentence." };
    const base = seededFiles({}, [REQUIREMENT]);
    const head = {
      "spec/requirements.json": requirementFile([REQUIREMENT, added]),
      "src/thing.ts": "export const thing = 1;\n",
    };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(1);
      expect(report.coverage_scope).toBe("changed");
      expect(report.untested).toEqual(["REQ-NEW-002"]);
      expect(findingsOf(report, "untested-requirement").map((finding) => finding.message).join(" ")).toContain("REQ-NEW-002");
    });
  });

  test("[REQ-CONF-003] --base refuses a requirement the change edits to blocking without a test", () => {
    const advisory = { ...REQUIREMENT, id: "REQ-FIX-002", statement: "Was advisory.", level: "advisory" };
    const base = seededFiles({}, [REQUIREMENT, advisory]);
    const head = { "spec/requirements.json": requirementFile([REQUIREMENT, { ...advisory, level: "blocking" }]) };
    withGitFixture(base, head, (root) => {
      const { status, report } = runGate(root, { base: "HEAD~1" });
      expect(status).toBe(1);
      expect(report.untested).toEqual(["REQ-FIX-002"]);
    });
  });

  test("[REQ-CONF-003] an unresolvable base ref fails closed", () => {
    withFixture(seededFiles(), (root) => {
      const { status, report } = runGate(root, { base: "origin/does-not-exist" });
      expect(status).toBe(1);
      expect(findingsOf(report, "git-diff-unavailable")).toHaveLength(1);
    });
  });

  test("[REQ-CONF-003] a requirement the base edits after the branch started is not this branch's change", () => {
    const added = { ...ADVISORY, id: "REQ-FIX-002", statement: "An advisory sentence the branch adds." };
    withDivergedFixture(
      {
        ancestor: seededFiles(),
        onBase: {
          "spec/requirements.json": requirementFile([
            { ...REQUIREMENT, statement: "The blocking sentence the base rewrote." },
          ]),
        },
        onHead: { "spec/requirements.json": requirementFile([REQUIREMENT, added]) },
      },
      (root, baseRef) => {
        const { status, report } = runGate(root, { base: baseRef });
        expect(status).toBe(0);
        expect(report.blocking_count).toBe(0);
        expect(report.tested_count).toBe(0);
        expect(report.untested).toEqual([]);
      },
    );
  });

  test("[REQ-CONF-003] a file the base gained after the branch started is not this branch's change", () => {
    const task = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    withDivergedFixture(
      {
        ancestor: seededFiles({
          "spec/tasks/V9-01.json": task,
          "src/allowed.ts": "export const allowed = 1;\n",
        }),
        onBase: { "src/from-main.ts": "export const fromMain = true;\n" },
        onHead: { "src/allowed.ts": "export const allowed = 2;\n" },
      },
      (root, baseRef) => {
        const { status, report } = runGate(root, { task: "V9-01", base: baseRef });
        expect(status).toBe(0);
        expect(findingsOf(report, "uncovered-file")).toEqual([]);
      },
    );
  });

  test("[REQ-CONF-003] a module or dependency the base removed after the branch started is not new growth", () => {
    const packageJson = (dependencies: Record<string, string>): string =>
      `${JSON.stringify({ name: "fixture", dependencies }, null, 2)}\n`;
    withDivergedFixture(
      {
        ancestor: seededFiles({
          "package.json": packageJson({ "kept-dep": "1.0.0" }),
          "src/legacy/thing.ts": "export const thing = 1;\n",
          "src/allowed.ts": "export const allowed = 1;\n",
        }),
        onBase: { "package.json": packageJson({}) },
        onHead: {
          "src/allowed.ts": "export const allowed = 2;\n",
          "src/legacy/more.ts": "export const more = 1;\n",
        },
        baseRemoved: ["src/legacy/thing.ts"],
      },
      (root, baseRef) => {
        const { status, report } = runGate(root, { base: baseRef });
        expect(status).toBe(0);
        expect(findingsOf(report, "unallowed-growth")).toEqual([]);
      },
    );
  });

  test("[REQ-CONF-003] a file this branch changes outside its record is still refused when the branch is behind the base", () => {
    const task = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    withDivergedFixture(
      {
        ancestor: seededFiles({
          "spec/tasks/V9-01.json": task,
          "src/allowed.ts": "export const allowed = 1;\n",
        }),
        onBase: { "src/from-main.ts": "export const fromMain = true;\n" },
        onHead: { "src/forbidden.ts": "export const forbidden = true;\n" },
      },
      (root, baseRef) => {
        const { status, report } = runGate(root, { task: "V9-01", base: baseRef });
        expect(status).toBe(1);
        expect(findingsOf(report, "uncovered-file").some((item) => item.message.includes("src/forbidden.ts"))).toBe(true);
      },
    );
  });

  test("[REQ-CONF-003] widening a task record is still refused when the branch is behind the base", () => {
    withDivergedFixture(
      {
        ancestor: seededFiles({
          "spec/tasks/V9-01.json": taskRecord({ outputsFiles: ["src/allowed.ts", "src/extra.ts"] }),
          "src/allowed.ts": "export const allowed = 1;\n",
        }),
        onBase: { "spec/tasks/V9-01.json": taskRecord({ outputsFiles: ["src/allowed.ts"] }) },
        onHead: { "src/extra.ts": "export const extra = 1;\n" },
      },
      (root, baseRef) => {
        const { status, report } = runGate(root, { task: "V9-01", base: baseRef });
        expect(status).toBe(1);
        const widened = findingsOf(report, "widened-task-scope");
        expect(widened).toHaveLength(1);
        expect(widened[0]?.message).toContain("outputs.files");
        expect(widened[0]?.message).toContain("src/extra.ts");
      },
    );
  });

  test("[REQ-CONF-003] histories with no common ancestor are refused and the reason is named", () => {
    const root = unrelatedHistories();
    try {
      const { status, report } = runGate(root, { base: "main" });
      expect(status).toBe(1);
      const findings = findingsOf(report, "git-diff-unavailable");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.message).toContain("common ancestor");
      expect(findings[0]?.message).toContain("main");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("one record shape for every check", () => {
  test("skills.lint --json prints a check-result record, not a document of its own", () => {
    const run = eng(ROOT, ["check", "run", "--json", "skills.lint"]);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const record = JSON.parse(run.stdout) as CheckResultRecord;
    expectRecordShape(record, "skills.lint");
    expect(record.outcome).toBe("pass");
    expect(record.findings).toEqual([]);
    expect(record.command).toBe("ai-eng check run --json skills.lint");
  });
});

describe("conformance.traceability: the CLI", () => {
  test("[REQ-CONF-003] --json prints the report and the record, and the exit code matches the outcome", () => {
    withFixture(seededFiles(), (root) => {
      const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
      const report = JSON.parse(run.stdout) as ConformanceReport;
      expect(report.check).toBe("conformance.traceability");
      expect(report.outcome).toBe("pass");
      expectRecordShape(report.record, "conformance.traceability");
    });
    withFixture(seededFiles({ "tests/fixture.spec.ts": "test(\"nothing cited\", () => {});\n" }), (root) => {
      const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
      expect(run.status).toBe(1);
      const report = JSON.parse(run.stdout) as ConformanceReport;
      expect(report.untested).toEqual(["REQ-FIX-001"]);
      expectRecordShape(report.record, "conformance.traceability");
      expect(report.record.exitCode).toBe(1);
    });
  });

  test("[REQ-CONF-003] flags reach the gate through the CLI: --task, --base and --out", () => {
    const task = taskRecord({ outputsFiles: ["src/allowed.ts"] });
    const base = seededFiles({
      "spec/tasks/V9-01.json": task,
      "src/allowed.ts": "export const allowed = 1;\n",
    });
    const head = { "src/forbidden.ts": "export const forbidden = true;\n" };
    withGitFixture(base, head, (root) => {
      const out = join(root, "proof.json");
      const run = eng(root, ["check", "run", "--json", "--task", "V9-01", "--base", "HEAD~1", "--out", out, "conformance.traceability"]);
      expect(run.status).toBe(1);
      const report = JSON.parse(run.stdout) as ConformanceReport;
      expect(report.task).toBe("V9-01");
      expect(report.base).toBe("HEAD~1");
      expect(report.coverage_scope).toBe("task");
      expect(findingsOf(report, "uncovered-file").map((finding) => finding.message).join(" ")).toContain("src/forbidden.ts");
      expect(report.record.command).toContain("--task V9-01");
      expect(JSON.parse(readFileSync(out, "utf8"))).toEqual(report);
    });
  });

  test("[REQ-CONF-003] the human report prints the requirement count, each untested id and each other refusal", () => {
    const tests = 'test("[REQ-NOPE-001] orphan", () => {});\n';
    withFixture(seededFiles({ "tests/fixture.spec.ts": tests }), (root) => {
      const run = inProcess(root, ["run", "conformance.traceability"], { json: false });
      expect(run.status).toBe(1);
      const lines = run.stdout.split("\n");
      expect(lines[0]).toBe("1 requirements, 0 blocking tested, 1 blocking untested, 0 unverified");
      expect(lines).toContain("REQ-FIX-001");
      expect(run.stdout).toContain("unknown-requirement:");
    });
  });

  test("an unknown check id exits 2 without reading the record file", () => {
    const run = inProcess(ROOT, ["run", "conformance.missing"], { json: true });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("unknown check: conformance.missing");
    expect(run.stdout).toBe("");
  });

  test("a missing check id prints the usage of the check verb and exits 2", () => {
    const run = inProcess(ROOT, ["run"], { json: false });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("ai-eng check run");
    expect(run.stdout).toBe("");
  });

  test("a requirement record the schema refuses prints each issue and exits 2", () => {
    withFixture(seededFiles({}, [{ ...REQUIREMENT, since: "6.0" }]), (root) => {
      const run = inProcess(root, ["run", "conformance.traceability"], { json: true });
      expect(run.status).toBe(2);
      expect(run.stdout).toBe("");
      expect(run.stderr).toContain("requirements[0].since must be a major.minor.patch version");
    });
  });
});

describe("the test-title scanner", () => {
  function states(source: string): { title: string; state: string; reason: string | null; citations: string[] }[] {
    return scanTestSource("tests/sample.spec.ts", source).map((test) => ({
      title: test.title,
      state: test.state,
      reason: test.reason,
      citations: [...test.citations],
    }));
  }

  test("[REQ-CONF-003] only, concurrent and each forms count as active tests, while test.failing is unverified", () => {
    const source = [
      'test.only("[REQ-ONE-001] only", () => {});',
      'test.failing("[REQ-ONE-001] failing", () => {});',
      'test.concurrent("[REQ-ONE-001] concurrent", async () => {});',
      'test.each([1, 2])("[REQ-ONE-001] each %i", () => {});',
      'it.each([1, 2])("[REQ-ONE-001] it each %i", () => {});',
      "",
    ].join("\n");
    const found = states(source);
    expect(found).toHaveLength(5);
    expect(found.map((test) => test.state)).toEqual(["active", "unverified", "active", "active", "active"]);
  });

  test("[REQ-CONF-003] xdescribe, xit and xtest are skipped forms, including tests nested inside xdescribe", () => {
    const source = [
      'xdescribe("disabled suite", () => {',
      '  test("[REQ-ONE-001] in xdescribe", () => {});',
      '  describe("nested", () => {',
      '    it("[REQ-TWO-002] nested in xdescribe", () => {});',
      "  });",
      "});",
      'xit("[REQ-THREE-003] xit", () => {});',
      'xtest("[REQ-FOUR-004] xtest", () => {});',
      "",
    ].join("\n");
    const found = states(source);
    expect(found).toHaveLength(4);
    expect(found.every((test) => test.state === "skipped")).toBe(true);
  });

  test("[REQ-CONF-003] conditional test modifiers mark cited tests skipped and keep their citations", () => {
    const found = states(
      [
        'test.onlyIf(true)("[REQ-ONE-001] onlyIf", () => {});',
        'test.if(false)("[REQ-TWO-002] if", () => {});',
        'test.runIf(false)("[REQ-THREE-003] runIf", () => {});',
        "",
      ].join("\n"),
    );
    expect(found).toHaveLength(3);
    expect(found.every((test) => test.state === "skipped")).toBe(true);
    expect(found.map((test) => test.citations)).toEqual([["REQ-ONE-001"], ["REQ-TWO-002"], ["REQ-THREE-003"]]);
  });

  test("[REQ-CONF-003] a cited test inside describe.skipIf or describe.skip is skipped, including nested suites", () => {
    const source = [
      'describe.skipIf(true)("skipped suite", () => {',
      '  test("inner", () => {});',
      '  describe.skip("nested", () => {',
      '    it("[REQ-TWO-002] deeply skipped", () => {});',
      "  });",
      "});",
      'describe("plain suite", () => {',
      '  test("[REQ-THREE-003] active", () => {});',
      "});",
      "",
    ].join("\n");
    const found = states(source);
    expect(found).toHaveLength(3);
    expect(found.map((test) => test.state)).toEqual(["skipped", "skipped", "active"]);
    expect(found[2]?.citations).toEqual(["REQ-THREE-003"]);
  });

  test("[REQ-CONF-003] skip, todo, skipIf and todoIf are skipped states, not active", () => {
    const source = [
      'test.skip("[REQ-ONE-001] skip", () => {});',
      'test.todo("[REQ-ONE-001] todo");',
      'test.skipIf(true)("[REQ-ONE-001] skipIf", () => {});',
      'test.todoIf(true)("[REQ-ONE-001] todoIf", () => {});',
      "",
    ].join("\n");
    const found = states(source);
    expect(found).toHaveLength(4);
    expect(found.every((test) => test.state === "skipped")).toBe(true);
  });

  test("[REQ-CONF-003] a quoted snippet, a comment, a split call and a regex member call are not citations", () => {
    const source = [
      'const example = \'test("[REQ-ONE-001] inside a string")\';',
      'const other = "it(\\"[REQ-TWO-002] inside a string\\")";',
      'const parts = "x".split("[REQ-THREE-003]");',
      "const seen = /x/.test(\"[REQ-FOUR-004]\");",
      '// test("[REQ-FIVE-005] commented out", () => {});',
      '/* test("[REQ-SIX-006] block comment", () => {}); */',
      "const retries = 3; /*",
      'test("[REQ-SEVEN-007] inside a block comment", () => {});',
      "*/",
      "",
    ].join("\n");
    expect(states(source)).toEqual([]);
  });

  test("[REQ-CONF-003] a double-quoted or backtick title with apostrophes still cites", () => {
    const source = [
      'test("[REQ-ONE-001] the design\'s hash matches", () => {});',
      'it(`[REQ-TWO-002] the payload\'s "shape" holds`, () => {});',
      "",
    ].join("\n");
    expect(states(source).map((test) => test.citations)).toEqual([["REQ-ONE-001"], ["REQ-TWO-002"]]);
  });

  test("[REQ-CONF-003] a reason in a comment on the test's line or the line above is recorded", () => {
    const source = [
      "// reason: waiting on the upstream fix",
      'test.skip("[REQ-ONE-001] skipped above", () => {});',
      'test.skip("[REQ-ONE-001] skipped beside", () => {}); // reason: tracked in #7',
      "",
    ].join("\n");
    const found = states(source);
    expect(found).toHaveLength(2);
    expect(found.every((test) => test.reason !== null)).toBe(true);
  });

  test("[REQ-CONF-003] an inline reason on one skipped test does not carry to the next test", () => {
    const source = [
      'test.skip("[REQ-ONE-001] a", () => {}); // reason: tracked in #7',
      'test.skip("[REQ-TWO-002] b", () => {});',
      "",
    ].join("\n");
    expect(states(source).map((test) => test.reason)).toEqual(["tracked in #7", null]);
  });

  test("[REQ-CONF-003] marker-like prose leaves a plain test active and a declared marker after the citation sets its state", () => {
    const prose = [
      'test("[REQ-ONE-001] prose mentions [unverified] and [not_applicable]", () => {});',
      'test("[REQ-TWO-002] prose mentions [skipped] too", () => {});',
      "",
    ].join("\n");
    expect(states(prose).map((test) => test.state)).toEqual(["active", "active"]);
    const declared = [
      'test("[REQ-ONE-001] [not_applicable] needs a browser", () => {});',
      'test("[REQ-TWO-002] [unverified: no harness yet]", () => {});',
      "",
    ].join("\n");
    const found = states(declared);
    expect(found.map((test) => test.state)).toEqual(["not_applicable", "unverified"]);
    expect(found.map((test) => test.reason)).toEqual([null, "no harness yet"]);
  });
});

describe("the requirement file and the scan, called in process", () => {
  test("a file the loader cannot use is refused by name, with no records", () => {
    const cases: readonly [Files, string][] = [
      [{}, "spec/requirements.json is missing"],
      [{ "spec/requirements.json": "{ not json" }, "spec/requirements.json is not JSON"],
      [
        { "spec/requirements.json": '{"requirements": [], "extra": []}' },
        "spec/requirements.json must be an object with a requirements list",
      ],
      [{ "spec/requirements.json": '{"requirements": {}}' }, "spec/requirements.json requirements must be a list"],
    ];
    for (const [files, issue] of cases) {
      const root = checkout(files);
      try {
        expect(loadRequirements(root)).toEqual({ requirements: [], issues: [issue] });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("a repeated id is refused by position and the repeat is not loaded", () => {
    const root = checkout({ "spec/requirements.json": requirementFile([REQUIREMENT, REQUIREMENT]) });
    try {
      expect(loadRequirements(root).issues).toEqual(["requirements[1].id repeats REQ-FIX-001"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const WORKFLOW_PATH = join(ROOT, ".github", "workflows", "check.yml");
const TRACEABILITY_STEP_NAME = "Traceability gate (conformance.traceability)";

function traceabilityStepScript(): string {
  const workflow = Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as {
    jobs?: Record<string, { steps?: Array<{ name?: string; run?: string }> }>;
  };
  const steps = Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []);
  const step = steps.find((candidate) => candidate.name === TRACEABILITY_STEP_NAME);
  if (step?.run === undefined) throw new Error(`${TRACEABILITY_STEP_NAME} step not found in check.yml`);
  return step.run;
}

type StepInput = {
  readonly headRef: string;
  readonly eventName: string;
  readonly baseRef?: string;
  readonly defaultBranch?: string;
  readonly headRepo?: string;
  readonly repository?: string;
  readonly prAuthor?: string;
  readonly actor?: string;
};

type StepRun = {
  readonly status: number | null;
  readonly stderr: string;
  readonly cliArgs: readonly string[];
};

function revParse(cwd: string, ref: string): string {
  const run = spawnSync("git", ["rev-parse", ref], { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git rev-parse ${ref} failed: ${run.stderr}`);
  return run.stdout.trim();
}

/** Run the traceability step's shell against a fixture repository, recording the CLI
 *  arguments the step hands to bun. */
function runStepIn(root: string, input: StepInput): StepRun {
  const bin = join(root, "bin");
  const argsPath = join(root, "bun-args.txt");
  const scriptPath = join(root, "step.sh");
  try {
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "bun"), "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$FAKE_BUN_ARGS\"\n", { mode: 0o755 });
    writeFileSync(scriptPath, traceabilityStepScript());
    const repository = input.repository ?? "arcasilesgroup/ai-engineering";
    const prAuthor = input.prAuthor ?? "contributor";
    const run = spawnSync("bash", ["-e", scriptPath], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        FAKE_BUN_ARGS: argsPath,
        EVENT_NAME: input.eventName,
        HEAD_REF: input.headRef,
        BASE_REF: input.baseRef ?? "",
        DEFAULT_BRANCH: input.defaultBranch ?? "main",
        PR_AUTHOR: prAuthor,
        ACTOR: input.actor ?? prAuthor,
        HEAD_REPO: input.headRepo ?? repository,
        REPOSITORY: repository,
      },
    });
    const cliArgs = existsSync(argsPath)
      ? readFileSync(argsPath, "utf8")
          .trim()
          .split("\n")
          .filter((line) => line !== "")
      : [];
    return { status: run.status, stderr: run.stderr ?? "", cliArgs };
  } finally {
    rmSync(scriptPath, { force: true });
    rmSync(argsPath, { force: true });
    rmSync(bin, { recursive: true, force: true });
  }
}

function runTraceabilityStep(input: StepInput & { readonly tasks: readonly string[] }): StepRun & { readonly baseSha: string; readonly headSha: string } {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-step-"));
  try {
    mkdirSync(join(root, "spec", "tasks"), { recursive: true });
    for (const id of input.tasks) writeFileSync(join(root, "spec", "tasks", `${id}.json`), "{}\n");
    gitRun(root, ["init", "-q", "-b", "main"]);
    gitRun(root, ["add", "-A"]);
    gitRun(root, ["commit", "-q", "-m", "base"]);
    const baseSha = revParse(root, "HEAD");
    writeFileSync(join(root, "README.md"), "head\n");
    gitRun(root, ["add", "-A"]);
    gitRun(root, ["commit", "-q", "-m", "head"]);
    const headSha = revParse(root, "HEAD");
    // Point origin/<default> at HEAD so a branch push resolves a base equal to HEAD.
    gitRun(root, ["update-ref", `refs/remotes/origin/${input.defaultBranch ?? "main"}`, headSha]);
    return { ...runStepIn(root, { ...input, baseRef: input.baseRef ?? baseSha }), baseSha, headSha };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A pushed branch whose latest push merged a newer default branch, with the real
 *  origin/<default> ref the step resolves its merge base against. */
function mergedBranchFixture(branchFile: string, mainFile: string): { readonly root: string; readonly branchSha: string; readonly mainSha: string } {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-traceability-merged-"));
  try {
    writeTree(root, {
      ...designFiles(),
      "spec/requirements.json": requirementFile([]),
      "spec/tasks/V1-11.json": taskRecord({
        id: "V1-11",
        specIds: [],
        inputsFiles: ["spec/requirements.json"],
        outputsFiles: ["allowed/"],
      }),
    });
    gitRun(root, ["init", "-q", "-b", "main"]);
    gitRun(root, ["add", "-A"]);
    gitRun(root, ["commit", "-q", "-m", "base"]);
    gitRun(root, ["checkout", "-q", "-b", "fm/aie-v1-11-push-base"]);
    writeTree(root, { [branchFile]: "branch change\n" });
    gitRun(root, ["add", "-A"]);
    gitRun(root, ["commit", "-q", "-m", "branch change"]);
    const branchSha = revParse(root, "HEAD");
    gitRun(root, ["checkout", "-q", "main"]);
    writeTree(root, { [mainFile]: "main change\n" });
    gitRun(root, ["add", "-A"]);
    gitRun(root, ["commit", "-q", "-m", "main change"]);
    const mainSha = revParse(root, "HEAD");
    gitRun(root, ["checkout", "-q", "fm/aie-v1-11-push-base"]);
    gitRun(root, ["merge", "-q", "--no-edit", "main"]);
    gitRun(root, ["update-ref", "refs/remotes/origin/main", mainSha]);
    return { root, branchSha, mainSha };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

function gateOptionsFromStepArgs(args: readonly string[]): { readonly base?: string; readonly task?: string } {
  const flagValue = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    return index === -1 ? undefined : args[index + 1];
  };
  const base = flagValue("--base");
  const task = flagValue("--task");
  return { ...(base === undefined ? {} : { base }), ...(task === undefined ? {} : { task }) };
}

describe("check.yml: the traceability step scopes the gate truthfully", () => {
  test("push to the default branch runs the full-scope gate with no --base or --task", () => {
    const run = runTraceabilityStep({
      tasks: ["V1-11"],
      headRef: "main",
      eventName: "push",
    });
    expect(run.status).toBe(0);
    expect(run.cliArgs).toEqual(["src/cli.ts", "check", "run", "--json", "conformance.traceability"]);
  });

  test("a pull request measures against its base sha and binds the branch task on a word boundary", () => {
    const run = runTraceabilityStep({
      tasks: ["V1-01", "V1-01b", "V1-11"],
      headRef: "fm/aie-v1-01b-binaries",
      eventName: "pull_request",
    });
    expect(run.status).toBe(0);
    expect(run.baseSha).not.toBe(run.headSha);
    expect(run.cliArgs).toEqual(["src/cli.ts", "check", "run", "--json", "--base", run.baseSha, "--task", "V1-01b", "conformance.traceability"]);
  });

  test("prefix collision: v2-100 never binds V2-10 and v1-01b never binds V1-01", () => {
    const bare = runTraceabilityStep({ tasks: ["V2-10"], headRef: "fm/v2-100-cleanup", eventName: "pull_request" });
    expect(bare.status).toBe(1);
    expect(bare.stderr).toContain("maps to no task");
    const exact = runTraceabilityStep({ tasks: ["V2-10", "V2-100"], headRef: "fm/v2-100-cleanup", eventName: "pull_request" });
    expect(exact.status).toBe(0);
    expect(exact.cliArgs).toContain("V2-100");
    expect(exact.cliArgs).not.toContain("V2-10");
    const longer = runTraceabilityStep({ tasks: ["V1-01", "V1-01b"], headRef: "fm/v1-01b-binaries", eventName: "pull_request" });
    expect(longer.status).toBe(0);
    expect(longer.cliArgs).toContain("V1-01b");
    expect(longer.cliArgs).not.toContain("V1-01");
  });

  test("a pull request branch that maps to no task fails with an actionable message instead of skipping --task", () => {
    const run = runTraceabilityStep({ tasks: ["V1-11"], headRef: "feature/no-task", eventName: "pull_request" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("maps to no task");
    expect(run.stderr).toContain("feature/no-task");
    expect(run.cliArgs).toEqual([]);
  });

  test("automated release and dependency pull requests run changed-scope without --task", () => {
    const automated = [
      { headRef: "changeset-release/main", author: "github-actions[bot]", actor: "github-actions[bot]" },
      { headRef: "dependabot/npm_and_yarn/oxlint-1.0.0", author: "dependabot[bot]", actor: "dependabot[bot]" },
      { headRef: "renovate/bun-1.x", author: "renovate[bot]", actor: "renovate[bot]" },
      { headRef: "renovate/bun-1.x", author: "app/renovate", actor: "app/renovate" },
    ];
    for (const item of automated) {
      const run = runTraceabilityStep({
        tasks: ["V1-11"],
        headRef: item.headRef,
        eventName: "pull_request",
        prAuthor: item.author,
        actor: item.actor,
      });
      expect(run.status, item.headRef).toBe(0);
      expect(run.cliArgs, item.headRef).toEqual(["src/cli.ts", "check", "run", "--json", "--base", run.baseSha, "conformance.traceability"]);
    }
  });

  test("a fork or non-bot pull request cannot borrow an automated branch exemption", () => {
    const blocked = [
      { label: "fork", headRef: "renovate/bun-1.x", headRepo: "attacker/ai-engineering", prAuthor: "attacker", actor: "attacker" },
      {
        label: "fork with bot author",
        headRef: "dependabot/npm_and_yarn/oxlint-1.0.0",
        headRepo: "attacker/ai-engineering",
        prAuthor: "dependabot[bot]",
        actor: "dependabot[bot]",
      },
      { label: "human on bot prefix", headRef: "dependabot/npm_and_yarn/oxlint-1.0.0", prAuthor: "attacker", actor: "attacker" },
      { label: "wrong actor", headRef: "changeset-release/main", prAuthor: "github-actions[bot]", actor: "attacker" },
      { label: "wrong bot for prefix", headRef: "renovate/bun-1.x", prAuthor: "dependabot[bot]", actor: "dependabot[bot]" },
    ];
    for (const item of blocked) {
      const run = runTraceabilityStep({
        tasks: ["V1-11"],
        headRef: item.headRef,
        eventName: "pull_request",
        ...(item.headRepo === undefined ? {} : { headRepo: item.headRepo }),
        prAuthor: item.prAuthor,
        actor: item.actor,
      });
      expect(run.status, item.label).toBe(1);
      expect(run.stderr, item.label).toContain("maps to no task");
      expect(run.cliArgs, item.label).toEqual([]);
    }
  });

  test("a pull request base that cannot resolve to a commit other than HEAD fails closed", () => {
    const run = runTraceabilityStep({
      tasks: ["V1-11"],
      headRef: "fm/aie-v1-11-traceability-audit-fixes",
      eventName: "pull_request",
      baseRef: "0000000000000000000000000000000000000000",
      defaultBranch: "main",
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("base commit");
    expect(run.cliArgs).toEqual([]);
  });

  test("a push to another branch never diffs HEAD against HEAD", () => {
    const run = runTraceabilityStep({
      tasks: ["V1-11"],
      headRef: "fm/aie-v1-11-traceability-audit-fixes",
      eventName: "push",
    });
    expect(run.status).toBe(0);
    expect(run.cliArgs).toEqual(["src/cli.ts", "check", "run", "--json", "conformance.traceability"]);
  });

  test("a push whose branch merged main compares against its merge base and passes", () => {
    const fixture = mergedBranchFixture("allowed/own.md", "unrelated/main.md");
    try {
      const run = runStepIn(fixture.root, {
        headRef: "fm/aie-v1-11-push-base",
        eventName: "push",
      });
      expect(run.status).toBe(0);
      expect(run.cliArgs).toEqual([
        "src/cli.ts",
        "check",
        "run",
        "--json",
        "--base",
        fixture.mainSha,
        "--task",
        "V1-11",
        "conformance.traceability",
      ]);
      const gate = runTraceabilityGate(fixture.root, gateOptionsFromStepArgs(run.cliArgs));
      expect(gate.report.outcome).toBe("pass");
      expect(gate.report.findings).toEqual([]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("a push whose branch changes a file outside its task still fails", () => {
    const fixture = mergedBranchFixture("stray/outside.md", "unrelated/main.md");
    try {
      const run = runStepIn(fixture.root, {
        headRef: "fm/aie-v1-11-push-base",
        eventName: "push",
      });
      expect(run.status).toBe(0);
      expect(run.cliArgs).toEqual([
        "src/cli.ts",
        "check",
        "run",
        "--json",
        "--base",
        fixture.mainSha,
        "--task",
        "V1-11",
        "conformance.traceability",
      ]);
      const gate = runTraceabilityGate(fixture.root, gateOptionsFromStepArgs(run.cliArgs));
      expect(gate.report.outcome).toBe("fail");
      expect(gate.report.findings).toEqual([
        expect.objectContaining({ rule: "uncovered-file", file: "stray/outside.md" }),
      ]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});

function taskRecord(overrides: { id?: string; specIds?: string[]; inputsFiles?: string[]; outputsFiles?: string[] } = {}): string {
  const id = overrides.id ?? "V9-01";
  return `${JSON.stringify(
    {
      id,
      title: "Fixture task",
      milestone: "V9",
      role: "implementer",
      why: "A fixture task for refusal 5.",
      spec_ids: overrides.specIds ?? ["REQ-FIX-001"],
      inputs: {
        sections: ["7.2"],
        files: overrides.inputsFiles ?? ["spec/requirements.json", "spec/tasks/", "tests/"],
        commands: [],
      },
      outputs: { files: overrides.outputsFiles ?? ["src/allowed.ts"], records: ["check-result"] },
      acceptance: ["the fixture passes"],
      depends_on: [],
      done_when: "the fixture passes",
    },
    null,
    2,
  )}\n`;
}
