// ai-audit-design judges a built page against the project's design guide, then 25
// general rules, beside the measured floor. These checks read the shipped canon,
// its attribution and the guide-first contract the ARS-25 spec gave the skill.
import { describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { MAX_SKILL_DESCRIPTION_LENGTH, parseSkillFrontmatter } from "../src/commands/skills-lint.ts";

const ROOT = join(import.meta.dir, "..");
const SKILL_FILE = join(ROOT, "skills", "ai-audit-design", "SKILL.md");
const FIXES_FILE = join(ROOT, "skills", "ai-audit-design", "references", "fixes.md");
const MAX_SKILL_BYTES = 5_500;

function shippedSkill(): { description: string; body: string } {
  const parsed = parseSkillFrontmatter(readFileSync(SKILL_FILE, "utf8"));
  if (!parsed.ok) throw new Error(`ai-audit-design SKILL.md does not parse: ${parsed.message}`);
  return { description: parsed.frontmatter.fields["description"] ?? "", body: parsed.frontmatter.body };
}

function normalized(text: string): string {
  return text.replace(/\s+/g, " ");
}

function section(body: string, heading: string): string {
  const start = body.indexOf(heading);
  if (start < 0) return "";
  const next = /^## \d\. /m.exec(body.slice(start + heading.length));
  return next ? body.slice(start, start + heading.length + next.index) : body.slice(start);
}

describe("ai-audit-design stays short and follows the project's guide first", () => {
  test("is at most 5,500 bytes with a valid description and licence", () => {
    expect(statSync(SKILL_FILE).size).toBeLessThanOrEqual(MAX_SKILL_BYTES);
    const { description } = shippedSkill();
    expect(description.length).toBeLessThanOrEqual(MAX_SKILL_DESCRIPTION_LENGTH);
    expect(description).toContain("any brand guide, or none");
    const frontmatter = parseSkillFrontmatter(readFileSync(SKILL_FILE, "utf8"));
    expect(frontmatter.ok && frontmatter.frontmatter.fields["name"]).toBe("ai-audit-design");
    expect(frontmatter.ok && frontmatter.frontmatter.fields["license"]).toBe("Apache-2.0");
  });

  test("finds the guide in order and never lets it win on accessibility or a true fact", () => {
    const { body } = shippedSkill();
    const guide = section(body, "## 1. Find the project's design guide");
    const order = ["AGENTS.md", ".ai-engineering/DESIGN.md", "DESIGN.md"].map((name) => guide.indexOf(name));
    expect(order.every((index) => index >= 0), "every source is named").toBe(true);
    expect(order[0]).toBeLessThan(order[1]!);
    expect(order[1]).toBeLessThan(order[2]!);
    expect(normalized(guide)).toContain(
      "With no guide, every rule below holds and the report says so; offer ai-design-md-planner.",
    );
    expect(normalized(guide)).toContain(
      "If a guide AGENTS.md names cannot be opened, say its name, try the next source, and never treat the project as having no guide in silence.",
    );
    expect(normalized(guide)).toContain(
      "The guide never wins on accessibility, a measured floor or a true fact: it cannot lower a step 2 error or allow an invented fact.",
    );
    expect(normalized(guide)).toContain("A difference the guide does not state is a finding, not a style.");
    expect(normalized(body).toLowerCase()).not.toContain("the design has the floor");
  });

  test("sends every real crop to fix, never excuses it with a note", () => {
    const reading = readFileSync(join(ROOT, "skills", "ai-audit-design", "references", "reading.md"), "utf8");
    expect(normalized(reading)).toContain(
      "When the crop hides nothing a person needs, report it as an engine false alarm; any other crop hides content a person cannot reach and is fixed, never excused by a note.",
    );
    expect(reading).not.toContain("that one is deliberate");
  });

  test("always runs web-quality 1.3.0 with the design pass, even with a project script", () => {
    const { body } = shippedSkill();
    const measure = section(body, "## 2. Measure");
    expect(normalized(measure)).toContain(
      "If the project declares an `a11y`, `web:floor` or `web-floor` script, run it too; these rules always run the design pass:",
    );
    expect(measure).toContain("@arcasiles/web-quality@1.3.0");
    expect(measure).toContain("--design");
    expect(measure).toContain("--json before.json");
    expect(normalized(measure)).toContain(
      "a `storageState` path for pages behind a sign-in",
    );
    expect(normalized(measure)).toContain(
      "That state file holds session cookies: gitignore it and never commit it.",
    );
    expect(body).not.toContain("@arcasiles/web-quality@1.0.2");
    expect(body.toLowerCase()).not.toContain("anti-slop gate");
    expect(readFileSync(FIXES_FILE, "utf8")).toContain("@arcasiles/web-quality@1.3.0");
    expect(readFileSync(FIXES_FILE, "utf8")).not.toContain("@arcasiles/web-quality@1.0.2");
  });

  test("asks exactly the 25 judgement questions and repeats no measured check", () => {
    const { body } = shippedSkill();
    const judge = section(body, "## 3. Judge");
    const questions = judge.split("\n").filter((line) => /^\d+\.\s/.test(line));
    expect(questions.map((line) => Number.parseInt(line, 10))).toEqual(
      Array.from({ length: 25 }, (_value, index) => index + 1),
    );
    const rules: Array<[string, RegExp]> = [
      ["each fact once", /Each fact appears once per page/],
      ["minimal", /Nothing stays that a person would not miss/],
      ["low-value numbers", /A number stays only if someone can act on it/],
      ["badge for exceptions only", /A badge marks an exception, never the normal case/],
      ["hide what does not apply", /A section that does not apply is hidden/],
      ["one label per field", /A field has one label/],
      ["one dominant element", /One element dominates each view/],
      ["one strong anchor", /one strong anchor, not bland/],
      ["above the fold", /above the fold on a 14-inch laptop, and holds at narrow widths/],
      ["colour for meaning", /Colour carries meaning/],
      ["never the sparkles icon", /An icon matches its meaning\. Never the sparkles icon/],
      ["logos instead of words", /shows its logo instead of its name/],
      ["shared container", /shared page container, with no extra maximum width/],
      ["control beside what it changes", /A control sits beside what it changes/],
      ["monospace for machine text", /Monospace is for code, commands and identifiers\. Menus and numbers use the text face/],
      ["charts", /Charts use straight lines and square marks, and show lone points/],
      ["whole row clickable", /The whole row is clickable, with a cue before hover/],
      ["summary first", /A summary comes first; long lists end in "Show more"/],
      ["one skeleton", /One skeleton, shaped like the final layout\. No empty flash while loading/],
      ["no nested dialogs", /No dialog opens another/],
      ["tabs and filters in the address", /Tabs and filters live in the address/],
      ["reuse on sibling pages", /A component is reused, and a change reaches every sibling page/],
      ["study real apps", /Study real apps that solve the same job/],
      ["three structures", /Draw three different structures and wait for a choice/],
      ["critique then delete", /Before showing, critique your screen and delete more/],
    ];
    for (const [rule, pattern] of rules) expect(pattern.test(judge), `rule: ${rule}`).toBe(true);
    const measured = ["nested border", "separator", "side stripe", "gradient", "glow", "capitals", "zero-padded", "control height", "selection weight", "filled button"];
    for (const check of measured) {
      expect(judge.toLowerCase(), `measured check repeated: ${check}`).not.toContain(check);
    }
  });

  test("grades each screen, leaves good ones alone, fixes in order and shows before and after", () => {
    const { body } = shippedSkill();
    expect(body).toContain("Grade each screen heavy, light or none. Leave a good screen alone.");
    expect(body).toContain("Fix in this order: floors, removals, hierarchy, space, behaviour.");
    expect(normalized(body)).toContain("show before and after at the widths that changed");
    expect(body).toContain("--baseline before.json");
  });

  test("renders its report from the shipped artifact design system and template", () => {
    const { body } = shippedSkill();
    expect(body).toContain("references/artifact-design.md");
    expect(body).toContain("Copy `templates/research.html.tpl` and fill its sections; write no CSS and no script.");
    expect(body).toContain(".ai-engineering/design/audits/NNN-name.html");
  });

  test("names no brand or private source; both rule sources are credited once in the notices", () => {
    const { body } = shippedSkill();
    const withoutPackage = body.replace(/@arcasiles\/web-quality/g, "");
    expect(withoutPackage).not.toMatch(/\barcasiles\w*\b|\bfintech[\s-]?conf\b|\barca-design-system\b|\bai-design-system\b|\btono-y-estilo\b|\bbrand_doc\b/i);
    const notice = readFileSync(join(ROOT, "NOTICE.md"), "utf8");
    const row = notice.split("\n").find((line) => line.startsWith("| ai-audit-design |")) ?? "";
    const thirdParty = readFileSync(join(ROOT, "THIRD-PARTY-NOTICES.md"), "utf8");
    const credits: Array<[string, string, string, string]> = [
      ["gwevans/skills", "Grant Evans", "MIT", "https://github.com/gwevans/skills"],
      ["heydamir/unslop", "Damir Sokolovsky", "CC-BY-4.0", "https://github.com/heydamir/unslop"],
    ];
    for (const [source, author, license, url] of credits) {
      expect(row, `NOTICE.md ai-audit-design row names ${source}`).toContain(source);
      expect(row, `NOTICE.md ai-audit-design row names ${author}`).toContain(author);
      expect(row, `NOTICE.md ai-audit-design row names ${license}`).toContain(license);
      expect(row, `NOTICE.md ai-audit-design row links ${source}`).toContain(url);
      expect(thirdParty, `THIRD-PARTY-NOTICES.md names ${source}`).toContain(source);
      expect(thirdParty, `THIRD-PARTY-NOTICES.md names ${author}`).toContain(author);
    }
    for (const [source] of credits) expect(body.includes(source), `${source} repeated in the skill`).toBe(false);
  });
});
