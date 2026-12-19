// The release test of design 24.2 S10 (SemVer 2.0.0):
//   · package.json and CHANGELOG.md name one version;
//   · the committed envelope copy matches the platform-contracts pin;
//   · a schema field removed since the base commit needs a major bump, and a
//     field added needs a minor bump.
//
// The rule catalogue is @arcasiles/engineering-rules. It is not a dependency on
// main yet, so this check derives only the envelope. A new blocking rule is
// invisible here until that package lands. requiredBump still records the rule
// policy for that day.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const PACKAGE_NAME = "ai-engineering";
/** The public platform-contracts 1.0.0 envelope, copied so CI can hash it offline. */
export const SCHEMA_COPY = "tests/fixtures/release/envelope.schema.json";
/** Version, commit and SHA-256 of that copy. A person updates this on purpose. */
export const SCHEMA_PIN = "tests/fixtures/release/platform-contracts.pin.json";

export type Bump = "major" | "minor" | "patch";

const BUMP_RANK: Record<Bump, number> = { patch: 1, minor: 2, major: 3 };
const SHA256_TEXT = /^[0-9a-f]{64}$/;
const COMMIT_TEXT = /^[0-9a-f]{40}$/;

/** The SemVer 2.0.0 grammar from https://semver.org/spec/v2.0.0.html#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export type Semver = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease?: string;
  readonly build?: string;
};

/** A SemVer 2.0.0 version, or null when the text is not one. */
export function parseSemver(text: string): Semver | null {
  const match = SEMVER.exec(text.trim());
  if (match === null) return null;
  const prerelease = match[4];
  const build = match[5];
  return {
    major: Number.parseInt(match[1] ?? "0", 10),
    minor: Number.parseInt(match[2] ?? "0", 10),
    patch: Number.parseInt(match[3] ?? "0", 10),
    ...(prerelease === undefined ? {} : { prerelease }),
    ...(build === undefined ? {} : { build }),
  };
}

/** One release entry in a changeset's frontmatter. */
export type ChangesetRelease = { readonly packageName: string; readonly bump: Bump };

/** The `"package": bump` entries inside a changeset's frontmatter. Malformed frontmatter
 *  yields no entries so the release check names the missing bump rather than guessing one. */
export function parseChangeset(text: string): readonly ChangesetRelease[] {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (frontmatter === null) return [];
  const releases: ChangesetRelease[] = [];
  for (const rawLine of (frontmatter[1] ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^["']([^"']+)["']\s*:\s*(major|minor|patch)\s*$/.exec(line)
      ?? /^([^\s:]+)\s*:\s*(major|minor|patch)\s*$/.exec(line);
    if (match === null) continue;
    const bump = match[2] as Bump;
    releases.push({ packageName: match[1] ?? "", bump });
  }
  return releases;
}

export type Changeset = {
  readonly file: string;
  readonly releases: readonly ChangesetRelease[];
};

/** Every pending changeset file in `.changeset/`, README excluded. */
export function readChangesets(root: string): readonly Changeset[] {
  const directory = join(root, ".changeset");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".md") && name.toLowerCase() !== "readme.md")
    .sort((left, right) => left.localeCompare(right, "en"))
    .map((file) => ({
      file,
      releases: parseChangeset(readFileSync(join(directory, file), "utf8")),
    }));
}

/** The highest bump the pending changesets declare for one package, or null when none does. */
export function highestBump(changesets: readonly Changeset[], packageName = PACKAGE_NAME): Bump | null {
  let highest: Bump | null = null;
  for (const changeset of changesets) {
    for (const release of changeset.releases) {
      if (release.packageName !== packageName) continue;
      if (highest === null || BUMP_RANK[release.bump] > BUMP_RANK[highest]) highest = release.bump;
    }
  }
  return highest;
}

/** The first released version heading in CHANGELOG.md, or null when none is present. */
export function changelogVersion(changelog: string): string | null {
  for (const line of changelog.split(/\r?\n/)) {
    const match = /^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\]?(?=$|\s|\()/.exec(line);
    if (match !== null) return match[1] ?? null;
  }
  return null;
}

export type SchemaPin = {
  readonly packageName: string;
  readonly version: string;
  readonly commit: string;
  readonly license: string;
  readonly source: string;
  readonly sha256: string;
};

