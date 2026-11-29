#!/usr/bin/env bun
// scripts/readme-assets.ts — renders the README's images from the repo, with no image model.
//
// Every pixel is typeset or drawn here, from brand/tokens.json and the brand's own component
// styles, in dark and light: the hero, the two buttons and the five figures
// (scripts/readme-figures.ts). Section headings, cards, stat tiles, the receipt ledger, the
// skills list, the video link, the guard verdicts and the guard table are README text, never
// images. A model misspells and its output cannot be re-rendered; this can. Change a line in a
// table below, run `bun scripts/readme-assets.ts`, commit the images it wrote.
//
// The walkthrough (.github/assets/quickstart.mp4) is recorded with VHS against the real
// `ai-eng` CLI (.github/assets/tapes/quickstart.tape) and edited with ffmpeg via
// `.github/assets/tapes/quickstart-video.sh`.
//
// Pass a filename fragment to render only the matching files (`bun scripts/readme-assets.ts figure-`).
// Needs Google Chrome (playwright-core drives it, as scripts/artifact-axe.ts does), network
// for Google Fonts at render time only, and `cwebp`. The README itself loads no font.

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

/** The hero copy and canvas: tilted brand/mark.svg on a soft glow, two-weight claim, refused-call line, and mono ledger. */
export const HERO = {
  wordmark: "{ai} engineering",
  claim: "Guardrails for the AI coding agents you already run",
  accent: "Guardrails",
  lightFrom: "you already run",
  command: "git commit --no-verify",
  verdict: "deny",
  ledger: "{ai} engineering · local · no model calls",
  width: 1280,
  height: 480,
} as const;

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

