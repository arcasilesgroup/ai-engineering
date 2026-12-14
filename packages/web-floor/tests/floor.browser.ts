// The web floor, proven from outside: a sound page and one page per defect, measured
// through the package's own interface in a real browser.
//
// Every page below is the sound page with exactly one edit, so a passing run proves the
// defect fires and that nothing else fired with it. A gate nobody has seen fail is a
// gate nobody knows works.
//
// The accessibility pass runs in its own measurement because axe-core overlaps this
// package on purpose: its `color-contrast` and `target-size` rules see two of these
// defects as well, and a test that demanded one finding per page would be asserting
// against the standards rather than against this code.
//
// Not part of `bun test`: this drives the system Chrome, and the suite has to pass on a
// machine that has none. `bun run web-floor:test` runs it, and CI runs that.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { runFloor } from "../src/floor.ts";
import { CHECKS, REFLOW_WIDTH, type CheckName, type Finding, type PageReport } from "../src/types.ts";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const WIDTHS = [390, 820];
const LAYOUT_CHECKS = CHECKS.filter((check) => check !== "axe");

/**
 * A page that breaks no floor: readable ink on white, two like cards that start their
 * text on the same line, a target a finger can hit, no overlap, no shift, valid markup.
 * Cards wrap below 320px, so the reflow pass finds nothing at the WCAG width either.
 */
function soundPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web floor fixture</title>
<style>
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, sans-serif; color: #1a1a1a; background: #ffffff; }
  main { max-width: 880px; }
  .cards { display: flex; flex-wrap: wrap; gap: 16px; margin: 24px 0; }
  .card { flex: 1 1 120px; min-width: 0; padding: 12px; border: 1px solid #cccccc; background: #ffffff; }
  .actions { margin-top: 24px; }
  .cta { display: inline-block; padding: 12px 20px; border: 1px solid #1a1a1a; }
</style>
</head>
<body>
<main id="top">
  <h1>Reading the floor</h1>
  <p class="lead">A stylesheet is a claim. The painted pixel is the evidence.</p>
  <p>Read <a href="#top">the method</a> before the numbers.</p>
  <div class="cards">
    <article class="card"><h2>First</h2><p>One measurement.</p></article>
    <article class="card"><h2>Second</h2><p>Another measurement.</p></article>
  </div>
  <div class="actions"><a class="cta" href="#top">Read the method</a></div>
</main>
</body>
</html>
`;
}

/** The sound page with one defect seeded into it, and the pass that must catch it. */
const DEFECTS: Readonly<Record<string, { edit: (page: string) => string; check: CheckName }>> = {
  "misaligned.html": {
    // Same class list, different inset: the row starts reading on two different lines.
    edit: (page) => page.replace('<article class="card"><h2>Second', '<article class="card" style="padding-top: 24px"><h2>Second'),
    check: "alignment",
  },
  "target.html": {
    edit: (page) =>
      page.replace(
        '<div class="actions">',
        '<div class="actions"><a href="#top" style="display: inline-block; padding: 0; font-size: 10px">x</a>',
      ),
    check: "touch-target",
  },
  "stretched.html": {
    // An inline anchor whose ::after stretches over a 20px chip: the chip is the target.
    edit: (page) =>
      page
        .replace("</style>", '  .stretch::after { content: ""; position: absolute; top: 0; left: 0; }\n</style>')
        .replace(
          '<div class="actions">',
          '<div class="actions"><div style="position: relative; display: inline-block; width: 20px; height: 20px"><a class="stretch" href="#top">x</a></div>',
        ),
    check: "touch-target",
  },
  "crowded.html": {
    // Two undersized targets side by side: neither has a 24px circle to itself.
    edit: (page) =>
      page.replace(
        "</main>",
        '<div style="margin-top: 160px"><a href="#top" aria-label="One" style="display: inline-block; padding: 0; width: 20px; height: 20px"></a><a href="#top" aria-label="Two" style="display: inline-block; padding: 0; width: 20px; height: 20px"></a></div>\n</main>',
      ),
    check: "touch-target",
  },
  "svg-contrast.html": {
    // SVG glyphs paint with `fill`, and the ground is only the ground once they are hidden.
    edit: (page) =>
      page.replace(
        "</main>",
        '<svg width="240" height="48"><text x="0" y="32" font-size="16" fill="#8a8a8a">Faint axis</text></svg>\n</main>',
      ),
    check: "contrast",
  },
  "contrast.html": {
    edit: (page) => page.replace('<p class="lead">', '<p class="lead" style="color: #8a8a8a">'),
    check: "contrast",
  },
  "overlap.html": {
    edit: (page) =>
      page.replace(
        '<div class="actions">',
        '<div style="position: relative; height: 48px"><span style="position: absolute; top: 0; left: 0">Painted over</span><span style="position: absolute; top: 6px; left: 10px">printed under</span></div><div class="actions">',
      ),
    check: "overlap",
  },
  "anchor.html": {
    edit: (page) => page.replace('href="#top"', 'href="#nowhere"'),
    check: "links",
  },
  "link.html": {
    edit: (page) => page.replace('href="#top"', 'href="missing.html"'),
    check: "links",
  },
  "vitals.html": {
    edit: () => vitalsPage(),
    check: "vitals",
  },
};

/** The sound page with a block inserted after load, so the load really shifts. */
function vitalsPage(): string {
  return soundPage().replace(
    "</main>",
    `<script>addEventListener("load", () => setTimeout(() => document.body.insertAdjacentHTML("afterbegin", '<div style="height: 160px"></div>'), 40));</script>
</main>`,
  );
}

/**
 * The sound page with one run of text placed across the 900px band boundary the contrast
 * pass screenshots in. The crop has to be clamped to the capture, or the rows below it
 * read as black ground and readable text is reported as failing.
 */
function tallPage(): string {
  return soundPage().replace(
    "</main>",
    '<p style="position: absolute; top: 890px; left: 24px; margin: 0; background: #ffffff">Straddling the band</p>\n</main>',
  );
}

/**
 * The sound page with its two cards stacked in a column, one inset differently: a column is
 * not a row, so the alignment pass must say nothing about it.
 */
function stackedPage(): string {
  return soundPage().replace(
    /<div class="cards">[\s\S]*?<\/div>/,
    '<div style="display: block"><article class="card"><h2>First</h2><p>One measurement.</p></article><article class="card" style="padding-top: 24px"><h2>Second</h2><p>Another measurement.</p></article></div>',
  );
}

/**
 * The sound page with an unstyled checkbox — a size the user agent set — beside a label
 * sized as a proper target. Both boxes are pinned, so neither verdict depends on the
 * platform's text metrics: the checkbox is the one finding under test, and the label is
 * the neighbour whose box defeats the checkbox's 24px spacing exemption. A label left to
 * its own font width is reported instead of the checkbox as soon as the font renders it
 * narrow enough to lose its own spacing exemption.
 */
function checkboxPage(): string {
  return soundPage()
    .replace("</style>", "  input, select, textarea { font-size: 100%; padding: 0; margin: 0; }\n</style>")
    .replace(
      "</main>",
      '<div><input type="checkbox" id="agree"><label for="agree" style="display: inline-block; width: 120px; height: 24px; line-height: 24px; margin-left: 4px">I agree</label></div>\n</main>',
    );
}

/** The sound page with a sentence's link next to an undersized button: the link is exempt,
 *  and still the nearest target the button's 24px circle must clear. */
function linkNeighbourPage(): string {
  return soundPage().replace(
    "</main>",
    '<p style="margin: 0"><a href="#top">x</a> is the method</p><button type="button" style="display: block; margin-top: -8px; padding: 0; width: 20px; height: 20px; border: 0">x</button>\n</main>',
  );
}

/**
 * The sound page with six like cards wrapping into three rows at 390px, only the second
 * row's second card inset differently: only that row may be named.
 */
function wrappedGridPage(): string {
  return soundPage().replace(
    /<div class="cards">[\s\S]*?<\/div>/,
    `<div class="cards">
    <article class="card"><h2>One</h2><p>One measurement.</p></article>
    <article class="card"><h2>Two</h2><p>Two measurements.</p></article>
    <article class="card"><h2>Three</h2><p>Three measurements.</p></article>
    <article class="card" style="padding-top: 24px"><h2>Four</h2><p>Four measurements.</p></article>
    <article class="card"><h2>Five</h2><p>Five measurements.</p></article>
    <article class="card"><h2>Six</h2><p>Six measurements.</p></article>
  </div>`,
  );
}

/**
 * A page that scrolls smoothly unless the floor turns it off first. Its own script appends a
 * low-contrast line the moment a scroll arrives while the root still scrolls smoothly, so a
 * page measured under an animation is reported instead of passing silently.
 */
function smoothPage(): string {
  return soundPage()
    .replace("</style>", "  html { scroll-behavior: smooth; }\n</style>")
    .replace(
      "</body>",
      `<script>
  const native = window.scrollTo.bind(window);
  window.scrollTo = (...args) => {
    if (getComputedStyle(document.documentElement).scrollBehavior !== "auto" && !document.getElementById("still-smooth")) {
      const marker = document.createElement("p");
      marker.id = "still-smooth";
      marker.style.cssText = "margin: 0; color: #dddddd";
      marker.textContent = "The page scrolls smoothly while its coordinates are read.";
      document.body.append(marker);
    }
    native(...args);
  };
</script>
</body>`,
    );
}

/** A page whose palette is known: white ground, dark ink, one brand colour. */
const TOKENS_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body { margin: 0; background: #ffffff; color: #1a1a1a; } .brand { color: #123456; }</style></head>
<body><p class="brand">Brand</p></body>
</html>`;

/** A real server over one route table, so a 4xx is decided by HTTP and not by a fixture. */
function serveSite(files: Readonly<Record<string, string>>): { url: string; stop: () => void } {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const body = files[new URL(request.url).pathname];
      if (body === undefined) return new Response("not found", { status: 404 });
      return new Response(body, { headers: { "content-type": "text/html" } });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

const AXE_DEFECT = {
  name: "axe.html",
  edit: (page: string): string =>
    page.replace("</main>", '<img width="8" height="8" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">\n</main>'),
};

let root = "";
let soundPages: PageReport[] = [];
let soundFindings: Finding[] = [];
const broken = new Map<string, Finding[]>();

function target(name: string): { label: string; url: string } {
  return { label: name, url: pathToFileURL(join(root, name)).href };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "web-floor-fixture-"));
  writeFileSync(join(root, "sound.html"), soundPage());
  for (const [name, defect] of Object.entries(DEFECTS)) writeFileSync(join(root, name), defect.edit(soundPage()));
  writeFileSync(join(root, AXE_DEFECT.name), AXE_DEFECT.edit(soundPage()));

  const layout = await runFloor({
    targets: ["sound.html", ...Object.keys(DEFECTS)].map(target),
    widths: WIDTHS,
    checks: LAYOUT_CHECKS,
  });
  const axe = await runFloor({ targets: [target("sound.html"), target(AXE_DEFECT.name)], widths: WIDTHS, checks: ["axe"] });

  soundPages = layout.pages.filter((page) => page.page === "sound.html");
  soundFindings = [
    ...layout.findings.filter((finding) => finding.page === "sound.html"),
    ...axe.findings.filter((finding) => finding.page === "sound.html"),
  ];
  for (const name of [...Object.keys(DEFECTS), AXE_DEFECT.name]) broken.set(name, []);
  for (const finding of [...layout.findings, ...axe.findings]) broken.set(finding.page, [...(broken.get(finding.page) ?? []), finding]);
}, 180_000);

