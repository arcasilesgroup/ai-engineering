// ai-write teaches interface text through one short reference read only for screen
// work, a trigger that names each screen surface, and a glossary pointer that repeats
// none of the brand's names. These checks read the shipped canon and attribution.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canonSkills } from "../src/embed.ts";
import { MAX_SKILL_DESCRIPTION_LENGTH, parseSkillFrontmatter } from "../src/commands/skills-lint.ts";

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

describe("ai-write interface text", () => {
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

  test("the skill reads interface text only for screen work and keeps the document steps", () => {
    const { body } = shippedSkill();
    const flattened = body.replace(/\s+/g, " ");
    expect(flattened).toMatch(
      /\*\*Screen text\*\*[\s\S]*?\[references\/interface-text\.md\]\(references\/interface-text\.md\) only for that work and follow it in place of steps 2 to 5/,
    );
    for (const docStep of [
      "Read the tree the document is about. Not from memory, not `--help`.",
      "Write and keep it a document, not a cache.",
      "Verify before done. Walk every named file and command.",
      "Write only into the homes the user named (README.md, docs/, a wiki dir).",
    ]) {
      expect(flattened, `document step: ${docStep}`).toContain(docStep);
    }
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
    expect(reference).toContain("brand document `tono-y-estilo` wins");
    expect(reference).toContain("Glosario de interfaz: CTAs, formularios y estados");
    expect(reference).toContain("brand_doc('tono-y-estilo')");
  });

  test("the brand glossary's own names are not repeated in the reference", () => {
    const reference = interfaceReference().toLowerCase();
    const glossaryNames = [
      "propuesta",
      "solicitud",
      "reserva",
      "boletín",
      "ciudad nueva",
      "capítulo",
      "aliados",
      "newsletter",
      "proposal",
      "request",
      "booking",
      "artist roster",
      "new city",
      "allies",
    ];
    for (const name of glossaryNames) expect(reference, `glossary name ${name}`).not.toContain(name);
  });

  test("both sources are credited in NOTICE.md and the notices file, not the reference", () => {
    const notice = readFileSync(join(ROOT, "NOTICE.md"), "utf8");
    const aiWriteRow = notice.split("\n").find((line) => line.startsWith("| ai-write |")) ?? "";
    const credits: Array<[string, string, string, string]> = [
      ["gwevans/skills", "Grant Evans", "MIT", "https://github.com/gwevans/skills"],
      ["heydamir/unslop", "Damir Sokolovsky", "CC-BY-4.0", "https://github.com/heydamir/unslop"],
    ];
    const thirdPartyNotices = readFileSync(join(ROOT, "THIRD-PARTY-NOTICES.md"), "utf8");
    for (const [source, author, license, url] of credits) {
      expect(aiWriteRow, `NOTICE.md ai-write row names ${source}`).toContain(source);
      expect(aiWriteRow, `NOTICE.md ai-write row names ${author}`).toContain(author);
      expect(aiWriteRow, `NOTICE.md ai-write row names ${license}`).toContain(license);
      expect(aiWriteRow, `NOTICE.md ai-write row links ${source}`).toContain(url);
      expect(thirdPartyNotices, `THIRD-PARTY-NOTICES.md names ${source}`).toContain(source);
      expect(thirdPartyNotices, `THIRD-PARTY-NOTICES.md names ${author}`).toContain(author);
    }
    const reference = interfaceReference();
    const { body } = shippedSkill();
    for (const [source] of credits) {
      expect(reference.includes(source), `${source} absent from the reference`).toBe(false);
      expect(body.includes(source), `${source} absent from SKILL.md`).toBe(false);
    }
  });
});
