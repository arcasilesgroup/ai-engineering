// tests/release-version.spec.ts — design 24.2 S10.
// One test reads this repository: package.json, CHANGELOG.md and the pinned
// platform-contracts envelope. Scenario trees use fixed versions. The bump test
// is a git repository whose schema is the real envelope: lowering the changeset
// below the diff fails.

import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  SCHEMA_COPY,
  SCHEMA_PIN,
  changelogVersion,
  fileSha256,
  highestBump,
  parseChangeset,
  parseSemver,
  readChangesets,
  readSchemaFields,
  readSchemaPin,
  removedSchemaFields,
  requiredBump,
  ruleCatalogChange,
  schemaChangeBump,
  verifyRelease,
  type Bump,
  type RuleRecord,
} from "../scripts/release-version.ts";

const ROOT = join(import.meta.dir, "..");
const FIXED_VERSION = "1.2.3";
const CONTRACT_COMMIT = "be4e38bcfdfc43a5f023997a7bc780f48bb7b341";
const CONTRACT_SHA256 = "c180e92e13b0672b9ee3735007bf42419e140cf17652335507693c495da46625";
const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeScratch(): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-release-"));
  scratchRoots.push(root);
  return root;
}

function writeFile(root: string, path: string, content: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function changesetFile(bump: Bump): string {
  return `---\n"ai-engineering": ${bump}\n---\n\nA release change.\n`;
}

function envelopeText(fields: readonly string[]): string {
  const properties = Object.fromEntries(fields.map((field) => [field, { type: "string" }]));
  return `${JSON.stringify({ properties }, null, 2)}\n`;
}

function pinText(schema: string, version = "1.0.0"): string {
  return `${JSON.stringify({
    package: "@arcasiles/platform-contracts",
    version,
    commit: CONTRACT_COMMIT,
    license: "Apache-2.0",
    source: "schemas/envelope.schema.json",
    sha256: createHash("sha256").update(schema).digest("hex"),
  }, null, 2)}\n`;
}

function git(root: string, args: readonly string[]): string {
  const done = spawnSync(
    "git",
    ["-c", "user.name=Release Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd: root, encoding: "utf8" },
  );
  if (done.status !== 0) throw new Error(done.stderr || `git ${args.join(" ")} exited ${done.status}`);
  return (done.stdout ?? "").trim();
}

function commitAll(root: string, message: string): string {
  if (!existsSync(join(root, ".git"))) git(root, ["init", "-q"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", message]);
  return git(root, ["rev-parse", "HEAD"]);
}

type FixtureOptions = {
  readonly packageVersion?: string;
  readonly changelogVersion?: string;
  readonly schemaFields?: readonly string[];
  readonly schemaText?: string;
  readonly pinSchema?: string;
  readonly changesetBump?: Bump | "none";
};

/** A one-commit repository at fixed versions. The schema pin matches `schemaText`. */
function releaseFixture(options: FixtureOptions = {}): { readonly root: string; readonly base: string } {
  const root = writeScratch();
  const schema = options.schemaText ?? envelopeText(options.schemaFields ?? ["data", "id", "source"]);
  writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version: options.packageVersion ?? FIXED_VERSION }, null, 2)}\n`);
  writeFile(root, "CHANGELOG.md", `# Changelog\n\n## ${options.changelogVersion ?? FIXED_VERSION}\n`);
  writeFile(root, SCHEMA_COPY, schema);
  writeFile(root, SCHEMA_PIN, pinText(options.pinSchema ?? schema));
  const bump = options.changesetBump ?? "patch";
  if (bump !== "none") writeFile(root, ".changeset/fixture.md", changesetFile(bump));
  return { root, base: commitAll(root, "base") };
}

describe("the live release triple", () => {
  test("[REQ-RULE-005] package.json, CHANGELOG.md and the platform-contracts pin agree", () => {
    const pin = readSchemaPin(join(ROOT, SCHEMA_PIN));
    expect(pin).toEqual({
      packageName: "@arcasiles/platform-contracts",
      version: "1.0.0",
      commit: CONTRACT_COMMIT,
      license: "Apache-2.0",
      source: "schemas/envelope.schema.json",
      sha256: CONTRACT_SHA256,
    });
    expect(fileSha256(join(ROOT, SCHEMA_COPY))).toBe(CONTRACT_SHA256);
    expect(existsSync(join(ROOT, "tests/fixtures/release/platform-contracts.schema.json"))).toBe(false);
    expect(existsSync(join(ROOT, "scripts/sync-release-fixture.ts"))).toBe(false);

    const packageVersion = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
    const changelog = changelogVersion(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"));
    expect(parseSemver(packageVersion.version)).not.toBeNull();
    expect(changelog).toBe(packageVersion.version);
    expect(packageVersion.version).not.toBe(pin?.version);
    expect(verifyRelease(ROOT)).toEqual([]);
  });
});

describe("release scenarios use fixed versions", () => {
  test("[REQ-RULE-005] the package and the changelog must agree, and the contract pin may not", () => {
    const agreeing = releaseFixture();
    expect(verifyRelease(agreeing.root, { base: agreeing.base })).toEqual([]);

    const changelogMismatch = releaseFixture({ changelogVersion: "1.2.4" });
    const mismatch = verifyRelease(changelogMismatch.root, { base: changelogMismatch.base });
    expect(mismatch.map((issue) => issue.code)).toContain("version-disagreement");
    expect(mismatch.map((issue) => issue.message).join("\n")).toContain("CHANGELOG.md");

    const invalid = releaseFixture({ packageVersion: "v1.2.3" });
    expect(verifyRelease(invalid.root, { base: invalid.base }).map((issue) => issue.code)).toContain("version-invalid");

    const missing = releaseFixture({ changelogVersion: "" });
    expect(verifyRelease(missing.root, { base: missing.base }).map((issue) => issue.code)).toContain("version-missing");

    const drifted = releaseFixture({ pinSchema: envelopeText(["data"]) });
    expect(verifyRelease(drifted.root, { base: drifted.base }).map((issue) => issue.code)).toContain("schema-pin-mismatch");

    expect(parseSemver("2.0.0-rc.1+build.5")).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: "rc.1",
      build: "build.5",
    });
    expect(parseSemver("v2.0.0")).toBeNull();
    expect(parseSemver("2.0")).toBeNull();
    expect(changelogVersion("# Changelog\n\n## [1.2.3](https://example.invalid) — today\n")).toBe("1.2.3");
    expect(changelogVersion("# Changelog\n\n## 1.2.3.1\n")).toBeNull();
    expect(changelogVersion("# Changelog\n\n## 1.2.3rc1\n")).toBeNull();
    const notSemver = releaseFixture({ changelogVersion: "1.2.3.1" });
    expect(verifyRelease(notSemver.root, { base: notSemver.base }).map((issue) => issue.code)).toContain("version-missing");
  });
});

