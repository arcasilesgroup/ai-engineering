// The README's images: every one it references exists, every file in the folder is
// referenced, and the words the README repeats from a figure match the figure.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  GUARD_LANES,
  guardCountFor,
  guardLaneLine,
  MODES,
  OUT_DIR,
  receiptLine,
  renderedFiles,
  SAMPLE_RECEIPTS,
  SKILL_GROUPS,
  verifyGuardLane,
} from "../scripts/readme-assets.ts";
import { TABLE } from "../src/chain/mod.ts";
import { DIAGRAM_VARS, FIGURES, figureFile, figureSvg, SHELL_GUARDS, singleParseEntry, type Figure, type ShellGuard } from "../scripts/readme-figures.ts";
import type { QuickstartFacts } from "../scripts/quickstart-video.ts";

const ROOT = resolve(import.meta.dir, "..");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

const QUICKSTART_FACTS_PATH = join(ROOT, ".github", "assets", "tapes", "quickstart-facts.json");

const README_ASSETS = ".github/assets/readme";

const loadQuickstartFacts = (): QuickstartFacts => JSON.parse(readFileSync(QUICKSTART_FACTS_PATH, "utf8")) as QuickstartFacts;

/** Every repo-relative image the README references, dark and light sources alike; remote badges are not files. */
const referenced = (): string[] =>
  [...README.matchAll(/(?:src|srcset)="([^"#]+)"/g)]
    .map((match) => match[1] as string)
    .filter((path) => !/^[a-z][a-z\d+.-]*:/i.test(path));

function altFor(path: string): string {
  const tag = (README.match(/<img\b[^>]*>/g) ?? []).find((entry) => entry.includes(`src="${path}"`));
  const alt = tag?.match(/\balt="([^"]*)"/)?.[1];
  expect(alt, `alt attribute for ${path}`).toBeDefined();
  return alt as string;
}

/** WCAG 2.1 contrast ratio of two `#RRGGBB` colours. */
function contrast(foreground: string, background: string): number {
  const luminance = (hex: string): number => {
    const [red, green, blue] = [1, 3, 5].map((at) => {
      const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [light, dark] = [luminance(foreground), luminance(background)].sort((left, right) => right - left) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe("README images", () => {
  test("every image the README references is in the repository", () => {
    for (const path of referenced()) expect(existsSync(join(ROOT, path)), path).toBe(true);
  });

  test("no file in .github/assets/readme is an orphan, and the script's own files all exist", () => {
    const onDisk = readdirSync(OUT_DIR).sort();
    expect(onDisk).toEqual(renderedFiles().sort());
    const used = new Set(referenced().map((path) => path.split("/").pop()));
    expect(onDisk.filter((file) => !used.has(file))).toEqual([]);
  });

  test("the README uses no absolute local path and loads no third-party image host but shields.io", () => {
    expect(README).not.toMatch(/(?:src|href|srcset)="(?:\/Users|\/home|[A-Za-z]:\\)/);
    const htmlHosts = [...README.matchAll(/\b(?:src|srcset)="([^"]+)"/g)].flatMap((match) =>
      [...(match[1] as string).matchAll(/https?:\/\/([^/\s,]+)/g)].map((url) => url[1] as string),
    );
    const markdownHosts = [...README.matchAll(/!\[[^\]]*\]\(https?:\/\/([^/\s)]+)/g)].map((match) => match[1] as string);
    expect([...new Set([...htmlHosts, ...markdownHosts])]).toEqual(["img.shields.io"]);
  });

  test("every image carries alt text", () => {
    for (const tag of README.match(/<img\b[^>]*>/g) ?? []) expect(tag, tag).toMatch(/\balt="[^"]+"/);
  });

  test("the only images the README carries are the logo and the five figures", () => {
    const figures = new Set(MODES.flatMap((mode) => FIGURES.map((figure) => `${README_ASSETS}/${figureFile(figure, mode)}`)));
    for (const path of referenced()) expect(path === "brand/mark.svg" || figures.has(path), `${path} is an image of text`).toBe(true);
    expect(referenced()).toContain("brand/mark.svg");
  });
});

// WCAG 1.4.5 and 1.3.1: on a phone an image of text shrinks to a few pixels and a heading made of an
// image has no text for GitHub's outline, search or anchors. github.com gives a README a 324px column
// at a 390px viewport, and every table measured there scrolled sideways.
describe("README structure is text a phone can read", () => {
  test("every section heading is a Markdown heading, and each nav label is the heading it jumps to", () => {
    expect(README).not.toMatch(/<h[2-6]\b/);
    const sections = [...README.matchAll(/^<a name="([^"]+)"><\/a>\n## (.+)$/gm)].map((match) => [match[1], match[2]]);
    expect(sections.length).toBeGreaterThanOrEqual(12);
    const nav = README.split("\n").find((line) => line.startsWith('<sub><a href="#')) ?? "";
    const links = [...nav.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/g)].map((match) => [match[1], match[2]]);
    expect(links).toEqual(sections);
  });

  test("the README holds no table", () => {
    expect(README).not.toMatch(/<table\b/i);
    expect(README).not.toMatch(/^\|.*\|\s*$/m);
  });

  test("the five guard verdicts are README lines that name the real guard's answer", () => {
    for (const lane of GUARD_LANES) expect(README.split("\n"), lane.input).toContain(guardLaneLine(lane));
  });

  test("the stat figures are list text, not headings", () => {
    for (const stat of ["2,600+ tests in the suite.", "15 false alarms we fixed", "27–31 ms CPU added to a tool call (95th percentile)"]) {
      expect(README, stat).toContain(`- **${stat}`);
    }
    // The host-coverage figure is a list line the registry renders between its own markers; tests/docs-lint.spec.ts owns its values.
    expect(README, "host coverage").toMatch(/^- \*\*Host coverage\.\*\* <!-- host line 5 -->[^<]+<!-- end of host line 5 -->/m);
  });
});

describe("README repeats the assets' words", () => {
  test("each figure's alt text, caption and text version are in the README", () => {
    for (const figure of FIGURES) {
      expect(altFor(`${README_ASSETS}/${figureFile(figure, "light")}`), `alt of figure ${figure.n}`).toBe(figure.alt);
      expect(README, `caption of figure ${figure.n}`).toContain(figure.caption.replace(/^Figure (\d)\./, "<b>Figure $1.</b>"));
      expect(README, `text version of figure ${figure.n}`).toContain(`<summary>Text version of figure ${figure.n}</summary>`);
      figure.textVersion.forEach((step, index) => expect(README, `step ${index + 1} of figure ${figure.n}`).toContain(`${index + 1}. ${step}`));
    }
  });

  test("the hero is the mark plus the claim as real text, so the outline and the find bar can read it", () => {
    const hero = (README.replaceAll(/<!--[\s\S]*?-->/g, "").match(/<h1>([\s\S]*?)<\/h1>/)?.[1] ?? "");
    expect(hero).toContain('src="brand/mark.svg"');
    expect(altFor("brand/mark.svg")).toBe("ai-engineering");
    const claim = hero.replaceAll(/<[^>]*>/g, "").replaceAll(/\s+/g, " ").trim();
    expect(claim).toBe("Guardrails for the AI coding agents you already run");
  });

  test("the README has one top-level h1, and it holds the mark and the claim", () => {
    const rendered = README.replaceAll(/<!--[\s\S]*?-->/g, "");
    const h1Tags = rendered.match(/<h1\b[^>]*>/g) ?? [];
    expect(h1Tags.length).toBe(1);
    expect(rendered).toMatch(/<h1>\s*<img src="brand\/mark\.svg"[^>]*>/);
    // The stat figures are list text; an h3 around a number puts it in the outline.
    expect(rendered).not.toMatch(/<h3\b/i);
  });

/** Minimal ISO BMFF (MP4) box reader so tests verify real video metadata without shelling out. */
type Mp4Box = { type: string; offset: number; payloadStart: number; end: number };

function mp4Children(buf: Buffer, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let cursor = start;
  while (cursor + 8 <= end) {
    let size = buf.readUInt32BE(cursor);
    const type = buf.toString("ascii", cursor + 4, cursor + 8);
    let header = 8;
    if (size === 1) {
      if (cursor + 16 > end) break;
      size = Number(buf.readBigUInt64BE(cursor + 8));
      header = 16;
    } else if (size === 0) {
      size = end - cursor;
    }
    if (size < header || cursor + size > end) break;
    boxes.push({ type, offset: cursor, payloadStart: cursor + header, end: cursor + size });
    cursor += size;
  }
  return boxes;
}

function inspectMp4(buf: Buffer): {
  topBoxes: string[];
  durationSeconds: number;
  width: number;
  height: number;
  handlers: string[];
  codecs: string[];
} {
  const top = mp4Children(buf, 0, buf.length);
  const moov = top.find((box) => box.type === "moov");
  expect(moov, "MP4 moov atom").toBeDefined();
  const moovChildren = mp4Children(buf, (moov as Mp4Box).payloadStart, (moov as Mp4Box).end);

  const mvhd = moovChildren.find((box) => box.type === "mvhd");
  expect(mvhd, "MP4 mvhd atom").toBeDefined();
  const mvhdStart = (mvhd as Mp4Box).payloadStart;
  const mvhdVer = buf[mvhdStart] ?? 0;
  const timescale = mvhdVer === 1 ? buf.readUInt32BE(mvhdStart + 20) : buf.readUInt32BE(mvhdStart + 12);
  const rawDuration = mvhdVer === 1 ? Number(buf.readBigUInt64BE(mvhdStart + 24)) : buf.readUInt32BE(mvhdStart + 16);

  let width = 0;
  let height = 0;
  const handlers: string[] = [];
  const codecs: string[] = [];

  for (const trak of moovChildren.filter((box) => box.type === "trak")) {
    const trakChildren = mp4Children(buf, trak.payloadStart, trak.end);
    const tkhd = trakChildren.find((box) => box.type === "tkhd");
    if (tkhd) {
      const tkhdVer = buf[tkhd.payloadStart] ?? 0;
      const wOff = tkhdVer === 1 ? 88 : 76;
      const trackW = buf.readUInt32BE(tkhd.payloadStart + wOff) / 65536;
      const trackH = buf.readUInt32BE(tkhd.payloadStart + wOff + 4) / 65536;
      if (trackW > 0 && trackH > 0) {
        width = trackW;
        height = trackH;
      }
    }
    const mdia = trakChildren.find((box) => box.type === "mdia");
    if (!mdia) continue;
    const mdiaChildren = mp4Children(buf, mdia.payloadStart, mdia.end);
    const hdlr = mdiaChildren.find((box) => box.type === "hdlr");
    if (hdlr) handlers.push(buf.toString("ascii", hdlr.payloadStart + 8, hdlr.payloadStart + 12));
    const minf = mdiaChildren.find((box) => box.type === "minf");
    const stbl = minf ? mp4Children(buf, minf.payloadStart, minf.end).find((box) => box.type === "stbl") : undefined;
    const stsd = stbl ? mp4Children(buf, stbl.payloadStart, stbl.end).find((box) => box.type === "stsd") : undefined;
    if (stsd && stsd.payloadStart + 16 <= stsd.end) {
      codecs.push(buf.toString("ascii", stsd.payloadStart + 12, stsd.payloadStart + 16));
    }
  }

  return {
    topBoxes: top.map((box) => box.type),
    durationSeconds: rawDuration / timescale,
    width,
    height,
    handlers,
    codecs,
  };
}

  test("the quickstart walkthrough is a text link to the recording, and no autoplaying loop remains", () => {
    // No autoplaying GIF loop remains anywhere in the assets or the README (WCAG 2.2.2).
    const facts = loadQuickstartFacts();
    const assetsDir = join(ROOT, ".github", "assets");
    const tapesDir = join(assetsDir, "tapes");
    expect(readdirSync(assetsDir).filter((name) => name.endsWith(".gif"))).toEqual([]);

    // Deterministic VHS tape, ffmpeg script, and captured facts live beside each other.
    for (const file of ["quickstart.tape", "quickstart-video.sh", "quickstart-facts.json"]) {
      expect(existsSync(join(tapesDir, file)), `tapes/${file}`).toBe(true);
    }

    // The walkthrough is a text link to the MP4, so a phone reads the sentence and no poster shrinks it.
    expect(README).toMatch(/<a href="\.github\/assets\/quickstart\.mp4"><b>Watch the walkthrough<\/b><\/a>/);
    expect(README).not.toContain("quickstart-poster-");

    // Real MP4 metadata: 16:9 H.264, faststart (moov before mdat), silent (no audio track), sensible size, human-paced duration.
    const mp4Bytes = readFileSync(join(assetsDir, "quickstart.mp4"));
    expect(mp4Bytes.length, "MP4 size stays sensible for a repository (<= 4 MiB)").toBeLessThanOrEqual(4 * 1024 * 1024);
    const meta = inspectMp4(mp4Bytes);
    expect(meta.topBoxes[0]).toBe("ftyp");
    expect(meta.topBoxes.indexOf("moov"), "faststart puts moov before mdat").toBeLessThan(meta.topBoxes.indexOf("mdat"));
    expect(meta.width).toBe(1920);
    expect(meta.height).toBe(1080);
    expect(meta.handlers).toEqual(["vide"]);
    expect(meta.codecs).toContain("avc1");
    expect(Math.abs(meta.durationSeconds - facts.durationSeconds), "facts duration matches MP4").toBeLessThan(0.25);
    expect(meta.durationSeconds, "paced for human reading, not a rushed < 5 s loop").toBeGreaterThanOrEqual(30);

    // The transcript quotes the recording's own run.
    expect(README).toContain("<summary>Text transcript of ai-eng init, doctor, work and config</summary>");
    expect(README).toContain("DENY · exit 2 · 8ms");
    expect(README).toContain("my-app · base main · 2 active · 1 parked");
    for (const expected of [
      `ai-eng ${facts.version}`,
      `${facts.durationSeconds.toFixed(1)} s MP4`,
      "ai-eng init --surface claude-code --yes",
      "ai-eng doctor",
      `DENY in ${facts.denyMs}ms`,
      `p50 ${facts.receiptP50Ms}ms · p95 ${facts.receiptP95Ms}ms`,
      `${facts.checksTotal} checks: ${facts.checksOk} OK · ${facts.checksWarn} WARN · ${facts.checksFail} FAIL`,
      "Chain verified.",
      "ai-eng work",
      `active lanes: ${facts.activeLanes}/${facts.maxLanes}`,
      "ai-eng config --add cursor",
      `2 enabled: ${facts.surfacesAfterAdd.join(", ")}`,
      `${facts.mirrorTargets} targets`,
    ]) {
      expect(README, `README quotes recorded fact "${expected}"`).toContain(expected);
    }
  });

  test("the guard verdicts the README lists quote each guard's own answer and cite their source", () => {
    expect(GUARD_LANES.some((lane) => lane.kind === "bash-deny")).toBe(true);
    // Intent (the owner's answer of 2026-12-25): exactly three things are refused, one guard each.
    expect([...new Set(GUARD_LANES.filter((lane) => lane.verdict === "deny").map((lane) => lane.guard))]).toEqual(["no-verify", "main-branch", "spoken-secret"]);
    expect(GUARD_LANES.some((lane) => lane.kind === "bash-rewrite" && lane.verdict === "rewrite")).toBe(true);
    for (const lane of GUARD_LANES) {
      const answer = verifyGuardLane(lane).replaceAll("`", "");
      const quoted = lane.reason
        .replaceAll(/[`"]/g, "")
        .split("…")
        .map((piece) => piece.trim())
        .filter((piece) => piece.length > 0);
      expect(quoted.length, `quoted answer of ${lane.input}`).toBeGreaterThan(0);
      let from = 0;
      for (const piece of quoted) {
        const at = answer.indexOf(piece, from);
        expect(at, `${lane.input} quotes "${piece}" after the piece before it`).toBeGreaterThanOrEqual(0);
        from = at + piece.length;
      }
    }
    expect(README).toContain('href="src/guards/no-verify.ts"');
    expect(README).toContain('href="src/guards/main-branch.ts"');
    expect(README).toContain('href="src/guards/spoken-secret.ts"');
    expect(README).toContain('href="src/guards/wrap.ts"');
  });

  test("the receipts the README lists are the chain's own guard counts, and the log-not-proof caveat stays", () => {
    expect(SAMPLE_RECEIPTS.length).toBeGreaterThanOrEqual(2);
    for (const receipt of SAMPLE_RECEIPTS) {
      const matching = (TABLE[receipt.event] ?? []).filter((row) => row.matcher.test(receipt.tool)).map((row) => row.name);
      expect(guardCountFor(receipt.event, receipt.tool), `guard count for ${receipt.tool}`).toBe(matching.length);
      expect(receipt.guards.ran).toEqual(matching.slice(0, receipt.guards.ran.length));
      expect(README.split("\n"), receipt.operation_id).toContain(receiptLine(receipt));
    }
    expect(guardCountFor("PreToolUse", "Edit")).toBe(2);
    expect(guardCountFor("PreToolUse", "Bash")).toBe(5);
    expect(README).toContain("**Log, not proof.**");
  });

  test("the skills list names exactly the skills in skills/, once each, in the README's own groups", () => {
    const onDisk = readdirSync(join(ROOT, "skills")).filter((name) => existsSync(join(ROOT, "skills", name, "SKILL.md"))).sort();
    expect(SKILL_GROUPS.flatMap((group) => group.skills).sort()).toEqual(onDisk);
    for (const group of SKILL_GROUPS) {
      expect(README, group.title).toContain(`**${group.title}**`);
      for (const skill of group.skills) expect(README, skill).toContain(`\`${skill}\`: `);
    }
    expect(README).toContain(`${onDisk.length} skills, grouped by job.`);
  });

  test("the README's figures are numbered in the order a reader meets them", () => {
    const seen = [...README.matchAll(/<sub><b>Figure (\d)\.<\/b>/g)].map((match) => Number(match[1]));
    expect(seen).toEqual(FIGURES.map((figure) => figure.n).sort((left, right) => left - right));
  });
});

describe("the figures stay legible in both modes", () => {
  test("text and node borders clear their contrast floors on the card and the node", () => {
    for (const mode of ["dark", "light"] as const) {
      const vars = DIAGRAM_VARS[mode];
      for (const surface of ["--surface", "--surface-2"]) {
        for (const text of ["--text", "--dim", "--comment", "--accent", "--accent-dim", "--warn", "--bad", "--ok"]) {
          expect(contrast(vars[text] as string, vars[surface] as string), `${mode} ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(vars["--line-strong"] as string, vars["--surface-2"] as string), `${mode} border`).toBeGreaterThanOrEqual(3);
    }
  });

  test("every edge leaves and lands at the middle of a node's side, so a fan shares one anchor", () => {
    const middles = (svg: string): string[] =>
      [...svg.matchAll(/<g class="dg-node[^"]*"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].flatMap((match) => {
        const [x, y, width, height] = match.slice(1, 5).map(Number) as [number, number, number, number];
        return [`${x} ${y + height / 2}`, `${x + width} ${y + height / 2}`, `${x + width / 2} ${y}`, `${x + width / 2} ${y + height}`];
      });
    for (const figure of FIGURES) {
      const svg = figureSvg(figure);
      const anchors = new Set(middles(svg));
      const curves = [...svg.matchAll(/class="dg-edge[^"]*" d="M([\d.]+) ([\d.]+) C([\d.]+) ([\d.]+) [\d.]+ [\d.]+ ([\d.]+) ([\d.]+)"/g)];
      for (const [, x1, y1, , controlY, stopX, stopY] of curves) {
        expect(anchors.has(`${x1} ${y1}`), `figure ${figure.n}: edge leaves ${x1},${y1}`).toBe(true);
        // A horizontal edge leaves flat, so its first control point keeps the start's y.
        const isHorizontal = controlY === y1;
        const tip = isHorizontal ? `${Number(stopX) + 8} ${stopY}` : `${stopX} ${Number(stopY) + (Number(stopY) > Number(y1) ? 8 : -8)}`;
        expect(anchors.has(tip), `figure ${figure.n}: edge lands at ${tip}`).toBe(true);
      }
    }
  });

  test("every node and word a figure draws lies inside the canvas it declares, an eighth guard included", () => {
    const canvasOf = (svg: string): [number, number] => {
      const viewBox = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
      return [Number(viewBox?.[1]), Number(viewBox?.[2])];
    };
    const drawnInside = (label: string, figure: Figure): void => {
      const svg = figureSvg(figure);
      const [width, height] = canvasOf(svg);
      expect(width > 0 && height > 0, `${label}: canvas`).toBe(true);
      const nodes = [...svg.matchAll(/<g class="dg-node[^"]*"><rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="(-?[\d.]+)" height="(-?[\d.]+)"/g)];
      expect(nodes.length, `${label}: nodes`).toBeGreaterThan(0);
      for (const node of nodes) {
        const [x, y, nodeWidth, nodeHeight] = node.slice(1, 5).map(Number) as [number, number, number, number];
        expect(x >= 0 && y >= 0 && x + nodeWidth <= width && y + nodeHeight <= height, `${label}: node at ${x},${y} is ${nodeWidth}x${nodeHeight}`).toBe(true);
      }
      const words = [...svg.matchAll(/<text\b[^>]*\bx="(-?[\d.]+)"[^>]*\by="(-?[\d.]+)"/g)];
      expect(words.length, `${label}: words`).toBeGreaterThan(0);
      for (const word of words) {
        const [x, y] = word.slice(1, 3).map(Number) as [number, number];
        expect(x >= 0 && x <= width && y >= 0 && y <= height, `${label}: word at ${x},${y}`).toBe(true);
      }
    };

    for (const figure of FIGURES) drawnInside(`figure ${figure.n}`, figure);

    const eighthGuard: ShellGuard = { name: "eighth-reader", asks: "is it there?", clause: "asks whether it is there" };
    drawnInside("figure 5 with eight guards", singleParseEntry([...SHELL_GUARDS, eighthGuard]));
  });

});
