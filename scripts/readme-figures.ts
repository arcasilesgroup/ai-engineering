// scripts/readme-figures.ts — the README's five figures, drawn from the repository.
//
// Each figure is data (nodes, edges, a caption, a text version) plus one small drawing
// routine. `scripts/readme-assets.ts` rasterises them, dark and light, in the shape the
// brand's own artifacts use: rounded nodes with a mono title and a sans one-liner, curved
// connectors, and a dashed amber line for a check rather than a flow. The `.dg-*` rules
// come from brand/components.css itself, and the colours from brand/tokens.json, so a
// figure cannot drift from the system it imitates.
//
// Every claim in a figure names the file that backs it. The README repeats each figure's
// `alt`, `caption` and `textVersion` word for word; tests/readme-assets.spec.ts fails if
// the two disagree.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TABLE } from "../src/chain/mod.ts";
import { capitalised, hostsByStanding, numberWord, spokenHostsInCode, spokenList, verifiedOn } from "./surface-docs.ts";

const ROOT = join(import.meta.dir, "..");

export type Mode = "dark" | "light";

type Families = Record<string, string | Record<string, string>>;
const families = (JSON.parse(readFileSync(join(ROOT, "brand", "tokens.json"), "utf8")) as { families: Families }).families;

/** `green.base` or `white` to its hex, so a token rename fails here instead of drifting. */
export function colour(path: string): string {
  const value = path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], families);
  if (typeof value !== "string") throw new Error(`brand/tokens.json has no colour "${path}"`);
  return value;
}

/** The variables the brand's `.dg-*` rules read, filled for each mode. Light uses the ivory surface. */
export const DIAGRAM_VARS: Record<Mode, Record<string, string>> = {
  dark: {
    "--surface": colour("gray.dark4"), "--surface-2": colour("gray.dark3"), "--line-strong": colour("gray.base"),
    "--accent": colour("green.base"), "--accent-dim": colour("green.light1"), "--text": colour("white"), "--dim": colour("gray.light1"),
    "--comment": colour("gray.light1"), "--warn": colour("yellow.base"), "--bad": colour("red.light1"), "--ok": colour("green.base"),
  },
  light: {
    "--surface": colour("white"), "--surface-2": colour("gray.light3"), "--line-strong": colour("gray.base"),
    "--accent": colour("green.dark2"), "--accent-dim": colour("green.dark2"), "--text": colour("black"), "--dim": colour("gray.dark2"),
    "--comment": colour("gray.dark1"), "--warn": colour("yellow.dark2"), "--bad": colour("red.dark2"), "--ok": colour("green.dark2"),
  },
};

/** The brand's own `.dg-*` rules, read from the component file rather than retyped. */
function brandDiagramRules(): string {
  const css = readFileSync(join(ROOT, "brand", "components.css"), "utf8");
  const rules = css.split("\n").filter((line) => line.startsWith(".dg-"));
  if (rules.length < 8) throw new Error("brand/components.css lost its .dg-* diagram rules");
  return rules.join("\n");
}

// A README image is shown at about 830 px, so the type is set larger than the artifact's.
export const FIGURE_CSS = `${brandDiagramRules()}
.dg-node .t{font-size:15px}.dg-node .d{font-size:13px}.dg-lbl{font-size:12px}
.dg-node.is-deny rect{stroke:var(--bad);stroke-width:1.5}
.dg-node.is-ok rect{stroke:var(--accent);stroke-width:1.5}
.dg-node.is-gate rect{stroke-width:1.5}
.dg-edge{stroke:var(--accent)}.dg-head{fill:var(--accent)}
.dg-lbl.is-key{fill:var(--comment);letter-spacing:.12em;text-transform:uppercase;font-size:11px}
.dg-col{fill:var(--surface);stroke:var(--line-strong);stroke-width:1}
.dg-col.is-ok{stroke:var(--accent);stroke-width:1.5}.dg-col.is-gate{stroke:var(--warn);stroke-width:1.5;stroke-dasharray:5 4}
.dg-chip rect{fill:var(--surface-2);stroke:var(--line-strong)}.dg-chip text{fill:var(--text);font-family:var(--mono);font-size:13px}
.dg-head-t{fill:var(--text);font-family:var(--mono);font-size:14px;font-weight:700}
.dg-head-t.is-ok{fill:var(--accent)}.dg-head-t.is-gate{fill:var(--warn)}
.dg-note{fill:var(--dim);font-family:var(--sans);font-size:13px}`;

