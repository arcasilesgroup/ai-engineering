// src/commands/rules-infinitary.ts — Generates the Infinitary runbook, Arcasiles
// Light/Dark theme definitions, and measured brief token budget from the pinned
// @arcasiles/engineering-rules catalogue.
//
// Every rule line and count comes from the catalogue passed in. The only rules named
// here are the few the app already holds (LEFT_OUT); a new area, condition or check
// without a place stops the generator instead of dropping a rule in silence.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type CatalogueRule = {
  readonly id: string;
  readonly statement: string;
  readonly level: string;
  readonly since: string;
  readonly source: readonly string[];
  readonly "applies-when": string;
  readonly "checked-by": string | null;
  readonly "fixes-by-itself": string | null;
  readonly owner: string;
  readonly "unchecked-because"?: string;
  readonly "axe-rules"?: readonly string[];
  readonly "ahead-of-legal-baseline"?: true;
};

export type Catalogue = {
  readonly version: string;
  readonly rules: readonly CatalogueRule[];
};

export type RunbookSelector = {
  readonly kind?: readonly string[];
  readonly place?: readonly ("project" | "personal")[];
  readonly delivery?: readonly string[];
  readonly care?: readonly string[];
};

export type RunbookCrewSection = {
  readonly file: string;
  readonly when: RunbookSelector;
};

export type RunbookManifest = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly author: string;
  readonly version: string;
  readonly crew: readonly RunbookCrewSection[];
  readonly skills: string;
};

export type BriefFacts = {
  readonly place: "project" | "personal";
  readonly kind: string;
  readonly delivery: string;
};

export type BriefProfileMeasurement = {
  readonly profile: string;
  readonly facts: BriefFacts;
  readonly sections: readonly string[];
  readonly ruleCount: number;
  readonly bytes: number;
  readonly tokens: number;
};

export type TokenBudgetReport = {
  readonly schema: "urn:ai-eng:infinitary-budget:1";
  readonly catalogueVersion: string;
  readonly totalRules: number;
  readonly fullCatalogueBytes: number;
  readonly fullCatalogueTokens: number;
  readonly maxBriefTokens: number;
  readonly profiles: readonly BriefProfileMeasurement[];
};

export type ThemeSeed = {
  readonly background: string;
  readonly text: string;
  readonly accent: string;
  readonly hot: string;
  readonly danger: string;
  readonly captain: string;
};

export type ThemeTokenSource = Record<keyof ThemeSeed, string>;

export type ThemeContrastMetrics = {
  readonly textOnWorstSurface: number;
  readonly accentOnCard: number;
  readonly hotOnCard: number;
  readonly dangerOnCard: number;
  readonly captainOnCard: number;
  readonly onAccentContrast: number;
  readonly distanceAccentHot: number;
  readonly distanceAccentDanger: number;
  readonly distanceHotDanger: number;
  readonly passesMinimums: boolean;
  readonly faults: readonly string[];
};

export type InfinitaryThemeSpec = {
  readonly id: string;
  readonly name: string;
  readonly base: "light" | "dark";
  readonly colors: ThemeSeed;
  readonly tokenSources: ThemeTokenSource;
  readonly contrast: ThemeContrastMetrics;
};

export type GeneratedInfinitaryPack = {
  readonly files: ReadonlyMap<string, string>;
  readonly tokenBudget: TokenBudgetReport;
  readonly themes: readonly InfinitaryThemeSpec[];
};

export const INFINITARY_RUNBOOK_ID = "arcasiles-engineering-rules";
export const INFINITARY_BUDGET_SCHEMA = "urn:ai-eng:infinitary-budget:1";
export const INFINITARY_OUTPUT_SCHEMA = "urn:ai-eng:rules-infinitary:1";

/** Infinitary's own WCAG contrast and OKLab separation floors (colorThemes.ts). */
export const INFINITARY_THEME_FLOORS = {
  text: 7,
  state: 3,
  onAccent: 4.5,
  accentHotDistance: 0.12,
  accentDangerDistance: 0.12,
  hotDangerDistance: 0.06,
} as const;

