// conformance.traceability names each blocking requirement no test title cites.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const TITLE_PATTERN = /(?:test|it)(?:\.\w+)?\(\s*(['"`])([^'"\n]*)\1/g;
const CITATION_PATTERN = /\[(REQ-[A-Z]+-\d{3})\]/g;

type Report = {
  check: string;
  requirement_count: number;
  blocking_count: number;
  tested_count: number;
  untested: string[];
  outcome: string;
};

function specFiles(directory: string): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return specFiles(path);
    return entry.isFile() && entry.name.endsWith(".spec.ts") ? [path] : [];
  });
}

/** Citations in test titles only. Independent of the command, so a scan that sees nothing cannot pass. */
function citedInSpecs(root: string): Set<string> {
  const cited = new Set<string>();
  for (const path of specFiles(join(root, "tests"))) {
    const source = readFileSync(path, "utf8");
    for (const title of source.matchAll(TITLE_PATTERN)) {
      for (const citation of (title[2] ?? "").matchAll(CITATION_PATTERN)) {
        if (citation[1]) cited.add(citation[1]);
      }
    }
  }
  return cited;
}

function eng(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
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

function writeFixture(requirements: unknown, spec: string): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-trace-"));
  writeFileSync(join(root, ".git"), "");
  mkdirSync(join(root, "spec"));
  mkdirSync(join(root, "tests"));
  writeFileSync(join(root, "spec", "requirements.json"), `${JSON.stringify({ requirements }, null, 2)}\n`);
  writeFileSync(join(root, "tests", "sample.spec.ts"), spec);
  return root;
}

const BLOCKING = {
  id: "REQ-PIPE-001",
  statement: "AI Engineering asks no model.",
  level: "blocking",
  source: { sections: ["7"], decisions: [], tests: [] },
  checked_by: [],
  applies_to: ["ai-engineering"],
  since: "6.0.0",
};

const ADVISORY = {
  ...BLOCKING,
  id: "REQ-PIPE-002",
  statement: "Stop runs only the checks whose inputs changed.",
  level: "advisory",
};

describe("conformance.traceability", () => {
  test("[REQ-CONF-003] conformance.traceability names each blocking requirement with no citing test", () => {
    const seeded = JSON.parse(readFileSync(join(ROOT, "spec", "requirements.json"), "utf8")) as {
      requirements: { id: string; level: string }[];
    };
    const cited = citedInSpecs(ROOT);
    for (const id of ["REQ-CONF-001", "REQ-CONF-002", "REQ-CONF-003", "REQ-CONF-004", "REQ-TASK-001"]) {
      expect(cited.has(id)).toBe(true);
    }
    const expected = seeded.requirements.filter((item) => item.level === "blocking" && !cited.has(item.id)).map((item) => item.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected).toContain("REQ-DEC-037");

    const run = eng(ROOT, ["check", "run", "--json", "conformance.traceability"]);
    expect(run.status).toBe(1);
    expect(run.stderr).toBe("");
    const report = JSON.parse(run.stdout) as Report;
    expect(report).toEqual({
      check: "conformance.traceability",
      requirement_count: seeded.requirements.length,
      blocking_count: seeded.requirements.filter((item) => item.level === "blocking").length,
      tested_count: seeded.requirements.filter((item) => item.level === "blocking").length - expected.length,
      untested: expected,
      outcome: "fail",
    });
  });

  test("a cited blocking requirement passes, and an uncited advisory one does not fail the check", () => {
    const root = writeFixture([BLOCKING, ADVISORY], 'test("[REQ-PIPE-001] asks no model", () => {});\n');
    const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
    rmSync(root, { recursive: true, force: true });
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const report = JSON.parse(run.stdout) as Report;
    expect(report.untested).toEqual([]);
    expect(report.outcome).toBe("pass");
    expect(report.requirement_count).toBe(2);
  });

  test("an uncited blocking requirement is the only id named", () => {
    const root = writeFixture([BLOCKING, ADVISORY], "test(\"covers something else\", () => {});\n");
    const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
    rmSync(root, { recursive: true, force: true });
    expect(run.status).toBe(1);
    const report = JSON.parse(run.stdout) as Report;
    expect(report.untested).toEqual(["REQ-PIPE-001"]);
    expect(report.outcome).toBe("fail");
  });

  test("an unknown check id exits 2", () => {
    const run = eng(ROOT, ["check", "run", "conformance.missing"]);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("unknown check: conformance.missing");
    expect(run.stdout).toBe("");
  });

  test("a requirement with an empty statement exits 2", () => {
    const root = writeFixture([{ ...BLOCKING, statement: "" }], "test(\"nothing\", () => {});\n");
    const run = eng(root, ["check", "run", "--json", "conformance.traceability"]);
    rmSync(root, { recursive: true, force: true });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("statement");
    expect(run.stdout).toBe("");
  });
});
