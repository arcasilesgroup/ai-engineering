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
import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import {
  BLOCKING_RULES_COPY,
  SCHEMA_COPY,
  SCHEMA_PIN,
  changelogVersion,
  fileSha256,
  highestBump,
  newBlockingRuleIds,
  parseChangeset,
  parseSemver,
  readBlockingRuleIds,
  readChangesets,
  readSchemaFields,
  readSchemaPin,
  removedSchemaFields,
  schemaChangeBump,
  verifyRelease,
  type Bump,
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

function pinText(schema: string): string {
  return `${JSON.stringify({
    package: "@arcasiles/platform-contracts",
    version: "1.0.0",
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
  readonly pinSchema?: string;
};

/** A one-commit repository at fixed versions. The schema pin matches the schema file. */
function releaseFixture(options: FixtureOptions = {}): { readonly root: string; readonly base: string } {
  const root = writeScratch();
  const schema = envelopeText(["data", "id", "source"]);
  writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version: options.packageVersion ?? FIXED_VERSION }, null, 2)}\n`);
  writeFile(root, "CHANGELOG.md", `# Changelog\n\n## ${options.changelogVersion ?? FIXED_VERSION}\n`);
  writeFile(root, SCHEMA_COPY, schema);
  writeFile(root, SCHEMA_PIN, pinText(options.pinSchema ?? schema));
  writeFile(root, ".changeset/fixture.md", changesetFile("patch"));
  return { root, base: commitAll(root, "base") };
}

function liveBaseOptions(): { readonly base?: string } {
  const shallow = spawnSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: ROOT, encoding: "utf8" });
  const hasFullHistory = shallow.status === 0 && shallow.stdout.trim() === "false";
  return hasFullHistory ? {} : { base: "HEAD" };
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

    const packageVersion = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
    const changelog = changelogVersion(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"));
    expect(parseSemver(packageVersion.version)).not.toBeNull();
    expect(changelog).toBe(packageVersion.version);
    expect(verifyRelease(ROOT, liveBaseOptions())).toEqual([]);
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

describe("the pinned blocking rule list", () => {
  test("[REQ-RULE-005] the committed copy is the sorted blocking ids of the pinned catalogue", () => {
    const committed = readBlockingRuleIds(join(ROOT, BLOCKING_RULES_COPY));
    const expected = (catalogue as { rules: readonly { id: string; level: string }[] }).rules
      .filter((rule) => rule.level === "blocking")
      .map((rule) => rule.id)
      .sort((left, right) => left.localeCompare(right, "en"));
    if (JSON.stringify(committed) !== JSON.stringify(expected)) {
      throw new Error(
        `${BLOCKING_RULES_COPY} differs from the blocking rules of the pinned @arcasiles/engineering-rules. ` +
          `Replace the file with this sorted array:\n${JSON.stringify(expected, null, 2)}\n`,
      );
    }
    expect(committed).toEqual(expected);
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

  test("a schema copy absent at the base needs nothing, and deleting it needs a major bump", () => {
    const previous = ["data", "id"];
    expect(schemaChangeBump(previous, ["data", "id", "extra"])).toBe("patch");
    expect(schemaChangeBump(previous, ["id"])).toBe("major");
    expect(schemaChangeBump(null, previous)).toBe("patch");
    expect(schemaChangeBump(previous, null)).toBe("major");
  });
});

function releaseTree(): string {
  const root = writeScratch();
  const schema = envelopeText(["data", "id", "source"]);
  writeFile(root, "package.json", `${JSON.stringify({ name: "ai-engineering", version: FIXED_VERSION }, null, 2)}\n`);
  writeFile(root, "CHANGELOG.md", `# Changelog\n\n## ${FIXED_VERSION}\n`);
  writeFile(root, SCHEMA_COPY, schema);
  writeFile(root, SCHEMA_PIN, pinText(schema));
  return root;
}

function blockingRulesFixture(): { readonly root: string; readonly base: string } {
  const root = releaseTree();
  writeFile(root, BLOCKING_RULES_COPY, readFileSync(join(ROOT, BLOCKING_RULES_COPY), "utf8"));
  writeFile(root, ".changeset/fixture.md", changesetFile("patch"));
  return { root, base: commitAll(root, "base") };
}

describe("the blocking rule diff of a real repository", () => {
  test("[REQ-RULE-005] a new blocking rule with a minor changeset fails, and a major one passes", () => {
    const { root, base } = blockingRulesFixture();
    const current = readBlockingRuleIds(join(root, BLOCKING_RULES_COPY)) ?? [];
    const added = "web.new-blocking-rule";
    const next = [...current, added].sort((left, right) => left.localeCompare(right, "en"));
    writeFile(root, BLOCKING_RULES_COPY, `${JSON.stringify(next, null, 2)}\n`);
    writeFile(root, ".changeset/fixture.md", changesetFile("minor"));
    commitAll(root, "add blocking rule");

    const tooLow = verifyRelease(root, { base });
    expect(tooLow.map((issue) => issue.code)).toEqual(["bump-too-low"]);
    expect(tooLow.map((issue) => issue.message).join("\n")).toContain(added);

    writeFile(root, ".changeset/fixture.md", changesetFile("major"));
    expect(verifyRelease(root, { base })).toEqual([]);
  });

  test("[REQ-RULE-005] a blocking rule list absent at the base is the first copy and needs nothing", () => {
    const root = releaseTree();
    const base = commitAll(root, "base");
    writeFile(root, BLOCKING_RULES_COPY, readFileSync(join(ROOT, BLOCKING_RULES_COPY), "utf8"));
    commitAll(root, "first blocking rule list");
    expect(verifyRelease(root, { base })).toEqual([]);
  });

  test("[REQ-RULE-005] removing a blocking rule needs nothing", () => {
    const { root, base } = blockingRulesFixture();
    const current = readBlockingRuleIds(join(root, BLOCKING_RULES_COPY)) ?? [];
    const remaining = current.slice(1);
    expect(remaining.length).toBeLessThan(current.length);
    writeFile(root, BLOCKING_RULES_COPY, `${JSON.stringify(remaining, null, 2)}\n`);
    rmSync(join(root, ".changeset/fixture.md"));
    commitAll(root, "remove blocking rule");
    expect(verifyRelease(root, { base })).toEqual([]);
  });

  test("blocking rule added ids ignore first copies and removals", () => {
    expect(newBlockingRuleIds(null, ["a"])).toEqual([]);
    expect(newBlockingRuleIds(["a", "b"], ["a"])).toEqual([]);
    expect(newBlockingRuleIds(["a"], ["a", "b"])).toEqual(["b"]);
  });
});

describe("changeset parsing", () => {
  test("[REQ-RULE-005] the highest declared bump wins", () => {
    const scratch = writeScratch();
    writeFile(scratch, ".changeset/a-first.md", changesetFile("minor"));
    writeFile(scratch, ".changeset/b-second.md", changesetFile("major"));
    expect(parseChangeset(changesetFile("minor"))).toContainEqual({ packageName: "ai-engineering", bump: "minor" });
    expect(readChangesets(scratch).map((changeset) => changeset.file)).toEqual(["a-first.md", "b-second.md"]);
    expect(highestBump(readChangesets(scratch))).toBe("major");
  });
});