// ---------------------------------------------------------------------------
// Drawing parts
// ---------------------------------------------------------------------------

type Point = [number, number];
type Kind = "plain" | "source" | "gate" | "deny" | "ok";
type NodeSpec = { x: number; y: number; w: number; title: string; lines?: string[]; kind?: Kind; h?: number };

const escapeXml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A node is as tall as its text: a title, then each one-liner. Two figures place edges by it. */
export const nodeHeight = (lineCount: number): number => (lineCount === 0 ? 44 : 66 + 18 * (lineCount - 1));

function node(spec: NodeSpec): string {
  const lines = spec.lines ?? [];
  const height = spec.h ?? nodeHeight(lines.length);
  const kindClass = spec.kind && spec.kind !== "plain" ? ` is-${spec.kind}` : "";
  const detail = lines.map((line, index) => `<text class="d" x="${spec.x + 16}" y="${spec.y + 50 + index * 18}">${escapeXml(line)}</text>`).join("");
  return `<g class="dg-node${kindClass}"><rect x="${spec.x}" y="${spec.y}" width="${spec.w}" height="${height}" rx="10"/><text class="t" x="${spec.x + 16}" y="${spec.y + 28}">${escapeXml(spec.title)}</text>${detail}</g>`;
}

type Direction = "h" | "v";
// `turn` is where along the gap the curve does its turning, 0 to 1. Two edges that share both
// anchors (the annotate path and the dashed crash path in figure 1) take different turns, so the
// dashed one stays visible beside the solid one instead of hiding under it.
type EdgeSpec = { from: Point; to: Point; direction?: Direction; isCheck?: boolean; turn?: number };

/**
 * A cubic connector that ends in an arrowhead; a dashed amber one is a check, not a flow.
 * Both control points sit on the travel axis, so the curve leaves and arrives flat: a fan from
 * one anchor reads as one stem opening into branches, and every arrowhead lands square.
 */
function edge(spec: EdgeSpec): string {
  const [x1, y1] = spec.from;
  const [x2, y2] = spec.to;
  const checkClass = spec.isCheck ? " is-check" : "";
  const turn = spec.turn ?? 0.5;
  const inset = 8;
  if ((spec.direction ?? "h") === "h") {
    const stop = x2 - inset;
    const span = stop - x1;
    return `<path class="dg-edge${checkClass}" d="M${x1} ${y1} C${x1 + span * turn} ${y1} ${x1 + span * turn} ${y2} ${stop} ${y2}"/><path class="dg-head${checkClass}" d="M${x2 - 9} ${y2 - 5} L${x2} ${y2} L${x2 - 9} ${y2 + 5} Z"/>`;
  }
  const isDown = y2 > y1;
  const stop = isDown ? y2 - inset : y2 + inset;
  const span = stop - y1;
  const head = isDown ? `M${x2 - 5} ${y2 - 9} L${x2} ${y2} L${x2 + 5} ${y2 - 9} Z` : `M${x2 - 5} ${y2 + 9} L${x2} ${y2} L${x2 + 5} ${y2 + 9} Z`;
  return `<path class="dg-edge${checkClass}" d="M${x1} ${y1} C${x1} ${y1 + span * turn} ${x2} ${y1 + span * turn} ${x2} ${stop}"/><path class="dg-head${checkClass}" d="${head}"/>`;
}

type Side = "left" | "right" | "top" | "bottom";

/** The one point where edges meet a side of a node: its middle, never a corner. */
function anchor(spec: NodeSpec, side: Side): Point {
  const height = spec.h ?? nodeHeight(spec.lines?.length ?? 0);
  if (side === "left") return [spec.x, spec.y + height / 2];
  if (side === "right") return [spec.x + spec.w, spec.y + height / 2];
  if (side === "top") return [spec.x + spec.w / 2, spec.y];
  return [spec.x + spec.w / 2, spec.y + height];
}

type Branch = { at: Point; isCheck?: boolean; turn?: number };

/** Every edge out of one node starts at one anchor, then fans out. */
function fanOut(from: Point, branches: Branch[], direction: Direction = "h"): string {
  return branches.map(({ at, ...rest }) => edge({ from, to: at, direction, ...rest })).join("");
}

/** Every edge into one node lands on one anchor. */
function fanIn(branches: Branch[], to: Point, direction: Direction = "h"): string {
  return branches.map(({ at, ...rest }) => edge({ from: at, to, direction, ...rest })).join("");
}

