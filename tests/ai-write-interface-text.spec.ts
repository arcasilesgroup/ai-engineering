// ARS-9, part of the ARS-6 plan: ai-write teaches the five rules for interface text
// through one reference, a trigger that names each screen surface, and one credit
// for the two sources the rules adapt. These checks read the shipped canon.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canonSkills } from "../src/embed.ts";
import { MAX_SKILL_DESCRIPTION_LENGTH, parseSkillFrontmatter, skillsLint } from "../src/commands/skills-lint.ts";

const ROOT = join(import.meta.dir, "..");
const SKILL_DIR = join(ROOT, "skills", "ai-write");
const SKILL_FILE = join(SKILL_DIR, "SKILL.md");
const REFERENCES_DIR = join(SKILL_DIR, "references");
const REFERENCE_PATH = "skills/ai-write/references/interface-text.md";
const REFERENCE_FILE = join(ROOT, REFERENCE_PATH);
const MAX_REFERENCE_BYTES = 3_000;

function shippedSkill(): { description: string; body: string } {
  const parsed = parseSkillFrontmatter(readFileSync(SKILL_FILE, "utf8"));
  if (!parsed.ok) throw new Error(`ai-write SKILL.md does not parse: ${parsed.message}`);
  return { description: parsed.frontmatter.fields["description"] ?? "", body: parsed.frontmatter.body };
}

function interfaceReference(): string {
  return readFileSync(REFERENCE_FILE, "utf8").replace(/\s+/g, " ");
}

describe("ai-write interface text — ARS-9", () => {
  test("ships one interface-text reference at 3,000 bytes or fewer", () => {
    const interfaceReferences = readdirSync(REFERENCES_DIR).filter((name) =>
      /(interface|screen|ui|copy|microcopy)/i.test(name),
    );
    expect(interfaceReferences).toEqual(["interface-text.md"]);
    expect(statSync(REFERENCE_FILE).size).toBeLessThanOrEqual(MAX_REFERENCE_BYTES);
    expect(canonSkills().has(REFERENCE_PATH)).toBe(true);
  });

  test("the trigger names buttons, labels, errors, empty states and tooltips", () => {
    const { description } = shippedSkill();
    expect(description.length).toBeLessThanOrEqual(MAX_SKILL_DESCRIPTION_LENGTH);
    const lower = description.toLowerCase();
    for (const surface of ["button", "label", "error", "empty state", "tooltip"]) {
      expect(lower, `trigger names ${surface}`).toContain(surface);
    }
  });

  test("the skill reads the interface-text reference only for screen text", () => {
    const { body } = shippedSkill();
    const flattened = body.replace(/\s+/g, " ");
    expect(flattened).toMatch(
      /\[references\/interface-text\.md\]\(references\/interface-text\.md\) only when the work is screen text/,
    );
  });

  test("the reference holds the five rules", () => {
    const reference = interfaceReference();
    const rules: Array<[string, RegExp]> = [
      ["delete text a person can act without", /Delete text a person can act without/i],
      ["customer words, one name per thing", /Use customer words, one name per thing/i],
      ["secondary help in a tooltip", /Put secondary help in a tooltip/i],
      ["plain literal words", /Write plain, literal words[\s\S]*?slogan[\s\S]*?"X, not Y"/i],
      ["buttons name the exact action", /Name the exact action on a button/i],
    ];
    for (const [rule, pattern] of rules) expect(pattern.test(reference), `rule: ${rule}`).toBe(true);
  });

  test("the reference adds the empty state, the invented number and the brand glossary pointer", () => {
    const reference = interfaceReference();
    expect(reference).toContain("An empty state says what the person will get");
    expect(reference).toContain("Never invent a number");
    expect(reference).toMatch(/brand glossary in the `tono-y-estilo` brand document/);
  });

  test("the brand glossary's own names are not repeated in the reference", () => {
    const reference = interfaceReference().toLowerCase();
    const glossaryNames = ["propuesta", "solicitud", "reserva", "boletín", "ciudad nueva", "capítulo", "aliados", "newsletter"];
    for (const name of glossaryNames) expect(reference, `glossary name ${name}`).not.toContain(name);
  });

  test("both sources are credited once, in the reference alone", () => {
    const reference = interfaceReference();
    const { body } = shippedSkill();
    for (const source of ["gwevans/skills", "heydamir/unslop"]) {
      expect(reference.split(source).length - 1, `${source} in the reference`).toBe(1);
      expect(body.includes(source), `${source} absent from SKILL.md`).toBe(false);
    }
    expect(reference).toContain("gwevans/skills (MIT)");
    expect(reference).toContain("heydamir/unslop (CC BY 4.0)");
  });

  test("the shipped skill canon passes skills.lint", () => {
    const report = skillsLint(ROOT);
    expect(report.findings).toEqual([]);
    expect(report.outcome).toBe("pass");
  });
});
