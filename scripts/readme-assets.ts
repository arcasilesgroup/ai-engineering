#!/usr/bin/env bun
// scripts/readme-assets.ts — renders the README's images from the repo, with no image model.
//
// Every pixel is typeset or drawn here, from brand/tokens.json and the brand's own component
// styles, in dark and light: the two buttons and the five figures (scripts/readme-figures.ts).
// The hero, section headings, cards, stat tiles, the receipt ledger, the skills list, the video
// link, the guard verdicts and the guard table are README text, never images. A model misspells
// and its output cannot be re-rendered; this can. Change a line in a table below, run
// `bun scripts/readme-assets.ts`, commit the images it wrote.
//
// The walkthrough (.github/assets/quickstart.mp4) is recorded with VHS against the real
// `ai-eng` CLI (.github/assets/tapes/quickstart.tape) and edited with ffmpeg via
// `.github/assets/tapes/quickstart-video.sh`.
//
// Pass a filename fragment to render only the matching files (`bun scripts/readme-assets.ts figure-`).
// Needs Google Chrome (playwright-core drives it, as scripts/artifact-axe.ts does), network
// for Google Fonts at render time only, and `cwebp`. The README itself loads no font.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "playwright-core";
import { TABLE } from "../src/chain/mod.ts";
import { checkBash, checkContent } from "../src/guards/no-verify.ts";
import { isTestCommand, rewrite } from "../src/guards/wrap.ts";
import type { Receipt } from "../src/receipts.ts";
import { colour, DIAGRAM_VARS, FIGURE_CSS, FIGURES, figureFile, figureSvg, FIGURE_WIDTH, type Mode } from "./readme-figures.ts";

const ROOT = join(import.meta.dir, "..");
export const OUT_DIR = join(ROOT, ".github", "assets", "readme");

export type { Mode };
export const MODES: readonly Mode[] = ["dark", "light"];

export type Button = { slug: string; text: string; width: number; filled: boolean };

export const BUTTONS: readonly Button[] = [
  { slug: "start", text: "Get started", width: 180, filled: true },
  { slug: "proof", text: "See the proof", width: 200, filled: false },
];

/** The skills, grouped by job, in the order the README lists them. */
export type SkillGroup = { title: string; skills: readonly string[] };

// tests/readme-assets.spec.ts proves these lists are exactly the directories under skills/, and
// that the README names each group and each skill under it.
export const SKILL_GROUPS: readonly SkillGroup[] = [
  { title: "Shape the idea", skills: ["ai-brainstorm", "ai-research", "ai-architect", "ai-read-docs"] },
  { title: "Build it", skills: ["ai-orchestrator", "ai-test-planner", "ai-prototype", "ai-design-md-planner"] },
  { title: "Understand the code", skills: ["ai-explore", "ai-codegraph", "ai-debug", "ai-note"] },
  { title: "Check the work", skills: ["ai-verify", "ai-adversarial-loop", "ai-security", "ai-stress-test", "ai-audit-code", "ai-audit-design", "ai-review-ui"] },
  { title: "Ship and write it up", skills: ["ai-pr", "ai-write", "ai-audit-docs", "ai-visual-recap", "ai-issue-report"] },
  { title: "Keep the repo in order", skills: ["ai-triage", "ai-refresh-project", "ai-writing-behavior"] },
];

/** One PreToolUse attempt judged by the guard chain before the tool runs. `attempt` is how the README names it. */
export type GuardLane = {
  kind: "bash-deny" | "edit-deny" | "bash-rewrite";
  attempt: string;
  input: string;
  guard: "no-verify" | "wrap";
  verdict: "deny" | "rewrite";
  reason: string;
};