const label = (x: number, y: number, text: string, extraClass = ""): string => `<text class="dg-lbl${extraClass}" x="${x}" y="${y}">${escapeXml(text)}</text>`;

function chip(x: number, y: number, w: number, text: string): string {
  return `<g class="dg-chip"><rect x="${x}" y="${y}" width="${w}" height="30" rx="7"/><text x="${x + 12}" y="${y + 20}">${escapeXml(text)}</text></g>`;
}

/** The key every figure with lines carries, so the dashed amber one is never a guess. */
function legend(x: number, y: number, solidMeaning: string | null, dashedMeaning: string): string {
  const dashedAt = solidMeaning === null ? x : x + 36 + solidMeaning.length * 7 + 24;
  const solid = solidMeaning === null ? "" : `<path class="dg-edge" d="M${x} ${y} L${x + 28} ${y}"/>${label(x + 36, y + 4, solidMeaning)}`;
  return `<g>${solid}<path class="dg-edge is-check" d="M${dashedAt} ${y} L${dashedAt + 28} ${y}"/>${label(dashedAt + 36, y + 4, dashedMeaning)}</g>`;
}

export const FIGURE_WIDTH = 960;

export type Figure = {
  n: number;
  slug: string;
  height: number;
  alt: string;
  caption: string;
  textVersion: string[];
  svg: () => string;
};

// ---------------------------------------------------------------------------
// Figure 1: what happens to one tool call
// ---------------------------------------------------------------------------

function toolCallFigure(): string {
  const agent: NodeSpec = { x: 24, y: 118, w: 170, title: "agent", lines: ["proposes a tool call", "before it runs"], kind: "source" };
  const chain: NodeSpec = { x: 250, y: 109, w: 250, title: "ai-eng chain", lines: ["the host sends it the call", "guards judge it in a fixed", "order; the first deny wins"], kind: "ok" };
  const allow: NodeSpec = { x: 550, y: 40, w: 170, title: "allow", lines: ["the call goes ahead; a", "test run is rewritten"] };
  const annotate: NodeSpec = { x: 550, y: 170, w: 170, title: "annotate", lines: ["the call goes ahead,", "a note rides along"] };
  const deny: NodeSpec = { x: 550, y: 300, w: 170, title: "deny", lines: ["the call is refused,", "with the reason"], kind: "deny" };
  const toolRuns: NodeSpec = { x: 770, y: 105, w: 166, title: "tool runs", lines: ["git, the editor", "or the shell"] };
  const toolNeverRuns: NodeSpec = { x: 770, y: 300, w: 166, title: "tool never runs", lines: ["the agent reads why", "and what to do"], kind: "deny" };
  const receipts: NodeSpec = { x: 195, y: 404, w: 360, title: ".ai-engineering/receipts/", lines: ["one JSON file per verdict, in your repository"] };
  return [
    ...[agent, chain, allow, annotate, deny, toolRuns, toolNeverRuns, receipts].map(node),
    edge({ from: anchor(agent, "right"), to: anchor(chain, "left") }),
    fanOut(anchor(chain, "right"), [
      { at: anchor(allow, "left") },
      { at: anchor(annotate, "left"), turn: 0.3 },
      { at: anchor(annotate, "left"), isCheck: true, turn: 0.75 },
      { at: anchor(deny, "left") },
    ]),
    fanIn([{ at: anchor(allow, "right") }, { at: anchor(annotate, "right") }], anchor(toolRuns, "left")),
    edge({ from: anchor(deny, "right"), to: anchor(toolNeverRuns, "left") }),
    edge({ from: anchor(chain, "bottom"), to: anchor(receipts, "top"), direction: "v" }),
    label(388, 345, "every verdict"),
    label(770, 286, "denied before it runs", " is-key"),
    legend(24, 28, "a step", "a crash or an unsure guard: the call runs, with a note"),
  ].join("");
}

// ---------------------------------------------------------------------------
// Figure 2: which skill to ask for
// ---------------------------------------------------------------------------

/** The skills by job, in the order the README lists them. `covers` says what the job is about. */
export type SkillGroup = { title: string; covers: string; skills: readonly string[] };

