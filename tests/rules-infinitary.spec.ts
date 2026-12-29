// tests/rules-infinitary.spec.ts — Infinitary runbook generation from
// @arcasiles/engineering-rules, Arcasiles Light/Dark theme contrast and OKLab
// separation, and measured brief token budgets.
//
// The runbook's intent: the rules are guidance that stops nothing, the same ones the
// Arcasiles app serves, and a brief spends as few tokens on them as it can.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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
  type CatalogueRule,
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
    if (statSync(join(root, entry)).isFile()) found.push(entry.split(sep).join("/"));
  }
  return found.sort();
}

describe("Infinitary runbook generated from engineering-rules", () => {
  const pack = buildInfinitaryPack(RELEASE);
  const manifest = JSON.parse(pack.files.get("runbook/runbook.json") ?? "{}") as RunbookManifest;
  const ruleLines = [...pack.files]
    .filter(([path]) => path.startsWith("runbook/skills/"))
    .flatMap(([, content]) => content.split("\n"))
    .filter((line) => KNOWN_RULE_IDS.has(/^- `([^`]+)`: /.exec(line)?.[1] ?? ""));
  const idOf = (line: string) => line.split("`")[1] ?? "";

  test("a project brief gets a pointer under 100 tokens and no rule, and other briefs get nothing", () => {
    const received = Object.fromEntries(
      pack.tokenBudget.profiles.map(({ profile, sections, ruleCount }) => [profile, { sections, ruleCount }]),
    );
    const pointer = { sections: ["crew.md"], ruleCount: 0 };
    const nothing = { sections: [], ruleCount: 0 };
    expect(received).toEqual({
      "project-change-pr": pointer,
      "project-change-local": pointer,
      "project-review": pointer,
      "project-research": nothing,
      "personal-workspace": nothing,
    });
    expect(pack.tokenBudget.maxBriefTokens).toBeLessThan(100);
  });

  test("the topic files give every rule once, except the five the app already holds", () => {
    const heldByTheApp = new Set([
      "integrity.no-hook-bypass",
      "platform.merge-only-with-a-person",
      "platform.never-delete-unlanded-work",
      "platform.never-write-to-a-project",
      "platform.workers-never-address-the-person",
    ]);
    const expected = RELEASE.rules.map((rule) => rule.id).filter((id) => !heldByTheApp.has(id));
    expect(ruleLines.map(idOf).sort()).toEqual(expected.sort());
  });

  test("carries each rule's statement, source and check, so reading one needs no ai-eng command", () => {
    for (const line of ruleLines) {
      const rule = RELEASE.rules.find((candidate) => candidate.id === idOf(line))!;
      for (const expected of [rule.statement, ...rule.source, rule["checked-by"] ?? ""]) {
        expect(line, rule.id).toContain(expected);
      }
    }
  });

  test("generates from the supplied catalogue, so a rule removed there leaves the guide", () => {
    const retired = "integrity.no-suppression";
    const smallerCatalogue: Catalogue = { ...RELEASE, rules: RELEASE.rules.filter((rule) => rule.id !== retired) };

    const smallerPack = buildInfinitaryPack(smallerCatalogue);

    expect(ruleLines.map(idOf)).toContain(retired);
    expect([...smallerPack.files.values()].join("\n")).not.toContain(retired);
    expect(smallerPack.tokenBudget.totalRules).toBe(RELEASE.rules.length - 1);
  });

  test("a new release with an unknown area, condition or check stops the generator instead of losing the rule", () => {
    const known = RELEASE.rules.find((rule) => rule.id === "quality.tests")!;
    const withRule = (change: Partial<CatalogueRule>) => () =>
      buildInfinitaryPack({ ...RELEASE, rules: [{ ...known, ...change }] });

    expect(withRule({})).not.toThrow();
    expect(withRule({ id: "billing.invoices" })).toThrow("billing.invoices");
    expect(withRule({ "applies-when": "project.has-payments" })).toThrow("project.has-payments");
    expect(withRule({ "checked-by": "ai-eng check run billing" })).toThrow("ai-eng check run billing");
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
  test("records exact brief token counts strictly below the full catalogue", () => {
    const budget = JSON.parse(readFileSync(join(TEMPLATES_DIR, "token-budget.json"), "utf8")) as TokenBudgetReport;
    expect(budget.schema).toBe(INFINITARY_BUDGET_SCHEMA);
    expect(budget.totalRules).toBe(RELEASE.rules.length);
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
