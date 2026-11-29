#!/usr/bin/env bun
// `web-floor`: measure a page, print what was measured, exit non-zero on a defect.
//
// Usage errors (a flag that does not exist, a page that will not open) exit 2; a page
// that breaks a floor exits 1; a page that breaks nothing exits 0. Nothing is waived and
// nothing is suppressed: every finding names the page, the width and the measurement.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFloorConfig } from "./config.ts";
import { runFloor } from "./floor.ts";
import { readTokenColours } from "./tokens.ts";
import {
  CHECKS,
  CHECK_SUMMARY,
  DEFAULT_WIDTHS,
  type CheckName,
  type FloorTarget,
  type Finding,
  type PageReport,
  type TextAnchor,
} from "./types.ts";

interface Cli {
  dir: string | null;
  base: string | null;
  routes: string[];
  widths: number[];
  /** Whether `--widths` named them, which the config is not allowed to override. */
  widthsGiven: boolean;
  checks: CheckName[];
  level: "aa" | "aaa";
  json: string | null;
  baseline: string | null;
  tokens: string | null;
  quiet: boolean;
  help: boolean;
}

const USAGE = `web-floor — the web quality floor: measured defects, no opinions

  web-floor --dir <folder> [options]              every .html under <folder>
  web-floor --base <url> [--routes / /about …]    served output, one route per page

What the page is measured against: WCAG 2.2 AA for contrast, targets and reflow; axe-core
for the rules markup can decide; zero cumulative layout shift for the load.

Options
  --dir <folder>       measure every .html file below this folder
  --base <url>         measure routes of a running server (serve the BUILD, not a dev server)
  --routes <path…>     routes to measure with --base (default: /)
  --widths <px…>       viewport widths (default: ${DEFAULT_WIDTHS.join(" ")})
  --checks <name…>     passes to run (default: all of them)
  --aaa                hold text to AAA (7:1, or 4.5:1 when large) instead of AA
  --json <path>        write every finding and text anchor as JSON
  --baseline <path>    after the run, say how many text runs moved since that JSON was written
  --tokens <path>      a DTCG 2025.10 tokens file; every other colour on the page is a finding
  --quiet              print only the findings and the summary
  --help               this page

Checks
${CHECKS.map((check) => `  ${check.padEnd(13)} ${CHECK_SUMMARY[check]}`).join("\n")}

A web-floor.config.* in the working directory is read on every run: its storage state always,
its base URL and routes when no target is named, and its widths unless --widths is given. A
flag overrides only the field it names.

Exit codes
  0  nothing to fix — a warning to confirm does not fail the run
  1  one or more problems
  2  a usage or configuration error, or a page that would not open`;

function usageError(message: string): never {
  process.stderr.write(`web-floor: ${message}\n\n${USAGE}\n`);
  process.exit(2);
}

function parse(argv: readonly string[]): Cli {
  const cli: Cli = {
    dir: null,
    base: null,
    routes: [],
    widths: [...DEFAULT_WIDTHS],
    widthsGiven: false,
    checks: [...CHECKS],
    level: "aa",
    json: null,
    baseline: null,
    tokens: null,
    quiet: false,
    help: false,
  };
  const scalar = new Set(["dir", "base", "json", "baseline", "tokens"]);
  const lists = new Set(["routes", "widths", "checks"]);
  let pending: { name: string; values: string[] } | null = null;

  const apply = (flag: { name: string; values: string[] }): void => {
    if (flag.values.length === 0) usageError(`--${flag.name} needs a value`);
    if (flag.name === "routes") cli.routes = flag.values;
    else if (flag.name === "widths") {
      cli.widths = flag.values.map(Number);
      cli.widthsGiven = true;
    }
    else if (flag.name === "checks") cli.checks = flag.values as CheckName[];
    else if (flag.name === "dir") cli.dir = flag.values[0] ?? null;
    else if (flag.name === "base") cli.base = flag.values[0] ?? null;
    else if (flag.name === "json") cli.json = flag.values[0] ?? null;
    else if (flag.name === "baseline") cli.baseline = flag.values[0] ?? null;
    else if (flag.name === "tokens") cli.tokens = flag.values[0] ?? null;
  };

  for (const argument of argv) {
    if (argument.startsWith("--")) {
      if (pending !== null) apply(pending);
      pending = null;
      const name = argument.slice(2);
      if (name === "aaa") cli.level = "aaa";
      else if (name === "help") cli.help = true;
      else if (name === "quiet") cli.quiet = true;
      else if (scalar.has(name) || lists.has(name)) pending = { name, values: [] };
      else usageError(`unknown flag --${name}`);
      continue;
    }
    if (pending === null) usageError(`stray argument "${argument}"`);
    pending.values.push(argument);
    if (scalar.has(pending.name)) {
      apply(pending);
      pending = null;
    }
  }
  if (pending !== null) apply(pending);
  return cli;
}

function validate(cli: Cli): void {
  if (cli.dir === null && cli.base === null) usageError("pass --dir <folder> or --base <url>");
  if (cli.dir !== null && cli.base !== null) usageError("--dir and --base are two ways to say the same thing; pick one");
  if (cli.widths.some((width) => !Number.isFinite(width) || width < 1)) usageError("--widths takes positive numbers");
  const unknown = cli.checks.filter((check) => !CHECKS.includes(check));
  if (unknown.length > 0) usageError(`unknown check(s): ${unknown.join(", ")}. Known: ${CHECKS.join(", ")}`);
  if (cli.base !== null) {
    let url: URL;
    try {
      url = new URL(cli.base);
    } catch {
      usageError(`--base must be an absolute http(s) URL, got "${cli.base}"`);
    }
    if (!/^https?:$/.test(url.protocol)) usageError(`--base must be an absolute http(s) URL, got "${cli.base}"`);
  }
}

