// The local platform-contracts schema fixture stands in for the external contract and has to
// name the version package.json ships, or the release version test fails on the Version
// Packages PR: changesets bumps package.json and the CHANGELOG and leaves the fixture behind.
// The bump and the fixture are one act: `bun run version-packages` (changesets first, then
// the CI template pins and this) is what .github/workflows/version.yml runs, so the fixture
// rides in the same Version Packages PR.
//
// Usage: bun scripts/sync-release-fixture.ts [root]   (root defaults to this repository)
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_SCHEMA_FIXTURE } from "./release-version.ts";

// Only the value moves: the description, the required fields and every other byte stay as
// they are, so the fixture is a one-value edit and not a reformat of hand-written JSON.
const VERSION_FIELD = /^([ \t]*"version"[ \t]*:[ \t]*")[^"]*(")/m;

export function syncFixtureVersionText(text: string, version: string, file: string): string {
  if (!VERSION_FIELD.test(text)) {
    throw new Error(`${file} has no "version": "X.Y.Z" field to rewrite: a fixture without it names no schema version.`);
  }
  return text.replace(VERSION_FIELD, (_line, prefix: string, suffix: string) => `${prefix}${version}${suffix}`);
}

// Reads the version package.json ships and rewrites the fixture from it. Returns only what
// changed, so a rerun of an already-synced tree writes nothing and reports nothing.
export function syncReleaseFixture(root: string): { file: string; version: string } | null {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
  if (typeof manifest.version !== "string" || manifest.version.trim() === "") {
    throw new Error("package.json names no version to copy into the release schema fixture.");
  }
  const path = join(root, DEFAULT_SCHEMA_FIXTURE);
  const before = readFileSync(path, "utf8");
  const after = syncFixtureVersionText(before, manifest.version, DEFAULT_SCHEMA_FIXTURE);
  if (after === before) return null;
  writeFileSync(path, after);
  return { file: DEFAULT_SCHEMA_FIXTURE, version: manifest.version };
}

if (import.meta.main) {
  try {
    const changed = syncReleaseFixture(resolve(process.argv[2] ?? join(import.meta.dir, "..")));
    if (changed === null) process.stdout.write(`${DEFAULT_SCHEMA_FIXTURE}: already names the package version\n`);
    else process.stdout.write(`${changed.file}: version ${changed.version}\n`);
  } catch (error) {
    process.stderr.write(`sync-release-fixture: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
}
