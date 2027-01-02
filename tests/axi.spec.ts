// The AXI contract for the scripts our skills ship, design 15.10 and row S1 of 24.1.
//
// A shipped script is a command when it is executable or declares a shebang. Library
// modules under skills/*/scripts (the ai-triage collectors and renderers) are imported by
// tests and skills, never run as a command, and carry neither mark. The list is read from
// the directory on every run, so a new command is picked up without editing this file.
//
// The ten principles are asserted only where they apply to an offline script:
// asserted — 1 (compact default text, JSON only with --json), 3 (byte budget), 4 (totals
// for probe and blast_radius), 5 (definitive empty states), 6 (one error shape on
// stdout, 0/1/2 exits, idempotent and prompt-free), 9 (help[] next steps), 10
// (consistent concise --help).
// not asserted — 2 (--fields: scripts print one fixed report the skills read, not a
// record collection), 4 for setup_harness and second-opinion (setup reports one ready
// status; second-opinion relays one reviewer report verbatim, so neither emits a
// collection), 7 (session hook: a skill script runs on demand and has no session
// lifecycle), 8 (home view: scripts take a target from their skill; no-arg is a usage error).
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const SKILLS = join(ROOT, "skills");

type Run = { readonly status: number | null; readonly stdout: string; readonly stderr: string; readonly bytes: number };

const scratch: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** Bash reads MSYS POSIX paths (/c/...) even when Node on Windows builds C:\\ ones. */
function shellPath(path: string): string {
  if (process.platform !== "win32") return path;
  return path.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
}

afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function firstLine(path: string): string {
  return readFileSync(path, "utf8").split("\n", 1)[0] ?? "";
}

/** A command is a file a shell can start: executable bit set or a `#!` shebang. A library
 *  module that only exports functions has neither and is not a command. */
function isCommandFile(path: string): boolean {
  const isExecutable = (statSync(path).mode & 0o111) !== 0;
  return isExecutable || firstLine(path).startsWith("#!");
}

