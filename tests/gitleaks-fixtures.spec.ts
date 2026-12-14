// .gitleaksignore is an allow-list of fixture secrets, one fingerprint per line.
// These tests run the real consumers of that list: gitleaks with the repository's
// own config (the CI and pre-push scan), the pre-commit floor, and doctor's
// secrets-allowlist baseline. A key outside the list must still fail each gate.

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { preCommit } from "../src/floor/index.ts";

const REPO = join(import.meta.dir, "..");

/** `gitleaks detect` fingerprints of the nine reviewed history fixtures. */
const HISTORY_FINGERPRINTS = [
  "41e000d136a92f4540454476f3f0ba65505c7c79:tests/hardening.spec.ts:generic-api-key:368",
  "52f6518de8fcc99ad9287c35cd2799053244dc9d:tests/hardening.spec.ts:generic-api-key:368",
  "538686c3018c9d5a47a58dc162143c858b8e8bc2:tests/hardening.spec.ts:generic-api-key:368",
  "36cab61a353fefdb893e89bfaecf145416427790:tests/hardening.spec.ts:generic-api-key:368",
  "0b4827d003e5d1aeb42332262336cc1ba59bf844:.ai-engineering/policies/.signatures.json:jwt:3",
  "0b4827d003e5d1aeb42332262336cc1ba59bf844:.gitleaksignore:generic-api-key:12",
  "0b4827d003e5d1aeb42332262336cc1ba59bf844:tests/unit/security/test_redactor.py:generic-api-key:345",
  "077ea12ed3df5fbfd0fb3feb70f618714c166de6:stacks/dotnet/security.md:generic-api-key:333",
  "077ea12ed3df5fbfd0fb3feb70f618714c166de6:stacks/python/security.md:generic-api-key:211",
] as const;

function isHistoryFingerprint(entry: string): boolean {
  return /^[0-9a-f]{40}:/.test(entry);
}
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

// The check job has no gitleaks and skips these scans; check.yml's security job,
// which installs gitleaks, runs this file.
const gitleaksBin = Bun.which("gitleaks");

describe.skipIf(gitleaksBin === null)("gitleaks fixture fingerprints, through the real gates", () => {
  test("the fixture-file findings are listed, and the reviewed history fingerprints are listed beside them", () => {
    if (gitleaksBin === null) return;
    const bare = scanDir(gitleaksBin, plantedFixtureRepo(), []);
    expect(bare.status).toBe(1);
    const listed = ignoreEntries();
    const history = listed.filter(isHistoryFingerprint);
    const files = listed.filter((entry) => !isHistoryFingerprint(entry));
    expect(bare.fingerprints).toEqual([...files].sort());
    expect(history.sort()).toEqual([...HISTORY_FINGERPRINTS].sort());
  });

  test("the repository config loads the default rules, and only a planted key outside the list fails", () => {
    if (gitleaksBin === null) return;
    const root = plantedFixtureRepo();
    copyFromRepo(root, [".gitleaksrc.toml"]);
    const configArgs = ["-c", ".gitleaksrc.toml"];

    const withoutList = scanDir(gitleaksBin, root, configArgs);
    expect(withoutList.status).toBe(1);
    expect(withoutList.fingerprints).toEqual(["tests/hardening.spec.ts:generic-api-key:889"]);

    copyFromRepo(root, [".gitleaksignore"]);
    expect(scanDir(gitleaksBin, root, configArgs)).toEqual({ status: 0, fingerprints: [] });

    writeFileSync(join(root, "planted-outside-ignore.env"), PLANTED_LINE);
    expect(scanDir(gitleaksBin, root, configArgs)).toEqual({ status: 1, fingerprints: ["planted-outside-ignore.env:generic-api-key:1"] });
  });

  test("the pre-commit floor passes the listed fixtures and blocks a planted key", () => {
    const root = plantedFixtureRepo();
    git(root, ["init", "-q", "-b", "main"]);
    git(root, ["config", "user.email", "fixtures@example.com"]);
    git(root, ["config", "user.name", "fixtures test"]);
    git(root, ["config", "commit.gpgsign", "false"]);
    copyFromRepo(root, ALLOWLIST_FILES);
    git(root, ["add", ...ALLOWLIST_FILES]);
    git(root, ["commit", "-q", "-m", "chore: the committed allowlist"]);

    git(root, ["add", ...FIXTURE_FILES]);
    expect(preCommit(root)).toEqual({ ok: true, lines: [] });

    writeFileSync(join(root, "planted-outside-ignore.env"), PLANTED_LINE);
    git(root, ["add", "planted-outside-ignore.env"]);
    const planted = preCommit(root);
    expect(planted.ok).toBe(false);
    expect(planted.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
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
