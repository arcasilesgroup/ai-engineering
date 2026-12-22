// tests/rules-infinitary.spec.ts — Tests for task 0.6 (PLAN-0-6 / AIE-73):
// Infinitary runbook generation from @arcasiles/engineering-rules, selective
// brief citation (never all 79 in one brief), Arcasiles Light/Dark theme
// contrast and OKLab separation, and measured brief token budgets.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { stripVTControlCharacters } from "node:util";
import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import {
  buildArcasilesThemes,
  buildInfinitaryPack,
  evaluateThemeContrast,
  estimateTokens,
  INFINITARY_BUDGET_SCHEMA,
  INFINITARY_OUTPUT_SCHEMA,
  INFINITARY_RUNBOOK_ID,
  INFINITARY_THEME_FLOORS,
  runbookSectionMatches,
  type Catalogue,
  type RunbookManifest,
  type TokenBudgetReport,
} from "../src/commands/rules-infinitary.ts";

const REPO = resolve(import.meta.dir, "..");
const SOURCE_CLI = join(REPO, "src", "cli.ts");
const TEMPLATES_DIR = join(REPO, "templates", "infinitary");
const RELEASE = catalogue as Catalogue;
const KNOWN_RULE_IDS = new Set(RELEASE.rules.map((rule) => rule.id));
const ALLOWED_RUNBOOK_EXTENSIONS = new Set([".md", ".txt", ".json", ".html", ".css", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp"]);

/** Verified arca-design-system primitive hex values (brand canon 5.0.1). */
const ARCA_DESIGN_SYSTEM_HEXES = new Set([
  "#faf9f7", // primitive.color.neutral.25 (surface.canvas)
  "#272727", // primitive.color.neutral.950 (text.primary / surface.inverse)
  "#f5f5f5", // primitive.color.neutral.50 (text.inverse)
  "#114f82", // primitive.color.blue.950 (text.link)
  "#8acdee", // primitive.color.blue.300 (text.link-inverse)
  "#8d5d27", // primitive.color.amber.900 (text.warning)
  "#f9be4a", // primitive.color.amber.500 (accent.fill)
  "#b3362a", // primitive.color.red.500 (text.danger)
  "#e39992", // primitive.color.red.300 (state.invalid-text-inverse)
  "#674a98", // primitive.color.lila.500
  "#b8a6dc", // primitive.color.lila.300
]);

let scratchHome: string;

beforeAll(() => {
  scratchHome = mkdtempSync(join(tmpdir(), "ai-eng-infinitary-home-"));
});

afterAll(() => {
  rmSync(scratchHome, { recursive: true, force: true });
});

function walkRelativeFiles(root: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root, { recursive: true }).map(String)) {
    const full = join(root, entry);
    if (existsSync(full) && !readdirSafeIsDir(full)) {
      found.push(entry.split(sep).join("/"));
    }
  }
  return found.sort();
}

function readdirSafeIsDir(path: string): boolean {
  try {
    readdirSync(path);
    return true;
  } catch {
    return false;
  }
}

function extractCitedRuleIds(markdown: string): string[] {
  const matches = markdown.match(/`([a-z][a-z0-9-]*\.[a-z0-9-]+)`/g) ?? [];
  const ids = new Set<string>();
  for (const token of matches) {
    const candidate = token.slice(1, -1);
    if (KNOWN_RULE_IDS.has(candidate)) ids.add(candidate);
  }
  return [...ids].sort();
}

