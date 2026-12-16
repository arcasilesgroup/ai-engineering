// tests/release-version.spec.ts — design 24.2 S10 (SemVer 2.0.0):
// the release triple (package.json / CHANGELOG.md / schema fixture) agrees, and a breaking
// rule or schema change requires a major bump. The repository's own version, changelog and
// schema fixture are the fixtures; each scenario copies them into a scratch tree with its
// own changeset and changes only the one fact under test.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  DEFAULT_SCHEMA_FIXTURE,
  changelogVersion,
  highestBump,
  parseChangeset,
  parseSemver,
  readChangesets,
  readReleaseTree,
  readSchemaContract,
  releaseChangeOf,
  removedSchemaFields,
  requiredBump,
  ruleCatalogChange,
  verifyRelease,
  type Bump,
  type RuleRecord,
} from "../scripts/release-version.ts";
import { syncReleaseFixture } from "../scripts/sync-release-fixture.ts";

const ROOT = join(import.meta.dir, "..");
const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type FixtureOptions = {
  readonly packageVersion?: string;
  readonly changelogVersion?: string;
  readonly schemaVersion?: string;
  readonly schemaFields?: readonly string[];
  readonly changesetBump?: Bump | "none";
};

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

/** A release tree built from the repository's own version, changelog and changeset, with
 *  only the named fact changed. */
function changesetFile(bump: Bump): string {
  return `---\n"ai-engineering": ${bump}\n---\n\nA release change.\n`;
}

/** A release tree built from the repository's own version, changelog and schema fixture,
 *  with only the named fact changed and a changeset synthesized in the scratch tree. */
function releaseFixture(options: FixtureOptions = {}): string {
  const tree = readReleaseTree(ROOT);
  const root = writeScratch();
  writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version: options.packageVersion ?? tree.packageVersion }, null, 2)}\n`);
  writeFile(root, "CHANGELOG.md", `# Changelog\n\n## ${options.changelogVersion ?? tree.changelogVersion}\n`);
  const fixtureSchema = JSON.parse(readFileSync(join(ROOT, DEFAULT_SCHEMA_FIXTURE), "utf8")) as {
    version: string;
    required: string[];
    [key: string]: unknown;
  };
  fixtureSchema.version = options.schemaVersion ?? fixtureSchema.version;
  fixtureSchema.required = [...(options.schemaFields ?? fixtureSchema.required)];
  writeFile(root, DEFAULT_SCHEMA_FIXTURE, `${JSON.stringify(fixtureSchema, null, 2)}\n`);
  const changesetBump = options.changesetBump ?? "major";
  if (changesetBump !== "none") writeFile(root, ".changeset/fixture.md", changesetFile(changesetBump));
  return root;
}

function blockingRuleAdded(): RuleRecord[] {
  return [
    { id: "web.contrast-minimum", level: "blocking" },
    { id: "web.focus-visible", level: "blocking" },
  ];
}

const PREVIOUS_RULES: readonly RuleRecord[] = [{ id: "web.contrast-minimum", level: "blocking" }];