// tests/readme-assets.spec.ts proves these lists are exactly the directories under skills/, and
// that the README names each group and each skill under it.
export const SKILL_GROUPS: readonly SkillGroup[] = [
  { title: "Shape the idea", covers: "what to build, and on what", skills: ["ai-research", "ai-architect", "ai-read-docs"] },
  { title: "Build it", covers: "tests, a prototype, a design file", skills: ["ai-test-planner", "ai-prototype", "ai-design-md-planner"] },
  { title: "Understand the code", covers: "where it lives, why it breaks", skills: ["ai-explore", "ai-debug", "ai-note"] },
  { title: "Check the work", covers: "is it right, safe and fast", skills: ["ai-verify", "ai-security", "ai-stress-test", "ai-audit-code", "ai-audit-design", "ai-review-ui"] },
  { title: "Write it up", covers: "docs, reports, being found", skills: ["ai-write", "ai-audit-docs", "ai-issue-report", "ai-geo-seo"] },
  { title: "Keep the repo in order", covers: "the backlog, the instructions", skills: ["ai-triage", "ai-refresh-project"] },
];

const SKILL_COUNT = SKILL_GROUPS.flatMap((group) => group.skills).length;

const SKILL_ROWS_TOP = 56;
const SKILL_ROW_GAP = 18;
const CHIP_HEIGHT = 30;
const CHIP_GAP = 8;
const CHIPS_LEFT = 298;
const MONO_CHAR_WIDTH = 7.8;
const chipWidth = (text: string): number => Math.ceil(text.length * MONO_CHAR_WIDTH) + 24;

/** The chips of one row, shared evenly between as many lines as the canvas needs. */
function chipLines(skills: readonly string[]): string[][] {
  const rowWidth = skills.reduce((total, skill) => total + chipWidth(skill) + CHIP_GAP, -CHIP_GAP);
  const lineCount = Math.ceil(rowWidth / (FIGURE_WIDTH - 24 - CHIPS_LEFT));
  const maxPerLine = Math.ceil(skills.length / lineCount);
  return Array.from({ length: lineCount }, (_, index) => skills.slice(index * maxPerLine, (index + 1) * maxPerLine));
}

const chipBlockHeight = (lineCount: number): number => lineCount * (CHIP_HEIGHT + CHIP_GAP) - CHIP_GAP;
const skillRowHeight = (group: SkillGroup): number => Math.max(nodeHeight(1), chipBlockHeight(chipLines(group.skills).length));
const SKILL_FIGURE_HEIGHT = SKILL_ROWS_TOP + SKILL_GROUPS.reduce((total, group) => total + skillRowHeight(group) + SKILL_ROW_GAP, 0) - SKILL_ROW_GAP + 24;

function skillMapFigure(): string {
  const parts: string[] = [label(24, 30, "the job you have", " is-key"), label(CHIPS_LEFT, 30, "the skill to ask for", " is-key")];
  let rowTop = SKILL_ROWS_TOP;
  for (const group of SKILL_GROUPS) {
    const height = skillRowHeight(group);
    parts.push(node({ x: 24, y: rowTop, w: 250, h: height, title: group.title, lines: [group.covers] }));
    const lines = chipLines(group.skills);
    const firstLineTop = rowTop + (height - chipBlockHeight(lines.length)) / 2;
    lines.forEach((line, index) => {
      let left = CHIPS_LEFT;
      for (const skill of line) {
        parts.push(chip(left, firstLineTop + index * (CHIP_HEIGHT + CHIP_GAP), chipWidth(skill), skill));
        left += chipWidth(skill) + CHIP_GAP;
      }
    });
    rowTop += height + SKILL_ROW_GAP;
  }
  return parts.join("");
}

// ---------------------------------------------------------------------------
// Figure 3: the layer stack and what only each layer stops
// ---------------------------------------------------------------------------

const LAYERS = [
  { layer: "guard chain", when: "before the tool runs", sees: "the agent's call", stops: "an attempt to skip a check", detail: ["--no-verify, git commit -n and HUSKY=0 on a git command are refused before git", "runs. A hook cannot see the flag that skips it."] },
  { layer: "git hooks", when: "at commit and push", sees: "the staged change", stops: "a secret in a commit", detail: ["gitleaks reads the staged diff, and diff --check reads the whitespace. It runs for a", "person in Vim too, and for an agent host that has no hook."] },
  { layer: "CI workflows", when: "on the server, after the push", sees: "the pushed branch", stops: "a push that skipped the hooks", detail: ["Typecheck, lint, tests and the scanners run where a laptop cannot switch them off.", "A local --no-verify never reaches this layer."] },
  { layer: "external review", when: "a reader of the diff", sees: "what the change means", stops: "a test deleted or weakened", detail: ["ai-eng compares only the ArchUnitNET test file with HEAD, when the turn ends. Every", "other test passes the layers above: only a reader of the change catches it."], isGap: true },
  { layer: "merge", when: "a person says yes", sees: "the whole change", stops: "a change nobody approved", detail: ["A person decides whether it ships. A release reaches npm only from a signed tag", "that a person approved."] },
] as const;

