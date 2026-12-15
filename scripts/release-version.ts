// The release test of design 24.2 S10 (SemVer 2.0.0):
//   · package.json, CHANGELOG.md and the local schema fixture name one version;
//   · a blocking rule added (or promoted) and a schema field removed require a major bump;
//   · an advisory rule added requires a minor bump, and anything else a patch.
//
// The package version, changelog and pending `.changeset/*.md` files are the repository's
// own; the schema version is the local fixture standing in for platform-contracts until
// that repository's release check crosses the boundary (do not edit another repository).
//
// Usage: bun scripts/release-version.ts [repo-root]

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const PACKAGE_NAME = "ai-engineering";
/** Local stand-in for the platform-contracts schema version: a fixture, not another repo. */
export const DEFAULT_SCHEMA_FIXTURE = "tests/fixtures/release/platform-contracts.schema.json";

export type Bump = "major" | "minor" | "patch";

const BUMP_RANK: Record<Bump, number> = { patch: 1, minor: 2, major: 3 };
const BUMPS: readonly Bump[] = ["patch", "minor", "major"];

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

/** The next release version after applying one changeset bump, or null for an invalid version. */
export function nextVersion(version: string, bump: Bump): string | null {
  const parsed = parseSemver(version);
  if (parsed === null) return null;
  if (bump === "major") return `${parsed.major + 1}.0.0`;
  if (bump === "minor") return `${parsed.major}.${parsed.minor + 1}.0`;
  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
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
    const match = /^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\]?/.exec(line);
    if (match !== null) return match[1] ?? null;
  }
  return null;
}

export type SchemaContract = {
  readonly version: string;
  readonly fields: readonly string[];
};

/** Read the local contract schema fixture: its version and required field names. */
export function readSchemaContract(path: string): SchemaContract | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { version?: unknown; required?: unknown };
    if (typeof parsed.version !== "string" || !Array.isArray(parsed.required)) return null;
    if (parsed.required.some((field) => typeof field !== "string" || field.trim() === "")) return null;
    return { version: parsed.version, fields: parsed.required as string[] };
  } catch {
    return null;
  }
}

/** Fields the previous schema carried and the next one dropped. */
export function removedSchemaFields(previousFields: readonly string[], nextFields: readonly string[]): readonly string[] {
  const kept = new Set(nextFields);
  return previousFields.filter((field) => !kept.has(field));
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
  readonly schema?: { readonly removesField?: boolean; readonly addsField?: boolean };
};

/** What one release change needs at minimum (design 10.4): new blocking rule, advisory-to-
 *  blocking promotion or removed schema field is major; a new advisory rule is minor. */
export function requiredBump(change: ReleaseChange): Bump {
  const rules = change.rules ?? {};
  if (rules.addsBlockingRule === true || rules.promotesAdvisoryToBlocking === true) return "major";
  if (change.schema?.removesField === true) return "major";
  if (rules.addsAdvisoryRule === true || change.schema?.addsField === true) return "minor";
  return "patch";
}

/** Both dimensions of a release change in one value a test can feed to verifyRelease. */
export function releaseChangeOf(
  previousRules: readonly RuleRecord[],
  nextRules: readonly RuleRecord[],
  previousFields: readonly string[],
  nextFields: readonly string[],
): ReleaseChange {
  return {
    rules: ruleCatalogChange(previousRules, nextRules),
    schema: {
      removesField: removedSchemaFields(previousFields, nextFields).length > 0,
      addsField: nextFields.some((field) => !previousFields.includes(field)),
    },
  };
}

export type ReleaseTree = {
  readonly packageVersion: string | null;
  readonly changelogVersion: string | null;
  readonly schemaVersion: string | null;
  readonly schemaFields: readonly string[];
  readonly changesets: readonly Changeset[];
  readonly pendingBump: Bump | null;
};

/** Read the triple the release check compares: package.json, CHANGELOG.md, schema fixture. */
export function readReleaseTree(root: string, schemaPath = DEFAULT_SCHEMA_FIXTURE): ReleaseTree {
  let packageVersion: string | null = null;
  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
    if (typeof manifest.version === "string") packageVersion = manifest.version;
  } catch {
    packageVersion = null;
  }
  let changelog = "";
  try {
    changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  } catch {
    changelog = "";
  }
  const schemaFile = schemaPath.startsWith("/") ? schemaPath : join(root, schemaPath);
  const schema = readSchemaContract(schemaFile);
  const changesets = readChangesets(root);
  return {
    packageVersion,
    changelogVersion: changelogVersion(changelog),
    schemaVersion: schema?.version ?? null,
    schemaFields: schema?.fields ?? [],
    changesets,
    pendingBump: highestBump(changesets),
  };
}

export type ReleaseIssue = { readonly code: string; readonly message: string };

/** Every way the release triple or bump rule disagrees; empty only when the release holds. */
export function verifyRelease(root: string, options: { schemaPath?: string; change?: ReleaseChange } = {}): readonly ReleaseIssue[] {
  const tree = readReleaseTree(root, options.schemaPath ?? DEFAULT_SCHEMA_FIXTURE);
  const issues: ReleaseIssue[] = [];
  const triple: Array<[string, string | null]> = [
    ["package.json", tree.packageVersion],
    ["CHANGELOG.md", tree.changelogVersion],
    ["schema fixture", tree.schemaVersion],
  ];
  for (const [source, version] of triple) {
    if (version === null) {
      issues.push({ code: "version-missing", message: `${source} names no release version` });
    } else if (parseSemver(version) === null) {
      issues.push({ code: "version-invalid", message: `${source} version "${version}" is not SemVer 2.0.0` });
    }
  }
  const compared = triple.filter((entry): entry is [string, string] => entry[1] !== null);
  const referenceEntry = compared[0];
  const referenceSource = referenceEntry?.[0] ?? "package.json";
  const reference = referenceEntry?.[1] ?? "";
  for (const [source, version] of compared.slice(1)) {
    if (version !== reference) {
      issues.push({
        code: "version-disagreement",
        message: `${referenceSource} version ${reference} disagrees with ${source} version ${version}`,
      });
    }
  }

  const needed = requiredBump(options.change ?? {});
  const declared = tree.pendingBump;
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

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? join(import.meta.dir, ".."));
  const issues = verifyRelease(root);
  if (issues.length === 0) {
    const tree = readReleaseTree(root);
    process.stdout.write(`release ${tree.packageVersion}: version triple and bump rule hold\n`);
  } else {
    for (const issue of issues) process.stderr.write(`release-version: ${issue.message}\n`);
    process.exit(1);
  }
}

export const BUMP_ORDER: readonly Bump[] = BUMPS;