describe("PLAN-0-6: selective Infinitary runbook generated from engineering-rules", () => {
  const pack = buildInfinitaryPack(RELEASE);
  const manifest = JSON.parse(pack.files.get("runbook/runbook.json") ?? "{}") as RunbookManifest;

  test("cites rules by id and never copies all 79 rules into any brief profile", () => {
    expect(RELEASE.rules.length).toBe(79);
    for (const profile of pack.tokenBudget.profiles) {
      expect(profile.ruleCount, profile.profile).toBeLessThan(RELEASE.rules.length);
      expect(profile.ruleCount, profile.profile).toBeGreaterThan(0);
    }

    const research = pack.tokenBudget.profiles.find((entry) => entry.profile === "project-research");
    expect(research?.sections).toEqual(["crew/voice.md"]);
    expect(research?.ruleCount).toBe(5);

    const projectPr = pack.tokenBudget.profiles.find((entry) => entry.profile === "project-change-pr");
    expect(projectPr?.sections).toEqual(["crew/project.md", "crew/delivery.md", "crew/voice.md"]);
    expect(projectPr?.ruleCount).toBe(43);

    const projectLocal = pack.tokenBudget.profiles.find((entry) => entry.profile === "project-change-local");
    expect(projectLocal?.sections).toEqual(["crew/project.md", "crew/voice.md"]);
    expect(projectLocal?.ruleCount).toBe(32);
  });

  test("keeps conditional domain rules out of crew sections and covers all 79 rules across crew plus on-demand skill", () => {
    const crewText = manifest.crew.map((section) => pack.files.get(`runbook/${section.file}`) ?? "").join("\n");
    const crewIds = new Set(extractCitedRuleIds(crewText));
    const skillText = pack.files.get("runbook/skills/arcasiles-engineering-rules/SKILL.md") ?? "";
    const skillIds = new Set(extractCitedRuleIds(skillText));

    for (const rule of RELEASE.rules) {
      if (rule["applies-when"] === "always") {
        expect(crewIds.has(rule.id), `always rule ${rule.id} must appear in a crew section`).toBe(true);
      } else {
        expect(crewIds.has(rule.id), `conditional rule ${rule.id} must not be injected into every brief`).toBe(false);
        expect(skillIds.has(rule.id), `conditional rule ${rule.id} must appear in the on-demand skill`).toBe(true);
      }
    }

    const combined = new Set([...crewIds, ...skillIds]);
    expect(combined.size).toBe(RELEASE.rules.length);
  });

  test("generates dynamically from the supplied catalogue with no hardcoded rule list", () => {
    const syntheticCatalogue: Catalogue = {
      version: "9.9.9-test",
      rules: [
        {
          id: "quality.custom-check",
          statement: "Run the synthetic quality check.",
          level: "blocking",
          since: "9.9.9",
          source: ["Synthetic Standard 1.0"],
          "applies-when": "always",
          "checked-by": "ai-eng check run quality.custom-check",
          "fixes-by-itself": null,
          owner: "test",
        },
        {
          id: "web.custom-ui",
          statement: "Check synthetic web UI contrast.",
          level: "advisory",
          since: "9.9.9",
          source: ["Synthetic WCAG"],
          "applies-when": "project.has-web-ui",
          "checked-by": null,
          "fixes-by-itself": null,
          owner: "test",
        },
      ],
    };

    const syntheticPack = buildInfinitaryPack(syntheticCatalogue);
    const projectMd = syntheticPack.files.get("runbook/crew/project.md") ?? "";
    const skillMd = syntheticPack.files.get("runbook/skills/arcasiles-engineering-rules/SKILL.md") ?? "";

    expect(projectMd).toContain("`quality.custom-check`");
    expect(projectMd).not.toContain("integrity.no-hook-bypass");
    expect(projectMd).not.toContain("web.custom-ui");
    expect(skillMd).toContain("`web.custom-ui`");
    expect(syntheticPack.tokenBudget.totalRules).toBe(2);
  });

  test("templates/infinitary/ matches the generator byte-for-byte and satisfies Infinitary's runbook file rules", () => {
    const onDisk = walkRelativeFiles(TEMPLATES_DIR);
    const expectedPaths = [...pack.files.keys()].sort();
    expect(onDisk).toEqual(expectedPaths);

    for (const [relativePath, expectedContent] of pack.files) {
      const actual = readFileSync(join(TEMPLATES_DIR, relativePath), "utf8");
      expect(actual, relativePath).toBe(expectedContent);
    }

    expect(manifest.id).toBe(INFINITARY_RUNBOOK_ID);
    expect(manifest.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(manifest.author.length).toBeGreaterThan(0);
    expect(manifest.version).toBe(RELEASE.version);

    for (const relativePath of expectedPaths) {
      if (!relativePath.startsWith("runbook/")) continue;
      const dot = relativePath.lastIndexOf(".");
      const extension = dot === -1 ? "" : relativePath.slice(dot).toLowerCase();
      expect(ALLOWED_RUNBOOK_EXTENSIONS.has(extension), relativePath).toBe(true);
    }

    expect(runbookSectionMatches({ place: ["project"], kind: ["implement"] }, { place: "project", kind: "implement", delivery: "direct-pr" })).toBe(true);
    expect(runbookSectionMatches({ place: ["project"], kind: ["implement"] }, { place: "personal", kind: "implement", delivery: "none" })).toBe(false);
  });
});

describe("PLAN-0-6: Arcasiles Light and Dark Infinitary themes", () => {
  test("use arca-design-system colors and pass WCAG contrast and OKLab separation floors", () => {
    const themes = buildArcasilesThemes();
    expect(themes.map((theme) => theme.base)).toEqual(["light", "dark"]);

    for (const theme of themes) {
      for (const hex of Object.values(theme.colors)) {
        expect(ARCA_DESIGN_SYSTEM_HEXES.has(hex.toLowerCase()), `${theme.name}: ${hex}`).toBe(true);
      }
      expect(theme.contrast.faults, theme.name).toEqual([]);
      expect(theme.contrast.passesMinimums, theme.name).toBe(true);
      expect(theme.contrast.textOnWorstSurface, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.text);
      expect(theme.contrast.accentOnCard, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.state);
      expect(theme.contrast.hotOnCard, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.state);
      expect(theme.contrast.dangerOnCard, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.state);
      expect(theme.contrast.captainOnCard, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.state);
      expect(theme.contrast.onAccentContrast, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.onAccent);
      expect(theme.contrast.distanceAccentHot, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.accentHotDistance);
      expect(theme.contrast.distanceAccentDanger, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.accentDangerDistance);
      expect(theme.contrast.distanceHotDanger, theme.name).toBeGreaterThanOrEqual(INFINITARY_THEME_FLOORS.hotDangerDistance);
    }
  });

  test("rejects a low-contrast theme seed with concrete faults", () => {
    const broken = evaluateThemeContrast({
      background: "#faf9f7",
      text: "#d7d7d7",
      accent: "#f9be4a",
      hot: "#f9be4a",
      danger: "#f9be4a",
      captain: "#d7d7d7",
    });
    expect(broken.passesMinimums).toBe(false);
    expect(broken.faults.length).toBeGreaterThan(0);
    expect(broken.faults.some((fault) => fault.includes("text contrast"))).toBe(true);
    expect(broken.faults.some((fault) => fault.includes("accent-hot distance"))).toBe(true);
  });
});

describe("PLAN-0-6: measured brief token budget and CLI subcommand", () => {
  test("records exact brief token counts strictly below the full 79-rule catalogue", () => {
    const budget = JSON.parse(readFileSync(join(TEMPLATES_DIR, "token-budget.json"), "utf8")) as TokenBudgetReport;
    expect(budget.schema).toBe(INFINITARY_BUDGET_SCHEMA);
    expect(budget.totalRules).toBe(79);
    expect(budget.fullCatalogueTokens).toBeGreaterThan(budget.maxBriefTokens * 5);

    for (const profile of budget.profiles) {
      const combined = profile.sections
        .map((file) => readFileSync(join(TEMPLATES_DIR, "runbook", file), "utf8"))
        .join("\n\n");
      expect(profile.bytes, profile.profile).toBe(Buffer.byteLength(combined, "utf8"));
      expect(profile.tokens, profile.profile).toBe(estimateTokens(combined));
      expect(profile.tokens, profile.profile).toBeLessThan(budget.fullCatalogueTokens);
    }
  });

  test("ai-eng rules infinitary --json and --out produce the full pack cleanly", () => {
    const outDir = mkdtempSync(join(tmpdir(), "ai-eng-infinitary-out-"));
    try {
      const run = spawnSync(process.execPath, [SOURCE_CLI, "rules", "infinitary", "--out", outDir, "--json"], {
        cwd: REPO,
        encoding: "utf8",
        env: { ...process.env, AI_ENG_HOME: scratchHome, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
      });
      expect(run.status).toBe(0);
      expect(stripVTControlCharacters(run.stderr ?? "")).toBe("");
      const parsed = JSON.parse(stripVTControlCharacters(run.stdout ?? "")) as {
        schema: string;
        catalogue: string;
        out: string;
        files: string[];
        tokenBudget: TokenBudgetReport;
      };
      expect(parsed.schema).toBe(INFINITARY_OUTPUT_SCHEMA);
      expect(parsed.catalogue).toBe(RELEASE.version);
      expect(parsed.out).toBe(outDir);
      expect(parsed.files.length).toBeGreaterThan(0);
      expect(walkRelativeFiles(outDir)).toEqual(walkRelativeFiles(TEMPLATES_DIR));
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