function layerStackFigure(): string {
  const top = 56;
  const rowHeight = 84;
  const rowGap = 16;
  const parts: string[] = [label(24, 30, "layer, in the order met", " is-key"), label(330, 30, "the thing only this layer stops", " is-key")];
  const layerNodes: NodeSpec[] = LAYERS.map((row, index) => ({ x: 24, y: top + index * (rowHeight + rowGap), w: 250, h: rowHeight, title: row.layer, lines: [row.when, row.sees] }));
  LAYERS.forEach((row, index) => {
    const layer = layerNodes[index] as NodeSpec;
    const stops: NodeSpec = { x: 330, y: layer.y, w: 606, h: rowHeight, title: row.stops, lines: [...row.detail], kind: "isGap" in row ? "gate" : "plain" };
    parts.push(node(layer), node(stops), edge({ from: anchor(layer, "right"), to: anchor(stops, "left") }));
    const next = layerNodes[index + 1];
    if (next !== undefined) parts.push(edge({ from: anchor(layer, "bottom"), to: anchor(next, "top"), direction: "v" }));
  });
  parts.push(legend(24, 56 + 5 * rowHeight + 4 * rowGap + 28, "the next layer", "a gap every layer above leaves"));
  return parts.join("");
}

// ---------------------------------------------------------------------------
// Figure 5: the single parse
// ---------------------------------------------------------------------------

/** What one guard asks the model, in the two forms figure 5 speaks it: `asks` is the node's
 *  question and `clause` is what the text version says the guard does with it. */
export type ShellQuestion = { asks: string; clause: string };
/** One row of figure 5: the guard's name in the chain, and the question it asks. */
export type ShellGuard = ShellQuestion & { name: string };

/** The question each guard asks of the one shell model. A guard contributes a row only while
 *  it reads that model, so the list below is the prose each guard owes, never the roster: the
 *  roster is derived by `shellGuards()` from the guard table and the modules themselves. */
const SHELL_QUESTIONS: Record<string, ShellQuestion> = {
  "no-verify": { asks: "is a check skipped?", clause: "asks whether a check is skipped" },
  "main-branch": { asks: "is main overwritten?", clause: "asks whether the main branch is overwritten" },
  injection: { asks: "does it carry orders?", clause: "asks whether the text carries orders for the model" },
  "spoken-secret": { asks: "would it print a secret?", clause: "asks whether the command or read would print a secret" },
};

/** A guard reads the model when its module imports a value from `./shell.ts`, or from
 *  `./shell-steps.ts`, which walks the same model command by command: `import type` declares no
 *  value, so a module that only names the model's types is not a reader. */
function importsShellModel(source: string): boolean {
  return [...source.matchAll(/import\b((?:(?!;)[\s\S])*?)from\s+"\.\/shell(?:-steps)?\.ts"/g)].some((match) => !(match[1] as string).trimStart().startsWith("type "));
}

/**
 * The guards that read the one shell model, in the order the chain runs them: every event in
 * the guard table names its guards in the order it runs them, and a guard reads the model when
 * its own module imports it directly. A direct import is all a scan of the
 * source can promise, and all this figure claims: a guard that starts reading the model that
 * way fails here until its question is written, and a question whose guard stopped reading it
 * fails too, so neither a stale count nor a missing name can ship. A guard that reaches the
 * model through a helper has no import here to see, and this figure does not count it.
 */
function shellGuards(): ShellGuard[] {
  const names: string[] = [...new Set(Object.values(TABLE).flat().map((row) => row.name))];
  const readers = names.filter((name) => importsShellModel(readFileSync(join(ROOT, "src", "guards", `${name}.ts`), "utf8")));
  const stale = Object.keys(SHELL_QUESTIONS).filter((name) => !readers.includes(name));
  if (stale.length > 0) throw new Error(`these guards no longer read src/guards/shell.ts, so figure 5 must forget them: ${stale.join(", ")}`);
  return readers.map((name) => {
    const question = SHELL_QUESTIONS[name];
    if (question === undefined) throw new Error(`src/guards/${name}.ts now reads the shell model: add its question to SHELL_QUESTIONS in scripts/readme-figures.ts`);
    return { name, ...question };
  });
}