afterAll(() => {
  if (root !== "") rmSync(root, { recursive: true, force: true });
});

describe("a page that breaks nothing", () => {
  test("is measured at every width, at the reflow width, and reports no finding", () => {
    // The three measurements are the proof that the run happened: two widths plus the
    // reflow pass, which has its own width whatever `--widths` asked for.
    expect(soundPages.map((page) => page.width)).toEqual([...WIDTHS, 320]);
    expect(soundFindings).toEqual([]);
  });

  test("records where its text was painted, so a later run can prove nothing moved", () => {
    const anchors = soundPages[0]?.measurements.anchors ?? [];
    expect(anchors.length).toBeGreaterThan(4);
    expect(anchors.every((anchor) => anchor.key.includes("|") && Number.isFinite(anchor.x))).toBe(true);
  });
});

describe("each defect fires, and nothing else fires with it", () => {
  for (const [name, { check }] of Object.entries(DEFECTS)) {
    test(`${name} reports ${check} and nothing else`, () => {
      const findings = broken.get(name) ?? [];
      expect(findings.length).toBeGreaterThan(0);
      expect([...new Set(findings.map((finding) => finding.check))]).toEqual([check]);
    });
  }
});

describe("a page measured across a band boundary", () => {
  test("the crop is clamped to the capture, so readable text is not read against black", async () => {
    writeFileSync(join(root, "tall.html"), tallPage());
    const result = await runFloor({ targets: [target("tall.html")], widths: [390], checks: ["contrast", "links"] });
    expect(result.findings).toEqual([]);
  }, 180_000);
});

