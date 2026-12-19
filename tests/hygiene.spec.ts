// The suppression guard and the machine paths (design 10.10, V2-07).
//
// One marker table and one home-path rule serve the agent guard, the commit hook
// and the CI check. The test builds every planted path, marker example and prose
// sample at run time, so this file never carries a literal marker or machine path.

import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHECK_CATALOGUE } from "../src/commands/check.ts";
import { runHygieneDiff } from "../src/commands/hygiene-check.ts";
import { floor } from "../src/floor/entry.ts";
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

const REQUIRED_STACKS = ["typescript", "python", "cpp", "rust", "go", "csharp", "kotlin", "java", "swift", "shell"];

const joinText = (...parts: readonly string[]): string => parts.join("");

const PLANTED_MARKERS = [
  { stack: "typescript", example: joinText("// eslint-", "disable-next-line no-console") },
  { stack: "typescript", example: joinText("/* eslint-", "disable no-console */") },
  { stack: "typescript", example: joinText("// @ts-", "ignore") },
  { stack: "typescript", example: joinText("// oxlint-", "disable-next-line") },
  { stack: "typescript", example: joinText("/* oxlint-", "disable */") },
  { stack: "typescript", example: joinText("// biome-", "ignore lint: reason") },
  { stack: "typescript", example: joinText("/* biome-", "ignore lint: reason */") },
  { stack: "python", example: joinText("value = 1  # no", "qa: E501") },
  { stack: "python", example: joinText("subprocess.run(cmd)  # no", "sec") },
  { stack: "python", example: joinText("value = 1  # type: ig", "nore") },
  { stack: "cpp", example: joinText("int x; // NOLINT", "NEXTLINE") },
  { stack: "rust", example: joinText("#[al", "low(dead_code)]") },
  { stack: "go", example: joinText("x := 1 // no", "lint:all") },
  { stack: "csharp", example: joinText("#pragma warning dis", "able CS0168") },
  { stack: "csharp", example: joinText("[Suppress", "Message(\"Category\", \"Rule\")]") },
  { stack: "kotlin", example: joinText("@Sup", "press(\"Unused\")") },
  { stack: "java", example: joinText("@Suppress", "Warnings(\"unchecked\")") },
  { stack: "swift", example: joinText("// swiftlint:dis", "able all") },
  { stack: "shell", example: joinText("# shellcheck dis", "able=SC2086") },
  { stack: "config", example: joinText("\"$allow-", "list\": {") },
] as const;

const MARKER_PER_STACK = PLANTED_MARKERS.filter(
  (marker, index, all) => all.findIndex((candidate) => candidate.stack === marker.stack) === index,
);

const MAC_HOME = joinText("/", "Users", "/planted");
const MAC_PATH = joinText(MAC_HOME, "/notes.txt");
const MAC_PATH_WITHOUT_SEPARATOR = MAC_HOME;
const SHARED_PATH = joinText("/", "Users", "/Shared/notes.txt");
const LINUX_HOME = joinText("/", "home", "/planted");
const LINUX_PATH = joinText(LINUX_HOME, "/notes.txt");
const OTHER_LINUX_HOME = joinText("/", "home", "/other");
const WINDOWS_PATH = joinText("C:", "\\", "Users", "\\planted", "\\notes.txt");
const WINDOWS_PATH_LOWER = joinText("c:", "/", "users", "/planted", "/notes.txt");
const WINDOWS_SHARED_PATH = joinText("C:", "\\", "Users", "\\SHARED", "\\notes.txt");
const WINDOWS_SHARED_PATH_LOWER = joinText("c:", "/", "users", "/shared", "/notes.txt");
const AWS_KEY = joinText("AKIA", "IOSFODNN7EXAMPLE");

const ORDINARY_LINES = {
  dockerfile: `WORKDIR ${joinText("/", "home", "/node/app")}`,
  workflow: `run: echo ${joinText("/", "home", "/runner/work")}`,
  route: `href="${joinText("/", "home", "/dashboard")}"`,
};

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

const DAY_MS = 86_400_000;
const isoDay = (offsetDays: number): string => new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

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

function writeOverride(repo: string, until: string, reason = "reviewed exception"): void {
  write(
    repo,
    ".ai-engineering/overrides.toml",
    `[[guard.off]]\nname = "no-verify"\nreason = "${reason}"\nuntil = "${until}"\n`,
  );
}