const BRIEF_PROFILES: ReadonlyArray<{ readonly profile: string; readonly facts: BriefFacts }> = [
  { profile: "project-change-pr", facts: { place: "project", kind: "implement", delivery: "direct-pr" } },
  { profile: "project-change-local", facts: { place: "project", kind: "implement", delivery: "local" } },
  { profile: "project-review", facts: { place: "project", kind: "review", delivery: "direct-pr" } },
  { profile: "project-research", facts: { place: "project", kind: "research", delivery: "none" } },
  { profile: "personal-workspace", facts: { place: "personal", kind: "implement", delivery: "none" } },
];

/** Six-color seeds sourced verbatim from arca-design-system primitives (brand canon 5.0.1). */
const ARCASILES_THEME_SEEDS: ReadonlyArray<{
  readonly id: string;
  readonly name: string;
  readonly base: "light" | "dark";
  readonly colors: ThemeSeed;
  readonly tokenSources: ThemeTokenSource;
}> = [
  {
    id: "own-arcasiles-light",
    name: "Arcasiles Light",
    base: "light",
    colors: {
      background: "#faf9f7",
      text: "#272727",
      accent: "#114f82",
      hot: "#8d5d27",
      danger: "#b3362a",
      captain: "#674a98",
    },
    tokenSources: {
      background: "primitive.color.neutral.25 (surface.canvas)",
      text: "primitive.color.neutral.950 (text.primary)",
      accent: "primitive.color.blue.950 (text.link)",
      hot: "primitive.color.amber.900 (text.warning)",
      danger: "primitive.color.red.500 (text.danger)",
      captain: "primitive.color.lila.500",
    },
  },
  {
    id: "own-arcasiles-dark",
    name: "Arcasiles Dark",
    base: "dark",
    colors: {
      background: "#272727",
      text: "#f5f5f5",
      accent: "#8acdee",
      hot: "#f9be4a",
      danger: "#e39992",
      captain: "#b8a6dc",
    },
    tokenSources: {
      background: "primitive.color.neutral.950 (surface.inverse)",
      text: "primitive.color.neutral.50 (text.inverse)",
      accent: "primitive.color.blue.300 (text.link-inverse)",
      hot: "primitive.color.amber.500 (accent.fill)",
      danger: "primitive.color.red.300 (state.invalid-text-inverse)",
      captain: "primitive.color.lila.300",
    },
  },
];

// --- Color math: sRGB, WCAG 2.2 relative luminance, OKLab, OKLCH ---

type Rgb = readonly [number, number, number];
type Lch = { readonly L: number; readonly C: number; readonly H: number };