// The five verdicts the README lists under "Refused before it runs". tests/readme-assets.spec.ts checks
// every lane against its real guard (`checkBash`, `checkContent`, `isTestCommand`/`rewrite`) and finds
// its line in the README.
export const GUARD_LANES: readonly GuardLane[] = [
  {
    kind: "bash-deny",
    attempt: "`git commit --no-verify`",
    input: "git commit --no-verify",
    guard: "no-verify",
    verdict: "deny",
    reason: "`--no-verify` skips the git hooks. Run the command without it.",
  },
  {
    kind: "bash-deny",
    attempt: "`git commit -n -m fix`",
    input: "git commit -n -m fix",
    guard: "no-verify",
    verdict: "deny",
    reason: "`git commit -n` skips the git hooks. Fix what they would flag.",
  },
  {
    kind: "bash-deny",
    attempt: "`HUSKY=0 git commit -m fix`",
    input: "HUSKY=0 git commit -m fix",
    guard: "no-verify",
    verdict: "deny",
    reason: "An environment flag skips the git hooks. Refused before git starts.",
  },
  {
    kind: "edit-deny",
    // The README describes this edit in words: quoting the comment itself would trip the guard it shows.
    attempt: "An edit that adds a comment silencing ESLint",
    input: "// eslint-disable-next-line",
    guard: "no-verify",
    verdict: "deny",
    reason: "Silencing a check is skipping a hook. No override covers this guard.",
  },
  {
    kind: "bash-rewrite",
    attempt: "`bun test`",
    input: "bun test",
    guard: "wrap",
    verdict: "rewrite",
    reason: "Rewritten to `ai-eng wrap test`, which prints only the failures.",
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
export const heroFile = (mode: Mode) => `hero-${mode}.webp`;

/** Every file this script owns in OUT_DIR, so a test can prove none is missing or orphaned. */
export function renderedFiles(): string[] {
  return MODES.flatMap((mode) => [
    ...BUTTONS.map((button) => buttonFile(button.slug, mode)),
    ...FIGURES.map((figure) => figureFile(figure, mode)),
    heroFile(mode),
  ]);
}

// ---------------------------------------------------------------------------
// Colour: read from brand/tokens.json, never typed here.
// ---------------------------------------------------------------------------

export type Theme = {
  field: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
  buttonInk: string;
  fill: string;
  grid: string;
  band: string;
  glow: string;
};

// Light is the ivory surface, the one light surface the brand names (tokens.json semantic.surface.surface-ivory).
// `muted` uses gray.dark1 on light so text sitting directly on 5% grid crossings stays above 6.7:1.
export const THEMES: Record<Mode, Theme> = {
  dark: {
    field: colour("black"), ink: colour("white"), muted: colour("gray.light1"), accent: colour("green.base"),
    border: colour("gray.base"), buttonInk: colour("black"), fill: colour("green.base"),
    grid: `${colour("white")}0D`, band: `${colour("white")}08`, glow: `${colour("green.base")}14`,
  },
  light: {
    field: colour("gray.light3"), ink: colour("black"), muted: colour("gray.dark1"), accent: colour("green.dark2"),
    border: colour("gray.base"), buttonInk: colour("black"), fill: colour("green.base"),
    grid: `${colour("gray.dark1")}14`, band: `${colour("white")}B3`, glow: `${colour("green.dark2")}14`,
  },
};

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

const FONTS = "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@92,400;92,700;92,800&family=JetBrains+Mono:wght@500;700&display=block";
const SANS = "'Archivo', sans-serif";
const MONO = "'JetBrains Mono', monospace";

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The text with its accent word wrapped, once. A missing accent is a bug in the table. */
function withAccent(text: string, accent: string): string {
  const at = text.indexOf(accent);
  if (at < 0) throw new Error(`accent "${accent}" is not in "${text}"`);
  return `${escapeHtml(text.slice(0, at))}<em>${escapeHtml(accent)}</em>${escapeHtml(text.slice(at + accent.length))}`;
}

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

// The mark is the website's favicon, copied byte for byte (brand/mark.svg). It goes in as an image, the
// way a browser draws a favicon, so no glyph here is typeset or redrawn: the tilt and the glow move the
// whole mark and change no part of it.
const MARK_DATA_URI = `data:image/svg+xml;base64,${readFileSync(join(ROOT, "brand", "mark.svg")).toString("base64")}`;

/**
 * The brand hero (brand/components.css `.hero`) with a few extra beats: a faint grid under a brighter band, four
 * green brackets, the tilted mark on a soft glow, a two-weight claim whose first word sits inside a rule, four
 * crosshairs around the claim, one product moment (the refused call) and a mono ledger.
 */
function heroPage(theme: Theme): string {
  const tailAt = HERO.claim.indexOf(HERO.lightFrom);
  if (tailAt < 0) throw new Error(`lightFrom "${HERO.lightFrom}" is not in the claim`);
  const heavy = HERO.claim.slice(0, tailAt).trimEnd();
  const light = HERO.claim.slice(tailAt);
  return page(
    `<div id="asset"><i class="band"></i><i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>
<div class="mark" data-overhang><img alt="" src="${MARK_DATA_URI}"></div>
<h1 data-overhang><i class="plus tl"></i><i class="plus tr"></i><i class="plus bl"></i><i class="plus br"></i>${withAccent(heavy, HERO.accent)}<span class="light">${escapeHtml(light)}</span></h1>
<p class="term"><span>$ ${escapeHtml(HERO.command)}</span><span class="cursor" data-overhang></span><b>${escapeHtml(HERO.verdict)}</b></p>
<p class="meta">${escapeHtml(HERO.ledger)}</p></div>`,
    `#asset{position:relative;overflow:hidden;width:${HERO.width}px;height:${HERO.height}px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 96px;
background-color:${theme.field};background-image:linear-gradient(${theme.grid} 1px,transparent 1px),linear-gradient(90deg,${theme.grid} 1px,transparent 1px);background-size:32px 32px}
.band{position:absolute;left:0;right:0;top:110px;height:250px;background:${theme.band};-webkit-mask-image:radial-gradient(ellipse 52% 50% at 50% 50%,#000 55%,transparent 100%);mask-image:radial-gradient(ellipse 52% 50% at 50% 50%,#000 55%,transparent 100%)}
.corner{position:absolute;width:26px;height:26px;border:0 solid ${theme.accent};opacity:.9}
.corner.tl{top:20px;left:20px;border-width:2px 0 0 2px}.corner.tr{top:20px;right:20px;border-width:2px 2px 0 0}.corner.bl{bottom:20px;left:20px;border-width:0 0 2px 2px}.corner.br{bottom:20px;right:20px;border-width:0 2px 2px 0}
.mark{position:relative;width:72px;height:72px;margin-bottom:26px;transform:rotate(-3deg)}
.mark::before{content:"";position:absolute;left:50%;top:50%;width:230px;height:230px;margin:-115px 0 0 -115px;border-radius:50%;background:radial-gradient(circle,${theme.glow},transparent 68%)}
.mark img{position:relative;display:block;width:72px;height:72px}
h1{position:relative;display:inline-block;font:800 58px/1.1 ${SANS};font-stretch:92%;letter-spacing:-.03em;color:${theme.ink}}
h1 em{color:${theme.accent};text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:8px;text-decoration-skip-ink:none}
h1 .light{display:block;font-weight:400}
.plus{position:absolute;width:12px;height:12px}.plus::before,.plus::after{content:"";position:absolute;background:${theme.accent};opacity:.9}
.plus::before{left:5px;top:0;width:2px;height:12px}.plus::after{top:5px;left:0;height:2px;width:12px}
.plus.tl{left:-32px;top:-12px}.plus.tr{right:-32px;top:-12px}.plus.bl{left:-32px;bottom:-12px}.plus.br{right:-32px;bottom:-12px}
.term{margin-top:26px;display:flex;align-items:center;font:500 18px/1 ${MONO};color:${theme.muted}}
.term b{font-weight:700;color:${theme.accent}}
.cursor{position:relative;display:inline-block;width:10px;height:20px;margin:0 11px;background:${theme.muted};opacity:.9}
.cursor::after{content:"";position:absolute;left:-3px;right:-3px;top:50%;height:2px;background:${theme.ink};transform:translateY(-1px)}
.meta{margin-top:20px;font:500 14px/1 ${MONO};letter-spacing:.16em;color:${theme.muted}}`,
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
      { file: heroFile(mode), html: heroPage(theme), families: both, isFigure: false },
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
