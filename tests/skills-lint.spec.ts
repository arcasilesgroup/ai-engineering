import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SKILLS = join(ROOT, "skills");
const TEMPLATES = join(ROOT, "templates");
const MAIN_REFS = /refs\/heads\/main|origin\/main/;
const FEATURE_PREFIX = /feat\/(?:<[^>]+>|[\w*.-]+)/i;

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function listSkillDocuments(): { name: string; directory: string; file: string }[] {
  return readdirSync(SKILLS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => ({
      name: entry.name,
      directory: join(SKILLS, entry.name),
      file: join(SKILLS, entry.name, "SKILL.md"),
    }))
    .filter(({ file }) => existsSync(file));
}

function parseFrontmatter(content: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!match) throw new Error("no frontmatter block");

  const fields: Record<string, string> = {};
  let key: string | null = null;
  let folded = "";
  for (const line of match[1]!.split(/\r?\n/)) {
    if (/^[a-zA-Z_-]+:/.test(line)) {
      if (key && folded) fields[key] = folded;
      const field = /^([a-zA-Z_-]+):\s*(.*)$/.exec(line)!;
      key = field[1]!;
      const value = field[2] ?? "";
      folded = "";
      if (value === ">" || value === ">-" || value === "|" || value === "|-") continue;
      if (value === "") continue;
      fields[key] = value.replace(/^\s*["']|["']$/g, "");
      key = null;
    } else if (/^\s+\S/.test(line) && key) {
      folded += (folded ? " " : "") + line.trim();
    } else if (line.trim()) {
      throw new Error(`unparsable frontmatter line: ${line.slice(0, 60)}`);
    }
  }
  if (key && folded) fields[key] = folded;
  return fields;
}

function relativeMarkdownLinks(content: string): string[] {
  return [...content.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)]
    .map((match) => match[1]!)
    .filter((link) => !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(link));
}

function lintSkill(
  name: string,
  content: string,
  resolvesRelativeLink: (link: string) => boolean,
): string[] {
  const problems: string[] = [];
  let fields: Record<string, string> = {};
  try {
    fields = parseFrontmatter(content);
  } catch (error) {
    problems.push(`frontmatter: ${(error as Error).message}`);
  }

  if (fields.name !== name) problems.push(`name: expected ${name}, received ${fields.name ?? "missing"}`);
  if (!fields.description?.trim()) problems.push("description: missing or empty");
  if (!markdownSection(content, "Lifecycle").trim()) problems.push("lifecycle: missing ## Lifecycle block");

  for (const link of relativeMarkdownLinks(content)) {
    let isResolved = false;
    try {
      isResolved = resolvesRelativeLink(decodeURIComponent(link.split(/[?#]/, 1)[0]!));
    } catch {
      isResolved = false;
    }
    if (!isResolved) problems.push(`link: ${link}`);
  }
  return problems;
}

function markdownSection(content: string, heading: string): string {
  const headingMatch = new RegExp(`^##\\s+${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").exec(content);
  if (!headingMatch) return "";
  const start = headingMatch.index + headingMatch[0].length;
  const nextHeading = /^#{1,2}\s+/m.exec(content.slice(start));
  return content.slice(start, nextHeading ? start + nextHeading.index : undefined);
}

function isMandatoryFeaturePrefix(line: string): boolean {
  if (!FEATURE_PREFIX.test(line)) return false;
  if (/\b(?:need not|not required|not mandatory|optional|any valid|does not have to|doesn't have to)\b/i.test(line)) {
    return false;
  }
  return (
    /\bon\s+(?:the\s+)?branch\s+`?feat\//i.test(line) ||
    /\bon\s+feat\//i.test(line) ||
    /\bwill\s+use\s+for\s+feat\//i.test(line) ||
    /\b(?:must|shall|required|mandatory|always)\b.{0,100}\bfeat\//i.test(line) ||
    /\bbranch(?:es)?\b.{0,60}\b(?:must|required|mandatory|always)\b.{0,60}\bfeat\//i.test(line)
  );
}

describe("CP11 skills lint", () => {
  test("every skills/*/SKILL.md satisfies the frontmatter, Lifecycle, and relative-link contract", () => {
    const problems = listSkillDocuments().flatMap(({ name, directory, file }) => {
      const content = readFileSync(file, "utf8");
      return lintSkill(name, content, (link) => existsSync(resolve(directory, link)))
        .map((problem) => `${name}: ${problem}`);
    });

    expect(problems).toEqual([]);
  });

  test("the lint helper detects a missing field and a broken relative link", () => {
    const fixture = [
      "---",
      "name: fixture",
      "---",
      "",
      "## Lifecycle",
      "Writes: nothing",
      "",
      "[broken](missing.md)",
    ].join("\n");

    expect(lintSkill("fixture", fixture, () => false)).toEqual([
      "description: missing or empty",
      "link: missing.md",
    ]);
  });

  test("skills, templates, and src contain no refs/heads/main or origin/main literals", () => {
    const roots = [join(ROOT, "src"), SKILLS, TEMPLATES];
    const offenders = roots
      .flatMap(listFiles)
      .filter((file) => MAIN_REFS.test(readFileSync(file, "utf8")))
      .map((file) => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });

  test("skills and templates do not require a feat/ branch prefix", () => {
    const offenders = [SKILLS, TEMPLATES]
      .flatMap(listFiles)
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split(/\r?\n/)
          .filter(isMandatoryFeaturePrefix)
          .map((line) => `${relative(ROOT, file)}: ${line.trim()}`),
      );

    expect(offenders).toEqual([]);
  });
});

// The paths a shipped skill used to write or point at, and no longer may: `.claude/reviews/`
// was one host's folder standing in for the project's own state, `/ai-design` named a skill
// that does not exist, and both script invocations were relative to this repository, so they
// resolved to nothing in the repository a consumer installs the skill into.
const RETIRED_REFERENCES: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: ".claude/reviews", pattern: /\.claude\/reviews/ },
  { name: "/ai-design", pattern: /\/ai-design(?![\w-])/ },
  { name: "scripts/audit.mjs", pattern: /scripts\/audit\.mjs/ },
  { name: "skills/ai-review-ui/capture.cjs", pattern: /skills\/ai-review-ui\/capture\.cjs/ },
];

describe("retired host paths stay retired in every shipped skill", () => {
  test("no skill or template carries a retired reference", () => {
    const offenders = [SKILLS, TEMPLATES]
      .flatMap(listFiles)
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split(/\r?\n/)
          .flatMap((line, index) =>
            RETIRED_REFERENCES.filter(({ pattern }) => pattern.test(line)).map(
              ({ name }) => `${relative(ROOT, file)}:${index + 1}: ${name} in "${line.trim()}"`,
            ),
          ),
      );

    expect(offenders).toEqual([]);
  });
});
