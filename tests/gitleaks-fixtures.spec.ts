// .gitleaksignore is an allow-list of fixture secrets, one fingerprint per line.
// A path or a rule would hide every later secret in that file, so the list is
// these eight findings and a key that is not one of them still fails the scan.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "..");

/** Findings `gitleaks dir` reports for the fixture files. file:rule:line, nothing else. */
const FIXTURE_FINGERPRINTS = [
  "tests/spoken-secret.spec.ts:stripe-access-token:17",
  "tests/spoken-secret.spec.ts:generic-api-key:19",
  "tests/spoken-secret.spec.ts:generic-api-key:35",
  "tests/spoken-secret.spec.ts:generic-api-key:59",
  "tests/spoken-secret.spec.ts:generic-api-key:77",
  "tests/spoken-secret.spec.ts:generic-api-key:105",
  "tests/spoken-secret.spec.ts:generic-api-key:161",
  "tests/hardening.spec.ts:generic-api-key:889",
] as const;

const FIXTURE_FILES = ["spoken-secret.spec.ts", "hardening.spec.ts"] as const;

function nonBlankLines(source: string): string[] {
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function ignoreEntries(source: string): string[] {
  return nonBlankLines(source).filter((line) => !line.startsWith("#"));
}

type GitleaksFinding = { Fingerprint?: string };

function scanFixtures(gitleaksBin: string, fixtureRoot: string, reportPath: string): { status: number | null; fingerprints: string[] } {
  const result = spawnSync(
    gitleaksBin,
    ["dir", ".", "--redact", "--no-banner", "--exit-code", "1", "--report-format", "json", "--report-path", reportPath],
    { cwd: fixtureRoot, encoding: "utf8" },
  );
  const findings = JSON.parse(readFileSync(reportPath, "utf8")) as GitleaksFinding[];
  const fingerprints = findings.map((finding) => finding.Fingerprint ?? "").sort();
  return { status: result.status, fingerprints };
}

describe("gitleaks fixture fingerprints", () => {
  test("the allow-list is the eight fixture fingerprints, never a path or a rule", () => {
    const source = readFileSync(join(REPO, ".gitleaksignore"), "utf8");
    const header = source
      .split("\n")
      .filter((line) => line.startsWith("#"))
      .join("\n");
    expect(header).toContain("fingerprint");
    expect(header).toContain("never by path");
    expect(header).toContain("never by rule");
    expect(ignoreEntries(source)).toEqual([...FIXTURE_FINGERPRINTS]);
  });

  test("the recorded baseline holds those fingerprints and the existing path entry", () => {
    const lines = nonBlankLines(readFileSync(join(REPO, ".ai-engineering", "allowlist-baseline.txt"), "utf8"));
    expect(lines.filter((line) => line.startsWith("ignore:"))).toEqual(FIXTURE_FINGERPRINTS.map((fingerprint) => `ignore:${fingerprint}`));
    expect(lines.filter((line) => !line.startsWith("ignore:"))).toEqual(["path:tests/spoken-secret.spec.ts"]);
  });

  // check.yml runs this suite before the security job installs gitleaks, so the
  // scan below is skipped there. The two pins above still refuse a longer list.
  const gitleaksBin = Bun.which("gitleaks");
  test.skipIf(gitleaksBin === null)("a new fixture key placed outside the list fails the scan", () => {
    if (gitleaksBin === null) return;
    const scratch = mkdtempSync(join(tmpdir(), "ai-eng-gitleaks-fixtures-"));
    const fixtureRoot = join(scratch, "repo");
    const reportPath = join(scratch, "report.json");
    try {
      mkdirSync(join(fixtureRoot, "tests"), { recursive: true });
      for (const name of FIXTURE_FILES) {
        cpSync(join(REPO, "tests", name), join(fixtureRoot, "tests", name));
      }

      const bare = scanFixtures(gitleaksBin, fixtureRoot, reportPath);
      expect(bare.status).toBe(1);
      expect(bare.fingerprints).toEqual([...FIXTURE_FINGERPRINTS].sort());

      cpSync(join(REPO, ".gitleaksignore"), join(fixtureRoot, ".gitleaksignore"));
      const allowed = scanFixtures(gitleaksBin, fixtureRoot, reportPath);
      expect(allowed.status).toBe(0);
      expect(allowed.fingerprints).toEqual([]);

      // Pieces, so this source file is not itself a secret. The file written
      // below is the contiguous value gitleaks has to catch.
      const plantedValue = ["my-prod", "pass-9876"].join("-");
      writeFileSync(join(fixtureRoot, "planted-outside-ignore.env"), `ADMIN_PASSWORD=${plantedValue}\n`);
      const planted = scanFixtures(gitleaksBin, fixtureRoot, reportPath);
      expect(planted.status).toBe(1);
      expect(planted.fingerprints).toEqual(["planted-outside-ignore.env:generic-api-key:1"]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