function textField(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** The pin file, or null when it is missing or not the small record a person maintains. */
export function readSchemaPin(path: string): SchemaPin | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const packageName = textField(parsed.package);
    const version = textField(parsed.version);
    const commit = textField(parsed.commit);
    const license = textField(parsed.license);
    const source = textField(parsed.source);
    const sha256 = textField(parsed.sha256);
    if (packageName === null || version === null || commit === null || license === null || source === null || sha256 === null) return null;
    if (parseSemver(version) === null || !COMMIT_TEXT.test(commit) || !SHA256_TEXT.test(sha256)) return null;
    return { packageName, version, commit, license, source, sha256 };
  } catch {
    return null;
  }
}

/** SHA-256 of a file's bytes, or null when the file cannot be read. */
export function fileSha256(path: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

function propertyNames(text: string): readonly string[] | null {
  try {
    const parsed = JSON.parse(text) as { properties?: unknown };
    if (typeof parsed.properties !== "object" || parsed.properties === null || Array.isArray(parsed.properties)) return null;
    return Object.keys(parsed.properties).sort((left, right) => left.localeCompare(right, "en"));
  } catch {
    return null;
  }
}

/** Property names of a schema file, or null when it is missing or has no properties object. */
export function readSchemaFields(path: string): readonly string[] | null {
  try {
    return propertyNames(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Fields the previous schema carried and the next one dropped. */
export function removedSchemaFields(previousFields: readonly string[], nextFields: readonly string[]): readonly string[] {
  const kept = new Set(nextFields);
  return previousFields.filter((field) => !kept.has(field));
}

/** What the envelope's property names require. A copy that did not exist at the
 *  base is the first pin, not a field removal. Deleting the copy, or dropping a
 *  property, is major. A new property is minor. */
export function schemaChangeBump(previous: readonly string[] | null, next: readonly string[] | null): Bump {
  if (previous === null) return "patch";
  if (next === null || removedSchemaFields(previous, next).length > 0) return "major";
  if (removedSchemaFields(next, previous).length > 0) return "minor";
  return "patch";
}

export type RuleLevel = "blocking" | "advisory";
export type RuleRecord = { readonly id: string; readonly level: RuleLevel };

export type RuleChange = {
  readonly addsBlockingRule: boolean;
  readonly promotesAdvisoryToBlocking: boolean;
  readonly addsAdvisoryRule: boolean;
};

/** Classify what changed between two rule catalogues, keyed by rule id. */
export function ruleCatalogChange(previousRules: readonly RuleRecord[], nextRules: readonly RuleRecord[]): RuleChange {
  const previous = new Map(previousRules.map((rule) => [rule.id, rule.level]));
  let addsBlockingRule = false;
  let promotesAdvisoryToBlocking = false;
  let addsAdvisoryRule = false;
  for (const rule of nextRules) {
    const before = previous.get(rule.id);
    if (before === undefined) {
      if (rule.level === "blocking") addsBlockingRule = true;
      else addsAdvisoryRule = true;
    } else if (before === "advisory" && rule.level === "blocking") {
      promotesAdvisoryToBlocking = true;
    }
  }
  return { addsBlockingRule, promotesAdvisoryToBlocking, addsAdvisoryRule };
}

export type ReleaseChange = {
  readonly rules?: Partial<RuleChange>;
  readonly schema?: { readonly removesField?: boolean };
};

/** What one release change needs at minimum (design 10.4): new blocking rule, advisory-to-
 *  blocking promotion or removed schema field is major; a new advisory rule is minor. */
export function requiredBump(change: ReleaseChange): Bump {
  const rules = change.rules ?? {};
  if (rules.addsBlockingRule === true || rules.promotesAdvisoryToBlocking === true) return "major";
  if (change.schema?.removesField === true) return "major";
  if (rules.addsAdvisoryRule === true) return "minor";
  return "patch";
}

export type ReleaseIssue = { readonly code: string; readonly message: string };

function gitText(root: string, args: readonly string[]): { readonly ok: boolean; readonly stdout: string } {
  const done = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return { ok: done.status === 0, stdout: done.stdout ?? "" };
}

function resolveBase(root: string, base: string | undefined): string | null {
  if (base !== undefined) {
    if (base.startsWith("-") || /\s/.test(base)) return null;
    const verified = gitText(root, ["rev-parse", "--verify", `${base}^{commit}`]);
    return verified.ok ? verified.stdout.trim() : null;
  }
  const merged = gitText(root, ["merge-base", "origin/main", "HEAD"]);
  if (merged.ok && merged.stdout.trim() !== "") return merged.stdout.trim();
  const origin = gitText(root, ["rev-parse", "--verify", "origin/main^{commit}"]);
  return origin.ok ? origin.stdout.trim() : null;
}

/** Property names at `rev`, or null when the commit has no envelope copy.
 *  Unreadable means the commit itself, or a copy that is not a schema, cannot be read. */
function schemaFieldsAt(root: string, rev: string): { readonly fields: readonly string[] | null; readonly unreadable: boolean } {
  const present = gitText(root, ["cat-file", "-e", `${rev}:${SCHEMA_COPY}`]);
  if (!present.ok) {
    const commit = gitText(root, ["rev-parse", "--verify", `${rev}^{commit}`]);
    return { fields: null, unreadable: !commit.ok };
  }
  const shown = gitText(root, ["show", `${rev}:${SCHEMA_COPY}`]);
  if (!shown.ok) return { fields: null, unreadable: true };
  const fields = propertyNames(shown.stdout);
  if (fields === null) return { fields: null, unreadable: true };
  return { fields, unreadable: false };
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Every way the release versions, the pin or the schema bump disagree. */
export function verifyRelease(root: string, options: { readonly base?: string } = {}): readonly ReleaseIssue[] {
  const issues: ReleaseIssue[] = [];
  let packageVersion: string | null = null;
  const manifest = readText(join(root, "package.json"));
  if (manifest !== null) {
    try {
      const parsed = JSON.parse(manifest) as { version?: unknown };
      if (typeof parsed.version === "string") packageVersion = parsed.version;
    } catch {
      packageVersion = null;
    }
  }
  const changelog = changelogVersion(readText(join(root, "CHANGELOG.md")) ?? "");
  const versions: Array<[string, string | null]> = [
    ["package.json", packageVersion],
    ["CHANGELOG.md", changelog],
  ];
  for (const [source, version] of versions) {
    if (version === null || version.trim() === "") {
      issues.push({ code: "version-missing", message: `${source} names no release version` });
    } else if (parseSemver(version) === null) {
      issues.push({ code: "version-invalid", message: `${source} version "${version}" is not SemVer 2.0.0` });
    }
  }
  if (packageVersion !== null && changelog !== null && changelog.trim() !== "" && packageVersion !== changelog) {
    issues.push({
      code: "version-disagreement",
      message: `package.json version ${packageVersion} disagrees with CHANGELOG.md version ${changelog}`,
    });
  }

  const pin = readSchemaPin(join(root, SCHEMA_PIN));
  const digest = fileSha256(join(root, SCHEMA_COPY));
  if (pin === null) {
    issues.push({ code: "schema-pin-invalid", message: `${SCHEMA_PIN} is missing or is not a platform-contracts pin` });
  } else if (digest === null) {
    issues.push({ code: "schema-pin-mismatch", message: `${SCHEMA_COPY} is missing, so it cannot match the pin` });
  } else if (digest !== pin.sha256) {
    issues.push({
      code: "schema-pin-mismatch",
      message: `${SCHEMA_COPY} sha256 ${digest} disagrees with ${SCHEMA_PIN} sha256 ${pin.sha256}`,
    });
  }

  const base = resolveBase(root, options.base);
  if (base === null) {
    issues.push({ code: "schema-base-unreadable", message: "cannot resolve the base commit to compare the envelope schema" });
    return issues;
  }
  const previous = schemaFieldsAt(root, base);
  if (previous.unreadable) {
    issues.push({ code: "schema-base-unreadable", message: `cannot read ${SCHEMA_COPY} at ${base}` });
    return issues;
  }
  const needed = schemaChangeBump(previous.fields, readSchemaFields(join(root, SCHEMA_COPY)));
  const declared = highestBump(readChangesets(root));
  if (needed !== "patch" && declared === null) {
    issues.push({
      code: "bump-missing",
      message: `this release needs a ${needed} bump, and .changeset/ declares none`,
    });
  } else if (declared !== null && BUMP_RANK[declared] < BUMP_RANK[needed]) {
    issues.push({
      code: "bump-too-low",
      message: `the changesets declare ${declared}, but this change requires a ${needed} bump`,
    });
  }
  return issues;
}