/** The roster the committed figures were drawn from. */
export const SHELL_GUARDS: readonly ShellGuard[] = shellGuards();

const GUARD_TOP = 38;
const GUARD_STEP = 76;

const CONTRACT: NodeSpec = { x: 246, y: 340, w: 452, title: "the check on the one reader", lines: ["tests/shell-guard-contract.spec.ts pins what every guard", "reads. A reader that splits or decodes one character", "differently from the shell fails."], kind: "gate" };

/** The legend sits under the last guard row or under the check, whichever ends lower, and the
 *  canvas ends 24 px below it, so the roster decides both instead of a constant tuned to
 *  today's roster: a new reader lands inside the drawing rather than past the bottom edge. */
const singleParseLegendY = (guardCount: number): number =>
  Math.max(GUARD_TOP + (guardCount - 1) * GUARD_STEP + nodeHeight(1) - 4, CONTRACT.y + nodeHeight(3) + 28);
const singleParseHeight = (guardCount: number): number => singleParseLegendY(guardCount) + 24;

/** Figure 5 drawn for an exact roster, so a test can hand it a count it must grow to fit. */
export function singleParseFigure(roster: readonly ShellGuard[]): string {
  const command: NodeSpec = { x: 24, y: 179, w: 180, title: "one command", lines: ["git commit -n -m fix"], kind: "source" };
  const parse: NodeSpec = { x: 246, y: 161, w: 200, title: "one shell parse", lines: ["src/guards/shell.ts", "reads quotes, escapes,", "substitutions, heredocs"], kind: "ok" };
  const model: NodeSpec = { x: 488, y: 170, w: 210, title: "typed command model", lines: ["segments and their words", "what is code, what is data"], kind: "ok" };
  const guards: NodeSpec[] = roster.map(({ name, asks }, index) => ({ x: 744, y: GUARD_TOP + index * GUARD_STEP, w: 192, title: name, lines: [asks] }));
  return [
    ...[command, parse, model, ...guards, CONTRACT].map(node),
    edge({ from: anchor(command, "right"), to: anchor(parse, "left") }),
    edge({ from: anchor(parse, "right"), to: anchor(model, "left") }),
    fanOut(anchor(model, "right"), guards.map((guard) => ({ at: anchor(guard, "left") }))),
    label(744, 26, "guards, each a predicate", " is-key"),
    fanOut(anchor(CONTRACT, "top"), [{ at: anchor(parse, "bottom"), isCheck: true }, { at: anchor(model, "bottom"), isCheck: true }], "v"),
    legend(24, singleParseLegendY(roster.length), "a step", "a test, not a step"),
  ].join("");
}

/** Figure 5's whole entry for one roster: the canvas, the words the README repeats and the
 *  drawing all come from the roster, so nothing in it can be tuned to a count it does not read. */