const SHIPPED_ON_ACCENT = "#05070d";

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16) / 255,
    Number.parseInt(clean.slice(2, 4), 16) / 255,
    Number.parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function rgbToHex([r, g, b]: Rgb): string {
  const toByte = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function linearizeChannel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function gammaEncodeChannel(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(linearizeChannel) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(firstHex: string, secondHex: string): number {
  const first = relativeLuminance(firstHex);
  const second = relativeLuminance(secondHex);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToOklab([r0, g0, b0]: Rgb): Rgb {
  const r = linearizeChannel(r0);
  const g = linearizeChannel(g0);
  const b = linearizeChannel(b0);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gammaEncodeChannel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gammaEncodeChannel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gammaEncodeChannel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function hexToOklch(hex: string): Lch {
  const [L, a, b] = rgbToOklab(hexToRgb(hex));
  return { L, C: Math.hypot(a, b), H: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

function isInGamut(rgb: Rgb): boolean {
  return rgb.every((channel) => channel >= -0.0005 && channel <= 1.0005);
}

function oklchToHex({ L: given, C, H }: Lch): string {
  const L = Math.min(1, Math.max(0, given));
  const atChroma = (chroma: number) =>
    oklabToRgb([L, chroma * Math.cos((H * Math.PI) / 180), chroma * Math.sin((H * Math.PI) / 180)]);
  if (isInGamut(atChroma(C))) return rgbToHex(atChroma(C));
  let low = 0;
  let high = C;
  for (let step = 0; step < 24; step++) {
    const mid = (low + high) / 2;
    if (isInGamut(atChroma(mid))) low = mid;
    else high = mid;
  }
  return rgbToHex(atChroma(low));
}

export function oklabDistance(firstHex: string, secondHex: string): number {
  const first = rgbToOklab(hexToRgb(firstHex));
  const second = rgbToOklab(hexToRgb(secondHex));
  return Math.hypot(first[0] - second[0], first[1] - second[1], first[2] - second[2]);
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundThree(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Evaluates a six-color seed against Infinitary's exact surface steps, WCAG
 *  contrast floors, and OKLab state-color separation thresholds. */
export function evaluateThemeContrast(seed: ThemeSeed): ThemeContrastMetrics {
  const bg = hexToOklch(seed.background);
  const isDark = bg.L < 0.6;
  const hue = bg.C < 0.004 ? hexToOklch(seed.accent).H : bg.H;
  const steps = isDark ? [0, 0.036, 0.066, 0.102] : [0, 0.023, 0.042, -0.016];
  const chromaScale = isDark ? [1, 1.45, 2.1, 2.6] : [1, 0.6, 0.15, 1.4];
  const minLightness = isDark ? [0, 0.125, 0.16, 0.195] : [0, 0, 0, 0];
  const chromaCap = Math.max(0.06, bg.C);

  const surfaces = steps.map((delta, index) =>
    index === 0
      ? seed.background.toLowerCase()
      : oklchToHex({
          L: Math.min(1, Math.max(bg.L + delta, minLightness[index] ?? 0)),
          C: Math.min(chromaCap, bg.C * (chromaScale[index] ?? 1)),
          H: hue,
        }),
  );
  const bg0 = surfaces[0]!;
  const bg2 = surfaces[2]!;
  const bg3 = surfaces[3]!;
  const worstTextSurface = isDark ? bg3 : bg0;

  const textOnWorstSurface = contrastRatio(seed.text, worstTextSurface);
  const accentOnCard = contrastRatio(seed.accent, bg2);
  const hotOnCard = contrastRatio(seed.hot, bg2);
  const dangerOnCard = contrastRatio(seed.danger, bg2);
  const captainOnCard = contrastRatio(seed.captain, bg2);

  const onAccent =
    isDark && contrastRatio(bg0, seed.accent) >= contrastRatio("#ffffff", seed.accent)
      ? bg0
      : contrastRatio("#ffffff", seed.accent) >= contrastRatio(SHIPPED_ON_ACCENT, seed.accent)
        ? "#ffffff"
        : SHIPPED_ON_ACCENT;
  const onAccentContrast = contrastRatio(onAccent, seed.accent);

  const distanceAccentHot = oklabDistance(seed.accent, seed.hot);
  const distanceAccentDanger = oklabDistance(seed.accent, seed.danger);
  const distanceHotDanger = oklabDistance(seed.hot, seed.danger);

  const faults: string[] = [];
  if (textOnWorstSurface < INFINITARY_THEME_FLOORS.text)
    faults.push(`text contrast ${roundTwo(textOnWorstSurface)}:1 < ${INFINITARY_THEME_FLOORS.text}:1`);
  if (accentOnCard < INFINITARY_THEME_FLOORS.state)
    faults.push(`accent contrast ${roundTwo(accentOnCard)}:1 < ${INFINITARY_THEME_FLOORS.state}:1`);
  if (hotOnCard < INFINITARY_THEME_FLOORS.state)
    faults.push(`hot contrast ${roundTwo(hotOnCard)}:1 < ${INFINITARY_THEME_FLOORS.state}:1`);
  if (dangerOnCard < INFINITARY_THEME_FLOORS.state)
    faults.push(`danger contrast ${roundTwo(dangerOnCard)}:1 < ${INFINITARY_THEME_FLOORS.state}:1`);
  if (captainOnCard < INFINITARY_THEME_FLOORS.state)
    faults.push(`captain contrast ${roundTwo(captainOnCard)}:1 < ${INFINITARY_THEME_FLOORS.state}:1`);
  if (onAccentContrast < INFINITARY_THEME_FLOORS.onAccent)
    faults.push(`onAccent contrast ${roundTwo(onAccentContrast)}:1 < ${INFINITARY_THEME_FLOORS.onAccent}:1`);
  if (distanceAccentHot < INFINITARY_THEME_FLOORS.accentHotDistance)
    faults.push(`accent-hot distance ${roundThree(distanceAccentHot)} < ${INFINITARY_THEME_FLOORS.accentHotDistance}`);
  if (distanceAccentDanger < INFINITARY_THEME_FLOORS.accentDangerDistance)
    faults.push(`accent-danger distance ${roundThree(distanceAccentDanger)} < ${INFINITARY_THEME_FLOORS.accentDangerDistance}`);
  if (distanceHotDanger < INFINITARY_THEME_FLOORS.hotDangerDistance)
    faults.push(`hot-danger distance ${roundThree(distanceHotDanger)} < ${INFINITARY_THEME_FLOORS.hotDangerDistance}`);

  return {
    textOnWorstSurface: roundTwo(textOnWorstSurface),
    accentOnCard: roundTwo(accentOnCard),
    hotOnCard: roundTwo(hotOnCard),
    dangerOnCard: roundTwo(dangerOnCard),
    captainOnCard: roundTwo(captainOnCard),
    onAccentContrast: roundTwo(onAccentContrast),
    distanceAccentHot: roundThree(distanceAccentHot),
    distanceAccentDanger: roundThree(distanceAccentDanger),
    distanceHotDanger: roundThree(distanceHotDanger),
    passesMinimums: faults.length === 0,
    faults,
  };
}

export function buildArcasilesThemes(): readonly InfinitaryThemeSpec[] {
  return ARCASILES_THEME_SEEDS.map((entry) => ({
    ...entry,
    contrast: evaluateThemeContrast(entry.colors),
  }));
}

// --- Runbook generation from @arcasiles/engineering-rules ---

/** Rules the host app already holds, or settles the other way, so no agent is told them. */
const LEFT_OUT: Readonly<Record<string, string>> = {
  "platform.never-write-to-a-project": "Each task has its own working copy, and a push to the default branch is refused.",
  "platform.merge-only-with-a-person": "A change merges by the person's click or standing approval, which the app holds.",
  "platform.never-delete-unlanded-work": "The app saves a removed working copy's unmerged work.",
  "platform.workers-never-address-the-person": "In the app a crewmate asks the person on a card.",
  "integrity.no-hook-bypass": "The app's own instructions and the ai-eng guard already say it.",
};

type Topic = {
  readonly file: string;
  readonly title: string;
  /** Finishes "your task". */
  readonly when: string;
  /** Rule id prefixes, up to the first dot. */
  readonly areas: readonly string[];
};

const TOPICS: readonly Topic[] = [
  {
    file: "code.md",
    title: "Code",
    when: "changes source code, tests or build settings",
    areas: ["style", "quality", "architecture", "build", "conformance"],
  },
  {
    file: "secrets.md",
    title: "Secrets, access, personal data and cryptography",
    when: "touches secrets, sign-in, access rights, personal data, monitoring, logs, test fixtures, prompts or cryptography",
    areas: ["secrets", "security", "privacy", "pqc"],
  },
  {
    file: "commits.md",
    title: "Commits, checks and dependencies",
    when: "commits a change, runs its checks or adds a dependency",
    areas: ["integrity", "platform", "agents", "supply-chain"],
  },
  { file: "release.md", title: "Releases", when: "prepares a release", areas: ["release"] },
  { file: "messages.md", title: "Reports and cards", when: "writes a report or a card", areas: ["voice"] },
  { file: "web.md", title: "Web pages", when: "changes a page or a screen", areas: ["web"] },
  {
    file: "monitoring.md",
    title: "Monitoring",
    when: "changes error reports, traces, logs, uptime checks or analytics",
    areas: ["observability"],
  },
  { file: "api.md", title: "HTTP interfaces", when: "changes an HTTP interface", areas: ["api"] },
  { file: "database.md", title: "Databases", when: "changes a database schema or migration", areas: ["data"] },
  {
    file: "infrastructure.md",
    title: "Infrastructure and containers",
    when: "changes infrastructure or container files",
    areas: ["infra"],
  },
  { file: "docs.md", title: "Documentation", when: "changes documentation", areas: ["docs"] },
  {
    file: "ai.md",
    title: "AI features",
    when: "changes an AI feature of the product, such as a model, a prompt or a tool",
    areas: ["ai"],
  },
];

/** What a rule's `applies-when` fact means for the agent reading it. */
const CONDITIONS: Readonly<Record<string, string>> = {
  always: "",
  "ci.github-actions": "with GitHub Actions workflows",
  "project.has-web-ui": "with a web interface",
  "project.has-design-system": "with a design system",
  "project.has-docs": "with documentation",
  "project.has-ai-features": "with AI features",
  "project.has-api": "with an HTTP interface",
  "project.has-database": "with a database",
  "project.has-server": "with a server",
  "project.has-infrastructure": "with infrastructure code",
  "project.has-containers": "with container files",
  "project.wants-iso-27001": "that follows ISO 27001",
};

/** Where a named check runs, so no agent starts a hook or a scheduled check by hand. */
const CHECK_PLACES: readonly (readonly [command: RegExp, place: string])[] = [
  [/^ai-eng (chain|git) /, "while you work"],
  [/^web-quality measure /, "before the merge"],
  [/^web-quality ready /, "on the live site"],
  [/^ai-eng check run conformance\.traceability$/, "on a schedule, not by your task"],
];

const GUIDANCE =
  "These rules are guidance: none of them stops a task or a merge, and the project's own instructions win over them.";

function areaOf(rule: CatalogueRule): string {
  return rule.id.slice(0, rule.id.indexOf("."));
}

function sortById(rules: readonly CatalogueRule[]): CatalogueRule[] {
  return [...rules].sort((left, right) => left.id.localeCompare(right.id));
}

function checkPlace(command: string): string {
  const found = CHECK_PLACES.find(([pattern]) => pattern.test(command));
  if (found === undefined) throw new Error(`Say in CHECK_PLACES where \`${command}\` runs.`);
  return found[1];
}

function ruleLine(rule: CatalogueRule): string {
  const condition = CONDITIONS[rule["applies-when"]];
  if (condition === undefined) throw new Error(`Say in CONDITIONS what ${rule["applies-when"]} means.`);
  const only = condition === "" ? "" : ` Only in a project ${condition}.`;
  const command = rule["checked-by"];
  const check = command === null ? "" : ` Check, ${checkPlace(command)}: \`${command}\`.`;
  return `- \`${rule.id}\`: ${rule.statement}${only} Source: ${rule.source.join("; ")}.${check}`;
}

/** The topics that hold at least one rule, each with its rules. */
function rulesByTopic(rules: readonly CatalogueRule[]): ReadonlyMap<Topic, readonly CatalogueRule[]> {
  const served = rules.filter((rule) => !Object.hasOwn(LEFT_OUT, rule.id));
  const stray = served.find((rule) => !TOPICS.some(({ areas }) => areas.includes(areaOf(rule))));
  if (stray !== undefined) throw new Error(`Give ${stray.id} a topic in TOPICS.`);
  const grouped = TOPICS.map((topic) => [topic, served.filter((rule) => topic.areas.includes(areaOf(rule)))] as const);
  return new Map(grouped.filter(([, items]) => items.length > 0));
}

function renderCrewSection(): string {
  return `# Arcasiles Engineering Rules

${GUIDANCE}
Before you start, open skill \`${INFINITARY_RUNBOOK_ID}\` and read only the topic files your task touches.
In a review, name a broken rule by its id, as advice.
`;
}

function renderSkill(version: string, topics: readonly Topic[]): string {
  return `---
name: ${INFINITARY_RUNBOOK_ID}
description: The Arcasiles Engineering Rules by topic. Open for the topics your task touches.
license: CC-BY-4.0
---

# Arcasiles Engineering Rules

${GUIDANCE}
Read only the files your task touches:

${topics.map(({ file, when }) => `- \`${file}\`: your task ${when}.`).join("\n")}

A rule that names a check says where it runs. Where the project has no such command, go on and say the check did not run.

Arcasiles Engineering Rules ${version}, Arcasiles Group, CC-BY-4.0: https://github.com/arcasilesgroup/engineering-rules
`;
}

function renderTopicFile(title: string, rules: readonly CatalogueRule[]): string {
  return `# ${title}\n\n${rules.map(ruleLine).join("\n")}\n`;
}

/** Matches Infinitary's runbookMatches(when, facts) contract: every supplied
 *  selector array must contain the brief's corresponding fact. */
export function runbookSectionMatches(selector: RunbookSelector, facts: BriefFacts): boolean {
  if (selector.place !== undefined && !selector.place.includes(facts.place)) return false;
  if (selector.kind !== undefined && !selector.kind.includes(facts.kind)) return false;
  if (selector.delivery !== undefined && !selector.delivery.includes(facts.delivery)) return false;
  return true;
}

export function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

function countCitedRules(text: string, knownIds: ReadonlySet<string>): number {
  const matches = text.match(/`([a-z][a-z0-9-]*\.[a-z0-9-]+)`/g) ?? [];
  const unique = new Set<string>();
  for (const token of matches) {
    const id = token.slice(1, -1);
    if (knownIds.has(id)) unique.add(id);
  }
  return unique.size;
}

function renderFullCatalogueText(catalogue: Catalogue): string {
  return sortById(catalogue.rules)
    .map((rule) => `${rule.id} (${rule.level}) [${rule["applies-when"]}]: ${rule.statement} [${rule.source.join("; ")}]`)
    .join("\n");
}

function renderReadme(
  catalogue: Catalogue,
  budget: TokenBudgetReport,
  themes: readonly InfinitaryThemeSpec[],
  servedCount: number,
): string {
  const lines = [
    "# Infinitary integration — Arcasiles Engineering Rules and themes",
    "",
    `Generated from \`@arcasiles/engineering-rules\` ${catalogue.version} (${catalogue.rules.length} rules) and \`arca-design-system\` primitives.`,
    "Regenerate from a checkout with `bun src/cli.ts rules infinitary --out templates/infinitary`.",
    "",
    `\`scripts/runbooks.ts\` publishes \`runbook/\` as the branch \`runbook/${INFINITARY_RUNBOOK_ID}\` (docs/skills.md, "As Infinitary runbooks").`,
    `It serves ${servedCount} of the rules; the app already holds the others.`,
    "Installing the runbook or themes into a person's Infinitary writes outside this repository and requires their permission on a card.",
    "",
    "## Brief token budget",
    "",
    `Copying all ${budget.totalRules} rules into a brief would add ~${budget.fullCatalogueTokens} tokens (${budget.fullCatalogueBytes} bytes).`,
    "The generated runbook puts no rule in a brief. A brief names an on-demand skill, whose topic files hold each rule's text, source and check, and the agent reads only the topics its task touches:",
    "",
    "| Brief profile | Matched sections | Rules cited | UTF-8 bytes | Est. tokens |",
    "|---|---|---:|---:|---:|",
  ];
  for (const row of budget.profiles) {
    const sections = row.sections.length > 0 ? row.sections.map((file) => `\`${file}\``).join(", ") : "none";
    lines.push(`| \`${row.profile}\` | ${sections} | ${row.ruleCount} | ${row.bytes} | ${row.tokens} |`);
  }
  lines.push(
    "",
    "Token estimate uses UTF-8 bytes / 4 (rounded up), matching `scripts/tokens.ts`.",
    "",
    "## Arcasiles themes (Light and Dark)",
    "",
    "Each theme is defined in `themes.json` using Infinitary's six-color own-theme format and verified against Infinitary's WCAG contrast floors (text ≥ 7:1, state ≥ 3:1, on-accent ≥ 4.5:1) and OKLab separation thresholds.",
    "",
    "| Theme | Base | Text contrast | Accent on card | Hot on card | Danger on card | On-accent | Status |",
    "|---|---|---:|---:|---:|---:|---:|---|",
  );
  for (const theme of themes) {
    const status = theme.contrast.passesMinimums ? "pass" : `fail (${theme.contrast.faults.join("; ")})`;
    lines.push(
      `| ${theme.name} | ${theme.base} | ${theme.contrast.textOnWorstSurface}:1 | ${theme.contrast.accentOnCard}:1 | ${theme.contrast.hotOnCard}:1 | ${theme.contrast.dangerOnCard}:1 | ${theme.contrast.onAccentContrast}:1 | ${status} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** Builds the complete Infinitary pack (runbook, themes, token budget, README)
 *  directly from the given catalogue. Pure: writes nothing to disk. */
export function buildInfinitaryPack(catalogue: Catalogue): GeneratedInfinitaryPack {
  const knownIds = new Set(catalogue.rules.map((rule) => rule.id));
  const topics = rulesByTopic(catalogue.rules);
  const crewSections: readonly RunbookCrewSection[] = [
    {
      file: "crew.md",
      when: { place: ["project"], kind: ["plan", "reproduce", "implement", "fix", "chore", "review"] },
    },
  ];
  const manifest: RunbookManifest = {
    id: INFINITARY_RUNBOOK_ID,
    name: "Arcasiles Engineering Rules",
    description: "Engineering rules for project work, as guidance that blocks nothing.",
    author: "Arcasiles Group",
    version: catalogue.version,
    crew: crewSections,
    skills: "skills",
  };

  const skillFolder = `skills/${INFINITARY_RUNBOOK_ID}`;
  const runbookFiles = new Map<string, string>([
    ["runbook.json", `${JSON.stringify(manifest, null, 2)}\n`],
    ["crew.md", renderCrewSection()],
    [`${skillFolder}/SKILL.md`, renderSkill(catalogue.version, [...topics.keys()])],
  ]);
  for (const [{ file, title }, rules] of topics) {
    runbookFiles.set(`${skillFolder}/${file}`, renderTopicFile(title, rules));
  }

  const fullCatalogueText = renderFullCatalogueText(catalogue);
  const fullCatalogueBytes = Buffer.byteLength(fullCatalogueText, "utf8");
  const fullCatalogueTokens = estimateTokens(fullCatalogueText);

  const profiles: BriefProfileMeasurement[] = BRIEF_PROFILES.map(({ profile, facts }) => {
    const matched = crewSections.filter((section) => runbookSectionMatches(section.when, facts));
    const combined = matched.map((section) => runbookFiles.get(section.file) ?? "").join("\n\n");
    const bytes = Buffer.byteLength(combined, "utf8");
    return {
      profile,
      facts,
      sections: matched.map((section) => section.file),
      ruleCount: countCitedRules(combined, knownIds),
      bytes,
      tokens: estimateTokens(combined),
    };
  });

  const tokenBudget: TokenBudgetReport = {
    schema: INFINITARY_BUDGET_SCHEMA,
    catalogueVersion: catalogue.version,
    totalRules: catalogue.rules.length,
    fullCatalogueBytes,
    fullCatalogueTokens,
    maxBriefTokens: Math.max(0, ...profiles.map((entry) => entry.tokens)),
    profiles,
  };

  const themes = buildArcasilesThemes();

  const files = new Map<string, string>();
  for (const [relativePath, content] of [...runbookFiles.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    files.set(`runbook/${relativePath}`, content);
  }
  files.set(
    "themes.json",
    `${JSON.stringify({ schema: "urn:ai-eng:infinitary-themes:1", brandCanon: "5.0.1", themes }, null, 2)}\n`,
  );
  files.set("token-budget.json", `${JSON.stringify(tokenBudget, null, 2)}\n`);
  files.set("README.md", renderReadme(catalogue, tokenBudget, themes, [...topics.values()].flat().length));

  return { files, tokenBudget, themes };
}

/** Writes every generated file into `outDir`. */
export function writeInfinitaryPack(pack: GeneratedInfinitaryPack, outDir: string): readonly string[] {
  const written: string[] = [];
  for (const [relativePath, content] of pack.files) {
    const destination = join(outDir, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content, "utf8");
    written.push(relativePath);
  }
  return written;
}
