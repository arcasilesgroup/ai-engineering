// tests/rules-command.spec.ts — `ai-eng rules` reads the pinned catalogue.
//
// The acceptance is the command a person runs: explain prints one record with its
// source and its checked-by command, and every blocking rule names a command that
// exists. The same assertions run against the compiled binary, because that is what
// a release ships and a static JSON import is only proven once the binary starts.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { rulesMain } from "../src/commands/rules.ts";

const REPO = resolve(import.meta.dir, "..");
const SOURCE_CLI = join(REPO, "src", "cli.ts");
const COMPILED_CLI = join(REPO, "dist", "ai-eng");
const PACKAGE_VERSION = (JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string }).version;

const CONTRAST_ID = "web.contrast-minimum";
const CONTRAST_SOURCES = ["WCAG 2.2 SC 1.4.3", "EN 301 549 V3.2.1 clause 9.1.4.3"];
const CONTRAST_COMMAND = "web-quality measure <url> --checks contrast";
const ADVISORY_ID = "platform.never-write-to-a-project";
const CATALOGUE_VERSION = "1.4.0";
const CATALOGUE_RULE_COUNT = 118;

// The published `--help` of @arcasiles/web-quality@1.1.0 (tarball sha512
// 35s9XITV/HL6Xt/6K1/5qC2I/7vYA8mPXhFtIEVqmbA7NCrrlx6F1Tw2vlGdNPBnD+ntiDnbjEp2GM4A7NEmIQ==):
// the independent oracle for the web-quality commands the catalogue cites.
const WEB_QUALITY_HELP = `web-floor — the web quality floor: measured defects, no opinions

  web-floor measure <url> [options]               the one page at <url>, the shape a README shows
  web-floor --dir <folder> [options]              every .html under <folder>
  web-floor --base <url> [--routes / /about …]    served output, one route per page

What the page is measured against: WCAG 2.2 AA for contrast, targets and reflow; axe-core
for the rules markup can decide; zero cumulative layout shift for the load.

Options
  --dir <folder>       measure every .html file below this folder, served over local HTTP
  --base <url>         measure routes of a running server (serve the BUILD, not a dev server)
  --routes <path…>     routes to measure with --base (default: /)
  --widths <px…>       viewport widths (default: 320 390 820 1440)
  --checks <name…>     passes to run (default: all of them)
  --aaa                hold text to AAA (7:1, or 4.5:1 when large) instead of AA
  --json <path>        every finding, and each page's pass, width and text anchors, as JSON
  --baseline <path>    how many text runs moved since that JSON was written; fails the run only
                       when either side's anchors were cut short by the text-run ceiling
  --tokens <path>      a DTCG 2025.10 tokens file; every other colour on the page is a finding
  --quiet              print only the findings and the summary
  --help               this page

Checks
  alignment     containers in one row start reading on the same line
  contrast      text against the ground actually painted behind it, sampled from a screenshot
  links         same-origin links that answer 4xx or 5xx, and anchors no element carries
  overlap       glyph rectangles of one element printed over another's
  tokens        colours painted on the page that the DTCG tokens file does not define
  touch-target  controls smaller than the WCAG 2.5.8 minimum
  reflow        sideways scroll at 320px, with and without text spacing, and text clipped under overflow
  vitals        cumulative layout shift, the one Core Web Vital a shared runner measures the same way twice
  axe           axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, at every width and in forced colours

A web-floor.config.* in the working directory is read on every run: its storage state always,
its base URL and routes when no target is named, and its widths unless --widths is given. A
flag overrides only the field it names.

Exit codes
  0  nothing to fix — a warning to confirm does not fail the run
  1  one or more problems
  2  a usage or configuration error, or a page that would not open
`;

const LAUNCH_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 90_000;
const CATALOGUE_SCAN_TIMEOUT_MS = 420_000;
const BUILD_TIMEOUT_MS = 180_000;

type Run = { readonly status: number | null; readonly stdout: string; readonly stderr: string };
type Launch = (args: readonly string[]) => Run;

type HelpFlag = { readonly name: string };
type HelpCommand = {
  readonly name: string;
  readonly usage: string;
  readonly note?: string;
  readonly subcommands: readonly string[];
  readonly flags: readonly HelpFlag[];
};
type HelpTree = { readonly commands: readonly HelpCommand[] };

type RuleSummary = { readonly id: string; readonly level: string; readonly source: readonly string[] };
type RuleList = { readonly schema: string; readonly version: string; readonly catalogue: string; readonly rules: readonly RuleSummary[] };
type RuleRecord = {
  readonly id: string;
  readonly level: string;
  readonly source: readonly string[];
  readonly "checked-by": string | null;
  readonly statement: string;
  readonly "applies-when": string;
};

