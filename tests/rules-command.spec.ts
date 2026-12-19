// tests/rules-command.spec.ts — `ai-eng rules` reads the pinned catalogue.
//
// The acceptance is the command a person runs: explain prints one record with its
// source and its checked-by command, and every blocking rule names a command that
// exists. The same assertions run against the compiled binary, because that is what
// a release ships and a static JSON import is only proven once the binary starts.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

const REPO = resolve(import.meta.dir, "..");
const SOURCE_CLI = join(REPO, "src", "cli.ts");
const COMPILED_CLI = join(REPO, "dist", "ai-eng");
const PACKAGE_VERSION = (JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string }).version;

const CONTRAST_ID = "web.contrast-minimum";
const CONTRAST_SOURCES = ["WCAG 2.2 SC 1.4.3", "EN 301 549 V3.2.1 clause 9.1.4.3"];
const CONTRAST_COMMAND = "web-quality measure <url> --checks contrast";
const ADVISORY_ID = "platform.never-write-to-a-project";
const CATALOGUE_RULE_COUNT = 79;

const WEB_QUALITY_VERSION = "1.1.0";
const WEB_QUALITY_URL = `https://registry.npmjs.org/@arcasiles/web-quality/-/web-quality-${WEB_QUALITY_VERSION}.tgz`;
const WEB_QUALITY_SHA512 = "sha512-35s9XITV/HL6Xt/6K1/5qC2I/7vYA8mPXhFtIEVqmbA7NCrrlx6F1Tw2vlGdNPBnD+ntiDnbjEp2GM4A7NEmIQ==";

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

const temps: string[] = [];
let home: string;
let webQualityHelpText: string | undefined;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "ai-eng-rules-home-"));
});
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function launch(executable: string, prefix: readonly string[], args: readonly string[]): Run {
  const run = spawnSync(executable, [...prefix, ...args], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
    input: "",
    timeout: 30_000,
  });
  return {
    status: run.status,
    stdout: stripVTControlCharacters(run.stdout ?? ""),
    stderr: stripVTControlCharacters(run.stderr ?? ""),
  };
}

const sourceLaunch: Launch = (args) => launch(process.execPath, [SOURCE_CLI], args);
const compiledLaunch: Launch = (args) => launch(COMPILED_CLI, [], args);

function parseJson(stdout: string): unknown {
  return JSON.parse(stdout);
}

function mentionsToken(help: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^A-Za-z0-9-])${escaped}(?:$|[^A-Za-z0-9-])`).test(help);
}

function webQualityHelp(): string {
  if (webQualityHelpText !== undefined) return webQualityHelpText;
  const dir = mkdtempSync(join(tmpdir(), "ai-eng-rules-web-quality-"));
  temps.push(dir);
  const tarball = join(dir, "web-quality.tgz");
  const response = spawnSync("curl", ["-fsSL", WEB_QUALITY_URL, "-o", tarball], { encoding: "utf8", timeout: 60_000 });
  expect(response.status, response.stderr).toBe(0);
  const digest = createHash("sha512").update(readFileSync(tarball)).digest("base64");
  expect(`sha512-${digest}`).toBe(WEB_QUALITY_SHA512);
  expect(spawnSync("tar", ["-xzf", tarball, "-C", dir], { encoding: "utf8" }).status).toBe(0);
  const manifest = JSON.parse(readFileSync(join(dir, "package", "package.json"), "utf8")) as { bin?: Record<string, string> };
  expect(manifest.bin?.["web-quality"]?.replace(/^\.\//, "")).toBe("dist/cli.js");
  const help = spawnSync(process.execPath, [join(dir, "package", "dist", "cli.js"), "--help"], {
    encoding: "utf8",
    timeout: 30_000,
  });
  expect(help.status, help.stderr).toBe(0);
  webQualityHelpText = help.stdout ?? "";
  return webQualityHelpText;
}

function assertCheckedByExists(checkedBy: string, helpTree: HelpTree, floorHelp: string): void {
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
  for (const word of words.slice(1)) expect(mentionsToken(floorHelp, word), checkedBy).toBe(true);
}

function catalogueCases(launchCommand: Launch): void {
  test("lists id, level and source", () => {
    const run = launchCommand(["rules"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain(CONTRAST_ID);
    expect(run.stdout).toContain("blocking");
    for (const source of CONTRAST_SOURCES) expect(run.stdout).toContain(source);
  });

  test("explain prints the record with its source and command", () => {
    const run = launchCommand(["rules", "explain", CONTRAST_ID]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain(CONTRAST_ID);
    for (const source of CONTRAST_SOURCES) expect(run.stdout).toContain(source);
    expect(run.stdout).toContain(CONTRAST_COMMAND);
  });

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
  });

  test("rules --json lists id, level and source for every rule", () => {
    const run = launchCommand(["rules", "--json"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const document = parseJson(run.stdout) as RuleList;
    expect(document.schema).toBe("urn:ai-eng:rules:1");
    expect(document.version).toBe(PACKAGE_VERSION);
    expect(document.catalogue).toBe("1.0.0");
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
  });

  test("an unknown id exits 2 and names the closest id", () => {
    const run = launchCommand(["rules", "explain", "web.contrast-minimun"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain(CONTRAST_ID);
  });

  test("a missing id and an unknown subcommand exit 2", () => {
    const missing = launchCommand(["rules", "explain"]);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("usage: ai-eng rules");
    const unknown = launchCommand(["rules", "suggest"]);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("usage: ai-eng rules");
  });

  test("[REQ-RULE-002] every blocking rule has a checked-by command that exists", () => {
    const listed = launchCommand(["rules", "--json"]);
    expect(listed.status).toBe(0);
    const document = parseJson(listed.stdout) as RuleList;
    const blocking = document.rules.filter((rule) => rule.level === "blocking");
    expect(blocking.length).toBeGreaterThan(0);
    const helpRun = launchCommand(["--help", "--json"]);
    expect(helpRun.status).toBe(0);
    const helpTree = parseJson(helpRun.stdout) as HelpTree;
    const floorHelp = webQualityHelp();
    for (const rule of blocking) {
      const explained = launchCommand(["rules", "explain", rule.id, "--json"]);
      expect(explained.status, rule.id).toBe(0);
      const record = parseJson(explained.stdout) as RuleRecord;
      expect(record["checked-by"], rule.id).toEqual(expect.any(String));
      expect(record["checked-by"], rule.id).not.toBe("");
      assertCheckedByExists(record["checked-by"] ?? "", helpTree, floorHelp);
    }
  });
}

describe("ai-eng rules from source", () => {
  catalogueCases(sourceLaunch);
});

describe("ai-eng rules from the compiled binary", () => {
  beforeAll(() => {
    const built = spawnSync(process.execPath, [join(REPO, "scripts", "build.ts")], {
      cwd: REPO,
      encoding: "utf8",
      timeout: 180_000,
    });
    expect(built.status, built.stderr).toBe(0);
  });

  catalogueCases(compiledLaunch);
});