describe("release version triple and bump rule — design 24.2 S10", () => {
  test("[REQ-RULE-005] package.json, CHANGELOG.md and the local schema fixture name one SemVer version", () => {
    const tree = readReleaseTree(ROOT);
    expect(tree.packageVersion).not.toBeNull();
    expect(parseSemver(tree.packageVersion ?? "")).not.toBeNull();
    expect(tree.changelogVersion).toBe(tree.packageVersion);
    expect(tree.schemaVersion).toBe(tree.packageVersion);
    expect(verifyRelease(ROOT)).toEqual([]);
    expect(readSchemaContract(join(ROOT, DEFAULT_SCHEMA_FIXTURE))?.fields).toContain("subject");
  });

  test("[REQ-RULE-005] the release test fails when any member of the version triple disagrees or is not SemVer 2.0.0", () => {
    const base = readReleaseTree(ROOT);
    const version = base.packageVersion ?? "";
    const parsed = parseSemver(version);
    if (parsed === null) throw new Error(`package.json version ${version} is not SemVer 2.0.0`);
    const nextPatch = `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    const nextMinor = `${parsed.major}.${parsed.minor + 1}.0`;

    expect(verifyRelease(releaseFixture())).toEqual([]);

    const changelogMismatch = verifyRelease(releaseFixture({ changelogVersion: nextPatch }));
    expect(changelogMismatch.map((issue) => issue.code)).toContain("version-disagreement");
    expect(changelogMismatch.map((issue) => issue.message).join("\n")).toContain("CHANGELOG.md");

    const schemaMismatch = verifyRelease(releaseFixture({ schemaVersion: nextMinor }));
    expect(schemaMismatch.map((issue) => issue.code)).toContain("version-disagreement");
    expect(schemaMismatch.map((issue) => issue.message).join("\n")).toContain("schema fixture");

    const packageMismatch = verifyRelease(releaseFixture({ packageVersion: nextPatch }));
    expect(packageMismatch.map((issue) => issue.code)).toContain("version-disagreement");

    const invalid = verifyRelease(releaseFixture({ packageVersion: `v${version}` }));
    expect(invalid.map((issue) => issue.code)).toContain("version-invalid");

    const missing = verifyRelease(releaseFixture({ changelogVersion: "" }));
    expect(missing.map((issue) => issue.code)).toContain("version-missing");

    // SemVer 2.0.0 grammar: pre-release and build metadata are accepted, prefixes are not.
    expect(parseSemver("2.0.0-rc.1+build.5")).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: "rc.1",
      build: "build.5",
    });
    expect(parseSemver("v2.0.0")).toBeNull();
    expect(parseSemver("2.0")).toBeNull();
    expect(parseSemver(`${version}-rc.1`)).not.toBeNull();
    expect(changelogVersion("# Changelog\n\n## [4.0.0](https://example.invalid) — today\n")).toBe("4.0.0");

    // A heading that is not SemVer 2.0.0 is not truncated into a valid-looking version.
    expect(changelogVersion("# Changelog\n\n## 4.0.0.1\n")).toBeNull();
    expect(changelogVersion("# Changelog\n\n## 4.0.0rc1\n")).toBeNull();
    expect(verifyRelease(releaseFixture({ changelogVersion: "4.0.0.1" })).length).toBeGreaterThan(0);
  });

  test("[REQ-RULE-005] adding a blocking rule with only a minor bump fails the release test", () => {
    const scratch = writeScratch();
    writeFile(scratch, ".changeset/a-first.md", changesetFile("minor"));
    writeFile(scratch, ".changeset/b-second.md", changesetFile("major"));
    expect(parseChangeset(changesetFile("minor"))).toContainEqual({ packageName: "ai-engineering", bump: "minor" });
    expect(readChangesets(scratch).map((changeset) => changeset.file)).toEqual(["a-first.md", "b-second.md"]);
    expect(highestBump(readChangesets(scratch))).toBe("major");
    expect(highestBump(readChangesets(releaseFixture({ changesetBump: "minor" })))).toBe("minor");

    const change = {
      rules: ruleCatalogChange(PREVIOUS_RULES, blockingRuleAdded()),
    };
    expect(change.rules.addsBlockingRule).toBe(true);
    expect(requiredBump(change)).toBe("major");
    expect(verifyRelease(releaseFixture(), { change })).toEqual([]);

    const minorRelease = verifyRelease(releaseFixture({ changesetBump: "minor" }), { change });
    expect(minorRelease).toEqual([
      { code: "bump-too-low", message: "the changesets declare minor, but this change requires a major bump" },
    ]);

    const patchRelease = verifyRelease(releaseFixture({ changesetBump: "patch" }), { change });
    expect(patchRelease.map((issue) => issue.code)).toEqual(["bump-too-low"]);

    const noChangeset = verifyRelease(releaseFixture({ changesetBump: "none" }), { change });
    expect(noChangeset.map((issue) => issue.code)).toEqual(["bump-missing"]);
  });

  test("[REQ-RULE-005] promoting an advisory rule to blocking also needs a major bump", () => {
    const previousRules: readonly RuleRecord[] = [{ id: "web.contrast-minimum", level: "advisory" }];
    const nextRules: readonly RuleRecord[] = [{ id: "web.contrast-minimum", level: "blocking" }];
    const change = { rules: ruleCatalogChange(previousRules, nextRules) };
    expect(change.rules).toEqual({
      addsBlockingRule: false,
      promotesAdvisoryToBlocking: true,
      addsAdvisoryRule: false,
    });
    expect(requiredBump(change)).toBe("major");
    expect(verifyRelease(releaseFixture(), { change })).toEqual([]);
    expect(verifyRelease(releaseFixture({ changesetBump: "minor" }), { change }).map((issue) => issue.code)).toEqual(["bump-too-low"]);
  });

  test("[REQ-RULE-005] removing a schema field with only a minor bump fails the release test", () => {
    const tree = readReleaseTree(ROOT);
    const nextFields = tree.schemaFields.filter((field) => field !== "subject");
    expect(removedSchemaFields(tree.schemaFields, nextFields)).toEqual(["subject"]);

    const change = releaseChangeOf([], [], tree.schemaFields, nextFields);
    expect(change.schema?.removesField).toBe(true);
    expect(requiredBump(change)).toBe("major");
    expect(verifyRelease(releaseFixture(), { change })).toEqual([]);

    const minorRelease = verifyRelease(releaseFixture({ changesetBump: "minor", schemaFields: nextFields }), { change });
    expect(minorRelease).toEqual([
      { code: "bump-too-low", message: "the changesets declare minor, but this change requires a major bump" },
    ]);
    expect(verifyRelease(releaseFixture({ schemaFields: nextFields }), { change })).toEqual([]);
  });

  test("[REQ-RULE-005] an advisory rule needs a minor bump and a fix needs a patch", () => {
    const previousRules: readonly RuleRecord[] = [];
    const advisoryRules: readonly RuleRecord[] = [{ id: "web.alt-text", level: "advisory" }];
    const advisoryChange = { rules: ruleCatalogChange(previousRules, advisoryRules) };
    expect(advisoryChange.rules.addsAdvisoryRule).toBe(true);
    expect(requiredBump(advisoryChange)).toBe("minor");
    expect(verifyRelease(releaseFixture({ changesetBump: "minor" }), { change: advisoryChange })).toEqual([]);
    expect(verifyRelease(releaseFixture({ changesetBump: "patch" }), { change: advisoryChange }).map((issue) => issue.code)).toEqual(["bump-too-low"]);

    expect(requiredBump({})).toBe("patch");
    expect(verifyRelease(releaseFixture({ changesetBump: "patch" }))).toEqual([]);
  });
});

// The release version step must keep the fixture in lockstep with package.json, or the live
// triple above fails on the Version Packages PR right after changesets bumps package.json.
describe("the version step keeps the schema fixture on the package version", () => {
  const shipped = readFileSync(join(ROOT, DEFAULT_SCHEMA_FIXTURE), "utf8");
  const shippedVersion = (JSON.parse(shipped) as { version: string }).version;

  function bumpedTree(version: string): string {
    const root = writeScratch();
    writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version }, null, 2)}\n`);
    writeFile(root, DEFAULT_SCHEMA_FIXTURE, shipped);
    return root;
  }

  test("a bumped package.json rewrites the fixture version and no other byte", () => {
    const root = bumpedTree("9.9.9");

    expect(syncReleaseFixture(root)).toEqual({ file: DEFAULT_SCHEMA_FIXTURE, version: "9.9.9" });

    const after = readFileSync(join(root, DEFAULT_SCHEMA_FIXTURE), "utf8");
    expect(after).toBe(shipped.replace(`"version": "${shippedVersion}"`, '"version": "9.9.9"'));
    expect((JSON.parse(after) as { version: string }).version).toBe("9.9.9");
  });

  test("the release triple holds after the bump and the fixture sync", () => {
    const root = bumpedTree("9.9.9");
    writeFile(root, "CHANGELOG.md", "# Changelog\n\n## 9.9.9\n");
    writeFile(root, ".changeset/fixture.md", changesetFile("major"));

    expect(syncReleaseFixture(root)?.version).toBe("9.9.9");
    expect(verifyRelease(root)).toEqual([]);
  });

  test("a second run writes nothing", () => {
    const root = bumpedTree("9.9.9");
    expect(syncReleaseFixture(root)?.version).toBe("9.9.9");
    const settled = readFileSync(join(root, DEFAULT_SCHEMA_FIXTURE), "utf8");

    expect(syncReleaseFixture(root)).toBeNull();
    expect(readFileSync(join(root, DEFAULT_SCHEMA_FIXTURE), "utf8")).toBe(settled);
  });

  test("a fixture without a version field fails loudly, naming the file", () => {
    const root = bumpedTree("9.9.9");
    writeFile(root, DEFAULT_SCHEMA_FIXTURE, "{}\n");

    expect(() => syncReleaseFixture(root)).toThrow(DEFAULT_SCHEMA_FIXTURE);
  });
});