function captureStderr(): { text: () => string; restore: () => void } {
  const chunks: string[] = [];
  const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
    chunks.push(String(chunk));
    return true;
  }) as never);
  return { text: () => chunks.join(""), restore: () => spy.mockRestore() };
}

function ciReport(repo: string, base: string) {
  const result = runHygieneDiff(repo, base, "ai-eng check run hygiene.diff --base HEAD~1");
  if (!result.ok) throw new Error(result.error);
  return result.report;
}

function committedWithAdded(repo: string, files: Record<string, string>): string {
  write(repo, "README.md", "base\n");
  git(repo, ["add", "README.md"]);
  const base = commitAll(repo, "test: base");
  for (const [name, content] of Object.entries(files)) write(repo, name, content);
  git(repo, ["add", ...Object.keys(files)]);
  commitAll(repo, "test: add files");
  return base;
}

describe("integrity.no-suppression: the marker table", () => {
  test("[REQ-SEC-002] covers every stack 10.10 names and keeps only stack and pattern", () => {
    const stacks = new Set(SUPPRESSION_MARKERS.map((marker) => marker.stack));
    for (const stack of REQUIRED_STACKS) expect(stacks.has(stack), stack).toBe(true);
    expect(stacks.has("config")).toBe(true);
    expect(SUPPRESSION_MARKERS.length).toBe(PLANTED_MARKERS.length);
    SUPPRESSION_MARKERS.forEach((marker, index) => {
      expect(Object.keys(marker).sort()).toEqual(["pattern", "stack"]);
      expect(marker.stack).toBe(PLANTED_MARKERS[index]!.stack);
      expect(marker.pattern.test(PLANTED_MARKERS[index]!.example), marker.stack).toBe(true);
    });
  });

  test("[REQ-SEC-003] the shape regex requires a separator and leaves Shared, routes and prose alone", () => {
    expect(MACHINE_PATH_PATTERN.test(`see ${MAC_PATH} here`)).toBe(true);
    expect(MACHINE_PATH_PATTERN.test(`see ${WINDOWS_PATH} here`)).toBe(true);
    expect(MACHINE_PATH_PATTERN.test(`see ${WINDOWS_PATH_LOWER} here`)).toBe(true);
    expect(MACHINE_PATH_PATTERN.test(`see ${joinText("/", "users", "/planted", "/notes.txt")} here`)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(`see ${WINDOWS_SHARED_PATH} here`)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(`see ${WINDOWS_SHARED_PATH_LOWER} here`)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(`see ${MAC_PATH_WITHOUT_SEPARATOR} here`)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(`see ${SHARED_PATH} here`)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(`see ${LINUX_PATH} here`)).toBe(false);
    for (const line of Object.values(ORDINARY_LINES)) expect(MACHINE_PATH_PATTERN.test(line), line).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(PROSE_PATH_LINE)).toBe(false);
    expect(MACHINE_PATH_PATTERN.test(PROSE_WITH_ELLIPSIS)).toBe(false);
  });

  test("[REQ-SEC-003] the Linux rule is the committer's home at commit only", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -0,0 +1,1 @@",
      `+const source = ${JSON.stringify(LINUX_PATH)};`,
    ].join("\n");
    expect(scanAddedLines(diff, { homeDirectory: LINUX_HOME }).some((finding) => finding.rule === PRIVACY_NO_MACHINE_PATHS)).toBe(true);
    expect(scanAddedLines(diff)).toEqual([]);
    expect(scanAddedLines(diff, { homeDirectory: OTHER_LINUX_HOME })).toEqual([]);
  });
});

