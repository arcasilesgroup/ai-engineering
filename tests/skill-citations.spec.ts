// tests/skill-citations.spec.ts — a skill, agent, command or template that is gone is named
// nowhere a person or an agent would follow it. Source: D-030, which took out the planner
// and the lane manager and asked for every reference to them to be repaired.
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