// The five verdicts the README lists under "Refused before it runs". tests/readme-assets.spec.ts runs
// every lane through its real guard (`checkBash`, `checkContent`, `isTestCommand`/`rewrite`), proves the
// quoted answer is that guard's own words, and finds its line in the README.
export const GUARD_LANES: readonly GuardLane[] = [
  {
    kind: "bash-deny",
    attempt: "`git commit --no-verify`",
    input: "git commit --no-verify",
    guard: "no-verify",
    verdict: "deny",
    reason: '"--no-verify skips the git hooks, the floor every agent and every person in this repository commits through. … Run the command without it."',
  },
  {
    kind: "bash-deny",
    attempt: "`git commit -n -m fix`",
    input: "git commit -n -m fix",
    guard: "no-verify",
    verdict: "deny",
    reason: '"git commit -n skips the git hooks, the floor every agent and every person in this repository commits through. … Run the command without it."',
  },
  {
    kind: "bash-deny",
    attempt: "`HUSKY=0 git commit -m fix`",
    input: "HUSKY=0 git commit -m fix",
    guard: "no-verify",
    verdict: "deny",
    reason: '"an environment flag skips the git hooks, the floor every agent and every person in this repository commits through. … Run the command without it."',
  },
  {
    kind: "edit-deny",
    // The README describes this edit in words: quoting the comment itself would trip the guard it shows.
    attempt: "An edit that adds a comment silencing ESLint",
    input: "// eslint-disable-next-line",
    guard: "no-verify",
    verdict: "deny",
    reason: '"this silences a check (eslint-disable / @ts-ignore / noqa / nosec / NOLINT / allow-list). Silencing a check is skipping a hook. No override covers this guard: fix what it flags, or ask a person to change the rule in a reviewed diff."',
  },
  {
    kind: "bash-rewrite",
    attempt: "`bun test`",
    input: "bun test",
    guard: "wrap",
    verdict: "rewrite",
    reason: "`ai-eng wrap test --base64 …`",
  },
];

/** The README line for one lane: the attempt, the verdict, the guard that gave it, and why. */
export const guardLaneLine = (lane: GuardLane): string => `- ${lane.attempt}: **${lane.verdict}** from \`${lane.guard}\`. ${lane.reason}`;

/** Run the real guard behind a lane and return its verbatim denial reason or rewritten command. */
export function verifyGuardLane(lane: GuardLane): string {
  if (lane.kind === "bash-deny") {
    const result = checkBash(lane.input, ROOT);
    if (!result || !result.deny) throw new Error(`expected no-verify to deny "${lane.input}", got allow`);
    return result.reason;
  }
  if (lane.kind === "edit-deny") {
    const result = checkContent(lane.input);
    if (!result || !result.deny) throw new Error(`expected no-verify to deny edit "${lane.input}", got allow`);
    return result.reason;
  }
  const decision = isTestCommand(lane.input);
  if (!decision.wrap) throw new Error(`expected wrap to rewrite "${lane.input}", got pass-through`);
  const rewritten = rewrite(lane.input);
  if (!rewritten.startsWith("ai-eng wrap test ")) {
    throw new Error(`expected wrap rewrite to target ai-eng wrap test, got "${rewritten}"`);
  }
  return rewritten;
}

/** Number of guards in `TABLE[event]` whose tool matcher applies to `tool`. */
export function guardCountFor(event: string, tool: string): number {
  return (TABLE[event] ?? []).filter((row) => row.matcher.test(tool)).length;
}

/** Three representative receipts accumulating in `.ai-engineering/receipts/`, typed against `src/receipts.ts`. */
export const SAMPLE_RECEIPTS: readonly Receipt[] = [
  {
    schema: "urn:ai-eng:receipt:2",
    operation_id: "7d07ec0d",
    ts: "2026-11-23T17:48:59.882Z",
    event: "PreToolUse",
    surface: "claude-code",
    tool: "Bash",
    guards: { ran: ["self-protect", "no-verify"], denied_by: "no-verify" },
    latency_ms: 3,
    outcome: "deny",
  },
  {
    schema: "urn:ai-eng:receipt:2",
    operation_id: "c6f8ffd7",
    ts: "2026-11-23T17:49:03.556Z",
    event: "PreToolUse",
    surface: "claude-code",
    tool: "Edit",
    guards: { ran: ["self-protect"], denied_by: "self-protect" },
    latency_ms: 2,
    outcome: "deny",
  },
  {
    schema: "urn:ai-eng:receipt:2",
    operation_id: "a20c2d8e",
    ts: "2026-11-23T17:49:07.362Z",
    event: "PreToolUse",
    surface: "claude-code",
    tool: "Bash",
    guards: {
      ran: ["self-protect", "no-verify", "no-stash", "policy", "injection", "loop", "checkpoint", "lease", "wrap"],
      denied_by: null,
    },
    latency_ms: 3,
    outcome: "allow",
  },
];