describe("integrity.no-suppression: the agent guard", () => {
  test.each(PLANTED_MARKERS.map((marker) => [marker.stack, marker.example] as const))(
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
    expect(checkContent(`const source = "${MAC_PATH}";`)).toBeUndefined();
    const command = [
      { tool_name: "Bash", tool_input: { command: `ls ${MAC_PATH} ${LINUX_PATH}` } },
      { tool_name: "Write", tool_input: { file_path: "docs/note.md", content: `Note ${MAC_PATH}\n` } },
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
      expect(line!.endsWith(".ai-engineering/overrides.toml.")).toBe(true);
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

  test("[REQ-SEC-002] moving a file that already carries an old marker does not block the commit", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    write(repo, "src/legacy.ts", `${example}\n`);
    git(repo, ["add", "src/legacy.ts"]);
    commitAll(repo, "test: seed an old marker");
    git(repo, ["mv", "src/legacy.ts", "src/legacy-2.ts"]);
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("[REQ-SEC-002] a document may name a marker: .md and .mdx commits pass", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    stage(repo, { "docs/note.md": `${example}\n`, "docs/page.mdx": `${example}\n` });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("[REQ-SEC-002] refuses a marker without a no-verify entry, warns with one, refuses again expired", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    stage(repo, { "src/planted.ts": `${example}\n` });

    const refused = preCommit(repo);
    expect(refused.ok).toBe(false);
    expect(refused.lines[0]).toContain(".ai-engineering/overrides.toml");

    writeOverride(repo, isoDay(1));
    const warned = preCommit(repo);
    expect(warned.ok).toBe(true);
    expect(warned.lines.some((line) => line.startsWith("warning: "))).toBe(true);

    writeOverride(repo, isoDay(-1));
    expect(preCommit(repo).ok).toBe(false);
  });

  test("[REQ-SEC-002] the hook entry prints the warning, records the exception and commit-msg carries the trailer", async () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    const until = isoDay(1);
    stage(repo, { "src/planted.ts": `${example}\n` });
    const cwdBefore = process.cwd();
    const err = captureStderr();
    process.chdir(repo);
    try {
      expect(await floor("pre-commit")).toBe(1);

      writeOverride(repo, until);
      expect(await floor("pre-commit")).toBe(0);
      expect(err.text()).toContain("warning: src/planted.ts:1: ");
      const folder = join(repo, ".ai-engineering", "receipts");
      const receipts = readdirSync(folder)
        .filter((name) => name.includes("git-pre-commit"))
        .map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")) as { outcome: string; override?: unknown });
      expect(receipts.find((receipt) => receipt.outcome === "allow")?.override).toEqual([
        { key: "no-verify", reason: "reviewed exception", until },
      ]);

      const msg = join(repo, "COMMIT_EDITMSG");
      writeFileSync(msg, "test: allow the excused marker\n");
      expect(await floor("commit-msg", msg)).toBe(0);
      expect(readFileSync(msg, "utf8")).toContain(`Governance-Override: no-verify (until ${until}) — reviewed exception`);
    } finally {
      err.restore();
      process.chdir(cwdBefore);
    }
  });

  test("[REQ-SEC-001] a no-verify entry does not excuse the secret scan", () => {
    const repo = tempRepo();
    writeOverride(repo, isoDay(1));
    stage(repo, { "leak.env": `AWS_ACCESS_KEY_ID=${AWS_KEY}\n` });
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("gitleaks: secret in the staged files");
  });

  test("[REQ-SEC-003] refuses a home-directory path of each system in an added line", () => {
    for (const [system, path, home] of [
      ["macOS", MAC_PATH, null],
      ["Linux", LINUX_PATH, LINUX_HOME],
      ["Windows", WINDOWS_PATH, null],
    ] as const) {
      const repo = tempRepo();
      stage(repo, { "src/planted.ts": `const source = ${JSON.stringify(path)};\n` });
      const result = home === null ? preCommit(repo) : preCommit(repo, home);
      expect(result.ok, system).toBe(false);
      const line = result.lines.find((entry) => entry.startsWith("src/planted.ts:1: "));
      expect(line, system).toBeDefined();
      expect(line).toContain(PRIVACY_NO_MACHINE_PATHS);
      expect(line).toContain("Fix the finding, not silence it.");
      expect(line!.endsWith(".ai-engineering/overrides.toml.")).toBe(true);
    }
  });

  test("[REQ-SEC-003] ordinary container, workflow and route home lines pass the commit", () => {
    const repo = tempRepo();
    stage(repo, {
      Dockerfile: `${ORDINARY_LINES.dockerfile}\n`,
      ".github/workflows/ci.yml": `${ORDINARY_LINES.workflow}\n`,
      "src/page.html": `${ORDINARY_LINES.route}\n`,
    });
    expect(preCommit(repo, LINUX_HOME)).toEqual({ ok: true, lines: [] });
  });

  test("[REQ-SEC-003] a prose mention of a home path does not block a commit", () => {
    const repo = tempRepo();
    stage(repo, { "docs/note.md": `${PROSE_PATH_LINE}\n${PROSE_WITH_ELLIPSIS}\n` });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("[REQ-SEC-003] a home path in a document still blocks the commit", () => {
    const repo = tempRepo();
    stage(repo, { "docs/note.md": `See ${MAC_PATH}\n` });
    expect(preCommit(repo).ok).toBe(false);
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
      const base = committedWithAdded(repo, { "src/planted.ts": `${example}\n` });
      const report = ciReport(repo, base);
      expect(report.outcome).toBe("fail");
      const finding = report.findings.find((entry) => entry.rule === INTEGRITY_NO_SUPPRESSION);
      expect(finding).toMatchObject({ file: "src/planted.ts", line: 1, rule: INTEGRITY_NO_SUPPRESSION });
      const line = formatHygieneFinding(finding!);
      expect(line).toContain("Fix the finding, not silence it.");
      expect(line.endsWith(".ai-engineering/overrides.toml.")).toBe(true);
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

  test("[REQ-SEC-002] moving a file that already carries an old marker does not fail CI", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    write(repo, "src/legacy.ts", `${example}\n`);
    git(repo, ["add", "src/legacy.ts"]);
    const base = commitAll(repo, "test: base with an old marker");
    git(repo, ["mv", "src/legacy.ts", "src/legacy-2.ts"]);
    commitAll(repo, "test: move the file");
    expect(ciReport(repo, base).outcome).toBe("pass");
  });

  test("[REQ-SEC-002] a document may name a marker, and a path in a document still fails CI", () => {
    const example = MARKER_PER_STACK[0]!.example;
    const docsRepo = tempRepo();
    const docsBase = committedWithAdded(docsRepo, { "docs/note.md": `${example}\n`, "docs/page.mdx": `${example}\n` });
    expect(ciReport(docsRepo, docsBase).outcome).toBe("pass");

    const pathRepo = tempRepo();
    const pathBase = committedWithAdded(pathRepo, { "docs/note.md": `See ${MAC_PATH}\n` });
    expect(ciReport(pathRepo, pathBase).findings.some((finding) => finding.rule === PRIVACY_NO_MACHINE_PATHS)).toBe(true);
  });

  test("[REQ-SEC-002] warnings and exit 0 while a no-verify entry is in force, refusal once expired", () => {
    const repo = tempRepo();
    const example = MARKER_PER_STACK[0]!.example;
    const base = committedWithAdded(repo, { "src/planted.ts": `${example}\n` });
    expect(ciReport(repo, base).outcome).toBe("fail");

    writeOverride(repo, isoDay(1));
    const warned = ciReport(repo, base);
    expect(warned.outcome).toBe("pass");
    expect(warned.record.exitCode).toBe(0);
    expect(warned.record.findings.every((finding) => finding.severity === "warning")).toBe(true);

    writeOverride(repo, isoDay(-1));
    expect(ciReport(repo, base).outcome).toBe("fail");
  });

  test("[REQ-SEC-003] refuses macOS and Windows paths, leaves Linux paths to the commit hook", () => {
    for (const [system, path] of [
      ["macOS", MAC_PATH],
      ["Windows", WINDOWS_PATH],
    ] as const) {
      const repo = tempRepo();
      const base = committedWithAdded(repo, { "src/planted.ts": `const source = ${JSON.stringify(path)};\n` });
      const report = ciReport(repo, base);
      expect(report.outcome, system).toBe("fail");
      expect(report.findings.find((entry) => entry.rule === PRIVACY_NO_MACHINE_PATHS)).toMatchObject({
        file: "src/planted.ts",
        line: 1,
        rule: PRIVACY_NO_MACHINE_PATHS,
      });
    }

    const linuxRepo = tempRepo();
    const linuxBase = committedWithAdded(linuxRepo, { "src/planted.ts": `const source = ${JSON.stringify(LINUX_PATH)};\n` });
    expect(ciReport(linuxRepo, linuxBase).outcome).toBe("pass");
  });

  test("[REQ-SEC-003] ordinary container, workflow, route and prose lines pass CI", () => {
    const repo = tempRepo();
    const base = committedWithAdded(repo, {
      Dockerfile: `${ORDINARY_LINES.dockerfile}\n`,
      ".github/workflows/ci.yml": `${ORDINARY_LINES.workflow}\n`,
      "src/page.html": `${ORDINARY_LINES.route}\n`,
      "docs/note.md": `${PROSE_PATH_LINE}\n${PROSE_WITH_ELLIPSIS}\n`,
    });
    expect(ciReport(repo, base).outcome).toBe("pass");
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
});
