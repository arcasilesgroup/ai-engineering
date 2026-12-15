// `ai-eng check run skills.lint` — the V1-09 check of design 24.1 S6.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CHECK_CATALOGUE, checkMain } from "../src/commands/check.ts";
import {
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_NAME_LENGTH,
  repositoryLicense,
  skillsLint,
  type SkillsLintReport,
} from "../src/commands/skills-lint.ts";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");

const VALID_SKILL = [
  "---",
  "name: good-skill",
  "description: A valid skill used by the skills.lint fixtures.",
  "license: Apache-2.0",
  "---",
  "",
  "Body text.",
  "",
].join("\n");

const APACHE_MANIFEST = JSON.stringify({ name: "fixture", license: "Apache-2.0" });

function checkout(files: Record<string, string>, manifest: string | null = APACHE_MANIFEST): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-skills-lint-"));
  writeFileSync(join(root, ".git"), "");
  if (manifest !== null) writeFileSync(join(root, "package.json"), manifest);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

function inProcess(
  cwd: string,
  args: readonly string[],
  json: boolean,
): { status: number; stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const writeOut = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  const previousCwd = process.cwd();
  process.stdout.write = ((chunk: unknown) => (out.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => (err.push(String(chunk)), true)) as typeof process.stderr.write;
  try {
    process.chdir(cwd);
    return { status: checkMain(args, { json }), stdout: out.join(""), stderr: err.join("") };
  } finally {
    process.chdir(previousCwd);
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

function eng(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const home = mkdtempSync(join(tmpdir(), "ai-eng-skills-lint-home-"));
  const run = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
    timeout: 20_000,
  });
  rmSync(home, { recursive: true, force: true });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

function fixtureReport(
  files: Record<string, string>,
  manifest: string | null = APACHE_MANIFEST,
): SkillsLintReport {
  const root = checkout(files, manifest);
  try {
    const run = inProcess(root, ["run", "skills.lint"], true);
    expect(run.stderr).toBe("");
    const report = JSON.parse(run.stdout) as SkillsLintReport;
    expect(run.status).toBe(report.outcome === "pass" ? 0 : 1);
    return report;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function rulesOf(report: SkillsLintReport): string[] {
  return report.findings.map((finding) => finding.rule);
}

describe("the skills.lint catalogue entry", () => {
  test("is registered beside conformance.traceability, and both run through check run", () => {
    expect(CHECK_CATALOGUE.map((entry) => entry.id)).toContain("skills.lint");
    expect(CHECK_CATALOGUE.map((entry) => entry.id)).toContain("conformance.traceability");
  });

  test("an unregistered check id still exits 2", () => {
    const run = inProcess(ROOT, ["run", "skills.missing"], false);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("unknown check: skills.missing");
  });
});

describe("skills.lint on the shipped skills", () => {
  test("exits 0 with --json and reports every skill passing", () => {
    const skillCount = readdirSync(join(ROOT, "skills"), { withFileTypes: true }).filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith("."),
    ).length;
    const run = eng(ROOT, ["check", "run", "skills.lint", "--json"]);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const report = JSON.parse(run.stdout) as SkillsLintReport;
    expect(report).toEqual({
      check: "skills.lint",
      skill_count: skillCount,
      passing_count: skillCount,
      findings: [],
      outcome: "pass",
    });
  });

  test("the human run prints the summary line and no findings", () => {
    const run = inProcess(ROOT, ["run", "skills.lint"], false);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/^\d+ skills, \d+ passing, 0 findings\n$/);
  });
});

describe("skills.lint failure modes", () => {
  test("acceptance: a 65-character name exits 1 through the CLI", () => {
    const longName = "a".repeat(MAX_SKILL_NAME_LENGTH + 1);
    const root = checkout({
      [`skills/${longName}/SKILL.md`]: [
        "---",
        `name: ${longName}`,
        "description: A skill whose name is one character over the limit.",
        "license: Apache-2.0",
        "---",
        "",
        "Body.",
        "",
      ].join("\n"),
    });
    try {
      const run = eng(root, ["check", "run", "skills.lint", "--json"]);
      expect(run.stderr).toBe("");
      expect(run.status).toBe(1);
      const report = JSON.parse(run.stdout) as SkillsLintReport;
      expect(report.outcome).toBe("fail");
      expect(report.skill_count).toBe(1);
      expect(report.passing_count).toBe(0);
      expect(report.findings).toEqual([
        {
          rule: "name-too-long",
          severity: "error",
          message: `name is ${longName.length} characters; the maximum is 64`,
          file: `skills/${longName}/SKILL.md`,
        },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a bad name grammar fails", () => {
    const report = fixtureReport({
      "skills/Bad_Name/SKILL.md": [
        "---",
        "name: Bad_Name",
        "description: A valid description.",
        "license: Apache-2.0",
        "---",
        "Body.",
      ].join("\n"),
    });
    expect(report.outcome).toBe("fail");
    expect(rulesOf(report)).toContain("name-invalid");
  });

  test("a name that does not match its directory fails", () => {
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace("name: good-skill", "name: other-skill"),
    });
    expect(rulesOf(report)).toEqual(["name-mismatch"]);
  });

  test("a missing name fails", () => {
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": [
        "---",
        "description: A valid description.",
        "license: Apache-2.0",
        "---",
        "Body.",
      ].join("\n"),
    });
    expect(rulesOf(report)).toEqual(["name-missing"]);
  });

  test("an empty description fails", () => {
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace(
        "description: A valid skill used by the skills.lint fixtures.",
        'description: ""',
      ),
    });
    expect(rulesOf(report)).toEqual(["description-missing"]);
  });

  test("a description over 1,024 characters fails", () => {
    const longDescription = "d".repeat(MAX_SKILL_DESCRIPTION_LENGTH + 1);
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace(
        "description: A valid skill used by the skills.lint fixtures.",
        `description: ${longDescription}`,
      ),
    });
    expect(rulesOf(report)).toEqual(["description-too-long"]);
    expect(report.findings[0]?.message).toContain("1025 characters");
  });

  test("a skill directory without SKILL.md fails", () => {
    const root = checkout({ "skills/empty-skill/README.md": "no skill file here\n" });
    try {
      const report = skillsLint(root);
      expect(report.outcome).toBe("fail");
      expect(report.skill_count).toBe(1);
      expect(report.findings).toEqual([
        {
          rule: "missing-skill-file",
          severity: "error",
          message: "skills/empty-skill has no SKILL.md",
          file: "skills/empty-skill/SKILL.md",
        },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a licence that disagrees with the repository fails", () => {
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace("license: Apache-2.0", "license: MIT"),
    });
    expect(report.outcome).toBe("fail");
    expect(report.findings).toEqual([
      {
        rule: "license-mismatch",
        severity: "error",
        message: "license is MIT; expected Apache-2.0",
        file: "skills/good-skill/SKILL.md",
      },
    ]);
  });

  test("a missing licence fails", () => {
    const report = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace("license: Apache-2.0\n", ""),
    });
    expect(rulesOf(report)).toEqual(["license-missing"]);
  });

  test("an MIT repository with MIT skills passes", () => {
    const root = checkout(
      { "skills/good-skill/SKILL.md": VALID_SKILL.replace("license: Apache-2.0", "license: MIT") },
      JSON.stringify({ name: "fixture", license: "MIT" }),
    );
    try {
      expect(repositoryLicense(root)).toBe("MIT");
      expect(skillsLint(root).outcome).toBe("pass");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a repository that declares no licence fails clearly instead of assuming one", () => {
    const undeclared = fixtureReport(
      { "skills/good-skill/SKILL.md": VALID_SKILL },
      JSON.stringify({ name: "fixture" }),
    );
    expect(undeclared.outcome).toBe("fail");
    expect(undeclared.findings).toEqual([
      {
        rule: "repository-license-missing",
        severity: "error",
        message: "package.json declares no license; skills cannot be checked against the repository's",
        file: "package.json",
      },
    ]);

    const withoutManifest = fixtureReport({ "skills/good-skill/SKILL.md": VALID_SKILL }, null);
    expect(withoutManifest.outcome).toBe("fail");
    expect(rulesOf(withoutManifest)).toEqual(["repository-license-missing"]);
  });

  test("a body over the token budget fails, and one at the budget passes", () => {
    // docs/cli.md: 10,000 tokens at one token per four bytes = 40,000 bytes.
    // The body keeps the blank line after the closing --- and its trailing newline: 2 bytes.
    const budgetBytes = 40_000;
    const over = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace(
        "Body text.\n",
        `${"x".repeat(budgetBytes - 2 + 4)}\n`,
      ),
    });
    expect(rulesOf(over)).toEqual(["body-over-budget"]);
    expect(over.findings[0]?.message).toContain("budget is 10000");

    const atBudget = fixtureReport({
      "skills/good-skill/SKILL.md": VALID_SKILL.replace(
        "Body text.\n",
        `${"x".repeat(budgetBytes - 2)}\n`,
      ),
    });
    expect(atBudget.outcome).toBe("pass");
  });

  test("a missing or malformed frontmatter fails", () => {
    const missing = fixtureReport({
      "skills/good-skill/SKILL.md": "# No frontmatter\n\nBody.\n",
    });
    expect(rulesOf(missing)).toEqual(["frontmatter-missing"]);

    const invalid = fixtureReport({
      "skills/good-skill/SKILL.md": "---\nname: good-skill\nnot a pair\n---\nBody.\n",
    });
    expect(rulesOf(invalid)).toEqual(["frontmatter-invalid"]);
  });

  test("a valid fixture passes and the human run names each finding", () => {
    const root = checkout({
      "skills/good-skill/SKILL.md": VALID_SKILL,
      "skills/bad-skill/SKILL.md": VALID_SKILL.replace("name: good-skill", "name: bad-skill").replace(
        "license: Apache-2.0",
        "license: MIT",
      ),
    });
    try {
      const human = inProcess(root, ["run", "skills.lint"], false);
      expect(human.status).toBe(1);
      expect(human.stderr).toBe("");
      expect(human.stdout).toBe(
        "2 skills, 1 passing, 1 findings\nskills/bad-skill/SKILL.md: license-mismatch: license is MIT; expected Apache-2.0\n",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