describe("the schema diff of a real repository", () => {
  test("[REQ-RULE-005] lowering the changeset below a removed schema field fails", () => {
    const shipped = readFileSync(join(ROOT, SCHEMA_COPY), "utf8");
    const root = writeScratch();
    writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version: FIXED_VERSION }, null, 2)}\n`);
    writeFile(root, "CHANGELOG.md", `# Changelog\n\n## ${FIXED_VERSION}\n`);
    writeFile(root, SCHEMA_COPY, shipped);
    writeFile(root, SCHEMA_PIN, pinText(shipped));
    const base = commitAll(root, "base");

    const parsed = JSON.parse(shipped) as { properties: Record<string, unknown> };
    delete parsed.properties.subject;
    const next = `${JSON.stringify(parsed, null, 2)}\n`;
    writeFile(root, SCHEMA_COPY, next);
    writeFile(root, SCHEMA_PIN, pinText(next));
    expect(readSchemaFields(join(root, SCHEMA_COPY))).not.toContain("subject");
    expect(removedSchemaFields(readSchemaFields(join(ROOT, SCHEMA_COPY)) ?? [], readSchemaFields(join(root, SCHEMA_COPY)) ?? [])).toContain("subject");

    writeFile(root, ".changeset/lowered.md", changesetFile("minor"));
    commitAll(root, "drop subject");
    expect(verifyRelease(root, { base }).map((issue) => issue.code)).toEqual(["bump-too-low"]);

    writeFile(root, ".changeset/lowered.md", changesetFile("patch"));
    expect(verifyRelease(root, { base }).map((issue) => issue.code)).toEqual(["bump-too-low"]);

    rmSync(join(root, ".changeset/lowered.md"));
    expect(verifyRelease(root, { base }).map((issue) => issue.code)).toEqual(["bump-missing"]);

    writeFile(root, ".changeset/lowered.md", changesetFile("major"));
    expect(verifyRelease(root, { base })).toEqual([]);
  });

  test("a new schema field needs a minor bump and no paired schema needs nothing", () => {
    const previous = ["data", "id"];
    const added = ["data", "extra", "id"];
    expect(schemaChangeBump(previous, added)).toBe("minor");
    expect(schemaChangeBump(previous, ["id"])).toBe("major");
    expect(schemaChangeBump(null, added)).toBe("patch");
    expect(schemaChangeBump(previous, null)).toBe("major");

    const fixture = releaseFixture({ schemaFields: previous, changesetBump: "patch" });
    const next = envelopeText(added);
    writeFile(fixture.root, SCHEMA_COPY, next);
    writeFile(fixture.root, SCHEMA_PIN, pinText(next));
    expect(verifyRelease(fixture.root, { base: fixture.base }).map((issue) => issue.code)).toEqual(["bump-too-low"]);

    writeFile(fixture.root, ".changeset/fixture.md", changesetFile("minor"));
    expect(verifyRelease(fixture.root, { base: fixture.base })).toEqual([]);
  });
});

describe("changeset parsing and the rule policy the release check does not apply yet", () => {
  test("[REQ-RULE-005] the highest declared bump wins, and a blocking rule needs a major bump", () => {
    const scratch = writeScratch();
    writeFile(scratch, ".changeset/a-first.md", changesetFile("minor"));
    writeFile(scratch, ".changeset/b-second.md", changesetFile("major"));
    expect(parseChangeset(changesetFile("minor"))).toContainEqual({ packageName: "ai-engineering", bump: "minor" });
    expect(readChangesets(scratch).map((changeset) => changeset.file)).toEqual(["a-first.md", "b-second.md"]);
    expect(highestBump(readChangesets(scratch))).toBe("major");

    const previous: readonly RuleRecord[] = [{ id: "web.contrast-minimum", level: "blocking" }];
    const added: readonly RuleRecord[] = [
      { id: "web.contrast-minimum", level: "blocking" },
      { id: "web.focus-visible", level: "blocking" },
    ];
    expect(ruleCatalogChange(previous, added).addsBlockingRule).toBe(true);
    expect(requiredBump({ rules: ruleCatalogChange(previous, added) })).toBe("major");
    expect(requiredBump({ rules: ruleCatalogChange(
      [{ id: "web.contrast-minimum", level: "advisory" }],
      [{ id: "web.contrast-minimum", level: "blocking" }],
    ) })).toBe("major");
    expect(requiredBump({ rules: ruleCatalogChange([], [{ id: "web.alt-text", level: "advisory" }]) })).toBe("minor");
    expect(requiredBump({})).toBe("patch");
    expect(requiredBump({ schema: { removesField: true } })).toBe("major");
  });
});