/** The README line for one receipt: its id, the tool it tried, the verdict, the latency and the guards that ran. */
export const receiptLine = (receipt: Receipt): string => {
  const verdict = receipt.guards.denied_by === null ? `**${receipt.outcome}**` : `**${receipt.outcome}** by \`${receipt.guards.denied_by}\``;
  return `- \`${receipt.operation_id}\` · ${receipt.tool} · ${verdict} · ${receipt.latency_ms} ms · ${receipt.guards.ran.length} of ${guardCountFor(receipt.event, receipt.tool)} guards ran`;
};

const BUTTON_HEIGHT = 48;

export const buttonFile = (slug: string, mode: Mode) => `button-${slug}-${mode}.webp`;

/** Every file this script owns in OUT_DIR, so a test can prove none is missing or orphaned. */
export function renderedFiles(): string[] {
  return MODES.flatMap((mode) => [
    ...BUTTONS.map((button) => buttonFile(button.slug, mode)),
    ...FIGURES.map((figure) => figureFile(figure, mode)),
  ]);
}

// ---------------------------------------------------------------------------
// Colour: read from brand/tokens.json, never typed here.
// ---------------------------------------------------------------------------

export type Theme = {
  field: string;
  ink: string;
  border: string;
  buttonInk: string;
  fill: string;
};

// Light is the ivory surface, the one light surface the brand names (tokens.json semantic.surface.surface-ivory).
// `field` is the page a transparent button sits on, so its label and border keep a surface to measure against.
export const THEMES: Record<Mode, Theme> = {
  dark: {
    field: colour("black"), ink: colour("white"), border: colour("gray.base"), buttonInk: colour("black"), fill: colour("green.base"),
  },
  light: {
    field: colour("gray.light3"), ink: colour("black"), border: colour("gray.base"), buttonInk: colour("black"), fill: colour("green.base"),
  },
};

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

const FONTS = "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@92,400;92,700;92,800&family=JetBrains+Mono:wght@500;700&display=block";
const SANS = "'Archivo', sans-serif";
const MONO = "'JetBrains Mono', monospace";

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const page = (body: string, css: string): string => `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><style>
*{box-sizing:border-box;margin:0;padding:0}html,body{background:transparent}em{font-style:normal}
${css}</style></head><body>${body}</body></html>`;

function buttonPage(button: Button, theme: Theme): string {
  const look = button.filled ? `background:${theme.fill};color:${theme.buttonInk}` : `border:1px solid ${theme.border};color:${theme.ink}`;
  return page(
    `<div id="asset">${escapeHtml(button.text)}</div>`,
    `#asset{width:${button.width}px;height:${BUTTON_HEIGHT}px;border-radius:6px;display:flex;align-items:center;justify-content:center;font:700 18px/1 ${SANS};font-stretch:92%;white-space:nowrap;${look}}`,
  );
}