function discoverScripts(): string[] {
  const found: string[] = [];
  for (const skill of readdirSync(SKILLS, { withFileTypes: true })) {
    if (!skill.isDirectory()) continue;
    const scriptsDir = join(SKILLS, skill.name, "scripts");
    if (!existsSync(scriptsDir)) continue;
    for (const entry of readdirSync(scriptsDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const absolute = join(scriptsDir, entry.name);
      if (isCommandFile(absolute)) found.push(relative(ROOT, absolute).split(sep).join("/"));
    }
  }
  return found.sort();
}

const SCRIPTS = discoverScripts();

function run(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Run {
  const result = spawnSync(command, [...args], {
    cwd: options.cwd ?? ROOT,
    env: options.env ?? process.env,
    encoding: "utf8",
    input: "",
    timeout: 30_000,
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    status: result.status,
    stdout,
    stderr,
    bytes: Buffer.byteLength(stdout, "utf8") + Buffer.byteLength(stderr, "utf8"),
  };
}

/** Runs a shell script through a temporary wrapper that defines the fixture's stub commands
 *  in the same shell, so the fixture needs no network, credential or installed agent. */
function runShell(script: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; functions?: string } = {}): Run {
  const absolute = join(ROOT, script);
  if (options.functions === undefined) return run("bash", [absolute, ...args], options);
  const wrapperDir = tempDir("ai-eng-axi-wrap-");
  const wrapper = join(wrapperDir, "wrapper.sh");
  writeFileSync(wrapper, `${options.functions}\nsource "$AXI_SCRIPT" "$@"\n`);
  return run("bash", [wrapper, ...args], {
    ...options,
    env: { ...process.env, ...options.env, AXI_SCRIPT: absolute },
  });
}

function runScript(
  script: string,
  args: readonly string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; functions?: string } = {},
): Run {
  if (script.endsWith(".sh")) return runShell(script, args, options);
  return run(process.execPath, [join(ROOT, script), ...args], options);
}

// ---------------------------------------------------------------- fixtures

type Fixture = {
  readonly help: Run;
  readonly unknownFlag: Run;
  readonly missingArg: Run;
  readonly success: Run;
  readonly empty: Run;
  readonly json?: Run;
  readonly runtimeFailure?: { readonly run: Run; readonly expectedCode?: RegExp };
  readonly failureDetails?: readonly { readonly run: Run; readonly present: readonly RegExp[]; readonly absent?: readonly RegExp[] }[];
  readonly helpSamples?: readonly RegExp[];
  readonly repeat?: Run;
  /** Measured on the success fixture response; a change that grows it past this fails. */
  readonly budget: number;
  /** Pre-computed total or status the tool would otherwise make the agent ask for again. */
  readonly aggregate?: RegExp;
  /** A definitive statement that the empty fixture found nothing. */
  readonly emptyState?: RegExp;
  /** Some scripts must treat an empty result as a failure, never as a clean pass. */
  readonly emptyIsError?: boolean;
};

type FixtureBuilder = (script: string) => Fixture;

function commonRuns(script: string, missingArgArgs: readonly string[]) {
  return {
    help: runScript(script, ["--help"]),
    unknownFlag: runScript(script, ["--definitely-not-a-flag"]),
    missingArg: runScript(script, missingArgArgs),
  };
}

const FIXTURE_BUILDERS: Record<string, FixtureBuilder> = {
  "skills/ai-geo-seo/scripts/probe.mjs": buildProbeFixture,
  "skills/ai-triage/scripts/fault-round.mjs": buildFaultRoundFixture,
  "skills/ai-verify/scripts/blast_radius.ts": buildBlastRadiusFixture,
  "skills/ai-verify/scripts/second-opinion.sh": buildSecondOpinionFixture,
  "skills/ai-verify/scripts/setup_harness.sh": buildSetupHarnessFixture,
};

function buildProbeFixture(script: string): Fixture {
  const dir = tempDir("ai-eng-axi-probe-");
  const finding = { category: "index", severity: "fail", id: "page.noindex", where: "/", message: "the page is noindex", fix: "remove noindex" };
  const report = (findings: readonly unknown[]) => JSON.stringify({ target: "https://example.com/", score: { passed: findings.length === 0 ? 1 : 0, total: 1 }, categories: [], crawlers: [], pages: [], surfaces: [], findings });
  const before = join(dir, "before.json");
  const after = join(dir, "after.json");
  const emptyBefore = join(dir, "empty-before.json");
  const emptyAfter = join(dir, "empty-after.json");
  writeFileSync(before, report([finding]));
  writeFileSync(after, report([]));
  writeFileSync(emptyBefore, report([]));
  writeFileSync(emptyAfter, report([]));
  const success = runScript(script, ["compare", before, after]);
  return {
    ...commonRuns(script, []),
    success,
    empty: runScript(script, ["compare", emptyBefore, emptyAfter]),
    runtimeFailure: { run: runScript(script, ["http://127.0.0.1:9"]), expectedCode: /^code: NO_RESPONSE$/ },
    budget: 304, // measured today: 304 bytes
    aggregate: /^count: 0 of 1 changed$/m,
    emptyState: /^count: 0 of 0 changed$/m,
  };
}

function buildFaultRoundFixture(script: string): Fixture {
  const dir = tempDir("ai-eng-axi-faults-");
  const empty = join(dir, "empty");
  mkdirSync(join(dir, "crash-reports"), { recursive: true });
  mkdirSync(empty);
  writeFileSync(join(dir, "crash-reports", "abc123.dmp"), "");
  const args = ["--arti-data", dir];
  return {
    ...commonRuns(script, []),
    success: runScript(script, args),
    empty: runScript(script, ["--arti-data", empty]),
    json: runScript(script, ["--arti-data", empty, "--json"]),
    runtimeFailure: { run: runScript(script, [...args, "--known", join(dir, "absent")]), expectedCode: /^code: ROUND_FAILED$/ },
    budget: 400,
    aggregate: /^count: 1 new of 1 found$/m,
    emptyState: /^count: 0 new of 0 found$/m,
  };
}

function buildBlastRadiusFixture(script: string): Fixture {
  const repo = tempDir("ai-eng-axi-blast-");
  mkdirSync(join(repo, "src", "lib"), { recursive: true });
  mkdirSync(join(repo, "app"), { recursive: true });
  writeFileSync(join(repo, "src", "lib", "format.ts"), "export const format = (value: string) => value.trim();\n");
  writeFileSync(
    join(repo, "app", "page.tsx"),
    'import { format } from "../src/lib/format";\nexport default function Page() { return <p>{format(" x ")}</p>; }\n',
  );
  const success = runScript(script, ["--repo", repo, "--changed", "src/lib/format.ts"]);
  return {
    ...commonRuns(script, []),
    success,
    empty: runScript(script, ["--repo", repo, "--changed", "src/lib/missing.ts"]),
    json: runScript(script, ["--repo", repo, "--changed", "src/lib/format.ts", "--json"]),
    budget: 668, // measured today: 668 bytes
    aggregate: /^count: 1 of 1 changed, 1 routes$/m,
    emptyState: /^count: 0 of 1 changed, 0 routes$/m,
  };
}

function buildSecondOpinionFixture(script: string): Fixture {
  const dir = tempDir("ai-eng-axi-opinion-");
  const packet = join(dir, "packet.md");
  const report = join(dir, "report.txt");
  const emptyReport = join(dir, "empty-report.txt");
  const failingReport = join(dir, "failing-report.txt");
  writeFileSync(packet, "# Review request\n\nReview this change.\n");
  writeFileSync(report, "Second opinion: 1 finding, 0 fixed.\n\nNeeds your call:\n- src/a.ts:1 — example\n");
  writeFileSync(emptyReport, "");
  writeFileSync(failingReport, `${Array.from({ length: 12 }, (_, index) => `review line ${index + 1}`).join("\n")}\n`);
  const claude = (file: string, suffix = "") => `claude() {\n  cat "$CLAUDE_REPORT"\n${suffix}}\n`;
  const success = runScript(script, [packet], { functions: claude(report), env: { CLAUDE_REPORT: report } });
  const empty = runScript(script, [packet], { functions: claude(emptyReport), env: { CLAUDE_REPORT: emptyReport } });
  const failed = runScript(script, [packet], {
    functions: `claude() {\n  cat "$CLAUDE_REPORT"\n  return 1\n}\n`,
    env: { CLAUDE_REPORT: failingReport },
  });
  const repeat = runScript(script, [packet], { functions: claude(report), env: { CLAUDE_REPORT: report } });
  return {
    ...commonRuns(script, []),
    success,
    empty,
    runtimeFailure: { run: failed, expectedCode: /^code: REVIEWER_FAILED$/ },
    failureDetails: [{
      run: failed,
      present: [/packet\.review\.md/, /code: REVIEWER_FAILED/, /review line 3/, /review line 12/],
      absent: [/(^|\n)review line 1(\n|$)/, /(^|\n)review line 2(\n|$)/],
    }],
    repeat,
    budget: 249, // measured today: 249 bytes
    emptyIsError: true,
  };
}

function buildSetupHarnessFixture(script: string): Fixture {
  const homeDir = tempDir("ai-eng-axi-home-");
  const home = shellPath(homeDir);
  const repoDir = join(homeDir, "repo with space");
  const repo = shellPath(repoDir);
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(
    join(repoDir, "package.json"),
    `${JSON.stringify({ name: "fixture", scripts: { dev: "vite" }, devDependencies: { vite: "1.0.0" } }, null, 2)}\n`,
  );
  const chromePath = join(homeDir, ".bin", "chrome-headless-shell");
  const chrome = shellPath(chromePath);
  mkdirSync(join(homeDir, ".bin"), { recursive: true });
  writeFileSync(chromePath, "#!/bin/sh\nexit 0\n");
  chmodSync(chromePath, 0o755);
  const stubs = [
    `npx() { printf 'chrome-headless-shell@1.0.0 %s\\n' "$AXI_CHS"; }`,
    `npm() { mkdir -p node_modules/puppeteer-core; printf 'added 1 package\\n'; }`,
  ].join("\n");

  const emptyHomeDir = tempDir("ai-eng-axi-home-empty-");
  const emptyHome = shellPath(emptyHomeDir);
  const emptyRepoDir = join(emptyHomeDir, "repo");
  const emptyRepo = shellPath(emptyRepoDir);
  mkdirSync(emptyRepoDir, { recursive: true });
  writeFileSync(join(emptyRepoDir, "package.json"), `${JSON.stringify({ name: "fixture", scripts: {} }, null, 2)}\n`);

  const failingHomeDir = tempDir("ai-eng-axi-home-fail-");
  const failingRepoDir = join(failingHomeDir, "repo");
  const failingRepo = shellPath(failingRepoDir);
  mkdirSync(failingRepoDir, { recursive: true });

  const installHomeDir = tempDir("ai-eng-axi-home-install-");
  const installHome = shellPath(installHomeDir);
  const installRepoDir = join(installHomeDir, "repo with space");
  const installRepo = shellPath(installRepoDir);
  mkdirSync(installRepoDir, { recursive: true });
  writeFileSync(join(installRepoDir, "package.json"), `${JSON.stringify({ name: "fixture", scripts: { dev: "vite" } }, null, 2)}\n`);
  const installLines = Array.from({ length: 12 }, (_, index) => `  printf 'install line ${index + 1}\\n'`).join("\n");
  const installFailure = runScript(script, [installRepo, "--port", "9"], {
    functions: `npx() {\n${installLines}\n}`,
    env: { HOME: installHome, AXI_CHS: "" },
  });
  const installCrash = runScript(script, [installRepo, "--port", "9"], {
    functions: `npx() {\n${installLines}\n  return 1\n}`,
    env: { HOME: installHome, AXI_CHS: "" },
  });

  const env = { HOME: home, AXI_CHS: chrome };
  const success = runScript(script, [repo, "--port", "9"], { functions: stubs, env });
  const repeat = runScript(script, [repo, "--port", "9"], { functions: stubs, env });
  return {
    ...commonRuns(script, ["--port"]),
    success,
    empty: runScript(script, [emptyRepo, "--port", "9"], { functions: stubs, env: { HOME: emptyHome, AXI_CHS: chrome } }),
    runtimeFailure: {
      run: runScript(script, [failingRepo, "--port", "9"], { functions: stubs, env: { HOME: failingRepo, AXI_CHS: chrome } }),
      expectedCode: /^code: NOT_A_PROJECT$/,
    },
    failureDetails: [
      {
        run: installCrash,
        present: [/code: BROWSER_INSTALL_FAILED/, /install line 3/, /install line 12/],
        absent: [/(^|\n)install line 1(\n|$)/, /(^|\n)install line 2(\n|$)/],
      },
      {
        run: installFailure,
        present: [/code: BROWSER_INSTALL_FAILED/, /install line 3/, /install line 12/],
        absent: [/(^|\n)install line 1(\n|$)/, /(^|\n)install line 2(\n|$)/],
      },
    ],
    helpSamples: [
      /cd "[^"]*repo with space" && node --test \.feature-verify\/specs\/\*\.test\.mjs/,
      /"[^"]*chrome-headless-shell" --headless --disable-gpu --hide-scrollbars --screenshot=shot\.png --window-size=1280,720 --force-device-scale-factor=1 "http:\/\/localhost:9"/,
    ],
    repeat,
    budget: 1164 + 2 * (home.length - 110), // measured today: 1164 bytes at a 110-character HOME
    emptyState: /no dev command detected/,
  };
}