let home: string;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "ai-eng-rules-home-"));
});
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

function launch(executable: string, prefix: readonly string[], args: readonly string[]): Run {
  const run = spawnSync(executable, [...prefix, ...args], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
    input: "",
    timeout: LAUNCH_TIMEOUT_MS,
  });
  return {
    status: run.status,
    stdout: stripVTControlCharacters(run.stdout ?? ""),
    stderr: stripVTControlCharacters(run.stderr ?? ""),
  };
}

function compiledArtifact(): string {
  return existsSync(COMPILED_CLI) ? COMPILED_CLI : `${COMPILED_CLI}.exe`;
}

const sourceLaunch: Launch = (args) => launch(process.execPath, [SOURCE_CLI], args);
const compiledLaunch: Launch = (args) => launch(compiledArtifact(), [], args);

function parseJson(stdout: string): unknown {
  return JSON.parse(stdout);
}

function mentionsToken(help: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^A-Za-z0-9-])${escaped}(?:$|[^A-Za-z0-9-])`).test(help);
}

function assertCheckedByExists(checkedBy: string, helpTree: HelpTree, webQualityHelp: string): void {
  const words = checkedBy.split(/\s+/).filter((token) => token !== "" && !/^<[^>]+>$/.test(token));
  const program = words[0] ?? "";
  expect(program === "ai-eng" || program === "web-quality").toBe(true);
  if (program === "ai-eng") {
    const command = helpTree.commands.find((entry) => entry.name === words[1]);
    expect(command, checkedBy).toBeDefined();
    const haystack = [command?.usage ?? "", command?.note ?? "", ...(command?.subcommands ?? [])].join("\n");
    for (const word of words.slice(2)) {
      if (word.startsWith("--")) expect(command?.flags.some((flag) => flag.name === word) || mentionsToken(haystack, word), checkedBy).toBe(true);
      else expect(mentionsToken(haystack, word), checkedBy).toBe(true);
    }
    return;
  }
  for (const word of words.slice(1)) expect(mentionsToken(webQualityHelp, word), checkedBy).toBe(true);
}

function catalogueCases(launchCommand: Launch): void {
  test("lists id, level and source", () => {
    const run = launchCommand(["rules"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain(CONTRAST_ID);
    expect(run.stdout).toContain("blocking");
    for (const source of CONTRAST_SOURCES) expect(run.stdout).toContain(source);
  }, TEST_TIMEOUT_MS);

  test("explain prints the record with its source and command", () => {
    const run = launchCommand(["rules", "explain", CONTRAST_ID]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain(CONTRAST_ID);
    for (const source of CONTRAST_SOURCES) expect(run.stdout).toContain(source);
    expect(run.stdout).toContain(CONTRAST_COMMAND);
  }, TEST_TIMEOUT_MS);

  test("explain --json prints one record", () => {
    const run = launchCommand(["rules", "explain", CONTRAST_ID, "--json"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const record = parseJson(run.stdout) as RuleRecord;
    expect(record.id).toBe(CONTRAST_ID);
    expect(record.level).toBe("blocking");
    expect(record.source).toEqual(CONTRAST_SOURCES);
    expect(record["checked-by"]).toBe(CONTRAST_COMMAND);
    expect(record.statement.length).toBeGreaterThan(0);
    expect(record["applies-when"]).toBe("project.has-web-ui");
  }, TEST_TIMEOUT_MS);

  test("rules --json lists id, level and source for every rule", () => {
    const run = launchCommand(["rules", "--json"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const document = parseJson(run.stdout) as RuleList;
    expect(document.schema).toBe("urn:ai-eng:rules:1");
    expect(document.version).toBe(PACKAGE_VERSION);
    expect(document.catalogue).toBe(CATALOGUE_VERSION);
    expect(document.rules).toHaveLength(CATALOGUE_RULE_COUNT);
    const ids = document.rules.map((rule) => rule.id);
    expect(ids).toEqual(ids.slice().sort());
    const contrast = document.rules.find((rule) => rule.id === CONTRAST_ID);
    expect(contrast).toEqual({ id: CONTRAST_ID, level: "blocking", source: CONTRAST_SOURCES });
    const advisory = document.rules.find((rule) => rule.id === ADVISORY_ID);
    expect(advisory?.level).toBe("advisory");
    for (const rule of document.rules) {
      expect(Object.keys(rule).sort()).toEqual(["id", "level", "source"]);
      expect(rule.level === "blocking" || rule.level === "advisory").toBe(true);
      expect(rule.source.length).toBeGreaterThan(0);
    }
  }, TEST_TIMEOUT_MS);

  test("an unknown id exits 2 and names the closest id", () => {
    const run = launchCommand(["rules", "explain", "web.contrast-minimun"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain(CONTRAST_ID);
  }, TEST_TIMEOUT_MS);

  test("a missing id and an unknown subcommand exit 2", () => {
    const missing = launchCommand(["rules", "explain"]);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("usage: ai-eng rules");
    const unknown = launchCommand(["rules", "suggest"]);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("usage: ai-eng rules");
  }, TEST_TIMEOUT_MS);

  test("[REQ-RULE-002] every blocking rule has a checked-by command that exists", () => {
    const listed = launchCommand(["rules", "--json"]);
    expect(listed.status).toBe(0);
    const document = parseJson(listed.stdout) as RuleList;
    const blocking = document.rules.filter((rule) => rule.level === "blocking");
    expect(blocking.length).toBeGreaterThan(0);
    const helpRun = launchCommand(["--help", "--json"]);
    expect(helpRun.status).toBe(0);
    const helpTree = parseJson(helpRun.stdout) as HelpTree;
    for (const rule of blocking) {
      const explained = launchCommand(["rules", "explain", rule.id, "--json"]);
      expect(explained.status, rule.id).toBe(0);
      const record = parseJson(explained.stdout) as RuleRecord;
      expect(record["checked-by"], rule.id).toEqual(expect.any(String));
      expect(record["checked-by"], rule.id).not.toBe("");
      assertCheckedByExists(record["checked-by"] ?? "", helpTree, WEB_QUALITY_HELP);
    }
  }, CATALOGUE_SCAN_TIMEOUT_MS);
}

describe("ai-eng rules from source", () => {
  catalogueCases(sourceLaunch);
});

function captureRules(args: readonly string[], json: boolean): Run {
  const out: string[] = [];
  const err: string[] = [];
  const writeOut = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  const collect = (chunks: string[]) => ((chunk: string | Uint8Array): boolean => {
    chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as typeof process.stdout.write;
  process.stdout.write = collect(out);
  process.stderr.write = collect(err);
  try {
    const status = rulesMain(args, { json });
    return { status, stdout: out.join(""), stderr: err.join("") };
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

describe("the rules command module in process", () => {
  test("prints the list with id, level and source", () => {
    const run = captureRules([], false);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain(CONTRAST_ID);
    for (const source of CONTRAST_SOURCES) expect(run.stdout).toContain(source);
  });

  test("--json prints the list document", () => {
    const run = captureRules([], true);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const document = parseJson(run.stdout) as RuleList;
    expect(document.schema).toBe("urn:ai-eng:rules:1");
    expect(document.catalogue).toBe(CATALOGUE_VERSION);
    expect(document.rules).toHaveLength(CATALOGUE_RULE_COUNT);
  });

  test("explain prints the optional fields the record carries", () => {
    const full = captureRules(["explain", "web.target-size-minimum"], false);
    expect(full.status).toBe(0);
    expect(full.stdout).toContain("fixes-by-itself: ");
    expect(full.stdout).toContain("axe-rules: ");
    expect(full.stdout).toContain("ahead-of-legal-baseline: true");

    const unchecked = captureRules(["explain", ADVISORY_ID], false);
    expect(unchecked.status).toBe(0);
    expect(unchecked.stdout).toContain("unchecked-because: ");
    expect(unchecked.stdout).not.toContain("fixes-by-itself: ");
  });

  test("explain --json prints one record", () => {
    const run = captureRules(["explain", CONTRAST_ID], true);
    expect(run.status).toBe(0);
    const record = parseJson(run.stdout) as RuleRecord;
    expect(record.id).toBe(CONTRAST_ID);
    expect(record["checked-by"]).toBe(CONTRAST_COMMAND);
  });

  test("an unknown id and bad arguments exit 2", () => {
    const unknown = captureRules(["explain", "web.contrast-minimun"], false);
    expect(unknown.status).toBe(2);
    expect(unknown.stdout).toBe("");
    expect(unknown.stderr).toContain(CONTRAST_ID);

    const missing = captureRules(["explain"], false);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("usage: ai-eng rules");

    const extra = captureRules(["explain", CONTRAST_ID, "more"], false);
    expect(extra.status).toBe(2);
    expect(extra.stderr).toContain("usage: ai-eng rules");
  });
});

describe("ai-eng rules from the compiled binary", () => {
  beforeAll(() => {
    const built = spawnSync(process.execPath, [join(REPO, "scripts", "build.ts")], {
      cwd: REPO,
      encoding: "utf8",
      timeout: BUILD_TIMEOUT_MS,
    });
    expect(built.status, built.stderr).toBe(0);
  }, BUILD_TIMEOUT_MS + 60_000);

  catalogueCases(compiledLaunch);
});
