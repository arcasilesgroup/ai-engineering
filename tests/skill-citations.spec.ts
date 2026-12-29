// tests/skill-citations.spec.ts — a skill, agent, command or template that is gone is named
// nowhere a person or an agent would follow it, and a shipped skill names only shipped skills.
// Source: D-030, which took out the planner and the lane manager and asked for every
// reference to them to be repaired.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = join(import.meta.dir, "..");

/** What ai-engineering ships, typed by hand: the decision is this exact list (D-030). */
const SHIPPED_SKILLS = [
  "ai-architect", "ai-audit-code", "ai-audit-design", "ai-audit-docs", "ai-debug", "ai-design-md-planner", "ai-explore",
  "ai-geo-seo", "ai-issue-report", "ai-note", "ai-prototype", "ai-read-docs", "ai-refresh-project", "ai-research",
  "ai-review-ui", "ai-security", "ai-stress-test", "ai-test-planner", "ai-triage", "ai-verify", "ai-write",
];
const SHIPPED_AGENTS = ["ui-behavior-reviewer", "ui-visual-reviewer"];

/** What 5.1.0 shipped and D-030 took out. */
const GONE = [
  "ai-adversarial-loop", "ai-brainstorm", "ai-codegraph", "ai-orchestrator", "ai-pr", "ai-visual-recap", "ai-writing-behavior",
  "adversarial-reviewer", "checkpoint-planner", "fixer", "ai-eng work", "ai-eng worktree",
];

/** Names inside skills/ that start with `ai-` and are not skills. */
const OTHER_AI_NAMES = [
  "ai-engineering", "ai-eng", "ai-eng-check", "ai-eng-linux-x64", // the project, its program and what the program installs
  "ai-input", "ai-train", // Content-Signal keys in robots.txt
  "ai-geo-seo-probe", // the probe's user agent
  "ai-github-triage", "ai-triage-repo", "ai-triage-sha", // marks inside the triage page
];

/** Everything a person or an agent reads as current: what is installed and the living docs.
 *  History (CHANGELOG, DECISIONS, docs/history, docs/posts, docs/v6) keeps its old names. */
const LIVING_ROOTS = ["skills", "agents", "templates", "README.md", "CONTRIBUTING.md", "AGENTS.md", "FILEMAP.md",
  "docs/skills.md", "docs/cli.md", "docs/configuration.md", "docs/git-floor.md", "docs/infinitary.md",
  "docs/surface-capability-matrix.md", "docs/troubleshooting.md", "docs/what-this-misses.md"];

function filesUnder(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => filesUnder(join(path, name)));
}

type Living = { path: string; text: string };
const living: Living[] = LIVING_ROOTS.flatMap((root) => filesUnder(join(ROOT, root)))
  .map((path) => ({ path: relative(ROOT, path).split(sep).join("/"), text: readFileSync(path, "utf8") }));

/** One line per page and gone name it still carries, as a whole word: `ai-pr` is not `ai-prototype`. */
function stillNamed(pages: readonly Living[]): string[] {
  return pages.flatMap(({ path, text }) => GONE.filter((name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text)).map((name) => `${path}: ${name}`));
}

/** One line per page and `ai-` name it carries that is neither a shipped skill nor a known other name.
 *  Links are dropped first: another site's path can hold an `ai-` word. */
function unknownSkillNames(pages: readonly Living[]): string[] {
  const known = new Set([...SHIPPED_SKILLS, ...OTHER_AI_NAMES]);
  return pages.flatMap(({ path, text }) => {
    const names = text.replace(/https?:\/\/\S+/g, "").match(/(?<![\w-])ai-[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
    return [...new Set(names)].filter((name) => !known.has(name)).map((name) => `${path}: ${name}`);
  });
}

describe("what ai-engineering ships", () => {
  test("the skills are these 21 and the agents are the two ai-review-ui uses", () => {
    const folders = readdirSync(join(ROOT, "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    expect(folders.sort()).toEqual(SHIPPED_SKILLS);
    expect(readdirSync(join(ROOT, "agents")).sort()).toEqual(SHIPPED_AGENTS.map((name) => `${name}.md`));
  });
});

describe("no living page points at something that is gone", () => {
  test("no page names a skill, an agent or a command this release took out", () => {
    expect(living.length).toBeGreaterThan(SHIPPED_SKILLS.length);
    expect(stillNamed(living)).toEqual([]);
  });

  test("a page that still names one is caught, and a longer name is not mistaken for it", () => {
    const caught = "Run `/ai-pr`, then ai-eng work tidy.";
    expect(stillNamed([{ path: "page.md", text: caught }])).toEqual(["page.md: ai-pr", "page.md: ai-eng work"]);
    expect(stillNamed([{ path: "page.md", text: "`ai-prototype` and `ai-eng workflow` stay." }])).toEqual([]);
  });
});

describe("a shipped skill sends people only to skills that ship", () => {
  test("every ai- name inside skills/ is a shipped skill or a known other name", () => {
    const skillPages = living.filter(({ path }) => path.startsWith("skills/"));
    expect(skillPages.length).toBeGreaterThan(SHIPPED_SKILLS.length);
    expect(unknownSkillNames(skillPages)).toEqual([]);
  });

  test("a skill nobody ships is caught as a command and as a bare name, once per page", () => {
    const page = { path: "skills/ai-note/SKILL.md", text: "Use /ai-edit, then `ai-review`. /ai-edit again; /ai-review-ui and ai-eng stay." };
    expect(unknownSkillNames([page])).toEqual(["skills/ai-note/SKILL.md: ai-edit", "skills/ai-note/SKILL.md: ai-review"]);
  });

  test("an ai- word inside another site's link is not a skill name", () => {
    expect(unknownSkillNames([{ path: "page.md", text: "See https://example.com/docs/ai-features for the list." }])).toEqual([]);
  });
});
