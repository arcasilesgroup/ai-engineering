// Why: a public skill travels alone when the skills CLI copies its folder, and
// people outside the project read it. So a skill's text must name no brand or
// private address and no file that lives outside its own folder. The publisher's
// package name `@arcasiles/web-quality` and the project's own name are allowed.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SKILLS_DIR = join(ROOT, "skills");
const TEMPLATES_DIR = join(ROOT, "templates");

const TEXT_EXTENSIONS = new Set([".md", ".mjs", ".cjs", ".js", ".ts", ".sh", ".json", ".txt", ".yaml", ".yml"]);

// Names a skill uses for files in the governed project rather than in this
// repository. Several also exist at this repository's root, where they are its
// own project files, never a skill resource.
const GOVERNED_PROJECT_FILES = new Set([
  "AGENTS.md",
  "DECISIONS.md",
  "LEARNINGS.md",
  "FILEMAP.md",
  "PERMISSIONS.md",
  "CHANGELOG.md",
  "README.md",
  "CONTRIBUTING.md",
  "VISION.md",
  "SECURITY.md",
  "CODE_OF_CONDUCT.md",
  "NOTICE.md",
  "THIRD-PARTY-NOTICES.md",
  "DESIGN.md",
  "BEHAVIOR.md",
  "package.json",
  "tsconfig.json",
  "bunfig.toml",
  ".gitignore",
]);

const ALLOWED_PUBLIC_NAMES = [
  /@arcasiles\/web-quality/gi,
  /(?:https?:\/\/)?github\.com\/arcasilesgroup\/ai-engineering/gi,
  /\barcasilesgroup\/ai-engineering\b/gi,
];

// Family and project brands, private glossary ids and the private brand server
// tool. Accounts, domains and repository paths carry one of these words too.
const BRAND_OR_PRIVATE_PATTERN = /\barcasiles\w*\b|\bfintech[\s-]?conf\b|\bfintech-design-system\b|\barca-design-system\b|\bai-design-system\b|\btono-y-estilo\b|\bbrand_doc\b/g;
const CAPITALIZED_PRODUCT_BRAND = /\bSpacebar\b/g;

