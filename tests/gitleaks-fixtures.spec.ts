// .gitleaksignore is an allow-list of fixture secrets, one fingerprint per line.
// These tests run the real consumers of that list: gitleaks with the repository's
// own config (the CI and pre-push scan), the pre-commit floor, and doctor's
// secrets-allowlist baseline. A key outside the list must still fail each gate.

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { preCommit, prePush } from "../src/floor/index.ts";

const REPO = join(import.meta.dir, "..");

const FIXTURE_FILES = ["tests/spoken-secret.spec.ts", "tests/hardening.spec.ts"] as const;
const ALLOWLIST_FILES = [".gitleaksrc.toml", ".gitleaksignore"] as const;
const HOME_BEFORE = process.env.AI_ENG_HOME;
const CWD_BEFORE = process.cwd();
const scratchRoots: string[] = [];

afterEach(() => {
  process.chdir(CWD_BEFORE);
  if (HOME_BEFORE === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = HOME_BEFORE;
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchRoots.push(dir);
  return dir;
}

function copyFromRepo(target: string, files: readonly string[]): void {
  for (const file of files) cpSync(join(REPO, file), join(target, file));
}

/** The entries gitleaks reads from .gitleaksignore: every non-blank, non-comment line. */
function ignoreEntries(): string[] {
  return readFileSync(join(REPO, ".gitleaksignore"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

/** A secret-shaped value written in pieces, so this source file is not itself a finding. */
const PLANTED_LINE = `ADMIN_PASSWORD=${["my-prod", "pass-9876"].join("-")}\n`;
const PLANTED_FILE = "planted-outside-ignore.env";
const PLANTED_FINGERPRINT = `${PLANTED_FILE}:generic-api-key:1`;

function plantedFixtureRepo(): string {
  const root = join(scratchDir("ai-eng-gitleaks-fixtures-"), "repo");
  mkdirSync(join(root, "tests"), { recursive: true });
  copyFromRepo(root, FIXTURE_FILES);
  return root;
}

type GitleaksScan = { status: number | null; fingerprints: string[] };

function scanDir(gitleaksBin: string, root: string, configArgs: string[]): GitleaksScan {
  const reportPath = join(scratchDir("ai-eng-gitleaks-report-"), "report.json");
  const result = spawnSync(
    gitleaksBin,
    ["dir", ".", ...configArgs, "--redact", "--no-banner", "--exit-code", "1", "--report-format", "json", "--report-path", reportPath],
    { cwd: root, encoding: "utf8" },
  );
  const findings = JSON.parse(readFileSync(reportPath, "utf8")) as { Fingerprint: string }[];
  return { status: result.status, fingerprints: findings.map((finding) => finding.Fingerprint).sort() };
}

function git(cwd: string, args: string[]): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

/** A fixture repo whose HEAD carries the repository's allowlist files, plus `extraIgnoreLine` in .gitleaksignore. */
function committedAllowlistRepo(extraIgnoreLine?: string): string {
  const root = plantedFixtureRepo();
  git(root, ["init", "-q", "-b", "main"]);
  git(root, ["config", "user.email", "fixtures@example.com"]);
  git(root, ["config", "user.name", "fixtures test"]);
  git(root, ["config", "commit.gpgsign", "false"]);
  copyFromRepo(root, ALLOWLIST_FILES);
  if (extraIgnoreLine !== undefined) appendFileSync(join(root, ".gitleaksignore"), `${extraIgnoreLine}\n`);
  git(root, ["add", ...ALLOWLIST_FILES]);
  git(root, ["commit", "-q", "-m", "chore: the committed allowlist"]);
  return root;
}

function stagePlantedKey(root: string): ReturnType<typeof preCommit> {
  writeFileSync(join(root, PLANTED_FILE), PLANTED_LINE);
  git(root, ["add", PLANTED_FILE]);
  return preCommit(root);
}

// The check job has no gitleaks and skips these scans; check.yml's security job,
// which installs gitleaks, runs this file.
const gitleaksBin = Bun.which("gitleaks");

describe.skipIf(gitleaksBin === null)("gitleaks fixture fingerprints, through the real gates", () => {
  test("the fixture files carry no finding of their own, and the list holds exactly the history's fingerprints", () => {
    if (gitleaksBin === null) return;
    expect(scanDir(gitleaksBin, plantedFixtureRepo(), [])).toEqual({ status: 0, fingerprints: [] });

    const historyDir = scratchDir("ai-eng-gitleaks-history-");
    const cloneRoot = join(historyDir, "repo");
    git(historyDir, ["clone", "-q", "--no-hardlinks", REPO, cloneRoot]);
    rmSync(join(cloneRoot, ".gitleaksignore"));
    const reportPath = join(scratchDir("ai-eng-gitleaks-history-report-"), "report.json");
    spawnSync(
      gitleaksBin,
      [
        "detect",
        "--redact",
        "--no-banner",
        "-c",
        ".gitleaksrc.toml",
        "--log-opts=HEAD",
        "--report-format",
        "json",
        "--report-path",
        reportPath,
      ],
      { cwd: cloneRoot, encoding: "utf8" },
    );
    const findings = JSON.parse(readFileSync(reportPath, "utf8")) as { Fingerprint: string }[];
    expect(findings.map((finding) => finding.Fingerprint).sort()).toEqual([...ignoreEntries()].sort());
  }, { timeout: 60_000 });

  test("the repository config loads the default rules, and only a planted key outside the list fails", () => {
    if (gitleaksBin === null) return;
    const root = plantedFixtureRepo();
    copyFromRepo(root, ALLOWLIST_FILES);
    const configArgs = ["-c", ".gitleaksrc.toml"];

    expect(scanDir(gitleaksBin, root, configArgs)).toEqual({ status: 0, fingerprints: [] });

    writeFileSync(join(root, PLANTED_FILE), PLANTED_LINE);
    expect(scanDir(gitleaksBin, root, configArgs)).toEqual({ status: 1, fingerprints: [PLANTED_FINGERPRINT] });
  });

  test("the pre-commit floor passes the listed fixtures and blocks a planted key", () => {
    const root = committedAllowlistRepo();

    git(root, ["add", ...FIXTURE_FILES]);
    expect(preCommit(root)).toEqual({ ok: true, lines: [] });

    const planted = stagePlantedKey(root);
    expect(planted.ok).toBe(false);
    expect(planted.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
  });

  test("a commit that moves lines in a fixture file is no longer blocked", () => {
    const root = committedAllowlistRepo();
    git(root, ["add", ...FIXTURE_FILES]);
    git(root, ["commit", "-q", "-m", "test: the fixture files"]);
    const fixtureFile = join(root, "tests/spoken-secret.spec.ts");
    writeFileSync(fixtureFile, `// a new first line shifts every line below it\n${readFileSync(fixtureFile, "utf8")}`);
    git(root, ["add", "tests/spoken-secret.spec.ts"]);
    expect(preCommit(root)).toEqual({ ok: true, lines: [] });
  });

  test("the pre-commit floor honours a fingerprint committed in HEAD's .gitleaksignore", () => {
    const root = committedAllowlistRepo(PLANTED_FINGERPRINT);
    expect(stagePlantedKey(root)).toEqual({ ok: true, lines: [] });
  });

  test("a key planted inside a fixture file fails every gate: no path exemption hides the file", () => {
    if (gitleaksBin === null) return;
    const fixtureFile = "tests/spoken-secret.spec.ts";
    const fixtureSource = readFileSync(join(REPO, fixtureFile), "utf8");
    const lastLineNumber = fixtureSource.split("\n").length;
    const plantings: { lineNumber: number; plant: (file: string) => void }[] = [
      { lineNumber: lastLineNumber, plant: (file) => appendFileSync(file, PLANTED_LINE) },
      {
        lineNumber: 19,
        plant: (file) => {
          const lines = readFileSync(file, "utf8").split("\n");
          lines[18] = PLANTED_LINE.trimEnd();
          writeFileSync(file, lines.join("\n"));
        },
      },
    ];

    for (const { lineNumber, plant } of plantings) {
      const plantedFingerprint = `${fixtureFile}:generic-api-key:${lineNumber}`;
      expect(ignoreEntries()).not.toContain(plantedFingerprint);

      const scanRoot = plantedFixtureRepo();
      copyFromRepo(scanRoot, ALLOWLIST_FILES);
      plant(join(scanRoot, fixtureFile));
      expect(scanDir(gitleaksBin, scanRoot, ["-c", ".gitleaksrc.toml"])).toEqual({ status: 1, fingerprints: [plantedFingerprint] });

      const commitRoot = committedAllowlistRepo();
      plant(join(commitRoot, fixtureFile));
      git(commitRoot, ["add", ...FIXTURE_FILES]);
      const planted = preCommit(commitRoot);
      expect(planted.ok).toBe(false);
      expect(planted.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
    }
  });

  test("the pre-commit floor ignores a fingerprint that is only in the unreviewed working-tree .gitleaksignore", () => {
    const root = committedAllowlistRepo();
    appendFileSync(join(root, ".gitleaksignore"), `${PLANTED_FINGERPRINT}\n`);
    const planted = stagePlantedKey(root);
    expect(planted.ok).toBe(false);
    expect(planted.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
  });

  test("the pre-push floor names an unreadable .gitleaksrc.toml instead of a secret", () => {
    if (gitleaksBin === null) return;
    const root = join(scratchDir("ai-eng-gitleaks-unreadable-config-"), "repo");
    mkdirSync(join(root, ".ai-engineering"), { recursive: true });
    git(root, ["init", "-q", "-b", "main"]);
    git(root, ["config", "user.email", "fixtures@example.com"]);
    git(root, ["config", "user.name", "fixtures test"]);
    git(root, ["config", "commit.gpgsign", "false"]);
    writeFileSync(join(root, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "main"\n');
    writeFileSync(join(root, ".gitleaksrc.toml"), "[allowlist\npaths = [\n");
    writeFileSync(join(root, "clean.txt"), "clean\n");
    git(root, ["add", ".gitleaksrc.toml", ".ai-engineering/config.toml", "clean.txt"]);
    git(root, ["commit", "-q", "-m", "chore: fixture"]);
    const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
    const previousRefs = process.env.AI_ENG_PUSH_REFS;
    process.env.AI_ENG_PUSH_REFS = `refs/heads/feature ${sha} refs/heads/feature ${sha}`;
    let result: ReturnType<typeof prePush>;
    try {
      result = prePush(root);
    } finally {
      if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
      else process.env.AI_ENG_PUSH_REFS = previousRefs;
    }
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("pre-push: cannot read .gitleaksrc.toml — fix the configuration or remove it, then push again.");
    expect(result.lines[1]).toContain("unable to load gitleaks config");
    expect(result.lines.join("\n")).not.toContain("secret in the unpushed history");
  });
});

describe("doctor's secrets allowlist", () => {
  test("the recorded baseline holds every live exemption, so doctor reports no widening", async () => {
    const root = scratchDir("ai-eng-gitleaks-doctor-");
    mkdirSync(join(root, ".git", "hooks"), { recursive: true });
    mkdirSync(join(root, ".ai-engineering"), { recursive: true });
    copyFromRepo(root, [...ALLOWLIST_FILES, ".ai-engineering/allowlist-baseline.txt"]);
    process.env.AI_ENG_HOME = scratchDir("ai-eng-gitleaks-doctor-home-");
    process.chdir(root);

    const chunks: string[] = [];
    const stdout = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      chunks.push(String(chunk));
      return true;
    }) as never);
    const log = spyOn(console, "log").mockImplementation(((...args: unknown[]) => {
      chunks.push(`${args.map(String).join(" ")}\n`);
    }) as never);
    try {
      await doctorMain({});
    } finally {
      stdout.mockRestore();
      log.mockRestore();
    }

    const row = stripVTControlCharacters(chunks.join("")).split("\n").find((line) => line.includes("secrets allowlist ·"));
    expect(row).toContain("✓");
    expect(row).toContain("entries match the baseline");
  });
});