const fixtureCache = new Map<string, Fixture>();

function fixtureFor(script: string): Fixture {
  const cached = fixtureCache.get(script);
  if (cached !== undefined) return cached;
  const builder = FIXTURE_BUILDERS[script];
  if (builder === undefined) {
    throw new Error(`No AXI fixture or byte budget for ${script}; add one to tests/axi.spec.ts beside its measured bytes`);
  }
  const built = builder(script);
  fixtureCache.set(script, built);
  return built;
}

// ---------------------------------------------------------------- the one AXI shape

function isJsonObject(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return false;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function expectStructuredError(run: Run, status: number, expectedCode?: RegExp): void {
  expect(run.status).toBe(status);
  expect(run.stderr).toBe("");
  const lines = run.stdout.trimEnd().split("\n");
  expect(lines[0]).toMatch(/^error: \S/);
  expect(lines[1]).toMatch(/^code: [A-Z0-9_]+$/);
  const header = /^help\[([1-9]\d*)\]:$/.exec(lines[2] ?? "");
  expect(header).not.toBeNull();
  const declared = Number(header?.[1]);
  const entries = lines.slice(3, 3 + declared);
  expect(entries).toHaveLength(declared);
  for (const line of entries) expect(line.startsWith("  ") && line.trim().length > 2).toBe(true);
  if (expectedCode !== undefined) expect(lines[1]).toMatch(expectedCode);
}

function expectShortHelp(run: Run): void {
  expect(run.status).toBe(0);
  expect(run.stderr).toBe("");
  const lines = run.stdout.trimEnd().split("\n");
  expect(lines[0]).toMatch(/^usage: /);
  expect(lines[1]).toBeTruthy();
  expect(lines[1]).not.toMatch(/^(usage|flags|exit):?/);
  const flagsIndex = lines.indexOf("flags:");
  const exitIndex = lines.findIndex((line) => line.startsWith("exit codes: "));
  expect(flagsIndex).toBeGreaterThan(1);
  expect(exitIndex).toBeGreaterThan(flagsIndex + 1);
  expect(lines.at(-1)).toBe("exit codes: 0 ok, 1 findings or failure, 2 usage error");
  for (const line of lines.slice(flagsIndex + 1, exitIndex)) {
    expect(line).toMatch(/^  -/);
  }
  expect(lines.some((line) => /^  -h, --help\s+\S/.test(line))).toBe(true);
  expect(lines.length).toBeLessThanOrEqual(20);
  expect(run.bytes).toBeLessThanOrEqual(1200);
}

function expectResultHelp(run: Run, expectLast = true): void {
  expect(run.stderr).toBe("");
  const lines = run.stdout.trimEnd().split("\n");
  let start = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (/^help\[[1-9]\d*\]:$/.test(lines[index] ?? "")) {
      start = index;
      break;
    }
  }
  expect(start).toBeGreaterThan(-1);
  const declared = Number(/^help\[(\d+)\]:$/.exec(lines[start] ?? "")?.[1]);
  const entries = lines.slice(start + 1, start + 1 + declared);
  expect(entries).toHaveLength(declared);
  for (const line of entries) {
    expect(line.startsWith("  ") && line.trim().length > 2).toBe(true);
    expect(/[`<]|--|\/[a-z]/.test(line)).toBe(true);
  }
  if (expectLast) expect(start + 1 + declared).toBe(lines.length);
}

function assertByteBudget(label: string, bytes: number, budget: number): void {
  if (bytes > budget) throw new Error(`${label} response is ${bytes} bytes, over its ${budget}-byte AXI budget`);
}

// ---------------------------------------------------------------- the ten principles

type Principle = {
  readonly id: number;
  readonly name: string;
  readonly applies: (script: string) => boolean;
  readonly reason?: string;
  readonly assert: (script: string, fixture: Fixture) => void;
};

const PRINCIPLES: readonly Principle[] = [
  {
    id: 1,
    name: "token-efficient output, compact text by default and JSON only with --json",
    applies: () => true,
    assert: (script, fixture) => {
      expect(fixture.success.stdout.trim().length).toBeGreaterThan(0);
      expect(fixture.success.stderr).toBe("");
      expect(isJsonObject(fixture.success.stdout)).toBe(false);
      if (fixture.json !== undefined) {
        expect(fixture.json.status).toBe(0);
        expect(fixture.json.stderr).toBe("");
        expect(() => JSON.parse(fixture.json?.stdout ?? "")).not.toThrow();
      }
    },
  },
  {
    id: 2,
    name: "minimal default schemas with more detail through --fields",
    applies: () => false,
    reason: "the shipped scripts print one fixed report the skills already read, not a record collection with an optional --fields surface; adding one would change callers for no measured gain",
    assert: () => {},
  },
  {
    id: 3,
    name: "bounded response under a byte budget measured today",
    applies: () => true,
    assert: (script, fixture) => {
      expect(fixture.budget).toBeGreaterThan(0);
      assertByteBudget(script, fixture.success.bytes, fixture.budget);
    },
  },
  {
    id: 4,
    name: "pre-computed aggregates and totals",
    applies: (script) =>
      script === "skills/ai-geo-seo/scripts/probe.mjs" ||
      script === "skills/ai-triage/scripts/fault-round.mjs" ||
      script === "skills/ai-verify/scripts/blast_radius.ts",
    reason: "setup_harness reports one ready status and second-opinion relays one independent reviewer's report verbatim; neither emits a collection an agent would total",
    assert: (_script, fixture) => {
      expect(fixture.aggregate).toBeTruthy();
      expect(fixture.success.stdout).toMatch(fixture.aggregate ?? /$^/);
    },
  },
  {
    id: 5,
    name: "definitive empty states",
    applies: () => true,
    assert: (_script, fixture) => {
      if (fixture.emptyIsError === true) {
        expectStructuredError(fixture.empty, 1);
        expect(fixture.empty.stdout).toMatch(/EMPTY_RESULT|NO_OUTPUT/);
        return;
      }
      expect(fixture.empty.status).toBe(0);
      expect(fixture.empty.stderr).toBe("");
      expect(fixture.empty.stdout.trim().length).toBeGreaterThan(0);
      expect(fixture.empty.stdout).toMatch(fixture.emptyState ?? /$^/);
    },
  },
  {
    id: 6,
    name: "one structured error shape on stdout, 0/1/2 exit codes, idempotent and prompt-free",
    applies: () => true,
    assert: (script, fixture) => {
      expectStructuredError(fixture.unknownFlag, 2, /^code: UNKNOWN_FLAG$/);
      expectStructuredError(fixture.missingArg, 2, /^code: (MISSING_ARGUMENT|MISSING_VALUE)$/);
      if (fixture.runtimeFailure !== undefined) {
        expectStructuredError(fixture.runtimeFailure.run, 1, fixture.runtimeFailure.expectedCode);
      }
      for (const detail of fixture.failureDetails ?? []) {
        expectStructuredError(detail.run, 1);
        for (const pattern of detail.present) expect(detail.run.stdout).toMatch(pattern);
        for (const pattern of detail.absent ?? []) expect(detail.run.stdout).not.toMatch(pattern);
      }
      if (fixture.repeat !== undefined) {
        expect(fixture.repeat.status).toBe(0);
        expect(fixture.repeat.stderr).toBe("");
        expect(fixture.repeat.stdout.length).toBeGreaterThan(0);
      }
    },
  },
  {
    id: 7,
    name: "ambient context through a session hook",
    applies: () => false,
    reason: "a skill script runs on demand when its skill calls it; it has no session lifecycle, and the brief forbids inventing a session hook for it",
    assert: () => {},
  },
  {
    id: 8,
    name: "content first: no-argument invocation shows live data, not help",
    applies: () => false,
    reason: "these scripts take a target or are dispatched by a skill with arguments; a no-argument call is a usage error, and the brief forbids inventing a home view for a script",
    assert: () => {},
  },
  {
    id: 9,
    name: "contextual help[] next-step templates",
    applies: () => true,
    assert: (_script, fixture) => {
      expectResultHelp(fixture.success);
      for (const pattern of fixture.helpSamples ?? []) expect(fixture.success.stdout).toMatch(pattern);
      expect(fixture.unknownFlag.stdout).toMatch(/help\[[1-9]\d*\]:/);
      if (fixture.runtimeFailure !== undefined) expectResultHelp(fixture.runtimeFailure.run, false);
    },
  },
  {
    id: 10,
    name: "consistent concise --help",
    applies: () => true,
    assert: (_script, fixture) => {
      expectShortHelp(fixture.help);
    },
  },
];

// ---------------------------------------------------------------- suite

describe("AXI script discovery", () => {
  test("finds the executable scripts and skips imported libraries", () => {
    expect(SCRIPTS).toEqual(expect.arrayContaining([
      "skills/ai-geo-seo/scripts/probe.mjs",
      "skills/ai-verify/scripts/blast_radius.ts",
      "skills/ai-verify/scripts/second-opinion.sh",
      "skills/ai-verify/scripts/setup_harness.sh",
    ]));
    expect(SCRIPTS).not.toContain("skills/ai-triage/scripts/resolve-target.mjs");
    expect(SCRIPTS).not.toContain("skills/ai-triage/scripts/collect-azure.mjs");
    expect(SCRIPTS).not.toContain("skills/ai-triage/scripts/render-report.mjs");
    expect(SCRIPTS).not.toContain("skills/ai-geo-seo/scripts/probe.d.mts");
    for (const script of SCRIPTS) {
      const absolute = join(ROOT, script);
      expect(statSync(absolute).isFile()).toBe(true);
      expect(isCommandFile(absolute)).toBe(true);
    }
  });

  test("every shipped script has a fixture with a byte budget measured today", () => {
    for (const script of SCRIPTS) {
      const fixture = fixtureFor(script);
      expect(fixture.budget).toBeGreaterThan(0);
      expect(fixture.help.status).toBe(0);
    }
  });

  test("a response over its byte budget fails", () => {
    expect(() => assertByteBudget("probe.mjs", 100, 100)).not.toThrow();
    expect(() => assertByteBudget("probe.mjs", 101, 100)).toThrow(/101 bytes, over its 100-byte AXI budget/);
  });
});

for (const script of SCRIPTS) {
  describe(`AXI: ${script}`, () => {
    for (const principle of PRINCIPLES) {
      test(`principle ${principle.id}: ${principle.name}`, () => {
        if (!principle.applies(script)) {
          expect(principle.reason?.length ?? 0).toBeGreaterThan(0);
          return;
        }
        principle.assert(script, fixtureFor(script));
      });
    }
  });
}
