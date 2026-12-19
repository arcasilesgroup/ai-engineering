// The suppression guard and the machine paths (design 10.10, V2-07).
//
// One marker table and one home-path regex serve the agent guard, the commit hook
// and the CI check. The test builds every planted path and prose sample at run time,
// and reads marker examples from the table, so this file never carries a literal
// marker or machine path of its own.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CHECK_CATALOGUE } from "../src/commands/check.ts";
import { runHygieneDiff } from "../src/commands/hygiene-check.ts";
import { preCommit } from "../src/floor/index.ts";
import { checkBash, checkContent, runNoVerify } from "../src/guards/no-verify.ts";
import {
  formatHygieneFinding,
  INTEGRITY_NO_SUPPRESSION,
  MACHINE_PATH_PATTERN,
  PRIVACY_NO_MACHINE_PATHS,
  SUPPRESSION_MARKERS,
  scanAddedLines,
} from "../src/shared-hygiene.ts";
import type { Payload } from "../src/payload.ts";
import { compileGitleaksShim, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";

const ROOT = resolve(import.meta.dir, "..");
const REQUIRED_STACKS = ["typescript", "python", "cpp", "rust", "go", "csharp", "kotlin", "java", "swift", "shell"];

const MARKER_PER_STACK = SUPPRESSION_MARKERS.filter(
  (marker, index, all) => all.findIndex((candidate) => candidate.stack === marker.stack) === index,
);

const HOME_PATHS = [
  ["macOS", ["", "Users", "planted", "notes.txt"].join("/")],
  ["Linux", ["", "home", "planted", "notes.txt"].join("/")],
  ["Windows", ["C:", "Users", "planted", "notes.txt"].join("\\")],
] as const;

const PROSE_PATH_LINE = [
  "The guard refuses paths shaped like /",
  "Users",
  "/",
  "<name>",
  "/ and ",
  "C:",
  "\\\\",
  "Users",
  "\\\\",
  "<name>",
  "\\\\ in added lines.",
].join("");

const PROSE_WITH_ELLIPSIS = ["Machine paths (", "/", "Users", "/…, ", "~/…", ") are prose."].join("");

let scratch = "";
let shimDir = "";
let pathBefore = "";
let homeBefore: string | undefined;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "ai-eng-hygiene-"));
  shimDir = compileGitleaksShim();
  pathBefore = process.env.PATH ?? "";
  homeBefore = process.env.AI_ENG_HOME;
  process.env.AI_ENG_HOME = join(scratch, "home");
  mkdirSync(process.env.AI_ENG_HOME, { recursive: true });
  useGitleaksShim(shimDir, { mode: "grep" }, pathBefore);
});

afterAll(() => {
  process.env.PATH = pathBefore;
  if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = homeBefore;
  rmSync(scratch, { recursive: true, force: true });
  if (existsSync(shimDir)) rmSync(shimDir, { recursive: true, force: true });
});