// A path-looking token: something with an extension, or at least one slash.
const PATH_TOKEN = /(?:\.{1,2}\/)*(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:md|html\.tpl|tpl|ts|tsx|mjs|cjs|js|json|css|sh|yml|yaml)\b|(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+/g;

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

const directoryListings = new Map<string, Set<string>>();
const fileExistence = new Map<string, boolean>();

function namesInDirectory(directory: string): Set<string> {
  const cached = directoryListings.get(directory);
  if (cached !== undefined) return cached;
  const names = new Set(readdirSync(directory));
  directoryListings.set(directory, names);
  return names;
}

/** Exact-case existence: macOS matches a wrong-case path in existsSync, and a
 *  path is only a skill's own file when its bytes spell the same name. */
function isFileWithExactCase(path: string): boolean {
  const cached = fileExistence.get(path);
  if (cached !== undefined) return cached;
  const fromRoot = relative(ROOT, path);
  let found = fromRoot !== "" && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`);
  let current = ROOT;
  if (found) {
    for (const segment of fromRoot.split(sep)) {
      if (!existsSync(current) || !statSync(current).isDirectory() || !namesInDirectory(current).has(segment)) {
        found = false;
        break;
      }
      current = join(current, segment);
    }
  }
  const result = found && existsSync(current) && statSync(current).isFile();
  fileExistence.set(path, result);
  return result;
}

function listSkillDirectories(): string[] {
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(SKILLS_DIR, entry.name, "SKILL.md")))
    .map((entry) => join(SKILLS_DIR, entry.name))
    .sort((left, right) => left.localeCompare(right, "en"));
}

function isTextFile(path: string): boolean {
  return TEXT_EXTENSIONS.has(path.slice(path.lastIndexOf(".")));
}

function isInsideFolder(path: string, folder: string): boolean {
  const fromFolder = relative(folder, path);
  return fromFolder !== "" && fromFolder !== ".." && !fromFolder.startsWith(`..${sep}`) && !fromFolder.startsWith(sep);
}

function isGovernedProjectFile(token: string): boolean {
  return token.startsWith(".ai-engineering/") || GOVERNED_PROJECT_FILES.has(token);
}

function stripAllowedPublicNames(line: string): string {
  return ALLOWED_PUBLIC_NAMES.reduce((text, pattern) => text.replace(pattern, " "), line);
}

function brandOffenders(file: string, lines: string[]): string[] {
  const offenders: string[] = [];
  lines.forEach((line, index) => {
    const cleaned = stripAllowedPublicNames(line);
    const matches = [
      ...cleaned.matchAll(BRAND_OR_PRIVATE_PATTERN),
      ...cleaned.matchAll(CAPITALIZED_PRODUCT_BRAND),
    ].map((match) => match[0]);
    for (const word of matches) {
      offenders.push(`${file}:${index + 1}: names "${word}" in "${line.trim().slice(0, 120)}"`);
    }
  });
  return offenders;
}

/** Every skill file and shared root template by basename, so a bare mention of
 *  a reference that lives in another skill still resolves to its real owner. */
function shippedFilesByBasename(): Map<string, string[]> {
  const byName = new Map<string, string[]>();
  const remember = (path: string): void => {
    const name = basename(path);
    byName.set(name, [...(byName.get(name) ?? []), relative(ROOT, path)]);
  };
  for (const file of listFiles(SKILLS_DIR)) remember(file);
  for (const entry of readdirSync(TEMPLATES_DIR, { withFileTypes: true })) {
    if (entry.isFile()) remember(join(TEMPLATES_DIR, entry.name));
  }
  return byName;
}

function stripLineSuffix(token: string): string {
  return token.replace(/:\d+(?:-\d+)?$/, "").replace(/[.,;:)]+$/, "");
}

function relativePathCandidates(file: string, skillDirectory: string, token: string): string[] {
  return [...new Set([
    resolve(dirname(file), token),
    resolve(skillDirectory, token),
    resolve(ROOT, token),
  ])];
}

function hasOwnerInsideSkill(owners: string[], skillDirectory: string): boolean {
  return owners.some((owner) => isInsideFolder(resolve(ROOT, owner), skillDirectory));
}

function pathOffenders(
  file: string,
  skillDirectory: string,
  lines: string[],
  shippedByBasename: Map<string, string[]>,
): string[] {
  const offenders: string[] = [];
  const fileRelative = relative(ROOT, file);
  lines.forEach((line, index) => {
    const reported = new Set<string>();
    const report = (message: string): void => {
      if (reported.has(message)) return;
      reported.add(message);
      offenders.push(`${fileRelative}:${index + 1}: ${message}`);
    };

    // A link target is a URL path, so it holds no backslash. Otherwise win32 path rules
    // read the `\d+` of a regular expression as a path from the drive root.
    for (const link of line.matchAll(/\]\(([^)\s\\]+)\)/g)) {
      const target = (link[1] ?? "").split("#", 1)[0] ?? "";
      if (target === "" || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("/")) continue;
      const resolvedLink = resolve(dirname(file), target);
      if (!isInsideFolder(resolvedLink, skillDirectory)) {
        report(`link "${link[1]}" resolves outside the skill folder`);
      }
    }

    for (const match of line.matchAll(PATH_TOKEN)) {
      const token = stripLineSuffix(match[0] ?? "");
      if (token === "" || token.startsWith("http") || token.startsWith("/") || token.startsWith("~") || token.startsWith("@")) continue;
      if (isGovernedProjectFile(token)) continue;
      const existingCandidates = relativePathCandidates(file, skillDirectory, token).filter(isFileWithExactCase);
      if (existingCandidates.some((candidate) => isInsideFolder(candidate, skillDirectory))) continue;
      const outside = existingCandidates.find((candidate) => isInsideFolder(candidate, ROOT));
      if (outside !== undefined) {
        report(`"${token}" resolves to ${relative(ROOT, outside)}, outside the skill folder`);
        continue;
      }
      if (!token.includes("/") && !token.includes("\\")) {
        const owners = shippedByBasename.get(token) ?? [];
        if (owners.length > 0 && !hasOwnerInsideSkill(owners, skillDirectory)) {
          report(`"${token}" lives in ${owners[0]}, outside the skill folder`);
        }
      }
    }
  });
  return offenders;
}

describe("public skills are neutral and self-contained", () => {
  test("no skill names a brand, a private address or a file outside its own folder", () => {
    const shippedByBasename = shippedFilesByBasename();
    const offenders: string[] = [];
    for (const skillDirectory of listSkillDirectories()) {
      for (const file of listFiles(skillDirectory).filter(isTextFile)) {
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        offenders.push(...brandOffenders(relative(ROOT, file), lines));
        offenders.push(...pathOffenders(file, skillDirectory, lines, shippedByBasename));
      }
    }
    expect(offenders).toEqual([]);
  });

  // Source: the self-contained skills rule. Text that only looks like a link is
  // ignored, and a real link out of the folder must still fail.
  test("a link to another skill's folder is reported", () => {
    const skillDirectory = join(SKILLS_DIR, "ai-verify");
    const lines = ["Write it with [the writing skill](../ai-write/)."];
    expect(pathOffenders(join(skillDirectory, "SKILL.md"), skillDirectory, lines, new Map())).toEqual([
      `${join("skills", "ai-verify", "SKILL.md")}:1: link "../ai-write/" resolves outside the skill folder`,
    ]);
  });
});