describe("the row guard", () => {
  test("a stacked pair with different insets is a column, and is not reported", async () => {
    writeFileSync(join(root, "stacked.html"), stackedPage());
    const result = await runFloor({ targets: [target("stacked.html")], widths: [390], checks: ["alignment"] });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("a wrapped grid reports only the ragged row, and names it", async () => {
    writeFileSync(join(root, "wrapped.html"), wrappedGridPage());
    const result = await runFloor({ targets: [target("wrapped.html")], widths: [390], checks: ["alignment"] });
    const findings = result.findings.filter((finding) => finding.check === "alignment");
    expect(findings.length).toBe(1);
    expect(findings[0]?.message).toContain("nth-of-type(4)");
    expect(findings[0]?.message).toMatch(/starts its first line 12px lower than/);
  }, 60_000);

  test("the reflow report carries the layout shift the page really produced", async () => {
    writeFileSync(join(root, "shift.html"), vitalsPage());
    const result = await runFloor({ targets: [target("shift.html")], widths: [390], checks: ["reflow"] });
    const reflow = result.pages.find((page) => page.width === REFLOW_WIDTH);
    expect(reflow?.measurements.layoutShift).toBeGreaterThan(0);
  }, 60_000);
});

describe("a page that scrolls smoothly", () => {
  test("is scrolled instantly, so a band is captured where its coordinates were read", async () => {
    writeFileSync(join(root, "smooth.html"), smoothPage());
    const result = await runFloor({ targets: [target("smooth.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 180_000);
});

describe("same-origin links", () => {
  test("a link that answers 4xx is reported with the status the server gave", async () => {
    const site = serveSite({ "/": soundPage().replace("</main>", '<p><a href="/missing">Gone</a></p>\n</main>') });
    try {
      const result = await runFloor({ targets: [{ label: "/", url: `${site.url}/` }], widths: [390], checks: ["links"] });
      expect(result.findings.map((finding) => finding.message).join("\n")).toContain("answered HTTP 404");
    } finally {
      site.stop();
    }
  }, 60_000);

  test("a link that answers 200 is not reported, and another origin is never fetched", async () => {
    const site = serveSite({
      "/": soundPage().replace("</main>", '<p><a href="/about">About</a> <a href="https://example.com/">Away</a></p>\n</main>'),
      "/about": soundPage(),
    });
    try {
      const result = await runFloor({ targets: [{ label: "/", url: `${site.url}/` }], widths: [390], checks: ["links"] });
      expect(result.findings).toEqual([]);
    } finally {
      site.stop();
    }
  }, 60_000);
});

describe("the optional DTCG token check", () => {
  test("runs only when a tokens file is configured, and names the colour it does not define", async () => {
    writeFileSync(join(root, "tokens.html"), TOKENS_PAGE);
    const off = await runFloor({ targets: [target("tokens.html")], widths: [390], checks: ["tokens"] });
    expect(off.findings).toEqual([]);
    const on = await runFloor({ targets: [target("tokens.html")], widths: [390], checks: ["tokens"], tokens: ["#ffffff", "#1a1a1a"] });
    const messages = on.findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain("#123456");
    expect(messages).not.toContain("#ffffff");
  }, 60_000);

  test("a token list that covers the page reports nothing", async () => {
    writeFileSync(join(root, "tokens.html"), TOKENS_PAGE);
    const covered = await runFloor({
      targets: [target("tokens.html")],
      widths: [390],
      checks: ["tokens"],
      tokens: ["#ffffff", "#1a1a1a", "#123456"],
    });
    expect(covered.findings).toEqual([]);
  }, 60_000);
});

describe("the committed web UI fixture", () => {
  // Each page is a whole project tree — an index.html and its tokens.json, no config file —
  // measured from its own root the way the generated CI job measures it there: a copy of the
  // tree as `--dir`, and the root tokens file as `--tokens`, which
  // tests/ci-template-pins.spec.ts reads off the job itself. What is proven here is the
  // fixture's own page, not a page the suite built in memory, which is why these bytes are
  // committed under tests/fixtures.
  const FIXTURE = join(import.meta.dir, "fixtures", "web-ui");
  const measure = async (page: "sound" | "planted"): Promise<{ status: number; stdout: string; stderr: string }> => {
    const tree = join(FIXTURE, page);
    const copy = mkdtempSync(join(tmpdir(), "web-floor-fixture-"));
    cpSync(tree, copy, { recursive: true });
    try {
      const child = Bun.spawn([process.execPath, CLI, "--dir", copy, "--tokens", "tokens.json"], {
        cwd: tree,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { status, stdout, stderr };
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  };

  test("the sound page breaks nothing", async () => {
    const run = await measure("sound");
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain("0 problems");
  }, 120_000);

  test("the planted page fails on the raw hex and on the unlabeled button, and nothing else", async () => {
    const run = await measure("planted");
    expect(run.status).toBe(1);
    const checks = new Set(run.stdout.split("\n").flatMap((line) => /^\s+(?:warning · )?(\w[\w-]*) ·/.exec(line)?.slice(1) ?? []));
    expect([...checks].sort()).toEqual(["axe", "tokens"]);
    expect(run.stdout).toContain("#4b5563 is painted on the page and is not in the tokens file");
    expect(run.stdout).toContain("button-name");
  }, 120_000);
});

describe("the targets WCAG 2.5.8 exempts", () => {
  test("an inline-block link in a sentence is exempt", async () => {
    writeFileSync(
      join(root, "sentence.html"),
      soundPage().replace(
        "</main>",
        '<p>Read <a href="#top" style="display: inline-block; line-height: 1; padding: 2px 4px">the method</a> before the numbers.</p>\n</main>',
      ),
    );
    const result = await runFloor({ targets: [target("sentence.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("a native control under 24px is a warning to confirm, not an error", async () => {
    writeFileSync(join(root, "checkbox.html"), checkboxPage());
    const result = await runFloor({ targets: [target("checkbox.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings.length).toBe(1);
    expect(result.findings[0]?.severity).toBe("warning");
    expect(result.findings[0]?.message).toContain(
      "native control under 24px: confirm the browser default is unstyled or enlarge it",
    );
  }, 60_000);

  test("an exempt target still blocks its neighbour's spacing exemption", async () => {
    writeFileSync(join(root, "neighbour.html"), linkNeighbourPage());
    const result = await runFloor({ targets: [target("neighbour.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("measures 20×20px");
  }, 60_000);

  test("an undersized target with room for its 24px circle is exempt", async () => {
    writeFileSync(
      join(root, "spacing.html"),
      soundPage().replace(
        "</main>",
        '<div style="margin-top: 160px"><button type="button" aria-label="Open" style="padding: 0; width: 20px; height: 20px; border: 0"></button></div>\n</main>',
      ),
    );
    const result = await runFloor({ targets: [target("spacing.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings).toEqual([]);
  }, 60_000);
});

describe("SVG text", () => {
  test("is measured from its fill, and its glyphs are hidden from the ground", async () => {
    writeFileSync(
      join(root, "svg-sound.html"),
      soundPage().replace("</main>", '<svg width="240" height="48"><text x="0" y="32" font-size="16" fill="#111111">Acme</text></svg>\n</main>'),
    );
    const result = await runFloor({ targets: [target("svg-sound.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 60_000);
});

describe("what each finding says", () => {
  test("misalignment names both containers and the gap between them", () => {
    const [finding] = broken.get("misaligned.html") ?? [];
    expect(finding?.message).toMatch(/starts its first line 12px lower than/);
    expect(finding?.message).toContain("siblings in");
    expect(finding?.width).toBe(WIDTHS[0]);
  });

  test("a touch target names the box it got and the floor it missed", () => {
    const [finding] = broken.get("target.html") ?? [];
    expect(finding?.message).toMatch(/measures \d+(\.\d)?×\d+(\.\d)?px; the floor is 24×24px/);
  });

  test("a stretched link is measured as the chip it covers, not as the words in the sentence", () => {
    const [finding] = broken.get("stretched.html") ?? [];
    expect(finding?.message).toMatch(/measures 20×20px/);
  });

  test("SVG text names its fill as the ink and the page as the ground", () => {
    const [finding] = broken.get("svg-contrast.html") ?? [];
    expect(finding?.message).toContain("#8a8a8a");
    expect(finding?.message).toContain("on #ffffff");
  });

  test("two undersized targets with no room between them are both reported", () => {
    const findings = (broken.get("crowded.html") ?? []).filter((finding) => finding.check === "touch-target");
    expect(findings.length).toBe(2 * WIDTHS.length);
  });

  test("contrast reports the measured ratio, both colours and the floor", () => {
    const [finding] = broken.get("contrast.html") ?? [];
    expect(finding?.message).toMatch(/measures \d+\.\d\d:1/);
    expect(finding?.message).toContain("on #ffffff");
    expect(finding?.message).toContain("the floor is 4.5:1");
    const measured = Number(/(\d+\.\d\d):1/.exec(finding?.message ?? "")?.[1] ?? "99");
    expect(measured).toBeLessThan(4.5);
  });

  test("overlap quotes both runs and the pixels they share", () => {
    const [finding] = broken.get("overlap.html") ?? [];
    expect(finding?.message).toContain("Painted over");
    expect(finding?.message).toContain("printed under");
    expect(finding?.message).toMatch(/\(\d+×\d+px shared\)/);
  });

  test("layout shift reports the number during load", () => {
    const [finding] = broken.get("vitals.html") ?? [];
    expect(finding?.message).toMatch(/cumulative layout shift is \d+\.\d+ during load; the floor is 0/);
  });

  test("a broken anchor names the link and says no element carries it", () => {
    const [finding] = broken.get("anchor.html") ?? [];
    expect(finding?.message).toContain('links to "#nowhere"');
    expect(finding?.message).toContain("no element on this page carries that anchor");
  });

  test("a link to a file that is not there names the link and the target", () => {
    const [finding] = broken.get("link.html") ?? [];
    expect(finding?.message).toContain('links to "missing.html"');
    expect(finding?.message).toContain("which is not a file on disk");
  });

  test("every accessibility finding names the rule and the node", () => {
    const findings = broken.get(AXE_DEFECT.name) ?? [];
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((finding) => finding.message.startsWith("image-alt on img"))).toBe(true);
  });
});

describe("the command line", () => {
  function cliIn(directory: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: directory, encoding: "utf8" });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  }

  function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
    return cliIn(process.cwd(), ...args);
  }

  /** The same command without blocking this process: a fixture server here has to answer. */
  async function cliAsync(directory: string, ...args: string[]): Promise<{ status: number; stdout: string; stderr: string }> {
    const child = Bun.spawn([process.execPath, CLI, ...args], { cwd: directory, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { status, stdout, stderr };
  }

  test("a page that breaks a floor exits 1 and prints the finding", () => {
    const run = cli("--dir", root, "--checks", "contrast", "--widths", "390");
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("FAIL contrast.html @390px");
    expect(run.stderr).toContain("Fix the page; there is no waiver.");
  }, 180_000);

  test("a page that breaks nothing exits 0", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-sound-"));
    try {
      writeFileSync(join(one, "sound.html"), soundPage());
      const run = cli("--dir", one, "--widths", "390");
      expect(run.stdout).toContain("web-floor: 2 page measurement(s), 0 problems.");
      expect(run.status).toBe(0);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("--tokens reads a DTCG file and reports a colour it does not define", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1], hex: "#ffffff" } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("#123456");
      expect(run.stdout).not.toContain("#ffffff");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--tokens refuses a colour space it cannot read, by name", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1] } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
            brand: { $type: "color", $value: { colorSpace: "display-p3", components: [0.07, 0.2, 0.34] } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("display-p3");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--tokens takes the hex a token gives, whatever colour space it names", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1] } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
            brand: { $type: "color", $value: { colorSpace: "display-p3", components: [0.07, 0.2, 0.34], hex: "#123456" } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status, run.stderr).toBe(0);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("an explicit target still reads the config, so a broken one is refused", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "page.html"), soundPage());
      writeFileSync(join(one, "web-floor.config.ts"), 'throw new Error("the config is broken");\n');
      const run = cliIn(one, "--dir", ".", "--widths", "390", "--checks", "links");
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("the config is broken");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("a --base run still picks up the config's routes and storage state", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const cookie = request.headers.get("cookie") ?? "";
        if (new URL(request.url).pathname === "/app" && !cookie.includes("session=ok")) {
          return new Response("unauthorized", { status: 401 });
        }
        return new Response(soundPage(), { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: "http://127.0.0.1:1/", routes: ["/app"], storageState: "state.json" }),
      );
      const run = await cliAsync(one, "--base", `http://127.0.0.1:${server.port}/`, "--widths", "390", "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   /app @390px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("the summary counts every measurement it printed, including the reflow one at 320", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-count-"));
    try {
      writeFileSync(join(one, "sound.html"), soundPage());
      const run = cli("--dir", one, "--widths", "320", "390", "--checks", "links", "reflow");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("web-floor: 3 page measurement(s), 0 problems.");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("web-floor.config.json supplies the base URL and the routes when no target is given", async () => {
    const site = serveSite({ "/": soundPage() });
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: `${site.url}/`, routes: ["/"], widths: [820] }));
      const run = await cliAsync(one, "--widths", "390", "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   / @390px");
      expect(run.stdout).not.toContain("@820px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      site.stop();
    }
  }, 60_000);

  test("web-floor.config.json supplies the viewport list when --widths does not", async () => {
    const site = serveSite({ "/": soundPage() });
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: `${site.url}/`, routes: ["/"], widths: [390] }));
      const run = await cliAsync(one, "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   / @390px");
      expect(run.stdout).not.toContain("@820px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      site.stop();
    }
  }, 60_000);

  test("a config whose widths are not positive integers is refused, naming the value and the file", () => {
    for (const widths of [[390, -1], "wide"]) {
      const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
      try {
        writeFileSync(join(one, "page.html"), soundPage());
        writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"], widths }));
        const run = cliIn(one, "--checks", "links");
        expect(run.status).toBe(2);
        expect(run.stderr).toContain("web-floor.config.json");
        expect(run.stderr).toContain(JSON.stringify(Array.isArray(widths) ? widths[1] : widths));
      } finally {
        rmSync(one, { recursive: true, force: true });
      }
    }
  }, 60_000);

  test("a route behind a cookie is measured with the config's storage state, and not without it", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const cookie = request.headers.get("cookie") ?? "";
        if (new URL(request.url).pathname === "/app" && !cookie.includes("session=ok")) {
          return new Response("unauthorized", { status: 401 });
        }
        return new Response(soundPage(), { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      const base = `http://127.0.0.1:${server.port}`;
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `${base}/`, routes: ["/app"], widths: [390], storageState: "state.json" }),
      );
      const authed = await cliAsync(one, "--checks", "links");
      expect(authed.status, authed.stderr).toBe(0);
      expect(authed.stdout).toContain("ok   /app @390px");

      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `${base}/`, routes: ["/app"], widths: [390] }),
      );
      const anonymous = await cliAsync(one, "--checks", "links");
      expect(anonymous.status).toBe(2);
      expect(anonymous.stderr).toContain("401");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("link probes are anonymous, and a protected 401 counts as existing", async () => {
    const probes: { path: string; cookie: string }[] = [];
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><main id="top"><h1>App</h1><a href="/logout">Sign out</a><a href="/private">Private</a></main></body></html>`;
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        const cookie = request.headers.get("cookie") ?? "";
        probes.push({ path: url.pathname, cookie });
        if (url.pathname === "/app" && !cookie.includes("session=ok")) return new Response("unauthorized", { status: 401 });
        if (url.pathname === "/private") return new Response("unauthorized", { status: 401 });
        return new Response(page, { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `http://127.0.0.1:${server.port}/`, routes: ["/app"], widths: [390], storageState: "state.json" }),
      );
      const run = await cliAsync(one, "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      const logout = probes.filter((probe) => probe.path === "/logout");
      expect(logout.length).toBeGreaterThan(0);
      expect(logout.every((probe) => !probe.cookie.includes("session=ok"))).toBe(true);
      expect(probes.find((probe) => probe.path === "/app")?.cookie).toContain("session=ok");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("a page whose only finding is a warning exits 0 and names it", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-warn-"));
    try {
      writeFileSync(join(one, "checkbox.html"), checkboxPage());
      const run = cli("--dir", one, "--checks", "touch-target", "--widths", "390");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("warning · touch-target");
      expect(run.stdout).toContain("1 warning(s) to confirm");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("a config whose storageState is not a path is refused, naming the file", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "page.html"), soundPage());
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"], storageState: 42 }),
      );
      const run = cliIn(one, "--checks", "links");
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("web-floor.config.json");
      expect(run.stderr).toContain("storageState");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--help lists every pass and explains the exit codes", () => {
    const run = cli("--help");
    expect(run.status).toBe(0);
    for (const check of CHECKS) expect(run.stdout).toContain(check);
    expect(run.stdout).toContain("0  nothing to fix");
    expect(run.stdout).toContain("1  one or more problems");
    expect(run.stdout).toContain("2  a usage or configuration error");
  });

  test("an unknown flag, a waived standard, or no page at all exits 2 without measuring", () => {
    expect(cli("--nope").status).toBe(2);
    expect(cli("--target", "8").status).toBe(2);
    expect(cli().status).toBe(2);
  });
});