export function singleParseEntry(roster: readonly ShellGuard[]): Figure {
  const count = capitalised(numberWord(roster.length));
  const names = spokenList(roster.map((guard) => guard.name));
  return {
    n: 5,
    slug: "single-parse",
    height: singleParseHeight(roster.length),
    alt: `Figure 5. One command goes through one shell parse in src/guards/shell.ts into a typed command model. ${count} guards read that model as predicates: ${names}. A dashed check, tests/shell-guard-contract.spec.ts, pins what the one reader returns.`,
    caption: "Figure 5. One parse, many guards. Each guard asks a question of the same typed model, so none reads a command differently from the shell. The dashed box is a test, not a step.",
    textVersion: [
      "A command arrives as text, for example `git commit -n -m fix`.",
      "One reader, `src/guards/shell.ts`, parses it the way the shell will: quotes, escapes, substitutions and heredocs.",
      "The result is a typed command model: segments, their words, and which text is code and which is data.",
      `${count} guards read that model as predicates: ${spokenList(roster.map((guard) => `\`${guard.name}\` ${guard.clause}`))}.`,
      "The check on the reader is `tests/shell-guard-contract.spec.ts`. It pins what every guard reads, so a reader that splits or decodes one character differently from the shell fails.",
    ],
    svg: () => singleParseFigure(roster),
  };
}

// ---------------------------------------------------------------------------
// Figure 4: surfaces, from src/surfaces/surfaces.json
// ---------------------------------------------------------------------------

const HOSTS = hostsByStanding();
const ENFORCED_VERIFIED = HOSTS["enforced, verified"];
const ENFORCED_UNVERIFIED = HOSTS["enforced, unverified"];
const ADVISORY = HOSTS.advisory;
const HOST_TOTAL = ENFORCED_VERIFIED.length + ENFORCED_UNVERIFIED.length + ADVISORY.length;
const VERIFIED_ON = verifiedOn();

function column(x: number, w: number, kind: "ok" | "gate" | "plain", head: string, subLines: string[], chips: string, notes: string[]): string {
  const headClass = kind === "plain" ? "" : ` is-${kind}`;
  const noteLines = notes.map((note, index) => `<text class="dg-note" x="${x + 16}" y="${300 + index * 18}">${escapeXml(note)}</text>`).join("");
  const sub = subLines.map((line, index) => `<text class="dg-note" x="${x + 16}" y="${76 + index * 18}">${escapeXml(line)}</text>`).join("");
  return `<g><rect class="dg-col${headClass}" x="${x}" y="24" width="${w}" height="336" rx="12"/><text class="dg-head-t${headClass}" x="${x + 16}" y="54">${escapeXml(head)}</text>${sub}${chips}${noteLines}</g>`;
}

function surfacesFigure(): string {
  const firstColumnChips = ENFORCED_VERIFIED.map((host, index) => chip(40 + (index % 2) * 188, 124 + Math.floor(index / 2) * 42, 172, host)).join("");
  const secondColumnChips = ENFORCED_UNVERIFIED.map((host, index) => chip(450, 124 + index * 42, 204, host)).join("");
  const thirdColumnChips = ADVISORY.map((host, index) => chip(698, 124 + index * 42, 222, host)).join("");
  return [
    column(24, 396, "ok", `enforced, verified: ${ENFORCED_VERIFIED.length}`, ["a denial blocks the call, tested on this machine"], firstColumnChips, ["a guard that is missing, slow or broken stops nobody:", "the call runs, on every host"]),
    column(434, 236, "gate", `enforced, unverified: ${ENFORCED_UNVERIFIED.length}`, ["wired to deny; the CLI was", "not installed on the test Mac"], secondColumnChips, ["no denial seen live yet"]),
    column(682, 254, "plain", `advisory: ${ADVISORY.length}`, ["the host gives it no", "synchronous deny"], thirdColumnChips, ["zed has no hook API.", "agy's hook file is hand-enabled", "and judges nothing yet."]),
    node({ x: 24, y: 380, w: 912, title: "src/surfaces/surfaces.json", lines: [`can.deny and each host's verified date (${VERIFIED_ON}, macOS arm64) place every host above.`], kind: "gate" }),
    legend(24, 476, null, "the source of the counts"),
  ].join("");
}

// ---------------------------------------------------------------------------
// The five figures: the words the README repeats, and the drawing
// ---------------------------------------------------------------------------

