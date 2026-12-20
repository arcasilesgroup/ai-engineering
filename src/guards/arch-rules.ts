// The one place that finds a project's layer rules (D-014). Rules live in the
// configuration of the language's own tool; doctor reports the file, init selects the
// matching CI job and the Stop hook runs that tool. No part detects the rules again.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type ArchRuleStack = "js" | "rust" | "dotnet" | "python" | "go" | "legacy";

export type ArchRuleSource = {
  readonly file: string;
  readonly stack: ArchRuleStack;
};

const DEPENDENCY_CRUISER_CONFIGS = [".dependency-cruiser.js", ".dependency-cruiser.cjs", ".dependency-cruiser.mjs", ".dependency-cruiser.json"];
const GO_CONFIGS = [".golangci.yml", ".golangci.yaml", ".golangci.toml", ".golangci.json"];
const SKIP_DIRECTORIES = new Set(["node_modules", ".git", "bin", "obj", "dist", "target", "coverage", ".vs", "packages"]);
// The NuGet package id carries a vendor prefix (`TngTech.ArchUnitNET.xUnit`), so match
// ArchUnitNET after any dot-separated vendor segments.
const ARCHUNIT_PACKAGE = String.raw`(?:[A-Za-z0-9-]+\.)*ArchUnitNET`;
const ARCHUNIT_REFERENCE = new RegExp(String.raw`<PackageReference\b[^>]*\bInclude\s*=\s*["']${ARCHUNIT_PACKAGE}(?:\.|["'])`, "i");
const TEST_PROJECT = new RegExp(
  String.raw`<PackageReference\b[^>]*\bInclude\s*=\s*["'](?:Microsoft\.NET\.Test\.Sdk|xunit|NUnit|MSTest\.TestFramework|${ARCHUNIT_PACKAGE}\.(?:xUnit|NUnit|MSTest))["']|<IsTestProject>\s*true\s*<`,
  "i",
);

/** True for a file that can hold the project's dependency-cruiser rules, as `archRules` finds them. */
export const isDependencyCruiserConfig = (path: string): boolean => DEPENDENCY_CRUISER_CONFIGS.includes(path);

export function readIfPresent(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** True when deny.toml declares a `[bans]` entry with `wrappers`, the cargo-deny form of a
 *  layer rule: a banned crate that only the listed wrapper crates may depend on. */
function hasBansWrappers(denyToml: string): boolean {
  let inBans = false;
  for (const raw of denyToml.split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[{1,2}([^[\]#]+)\]{1,2}/.exec(line);
    if (header !== null) {
      inBans = /^bans(?:\.|$)/.test((header[1] ?? "").trim());
      continue;
    }
    if (inBans && /\bwrappers\s*=\s*\[[^\]]*\S/.test(line)) return true;
  }
  return false;
}

function walkProjectFiles(root: string): string[] {
  const found: string[] = [];
  const visit = (directory: string, prefix: string, depth: number): void => {
    if (depth > 5 || found.length > 200) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || SKIP_DIRECTORIES.has(entry.name)) continue;
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) visit(join(directory, entry.name), path, depth + 1);
      else if (path.endsWith(".csproj")) found.push(path);
    }
  };
  visit(root, "", 0);
  return found.sort((left, right) => left.localeCompare(right));
}

/** The .csproj of the test project that references ArchUnitNET, or null. */
function archUnitProject(root: string): string | null {
  for (const path of walkProjectFiles(root)) {
    const text = readIfPresent(join(root, path));
    if (ARCHUNIT_REFERENCE.test(text) && TEST_PROJECT.test(text)) return path;
  }
  return null;
}

/** The project's layer rules and the stack they belong to, or null when it has none. */
export function archRules(root: string): ArchRuleSource | null {
  const cruiser = DEPENDENCY_CRUISER_CONFIGS.find((name) => existsSync(join(root, name)));
  if (cruiser !== undefined) return { file: cruiser, stack: "js" };
  if (existsSync(join(root, ".importlinter"))) return { file: ".importlinter", stack: "python" };
  if (readIfPresent(join(root, "pyproject.toml")).includes("[tool.importlinter]")) return { file: "pyproject.toml", stack: "python" };
  if (readIfPresent(join(root, "setup.cfg")).includes("[importlinter]")) return { file: "setup.cfg", stack: "python" };
  const golangci = GO_CONFIGS.find((name) => readIfPresent(join(root, name)).includes("depguard"));
  if (golangci !== undefined) return { file: golangci, stack: "go" };
  if (hasBansWrappers(readIfPresent(join(root, "deny.toml")))) return { file: "deny.toml", stack: "rust" };
  const csproj = archUnitProject(root);
  if (csproj !== null) return { file: csproj, stack: "dotnet" };
  const legacy = ".ai-engineering/arch.rules.json";
  try {
    const parsed = JSON.parse(readIfPresent(join(root, ".ai-engineering", "arch.rules.json"))) as { rules?: unknown };
    if (Array.isArray(parsed.rules) && parsed.rules.length > 0) return { file: legacy, stack: "legacy" };
  } catch {
    // absent or not JSON: not a rules file
  }
  return null;
}

/** The file that holds this project's layer rules, or null. */
export function archRulesFile(root: string): string | null {
  return archRules(root)?.file ?? null;
}