/** Every `.html` below a folder, as file URLs, labelled by the path a reader recognises. */
function pagesIn(directory: string): FloorTarget[] {
  const root = resolve(directory);
  const walk = (current: string): string[] => {
    const entries = readdirSync(current, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const path = join(current, entry.name);
      if (entry.isDirectory()) return walk(path);
      return extname(entry.name) === ".html" ? [path] : [];
    });
  };
  let files: string[];
  try {
    files = walk(root);
  } catch {
    usageError(`--dir ${directory} is not a folder`);
  }
  if (files.length === 0) usageError(`--dir ${directory} holds no .html file`);
  return files.sort().map((file) => ({
    label: relative(root, file).split("\\").join("/"),
    url: pathToFileURL(file).href,
  }));
}

function routesOf(cli: Cli): FloorTarget[] {
  const base = cli.base ?? "";
  const routes = cli.routes.length > 0 ? cli.routes : ["/"];
  return routes.map((route) => ({ label: route, url: new URL(route, base).href }));
}

function isWarning(finding: Finding): boolean {
  return finding.severity === "warning";
}

function printPage(report: PageReport, quiet: boolean): void {
  const warnings = report.findings.filter(isWarning).length;
  const state = report.findings.length === 0 ? "ok  " : report.findings.length === warnings ? "warn" : "FAIL";
  if (!quiet) process.stdout.write(`${state} ${report.page} @${report.width}px\n`);
  for (const finding of report.findings) {
    const mark = isWarning(finding) ? "warning · " : "";
    process.stdout.write(`     ${mark}${finding.check} · ${finding.page} @${finding.width}px · ${finding.message}\n`);
  }
}

/** How many text runs moved between two runs, by the anchors the JSON carries. */
function compareAnchors(baseline: unknown, current: readonly PageReport[]): string[] {
  const remembered = (baseline as { pages?: { page: string; width: number; measurements?: { anchors?: TextAnchor[] } }[] }).pages;
  if (!Array.isArray(remembered)) return ["baseline: the file carries no pages; nothing to compare"];
  const lines: string[] = [];
  for (const report of current) {
    const before = remembered.find((entry) => entry.page === report.page && entry.width === report.width);
    if (!before?.measurements?.anchors) continue;
    const anchors = new Map(before.measurements.anchors.map((anchor) => [anchor.key, anchor]));
    let moved = 0;
    let gone = 0;
    let created = 0;
    const seen = new Set<string>();
    for (const anchor of report.measurements.anchors) {
      const was = anchors.get(anchor.key);
      if (!was) {
        created += 1;
        continue;
      }
      seen.add(anchor.key);
      if (Math.abs(was.x - anchor.x) > 0.5 || Math.abs(was.y - anchor.y) > 0.5) moved += 1;
    }
    for (const key of anchors.keys()) if (!seen.has(key)) gone += 1;
    const total = report.measurements.anchors.length;
    lines.push(`baseline · ${report.page} @${report.width}px · ${moved} of ${total} text runs moved (${gone} gone, ${created} new)`);
  }
  return lines;
}

async function main(): Promise<number> {
  const cli = parse(process.argv.slice(2));
  if (cli.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  let storageState: string | null = null;
  const config = await readFloorConfig(process.cwd());
  if (config !== null) {
    if (config.base !== undefined && cli.base === null && cli.dir === null) cli.base = config.base;
    if (config.routes !== undefined && cli.routes.length === 0 && cli.dir === null) cli.routes = config.routes;
    if (config.widths !== undefined && !cli.widthsGiven) cli.widths = config.widths;
    if (config.storageState !== undefined) storageState = config.storageState;
  }
  validate(cli);
  const targets = cli.dir === null ? routesOf(cli) : pagesIn(cli.dir);
  const result = await runFloor({
    targets,
    widths: cli.widths,
    checks: cli.checks,
    contrastLevel: cli.level,
    tokens: cli.tokens === null ? null : readTokenColours(cli.tokens),
    storageState,
    onPage: (report) => printPage(report, cli.quiet),
  });

  if (cli.json !== null) {
    writeFileSync(cli.json, `${JSON.stringify({ pages: result.pages, findings: result.findings }, null, 2)}\n`);
    if (!cli.quiet) process.stdout.write(`\nwritten: ${cli.json}\n`);
  }
  if (cli.baseline !== null) {
    const baseline = JSON.parse(readFileSync(cli.baseline, "utf8")) as unknown;
    for (const line of compareAnchors(baseline, result.pages)) process.stdout.write(`${line}\n`);
  }

  const measured = result.pages.length;
  const problems = result.findings.filter((finding) => !isWarning(finding));
  const warnings = result.findings.length - problems.length;
  if (problems.length > 0) {
    process.stderr.write(`\nweb-floor: ${problems.length} problem(s) across ${measured} page measurement(s). Fix the page; there is no waiver.\n`);
    return 1;
  }
  const warningNote = warnings === 0 ? "" : `, ${warnings} warning(s) to confirm`;
  process.stdout.write(`\nweb-floor: ${measured} page measurement(s), 0 problems${warningNote}.\n`);
  return 0;
}

try {
  process.exit(await main());
} catch (error) {
  process.stderr.write(`web-floor: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
