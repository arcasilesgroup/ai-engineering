// ai-design-md-planner writes a brand guide that follows the general design rules and
// records its few exceptions. These checks read the shipped template, example and
// references: no capitals labels, no monospace numbers, no capped text width, a pinned
// linter and no repeats of rules other skills now hold.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const PLANNER_DIR = join(ROOT, "skills", "ai-design-md-planner");

// designmd-spec.md is the upstream format specification copied verbatim at tag 0.4.0,
// so its own example text is not our guidance and stays untouched.
const OWN_FILES = [
  "SKILL.md",
  "assets/DESIGN.template.md",
  "assets/DESIGN.example.md",
  "references/anti-slop.md",
  "references/cli.md",
  "references/color-craft.md",
  "references/style-directions.md",
  "references/typography.md",
];

function read(relativePath: string): string {
  return readFileSync(join(PLANNER_DIR, relativePath), "utf8");
}

describe("ai-design-md-planner writes a guide that follows the general rules", () => {
  test("template and example carry the exceptions table the general rules require", () => {
    for (const file of ["assets/DESIGN.template.md", "assets/DESIGN.example.md"]) {
      const text = read(file);
      expect(text, `${file} has the heading`).toContain("## Exceptions to the general rules");
      expect(text, `${file} has the table header`).toContain("| Rule | Where | Why | Decided by |");
    }
    const template = read("assets/DESIGN.template.md");
    expect(template).toMatch(/never lowers accessibility or invents a fact/i);
    const example = read("assets/DESIGN.example.md");
    expect(example).toContain("| One label per field |");
  });

  test("own guidance asks for no capitals labels, monospace numbers or a 60 to 75 character measure", () => {
    const forbidden: Array<[string, RegExp]> = [
      ["uppercase labels", /\buppercase\b/i],
      ["label-caps token", /\blabel-caps\b/i],
      ["60 to 75 characters", /60[–-]75/],
      ["65ch cap", /\b65ch\b/],
      ["68 character cap", /\b68 characters?\b/],
      ["monospace for numbers", /(?:monospace|\bmono\b)[^\n]{0,20}?(?:for|carries?)\s+(?:all\s+)?(?:anything\s+)?(?:numerics?|numbers?|numeric|tabular|data|measured\s+data)\b/i],
      ["mono for IDs and numbers", /\bmono\s+for\s+ids\s+and\s+numbers\b/i],
      ["monospace for numerics list", /(?:monospace\s+for\s+anything\s+structural|For code,\s+numerics|metadata,\s+numerics|monospace\s+carries\s+the\s+data)/i],
      ["data tokens for numbers", /\bdata-(?:md|sm)\b/],
    ];
    for (const file of OWN_FILES) {
      const text = read(file);
      for (const [rule, pattern] of forbidden) {
        expect(pattern.test(text), `${file}: ${rule}`).toBe(false);
      }
    }
    const example = read("assets/DESIGN.example.md");
    expect(example).toContain("Cone numbers, temperatures, kiln IDs, timestamps and glaze percentages use Archivo");
    expect(read("references/typography.md")).toContain("**Measure: use the shared page container.**");
    expect(read("references/typography.md")).toContain("For code, commands, identifiers and other literal machine text.");
  });

  test("the linter is pinned to the reviewed release in every command", () => {
    for (const file of OWN_FILES) {
      const text = read(file);
      expect(text, `${file} uses no unpinned tag`).not.toContain("@google/design.md@latest");
      const commands = [...text.matchAll(/npx[^\n`]*@google\/design\.md[^\s`]*/g)].map((match) => match[0]);
      for (const command of commands) {
        expect(command, `${file}: ${command}`).toContain("@google/design.md@0.4.0");
      }
    }
    expect(read("SKILL.md")).toContain("npx -y @google/design.md@0.4.0 lint --format json DESIGN.md");
    expect(read("references/cli.md")).toContain("npx -y @google/design.md@0.4.0 lint --format json DESIGN.md");
  });

  test("anti-slop cuts the repeats of rules held by the audit, writing and measured checks", () => {
    const antiSlop = read("references/anti-slop.md");
    const removed: Array<[string, RegExp]> = [
      ["language section", /^## Language$/m],
      ["uppercase tell", /Uppercase everything/],
      ["measured gradient tells", /purple-to-cyan gradient/],
      ["measured glow tell", /Neon glow shadows/],
      ["decorative gradient tell", /Decorative background gradients/],
      ["capped measure", /Constrain the measure/],
      ["60 to 75 characters", /60[–-]75 characters/],
      ["proximity repetition", /Sections that belong together sit closer/],
      ["checklist gradient row", /No multi-hue decorative gradients/],
      ["checklist measure row", /Body measure constrained/],
      ["checklist small caps row", /positive on small caps/],
    ];
    for (const [rule, pattern] of removed) expect(pattern.test(antiSlop), rule).toBe(false);
    expect(antiSlop).toContain("## Final checklist");
    expect(antiSlop).toContain("## The three legitimate exceptions");
  });
});