function figurePage(figureIndex: number, mode: Mode): string {
  const vars = Object.entries({ ...DIAGRAM_VARS[mode], "--mono": MONO, "--sans": SANS }).map(([name, value]) => `${name}:${value}`).join(";");
  return page(`<div id="asset">${figureSvg(FIGURES[figureIndex] as (typeof FIGURES)[number])}</div>`, `:root{${vars}}#asset{width:${FIGURE_WIDTH}px;line-height:0}\n${FIGURE_CSS}`);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

type Job = { file: string; html: string; families: string[]; isFigure: boolean };

function jobs(): Job[] {
  return MODES.flatMap((mode) => {
    const theme = THEMES[mode];
    const both = ["Archivo", "JetBrains Mono"];
    return [
      ...BUTTONS.map((button) => ({ file: buttonFile(button.slug, mode), html: buttonPage(button, theme), families: ["Archivo"], isFigure: false })),
      ...FIGURES.map((figure, index) => ({ file: figureFile(figure, mode), html: figurePage(index, mode), families: both, isFigure: true })),
    ];
  });
}

/** Type and line art stay lossless: a lossy pass would fringe every glyph edge. */
function encode(png: string, webp: string): void {
  const result = Bun.spawnSync(["cwebp", "-quiet", "-lossless", "-z", "9", "-exact", png, "-o", webp]);
  if (!result.success) throw new Error(`cwebp failed for ${webp}: ${result.stderr.toString()}`);
}

async function main(): Promise<void> {
  const { chromium } = await import("playwright-core");
  mkdirSync(OUT_DIR, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), "readme-assets-"));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const only = process.argv[2] ?? "";
    for (const job of jobs().filter((candidate) => candidate.file.includes(only))) {
      const context = await browser.newContext({ deviceScaleFactor: 2 });
      const tab = await context.newPage();
      await tab.setContent(job.html, { waitUntil: "networkidle" });
      await tab.evaluate(() => document.fonts.ready);
      // A silent fallback font would ship wrong type that still looks plausible.
      const hasFonts = await tab.evaluate((wanted) => wanted.every((family) => [...document.fonts].some((face) => face.family === family && face.status === "loaded")), job.families);
      if (!hasFonts) throw new Error(`Google Fonts did not load for ${job.file}; check the network and run again`);
      const box = tab.locator("#asset");
      const overflow = job.isFigure ? await svgTextOverflow(tab) : await boxTextOverflow(box);
      if (overflow) throw new Error(`${job.file}: ${overflow}`);
      const png = join(scratch, `${job.file}.png`);
      await box.screenshot({ path: png, omitBackground: true });
      encode(png, join(OUT_DIR, job.file));
      await context.close();
      console.log(`ok  ${job.file}`);
    }
  } finally {
    await browser.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function boxTextOverflow(box: Locator): Promise<string | null> {
  const culprit = await box.evaluate((element): string | null => {
    if (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight) return `the canvas scrolls (${element.scrollWidth}x${element.scrollHeight} in ${element.clientWidth}x${element.clientHeight})`;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const contentLeft = rect.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
    const contentRight = rect.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);
    const contentTop = rect.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop);
    const contentBottom = rect.bottom - Number.parseFloat(style.borderBottomWidth) - Number.parseFloat(style.paddingBottom);
    const slack = 0.5;
    for (const child of element.querySelectorAll("*")) {
      // A box that draws outside itself on purpose (the hero's crosshairs, the glow round the mark) says so with data-overhang.
      if (!child.hasAttribute("data-overhang") && child.scrollWidth > child.clientWidth) return `<${child.tagName.toLowerCase()} class="${child.className}"> is wider than its box`;
      if (getComputedStyle(child).position === "absolute") continue;
      const childRect = child.getBoundingClientRect();
      if (
        childRect.left < contentLeft - slack ||
        childRect.right > contentRight + slack ||
        childRect.top < contentTop - slack ||
        childRect.bottom > contentBottom + slack
      ) {
        return `<${child.tagName.toLowerCase()} class="${child.className}"> leaves the canvas content box`;
      }
    }
    return null;
  });
  return culprit ? `text overflows its canvas: ${culprit}` : null;
}

/** SVG text never wraps: any line that leaves its node, column or the canvas is a layout bug. */
async function svgTextOverflow(tab: Page): Promise<string | null> {
  return tab.evaluate(() => {
    const svg = document.querySelector("svg") as SVGSVGElement;
    const canvas = svg.viewBox.baseVal.width;
    for (const text of svg.querySelectorAll("text")) {
      const box = (text as SVGTextElement).getBBox();
      const container = text.parentElement?.querySelector(":scope > rect") as SVGRectElement | null;
      const limit = container ? container.x.baseVal.value + container.width.baseVal.value - 8 : canvas - 12;
      if (box.x + box.width > limit) return `"${text.textContent}" runs past ${Math.round(limit)}px (ends at ${Math.round(box.x + box.width)})`;
    }
    return null;
  });
}

if (import.meta.main) await main();