export const FIGURES: readonly Figure[] = [
  {
    n: 1,
    slug: "tool-call",
    height: 480,
    alt: "Figure 1. The agent proposes a tool call. The ai-eng chain judges it before it runs. The verdict is allow, annotate or deny. On allow or annotate the tool runs; on deny the tool never runs and the agent is told why. Every verdict writes a receipt file in .ai-engineering/receipts/.",
    caption: "Figure 1. One tool call. The refusal arrives before the tool runs, so the call never starts. The dashed line is a check, not a step: when a guard crashes or cannot decide, the call goes ahead with a note.",
    textVersion: [
      "The agent proposes a tool call: a command, an edit or a read.",
      "The host sends the call to `ai-eng chain`, which runs the guards in a fixed order. The first refusal wins.",
      "The verdict is allow (a recognised test command is rewritten to show only failures), annotate (the call goes ahead with a note) or deny (the call is refused, with the reason).",
      "On allow or annotate the tool runs. On deny it never runs, and the agent is told why and what to do instead.",
      "When a guard crashes or cannot decide, the call goes ahead with a note.",
      "Every verdict writes one JSON file to `.ai-engineering/receipts/`.",
    ],
    svg: toolCallFigure,
  },
  {
    n: 2,
    slug: "skills",
    height: SKILL_FIGURE_HEIGHT,
    alt: `Figure 2. The ${SKILL_COUNT} skills in ${numberWord(SKILL_GROUPS.length)} groups, by the job you have. ${SKILL_GROUPS.map((group) => `${group.title}: ${spokenList(group.skills)}.`).join(" ")}`,
    caption: "Figure 2. The skills, by the job you have. Each does its one job and hands the result back: none of them plans or runs a whole build.",
    textVersion: SKILL_GROUPS.map((group) => `${group.title} (${group.covers}): ${spokenList(group.skills.map((skill) => `\`${skill}\``))}.`),
    svg: skillMapFigure,
  },
  {
    n: 3,
    slug: "layers",
    height: 590,
    alt: "Figure 3. Five layers, in the order a change meets them, each with the one thing only it stops. The guard chain stops an attempt to skip a check. Git hooks stop a secret in a commit. CI workflows stop a push that skipped the hooks. External review catches a test that was deleted or weakened: the layers above compare only the ArchUnitNET test file with HEAD and pass every other test. A merge stops a change nobody approved.",
    caption: "Figure 3. The layers, in the order a change meets them. The dashed row is a gap: the ArchUnitNET test file is compared with HEAD when a turn ends, and no layer above external review reads any other test.",
    textVersion: [
      "Guard chain, before the tool runs: it alone stops an attempt to skip a check, because a hook cannot see the flag that skips it.",
      "Git hooks, at commit and push: they alone read the staged diff for a secret, and they run for a person as well as an agent.",
      "CI workflows, on the server after the push: they alone stop a push that skipped the local hooks, because a laptop cannot switch them off.",
      "External review: it alone catches a test that was deleted or weakened. ai-eng compares one test file with HEAD when a turn ends, the ArchUnitNET one, and reads no other test, so every layer above passes the rest.",
      "Merge: a person decides whether the change ships. A release reaches npm only from a signed tag that a person approved.",
    ],
    svg: layerStackFigure,
  },
  singleParseEntry(SHELL_GUARDS),
  {
    n: 4,
    slug: "surfaces",
    height: 508,
    alt: `Figure 4. ${capitalised(numberWord(HOST_TOTAL))} agent hosts by what ai-eng can do on each, verified on ${VERIFIED_ON}. Enforced and verified, ${numberWord(ENFORCED_VERIFIED.length)}: ${spokenList(ENFORCED_VERIFIED)}. Enforced but unverified, ${numberWord(ENFORCED_UNVERIFIED.length)}: ${spokenList(ENFORCED_UNVERIFIED)}. Advisory, ${numberWord(ADVISORY.length)}: ${spokenList(ADVISORY)}. On every host a guard that is missing, slow or broken lets the call run.`,
    caption: `Figure 4. Which hosts are enforced, which advise, which are unverified. Counts come from src/surfaces/surfaces.json, verified ${VERIFIED_ON}. The dashed box names the source.`,
    textVersion: [
      `Enforced and verified, ${ENFORCED_VERIFIED.length}: ${spokenHostsInCode(ENFORCED_VERIFIED)}. A denial blocks the call, seen by a live probe on the measuring machine.`,
      `Enforced but unverified, ${ENFORCED_UNVERIFIED.length}: ${spokenHostsInCode(ENFORCED_UNVERIFIED)}. It is wired to deny, but the CLI was not installed on the measuring machine.`,
      `Advisory, ${ADVISORY.length}: ${spokenHostsInCode(ADVISORY)}. \`zed\` has no hook API. \`agy\` gets its hook file only from a hand-edited \`[surfaces] enabled = ["agy"]\` plus \`ai-eng update\`, and nothing of ours judges its calls yet. They offer skills and advice, never a refusal.`,
      `The source of every count is \`src/surfaces/surfaces.json\`: \`can.deny\` and each host's \`verified\` date, ${VERIFIED_ON} on macOS arm64. \`docs/surface-capability-matrix.md\` holds the probes behind them.`,
    ],
    svg: surfacesFigure,
  },
];

export const figureFile = (figure: Figure, mode: Mode): string => `figure-${figure.n}-${figure.slug}-${mode}.webp`;

/** The inline SVG for one figure, background card included. */
export function figureSvg(figure: Figure): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${FIGURE_WIDTH}" height="${figure.height}" viewBox="0 0 ${FIGURE_WIDTH} ${figure.height}"><rect x=".5" y=".5" width="${FIGURE_WIDTH - 1}" height="${figure.height - 1}" rx="12" fill="var(--surface-2)" stroke="var(--line-strong)"/>${figure.svg()}</svg>`;
}