function git(cwd: string, args: string[]): string {
  const done = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${done.stderr}`);
  return done.stdout;
}

function tempRepo(governed = true): string {
  const repo = mkdtempSync(join(scratch, "repo-"));
  git(repo, ["init", "-q", "--template=", "-b", "main"]);
  git(repo, ["config", "user.email", "hygiene@example.com"]);
  git(repo, ["config", "user.name", "hygiene test"]);
  git(repo, ["config", "commit.gpgsign", "false"]);
  if (governed) {
    mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
    writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  }
  return repo;
}

function write(repo: string, name: string, content: string): void {
  const path = join(repo, name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

function stage(repo: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) write(repo, name, content);
  git(repo, ["add", ...Object.keys(files)]);
}

function commitAll(repo: string, message: string): string {
  git(repo, ["commit", "-q", "-m", message]);
  return git(repo, ["rev-parse", "HEAD"]).trim();
}

function ciReport(repo: string, base: string) {
  const result = runHygieneDiff(repo, base, "ai-eng check run hygiene.diff --base HEAD~1");
  if (!result.ok) throw new Error(result.error);
  return result.report;
}

describe("integrity.no-suppression: the marker table", () => {
  test("[REQ-SEC-002] covers every stack 10.10 names and keeps the existing allow-list marker", () => {
    const stacks = new Set(SUPPRESSION_MARKERS.map((marker) => marker.stack));
    for (const stack of REQUIRED_STACKS) expect(stacks.has(stack), stack).toBe(true);
    expect(stacks.has("config")).toBe(true);
    for (const marker of SUPPRESSION_MARKERS) expect(marker.rule).toBe(INTEGRITY_NO_SUPPRESSION);
  });

  test("[REQ-SEC-002] every marker pattern matches its planted example", () => {
    for (const marker of SUPPRESSION_MARKERS) {
      expect(marker.pattern.test(marker.example), marker.stack).toBe(true);
    }
  });

  test("[REQ-SEC-003] the machine-path regex matches macOS, Linux and Windows and leaves prose alone", () => {
    for (const [system, path] of HOME_PATHS) {
      expect(MACHINE_PATH_PATTERN.test(`see ${path} here`), system).toBe(true);
    }
    expect(MACHINE_PATH_PATTERN.test(PROSE_PATH_LINE)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(PROSE_WITH_ELLIPSIS)).toBe(false);
  });
});

describe("integrity.no-suppression: the agent guard", () => {
  test.each(SUPPRESSION_MARKERS.map((marker) => [marker.stack, marker.example] as const))(
    "[REQ-SEC-002] refuses a %s marker in an edit",
    (_stack, example) => {
      expect(checkContent(`const before = 1;\n${example}\nconst after = 2;\n`)).toMatchObject({
        deny: true,
        reason: expect.stringContaining(INTEGRITY_NO_SUPPRESSION),
      });
    },
  );

  test("[REQ-SEC-002] carries the rule and the fix in its one-line denial", () => {
    const result = checkContent(MARKER_PER_STACK[0]!.example);
    expect(result?.deny).toBe(true);
    if (result?.deny) {
      expect(result.reason).not.toContain("\n");
      expect(result.reason).toContain(INTEGRITY_NO_SUPPRESSION);
      expect(result.reason).toContain("Fix the finding, not silence it.");
    }
  });

  test("[REQ-SEC-003] leaves home-directory paths alone, in edits and in commands", () => {
    const [, macPath] = HOME_PATHS[0]!;
    const [, linuxPath] = HOME_PATHS[1]!;
    expect(checkContent(`const source = "${macPath}";`)).toBeUndefined();
    const command = [
      { tool_name: "Bash", tool_input: { command: `ls ${macPath} ${linuxPath}` } },
      { tool_name: "Write", tool_input: { file_path: "docs/note.md", content: `Note ${macPath}\n` } },
    ] as Payload[];
    for (const payload of command) expect(runNoVerify(payload, null)).toBeUndefined();
  });

  test("[REQ-SEC-001] still refuses a hook-skipping flag", () => {
    expect(checkBash("git commit --no-verify -m x", null)).toMatchObject({ deny: true });
  });
});

describe("integrity.no-suppression: the commit hook", () => {
  test.each(MARKER_PER_STACK.map((marker) => [marker.stack, marker.example] as const))(
    "[REQ-SEC-002] refuses a %s marker in an added line",
    (_stack, example) => {
      const repo = tempRepo();
      stage(repo, { "src/planted.ts": `const ok = 1;\n${example}\n` });
      const result = preCommit(repo);
      expect(result.ok).toBe(false);
      const line = result.lines.find((entry) => entry.startsWith("src/planted.ts:2: "));
      expect(line).toBeDefined();
      expect(line).toContain(INTEGRITY_NO_SUPPRESSION);
      expect(line).toContain("Fix the finding, not silence it.");
    },
  );

  test("[REQ-SEC-002] an old suppression marker already in the base does not block a commit", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    write(repo, "src/old.ts", `${example}\n`);
    git(repo, ["add", "src/old.ts"]);
    commitAll(repo, "test: seed an old marker");
    write(repo, "src/old.ts", `${example}\nconst clean = 1;\n`);
    git(repo, ["add", "src/old.ts"]);
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("[REQ-SEC-003] refuses a home-directory path in an added line, one line per system", () => {
    for (const [system, path] of HOME_PATHS) {
      const repo = tempRepo();
      stage(repo, { "src/planted.ts": `const source = ${JSON.stringify(path)};\n` });
      const result = preCommit(repo);
      expect(result.ok, system).toBe(false);
      const line = result.lines.find((entry) => entry.startsWith("src/planted.ts:1: "));
      expect(line, system).toBeDefined();
      expect(line).toContain(PRIVACY_NO_MACHINE_PATHS);
      expect(line).toContain("Fix the finding, not silence it.");
    }
  });

  test("[REQ-SEC-003] a prose mention of a home path does not block a commit", () => {
    const repo = tempRepo();
    stage(repo, { "docs/note.md": `${PROSE_PATH_LINE}\n${PROSE_WITH_ELLIPSIS}\n` });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });
});

describe("integrity.no-suppression and privacy.no-machine-paths: the CI check", () => {
  test("hygiene.diff is registered in the check catalogue", () => {
    expect(CHECK_CATALOGUE.map((entry) => entry.id)).toContain("hygiene.diff");
  });

  test.each(MARKER_PER_STACK.map((marker) => [marker.stack, marker.example] as const))(
    "[REQ-SEC-002] refuses a %s marker in a line the change adds",
    (_stack, example) => {
      const repo = tempRepo();
      write(repo, "README.md", "base\n");
      git(repo, ["add", "README.md"]);
      const base = commitAll(repo, "test: base");
      write(repo, "src/planted.ts", `${example}\n`);
      git(repo, ["add", "src/planted.ts"]);
      commitAll(repo, "test: plant marker");
      const report = ciReport(repo, base);
      expect(report.outcome).toBe("fail");
      const finding = report.findings.find((entry) => entry.rule === INTEGRITY_NO_SUPPRESSION);
      expect(finding).toMatchObject({ file: "src/planted.ts", line: 1, rule: INTEGRITY_NO_SUPPRESSION });
      expect(formatHygieneFinding(finding!)).toContain("Fix the finding, not silence it.");
    },
  );

  test("[REQ-SEC-002] an old suppression marker in the base does not fail CI", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    write(repo, "src/old.ts", `${example}\n`);
    git(repo, ["add", "src/old.ts"]);
    const base = commitAll(repo, "test: base with old marker");
    write(repo, "src/old.ts", `${example}\nconst clean = 1;\n`);
    git(repo, ["add", "src/old.ts"]);
    commitAll(repo, "test: add a clean line");
    expect(ciReport(repo, base).outcome).toBe("pass");
  });

  test("[REQ-SEC-003] refuses a home-directory path per system and allows a prose mention", () => {
    for (const [system, path] of HOME_PATHS) {
      const repo = tempRepo();
      write(repo, "README.md", "base\n");
      git(repo, ["add", "README.md"]);
      const base = commitAll(repo, "test: base");
      write(repo, "src/planted.ts", `const source = ${JSON.stringify(path)};\n`);
      git(repo, ["add", "src/planted.ts"]);
      commitAll(repo, "test: plant path");
      const report = ciReport(repo, base);
      expect(report.outcome, system).toBe("fail");
      expect(report.findings.find((entry) => entry.rule === PRIVACY_NO_MACHINE_PATHS)).toMatchObject({
        file: "src/planted.ts",
        line: 1,
        rule: PRIVACY_NO_MACHINE_PATHS,
      });
    }

    const proseRepo = tempRepo();
    write(proseRepo, "README.md", "base\n");
    git(proseRepo, ["add", "README.md"]);
    const proseBase = commitAll(proseRepo, "test: base");
    write(proseRepo, "docs/note.md", `${PROSE_PATH_LINE}\n${PROSE_WITH_ELLIPSIS}\n`);
    git(proseRepo, ["add", "docs/note.md"]);
    commitAll(proseRepo, "test: add prose");
    expect(ciReport(proseRepo, proseBase).outcome).toBe("pass");
  });

  test("[REQ-SEC-002] scanAddedLines ignores removed lines and reports one line per finding", () => {
    const example = MARKER_PER_STACK[0]!.example;
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,0 +2,1 @@",
      `+${example}`,
    ].join("\n");
    const [finding] = scanAddedLines(diff);
    expect(finding).toMatchObject({ file: "src/a.ts", line: 2, rule: INTEGRITY_NO_SUPPRESSION });
    const line = formatHygieneFinding(finding!);
    expect(line).toBe(`src/a.ts:2: ${INTEGRITY_NO_SUPPRESSION}: ${finding!.message}`);
    expect(line).not.toContain("\n");

    const removalOnly = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -2,1 +1,0 @@",
      `-${example}`,
    ].join("\n");
    expect(scanAddedLines(removalOnly)).toEqual([]);
  });

  test("[REQ-SEC-002] the repository's CI workflow runs hygiene.diff against the change base", () => {
    const workflow = readFileSync(join(ROOT, ".github", "workflows", "check.yml"), "utf8");
    expect(workflow).toContain("hygiene.diff");
    expect(workflow).toContain("check run --base");
  });
});
