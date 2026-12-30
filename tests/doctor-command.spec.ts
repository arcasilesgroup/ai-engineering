// `ai-eng doctor` is twelve checks and one real test, and every check is a state
// machine whose branches are different worlds. Each test builds the world its branch
// needs, runs the real doctorMain against it, and asserts what a caller can observe:
// the number it returns and the rows it prints. Nothing here reaches inside a check —
// the row text IS the contract.
//
// Every sandbox is a mkdtemp(): AI_ENG_HOME points into one, the repo into another,
// and neither is ever the developer's real home.

import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { canonSkills, embeddedTemplate } from "../src/embed.ts";
import { lockText } from "../src/install.ts";
import * as receiptsModule from "../src/receipts.ts";
import { carrierDefinition, carrierFiles, carrierPath, machineCarrier, SURFACES, withLauncher } from "../src/surfaces/adapters.ts";
import { installCanon } from "../src/surfaces/canon-install.ts";
import * as uiModule from "../src/ui.ts";
import { VERSION } from "../src/version.ts";
import { gateOf, runFloorStep, SERVED_APP } from "./fixtures/a11y-floor-step.ts";
import { writeFakeCommand } from "./fixtures/fake-command.ts";
import { gitleaksInstallHint } from "./fixtures/gitleaks-shim.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

const GOVERNED = '[surfaces]\nenabled = ["claude-code"]\n';

/** Skills plus every shipped page template: the files the canon row counts. */
function shippedCanonFileCount(): number {
  const pages = readdirSync(join(import.meta.dir, "..", "templates"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html.tpl")).length;
  return canonSkills().size + pages;
}
/** A git config handed in through the environment (`GIT_CONFIG_COUNT`, `KEY_n`,
 *  `VALUE_n`) answers for every repository in the process. A lane that does that —
 *  a worktree whose hooks live outside it, say — would make the git-floor row read
 *  that hooks folder instead of the sandbox's. The rows judge the repo they were
 *  handed, so the suite takes those variables out of the way and hands them back. */
const GIT_CONFIG_ENV = /^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/;

function clearGitConfigEnvOverrides(): Record<string, string> {
  const saved: Record<string, string> = {};
  for (const name of Object.keys(process.env)) {
    const value = process.env[name];
    if (!GIT_CONFIG_ENV.test(name) || value === undefined) continue;
    saved[name] = value;
    delete process.env[name];
  }
  return saved;
}

const ORIGINAL = { cwd: process.cwd(), path: process.env.PATH ?? "", sandbox: snapshotSandboxEnv(), gitConfigEnv: clearGitConfigEnvOverrides() };
const temps: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  process.chdir(ORIGINAL.cwd);
  restoreSandboxEnv(ORIGINAL.sandbox);
  process.env.PATH = ORIGINAL.path;
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(() => {
  for (const [name, value] of Object.entries(ORIGINAL.gitConfigEnv)) process.env[name] = value;
});

type Run = { code: number; out: string };

/** The words a reader sees, with the ANSI paint a real terminal would show taken off. */
const plain = (text: string): string => stripVTControlCharacters(text);

/** doctorMain writes through clack, which writes to process.stdout — so both the
 *  stream and console.log are captured, and the ANSI a real terminal would show is
 *  stripped: the assertion is about the words, not the paint. */
async function doctor(flags: { gc?: boolean; verbose?: boolean; json?: boolean; cwd?: string } = {}): Promise<Run> {
  const chunks: string[] = [];
  const stdout = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as never);
  const log = spyOn(console, "log").mockImplementation(((...args: unknown[]) => {
    chunks.push(`${args.map(String).join(" ")}\n`);
  }) as never);
  try {
    const code = await doctorMain(flags);
    return { code, out: plain(chunks.join("")) };
  } finally {
    stdout.mockRestore();
    log.mockRestore();
  }
}

/** The whole printed line for one check — mark included. */
function row(run: Run, name: string): string {
  return run.out.split("\n").find((line) => line.includes(`${name} ·`)) ?? `(no row for ${name})`;
}

/** Everything the check said, with the name and the mark taken off. */
function detail(run: Run, name: string): string {
  const line = row(run, name);
  const at = line.indexOf(`${name} · `);
  return at === -1 ? line : line.slice(at + name.length + 3);
}

/** A sandbox repository: a checkout directory and a machine home, both temp. The
 *  caller adds what the branch under test needs and nothing else, so an ok row can
 *  only come from what the test wrote. */
function sandbox(config: string | null = GOVERNED): { home: string; root: string } {
  const home = tempDir("ai-eng-doc-home-");
  const root = tempDir("ai-eng-doc-repo-");
  process.env.AI_ENG_HOME = home;
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  if (config !== null) {
    mkdirSync(join(root, ".ai-engineering"), { recursive: true });
    writeFileSync(join(root, ".ai-engineering", "config.toml"), config);
  }
  process.chdir(root);
  return { home, root };
}

/** `rules` rule-bearing lines followed by filler, so the ceiling and the rule count
 *  can be moved independently. */
const agentsMd = (rules: number, lines: number): string =>
  Array.from({ length: lines }, (_, index) => (index < rules ? `${index + 1}. rule ${index + 1}` : `prose line ${index}`)).join("\n");

/** What each program answers to `cursor-agent --version`, as measured on macOS. */
const CURSOR_OWN_CLI = "2026.11.22-e9042b2";
const GROK_BUILD_CLI = "grok 2.0.13 (c886b8920efa, public 1.0.104) [unified]";

const FLOOR_HOOKS = ["pre-commit", "commit-msg", "pre-push"];

function writeFloor(root: string): void {
  for (const name of FLOOR_HOOKS) writeFileSync(join(root, ".git", "hooks", name), "#!/bin/sh\n# ai-eng git floor shim\n");
}

/** A `gitleaks` the test owns, so the check never depends on the machine. */
function gitleaks(status: number): void {
  const dir = tempDir("ai-eng-doc-bin-");
  writeFakeCommand(dir, "gitleaks", { exitCode: status });
  process.env.PATH = `${dir}${delimiter}${ORIGINAL.path}`;
}

/** A `cursor-agent` the test owns, first on PATH: the cursor row asks it which program it is. */
function cursorAgent(version: string): void {
  const dir = tempDir("ai-eng-doc-cursor-bin-");
  writeFakeCommand(dir, "cursor-agent", { exitCode: 0, stdout: version, whenFirstArg: "--version" });
  process.env.PATH = `${dir}${delimiter}${process.env.PATH ?? ""}`;
}

/** An `ai-eng` the test owns, first on PATH, so the kill test talks to a stand-in instead of
 *  whatever the developer's machine happens to have installed. */
function hookStandIn(body: string): void {
  const dir = tempDir("ai-eng-doc-hook-bin-");
  const path = join(dir, "ai-eng");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  process.env.PATH = `${dir}${delimiter}${process.env.PATH ?? ""}`;
}

/** A hook that records that it started, then blocks on stdin the way the chain does while it
 *  waits for its payload. The mark is the oracle the kill test needs: a row that says
 *  "killed" has to come from a hook that was running. */
function blockingHook(mark: string): void {
  hookStandIn(`echo started >> "${mark}"\ncat > /dev/null`);
}

function receipt(latency: number, outcome: "allow" | "deny", event = "PreToolUse"): string {
  return JSON.stringify({
    schema: "urn:ai-eng:receipt:2",
    operation_id: "abcdef12",
    event,
    surface: "claude-code",
    tool: "Bash",
    guards: { ran: [], denied_by: null },
    latency_ms: latency,
    outcome,
    ts: "2026-09-14T00:00:00.000Z",
  });
}

/** Write the machine carrier this binary ships for claude-code, where the host reads it, and
 *  put a test-owned hook first on PATH: shipping the carrier is what makes the kill row reach
 *  `killHook`, so no case may reach it with whatever `ai-eng` this machine happens to have. A
 *  case that needs a mark or a quicker death prepends its own stand-in, so it still wins. */
function shipClaudeCarrier(_home: string): void {
  const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
  const target = carrierPath(placement);
  mkdirSync(join(target, ".."), { recursive: true });
  writeFileSync(target, carrierFiles("claude-code")!.main);
  blockingHook(join(tempDir("ai-eng-doc-kill-"), "started"));
}

/** A repo where every check the caller did not deliberately break is green: the
 *  contract installed, the canon materialized, the floor wired, the carrier shipped. */
function healthy(config = GOVERNED): { home: string } {
  const box = sandbox(config);
  writeFileSync(join(box.root, "AGENTS.md"), agentsMd(6, 20));
  writeFloor(box.root);
  gitleaks(0);
  installCanon(VERSION);
  writeFileSync(join(box.root, ".ai-engineering", "ai-eng.lock"), lockText({ version: VERSION, assets: {} }));
  mkdirSync(join(box.root, "src"));
  writeFileSync(join(box.root, ".dependency-cruiser.cjs"), "module.exports = { forbidden: [] };\n");
  shipClaudeCarrier(box.home);
  return box;
}

function commit(root: string, message: string, env: Record<string, string> = {}): void {
  const options = { encoding: "utf8" as const, env: { ...process.env, ...env } };
  const add = spawnSync("git", ["-C", root, "add", "-A"], options);
  if (add.status !== 0) throw new Error(`git add failed: ${add.stderr}`);
  const made = spawnSync(
    "git",
    ["-C", root, "-c", "user.email=doctor@test", "-c", "user.name=doctor", "-c", "commit.gpgsign=false", "commit", "-m", message, "--no-verify"],
    options,
  );
  if (made.status !== 0) throw new Error(`git commit failed: ${made.stderr}`);
}

function gitInit(root: string): string {
  const init = spawnSync("git", ["-C", root, "init", "-q"], { encoding: "utf8" });
  if (init.status !== 0) throw new Error(`git init failed: ${init.stderr}`);
  const head = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" });
  return head.stdout.trim();
}

describe("doctor · a repo where everything is green", () => {
  test("reports chain, canon, carriers and receipts without retired reports", async () => {
    healthy();
    const run = await doctor();
    expect(run.code).toBe(0);
    expect(run.out).toContain("doctor ·");
    expect(run.out).toContain(`ai-eng ${VERSION}`);
    expect(run.out).toContain("Checks passed");
    expect(run.out).not.toContain("FAIL — the chain is broken here");
    expect(run.out).toContain("Chain verified.");
    expect(detail(run, "AGENTS.md")).toBe("6 rules · 20 lines");
    expect(detail(run, "config.toml")).toBe("governed · surfaces: claude-code");
    expect(detail(run, "mirrors")).toBe("4/4 mirrors carry linked skills");
    expect(detail(run, "canon")).toMatch(/^\d+\/\d+ files verified · 0 drift · 0 missing$/);
    expect(detail(run, "assets")).toBe(`installed by ${VERSION}`);
    expect(detail(run, "git floor")).toBe("marker hooks in .git/hooks/ · gitleaks present");
    expect(detail(run, "chain test")).toMatch(/^adversarial payload \(git commit -n\) → DENY in \d+ms$/);
    expect(detail(run, "receipts")).toMatch(/^last 14d: \d+ runs · 0 denies · p50 \d+ms · p95 \d+ms \(ceiling 50\)$/);
    expect(detail(run, "friction")).toBe("0 denies/1000 (0/0 calls · 0 false positives)");
    expect(detail(run, "overrides")).toBe("none active");
    expect(detail(run, "arch")).toBe("layer rules in .dependency-cruiser.cjs");
    expect(detail(run, "surface claude-code")).toBe("machine carrier ~/.claude/settings.json carries the ai-eng entries · enforced");
    expect(detail(run, "behaviors")).toBe("no behaviors declared");
    expect(run.out).not.toContain("checkpoint gate");
    expect(run.out).not.toContain("checkpoint-gate-report");
    expect(run.out).not.toContain("plant-workflow");
  });

  test("--json prints one document and still exits 0 on a healthy repo, with no frame", async () => {
    healthy();
    const run = await doctor({ json: true });
    expect(run.code).toBe(0);
    expect(run.out.trimStart().startsWith("{")).toBe(true);
    expect(run.out).not.toContain("Chain verified.");
    const document = JSON.parse(run.out) as { schema: string; healthy: boolean; gate_classes: Record<string, { samples: number }> };
    expect(document.schema).toBe("urn:ai-eng:doctor:1");
    expect(document.healthy).toBe(true);
    expect(document.gate_classes["per-tool-call"]?.samples).toBe(0);
    expect(Object.keys(document.gate_classes)).toEqual(["per-tool-call", "session-start", "session-end", "stop", "commit", "push"]);
  });

  test("a warn is not a failure: warnings alone return 0 under an Attention block", async () => {
    const { home, root } = sandbox();
    writeFileSync(join(root, "AGENTS.md"), agentsMd(6, 20));
    writeFloor(root);
    gitleaks(0);
    shipClaudeCarrier(home);
    const run = await doctor();
    expect(run.code).toBe(0);
    expect(run.out).toContain("Attention");
    expect(run.out).not.toContain("FAIL — the chain is broken here");
    expect(row(run, "mirrors")).toContain("▲");
    expect(detail(run, "mirrors")).toBe("4/4 mirrors empty or missing → ai-eng init --global");
    expect(detail(run, "canon")).toContain("files verified · 0 drift");
    expect(detail(run, "canon")).toContain("missing");
  });

  test("a mirror whose links dangle is broken: the canon the links point at is gone", async () => {
    const { home } = healthy();
    rmSync(join(home, "skills"), { recursive: true, force: true });
    const run = await doctor();
    expect(row(run, "mirrors")).toContain("▲");
    expect(detail(run, "mirrors")).toBe("4/4 mirrors empty or missing → ai-eng init --global");
    expect(detail(run, "canon")).toContain("missing");
  });

  // Root reads every folder, and Windows chmod cannot make one unreadable.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a skills folder doctor cannot read warns and is named instead of stopping the run", async () => {
    const { home } = healthy();
    const unreadable = join(home, ".claude", "skills");
    chmodSync(unreadable, 0o000);
    try {
      const run = await doctor();

      expect(run.code).toBe(0);
      expect(row(run, "mirrors")).toContain("▲");
      expect(detail(run, "mirrors")).toBe(`1/4 mirrors unreadable → make readable: ${unreadable}`);
    } finally {
      chmodSync(unreadable, 0o755);
    }
  });

  test("where links are refused, current copies are healthy, an older one warns and an edited one is only named", async () => {
    const refuseLinks = spyOn(fs, "symlinkSync").mockImplementation(() => {
      throw Object.assign(new Error("operation not permitted"), { code: "EPERM" });
    });
    try {
      const { home } = healthy();
      let run = await doctor();
      expect(row(run, "mirrors")).toContain("✓");
      expect(detail(run, "mirrors")).toBe("4/4 mirrors carry copied skills");

      writeFileSync(join(home, ".gemini", "config", "skills", "ai-note", "SKILL.md"), "my own words\n");
      run = await doctor();
      expect(row(run, "mirrors")).toContain("✓");
      expect(detail(run, "mirrors")).toBe("4/4 mirrors carry copied skills · 1 edited, left alone: ~/.gemini/config/skills/ai-note");

      const published = readFileSync(join(import.meta.dir, "fixtures", "release", "ai-debug-5.1.0.md"), "utf8");
      for (const mirror of [".claude", ".agents"]) writeFileSync(join(home, mirror, "skills", "ai-debug", "SKILL.md"), published);
      run = await doctor();
      expect(run.code).toBe(0);
      expect(row(run, "mirrors")).toContain("▲");
      expect(detail(run, "mirrors")).toBe("2 skill copies out of date → ai-eng update · 1 edited, left alone: ~/.gemini/config/skills/ai-note");
    } finally {
      refuseLinks.mockRestore();
    }
  });
});

describe("doctor · AGENTS.md", () => {
  test("no AGENTS.md is a FAIL, and the frame says the chain is broken", async () => {
    sandbox();
    const run = await doctor();
    expect(run.code).toBe(2);
    expect(row(run, "AGENTS.md")).toContain("✗");
    expect(detail(run, "AGENTS.md")).toBe("missing — the contract was never installed");
    expect(run.out).toContain("FAIL — the chain is broken here");
    expect(run.out).toContain("Next: fix the FAIL lines, then ai-eng doctor");
  });

  test("an AGENTS.md inside the ceiling with enough rules is ok; too many lines warns", async () => {
    const { root } = sandbox();
    const contract = join(root, "AGENTS.md");
    writeFileSync(contract, agentsMd(6, 20));
    let run = await doctor();
    expect(row(run, "AGENTS.md")).toContain("✓");
    expect(detail(run, "AGENTS.md")).toBe("6 rules · 20 lines");

    writeFileSync(contract, agentsMd(6, 125));
    run = await doctor();
    expect(row(run, "AGENTS.md")).toContain("▲");
    expect(detail(run, "AGENTS.md")).toBe("6 rules · 125 lines (over the context ceiling)");

    writeFileSync(contract, agentsMd(3, 40));
    run = await doctor();
    expect(row(run, "AGENTS.md")).toContain("▲");
    expect(detail(run, "AGENTS.md")).toBe("3 rules · 40 lines");
  });
});

describe("doctor · config.toml is the gate", () => {
  test("absent, unparseable and declaration-less are three different FAILs", async () => {
    sandbox(null);
    let run = await doctor();
    expect(row(run, "config.toml")).toContain("✗");
    expect(detail(run, "config.toml")).toBe("absent — the gate reads this file; without it this repo is not governed");
    expect(detail(run, "chain test")).toBe("not governed (no-config) — the chain applies no policy here, so an allow is the gate working");
    expect(detail(run, "receipts")).toContain("last 14d: 0 runs · 0 denies");
    expect(run.code).toBe(2);

    sandbox("this is not = toml = at all\n");
    run = await doctor();
    expect(row(run, "config.toml")).toContain("✗");
    expect(detail(run, "config.toml")).toBe("unparseable — the chain treats this repo as ungoverned; fix the TOML or re-run ai-eng init");
    expect(detail(run, "chain test")).toContain("not governed (corrupt-config)");

    sandbox('[gc]\nmax_files = 25\n');
    run = await doctor();
    expect(row(run, "config.toml")).toContain("✗");
    expect(detail(run, "config.toml")).toBe("no [surfaces] enabled list — the gate needs the declaration, not just the file");
  });

  test("with no repository above the directory, doctor says exactly that", async () => {
    process.env.AI_ENG_HOME = tempDir("ai-eng-doc-home-");
    process.chdir(tempDir("ai-eng-doc-bare-"));
    const run = await doctor();
    expect(detail(run, "config.toml")).toBe("no repository above this directory");
    expect(detail(run, "arch")).toBe("no repo");
    expect(detail(run, "chain test")).toContain("not governed (no-repo)");
    expect(run.code).toBe(2);
  });
});

describe("doctor · the canon and the lock", () => {
  test("F26: a stale page the filesystem will not let go stays stale across runs, is named for a retry, and goes once the folder allows it", async () => {
    // Windows chmod cannot deny a delete, and root ignores the mode: nothing to refuse there.
    if (process.platform === "win32" || process.getuid?.() === 0) return;
    const { home } = healthy();
    const key = "skills/ai-verify/evals/README.md";
    const folder = join(home, "skills", "ai-verify", "evals");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(home, key), "# Evals — an outdated page this binary no longer ships\n");
    const refusedText = `1 file(s) ai-eng no longer ships — removal refused by the filesystem (a read-only, locked or busy folder), retried by the next ai-eng update: ${key}. Make the folder writable, then run ai-eng update`;

    chmodSync(folder, 0o555);
    try {
      for (let pass = 0; pass < 2; pass += 1) expect(installCanon(VERSION)).toContain(`⚠ ${refusedText}`);
      const run = await doctor();
      expect(row(run, "canon")).toContain("▲");
      expect(detail(run, "canon")).toContain("1 stale (ai-eng update sweeps what ai-eng no longer ships)");
    } finally {
      chmodSync(folder, 0o755);
    }

    installCanon(VERSION);
    expect(existsSync(join(home, key))).toBe(false);
    expect(row(await doctor(), "canon")).toContain("✓");
  });

  test("an intact canon is ok; a skill of your own is named but not held against it", async () => {
    const { home } = healthy();
    let run = await doctor();
    expect(row(run, "canon")).toContain("✓");
    expect(detail(run, "canon")).toContain("0 drift · 0 missing");

    mkdirSync(join(home, "skills", "my-own-skill"), { recursive: true });
    writeFileSync(join(home, "skills", "my-own-skill", "SKILL.md"), "# somebody else's\n");
    run = await doctor();
    expect(row(run, "canon")).toContain("✓");
    expect(detail(run, "canon")).toContain("1 not ours (left alone)");
    expect(detail(run, "canon")).toContain("0 drift");
  });

  test("an edited skill drifts, and an extra in a shipped folder is stale", async () => {
    const { home } = healthy();
    mkdirSync(join(home, "skills", "my-own-skill"), { recursive: true });
    writeFileSync(join(home, "skills", "my-own-skill", "SKILL.md"), "# somebody else's\n");
    writeFileSync(join(home, "skills", "ai-debug", "SKILL.md"), "# edited by hand\n");
    let run = await doctor();
    expect(row(run, "canon")).toContain("▲");
    expect(detail(run, "canon")).toContain("1 drift");

    writeFileSync(join(home, "skills", "ai-debug", "orphan.md"), "a file this binary does not ship\n");
    run = await doctor();
    expect(row(run, "canon")).toContain("▲");
    expect(detail(run, "canon")).toContain("1 stale (ai-eng update sweeps what ai-eng no longer ships)");
    expect(detail(run, "canon")).toContain("1 not ours (left alone)");
  });

  test("F23: pages an install left before ownership was recorded are stale like any other, and the next install sweeps them", async () => {
    const { home } = healthy();
    // A v2.6.0 install: it shipped these pages and wrote no canon-owned.json.
    rmSync(join(home, "canon-owned.json"));
    const readme = "skills/ai-verify/evals/README.md";
    const catalog = "skills/ai-verify/evals/bug-catalog.md";
    mkdirSync(join(home, "skills", "ai-verify", "evals"), { recursive: true });
    writeFileSync(join(home, readme), "# Evals — test the reviewer, not just the code\n");
    writeFileSync(join(home, catalog), "# Bug catalog\n");

    let run = await doctor();
    expect(row(run, "canon")).toContain("▲");
    expect(detail(run, "canon")).toContain("2 stale");
    expect(row(run, "canon unproven")).toBe("(no row for canon unproven)");

    expect(installCanon(VERSION)).toContain(`✓ swept 2 path(s) this binary no longer ships: ${catalog}, ${readme}`);
    expect(existsSync(join(home, "skills", "ai-verify", "evals"))).toBe(false);
    run = await doctor();
    expect(row(run, "canon")).toContain("✓");
  });

  test("the full installed skill inventory is verified despite a legacy pack filter", async () => {
    const legacyConfig = `${GOVERNED}\n[canon]\npacks = ["triage"]\n`;
    const { home } = healthy(legacyConfig);
    const sourceSkills = join(import.meta.dir, "..", "skills");
    const expectedSkillNames = readdirSync(sourceSkills, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(sourceSkills, entry.name, "SKILL.md")))
      .map((entry) => entry.name)
      .sort();
    const installedSkillNames = readdirSync(join(home, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(home, "skills", entry.name, "SKILL.md")))
      .map((entry) => entry.name)
      .sort();
    expect(installedSkillNames).toEqual(expectedSkillNames);

    const run = await doctor();
    const expectedFiles = shippedCanonFileCount();
    expect(detail(run, "canon")).toBe(`${expectedFiles}/${expectedFiles} files verified · 0 drift · 0 missing`);
    expect(row(run, "canon")).toContain("✓");
  });

  // A legacy pack list once narrowed what doctor looked at: a skill outside it could be
  // gone and the canon row still read green. Every shape the old key took must be ignored.
  test.each([
    ["absent", ""],
    ["empty", "\n[canon]\npacks = []\n"],
    ["partial", '\n[canon]\npacks = ["ai-debug"]\n'],
    ["an unknown pack name", '\n[canon]\npacks = ["no-such-pack"]\n'],
    ["not a list", '\n[canon]\npacks = "everything"\n'],
  ])("a skill missing outside the legacy pack list (%s) is still reported missing", async (_shape, legacy) => {
    const { home } = healthy(`${GOVERNED}${legacy}`);
    rmSync(join(home, "skills", "ai-verify", "SKILL.md"));

    const run = await doctor();
    const expectedFiles = shippedCanonFileCount();
    expect(detail(run, "canon")).toBe(`${expectedFiles - 1}/${expectedFiles} files verified · 0 drift · 1 missing`);
    expect(row(run, "canon")).toContain("▲");
    expect(row(run, "config.toml")).toContain("✓");
  });

  test("assets: a matching lock is ok, a stale one names both versions, no lock and no version warn", async () => {
    const { root } = sandbox();
    const lock = join(root, ".ai-engineering", "ai-eng.lock");

    writeFileSync(lock, lockText({ version: VERSION, assets: {} }));
    let run = await doctor();
    expect(row(run, "assets")).toContain("✓");
    expect(detail(run, "assets")).toBe(`installed by ${VERSION}`);

    writeFileSync(lock, lockText({ version: "0.0.1", assets: {} }));
    run = await doctor();
    expect(row(run, "assets")).toContain("▲");
    expect(detail(run, "assets")).toBe(`binary ${VERSION} · files installed by 0.0.1 → ai-eng update`);

    writeFileSync(lock, "# no version here\n[assets]\n");
    run = await doctor();
    expect(detail(run, "assets")).toBe("lock has no version — run ai-eng update");

    rmSync(lock);
    run = await doctor();
    expect(row(run, "assets")).toContain("▲");
    expect(detail(run, "assets")).toBe("no ai-eng.lock — governance files were never (re)installed: run ai-eng init");
  });

  test("machine state: a downgrade warns, a changed definition names the host, unchanged is ok", async () => {
    const { home } = sandbox();
    const state = join(home, "machine.json");

    writeFileSync(state, JSON.stringify({ version: "99.0.0", carriers: { "claude-code": "deadbeef" } }));
    let run = await doctor();
    expect(row(run, "machine state")).toContain("▲");
    expect(detail(run, "machine state")).toContain("a DOWNGRADE");

    writeFileSync(state, JSON.stringify({ version: VERSION, carriers: { "claude-code": "deadbeef" } }));
    run = await doctor();
    expect(detail(run, "machine state")).toBe(`carrier definition changed since ${VERSION}: claude-code → ai-eng update`);

    // A version that differs as a string but not segment by segment is not newer.
    writeFileSync(state, JSON.stringify({ version: `${VERSION}.0`, carriers: { "claude-code": "deadbeef" } }));
    run = await doctor();
    expect(detail(run, "machine state")).toBe(`carrier definition changed since ${VERSION}.0: claude-code → ai-eng update`);

    const shipped = carrierFiles("claude-code")!;
    writeFileSync(state, JSON.stringify({ version: VERSION, carriers: { "claude-code": carrierDefinition(shipped.main) } }));
    run = await doctor();
    expect(row(run, "machine state")).toContain("✓");
    expect(detail(run, "machine state")).toBe(`carriers written by ${VERSION} · definitions unchanged`);
  });

  test("F18: machine state held by a lock or left under a claim name is named, never read as no state", async () => {
    const { home } = sandbox();
    const state = join(home, "machine.json");
    const recorded = JSON.stringify({ version: VERSION, carriers: { "claude-code": carrierDefinition(carrierFiles("claude-code")!.main) } });
    writeFileSync(state, recorded);
    const lock = join(home, ".machine.json.lock");
    writeFileSync(lock, JSON.stringify({ pid: 1, hostname: "another-host", startedAt: "2026-01-01T00:00:00.000Z" }));
    let run = await doctor();
    expect(row(run, "machine state")).toContain("▲");
    expect(detail(run, "machine state")).toBe(
      `${lock} — held by another ai-eng run, one on another host, or one this run cannot prove has stopped; machine state left untouched. If no ai-eng run is using this home, delete ${lock} and run again`,
    );

    rmSync(lock);
    rmSync(state);
    const claim = join(home, ".machine.json.4242.abcdef012345.claim");
    writeFileSync(claim, recorded);
    run = await doctor();
    expect(row(run, "machine state")).toContain("▲");
    expect(detail(run, "machine state")).toBe(
      `machine.json is missing; an interrupted ai-eng run left its previous contents at ${claim} — move the right copy back to machine.json by hand; machine state left untouched`,
    );
  });
});

/** Whether a spelling the row printed names a folder the test already holds. Windows answers
 *  one directory with two names — the short 8.3 one (`RUNNER~1`) and the long one — and
 *  `realpathSync` turns neither into the other, so comparing resolved spellings failed there
 *  while the row named the right folder. A probe written under the folder and looked up
 *  through the spelling asks the filesystem, which is what "names that folder" means on
 *  every platform. */
function namesFolder(spelling: string, folder: string): boolean {
  const probe = ".ai-eng-doctor-probe";
  writeFileSync(join(folder, probe), "");
  try {
    return existsSync(join(spelling, probe));
  } finally {
    rmSync(join(folder, probe), { force: true });
  }
}

describe("doctor · the git floor", () => {
  test("the three marker shims plus a working gitleaks are ok", async () => {
    const { root } = sandbox();
    writeFloor(root);
    gitleaks(0);
    const run = await doctor();
    expect(row(run, "git floor")).toContain("✓");
    expect(detail(run, "git floor")).toBe("marker hooks in .git/hooks/ · gitleaks present");
  });

  test("missing shims FAIL; shims without gitleaks only WARN", async () => {
    const { root } = sandbox();
    let run = await doctor();
    expect(row(run, "git floor")).toContain("✗");
    expect(detail(run, "git floor")).toBe("marker hooks missing from .git/hooks/ — run ai-eng init");
    expect(run.code).toBe(2);

    writeFloor(root);
    gitleaks(1);
    run = await doctor();
    expect(row(run, "git floor")).toContain("▲");
    expect(detail(run, "git floor")).toBe(`marker hooks in .git/hooks/ · gitleaks MISSING (HARD FAIL) — Install it: ${gitleaksInstallHint()}`);
  });

  // doctor called this gitleaks present and reported no problem, while every commit was refused.
  // It answers `version` and knows no `dir`, like the 8.16.0 that Ubuntu and Debian package.
  test("a gitleaks too old to scan is a WARN that says how to update it", async () => {
    const { root } = sandbox();
    writeFloor(root);
    const dir = tempDir("ai-eng-doc-bin-");
    writeFakeCommand(dir, "gitleaks", { exitCode: 0, stdout: "8.16.0", whenFirstArg: "version" });
    process.env.PATH = `${dir}${delimiter}${ORIGINAL.path}`;
    const run = await doctor();
    expect(row(run, "git floor")).toContain("▲");
    expect(detail(run, "git floor")).toBe(
      `marker hooks in .git/hooks/ · gitleaks is too old (8.16.0): update it to 8.19.1 or newer (HARD FAIL) — ${gitleaksInstallHint()}`,
    );
  });

  test("the row names the folder git reads, not .git/hooks/, under a custom core.hooksPath", async () => {
    const { root } = sandbox();
    gitleaks(0);
    expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
    expect(spawnSync("git", ["config", "core.hooksPath", "custom-hooks"], { cwd: root }).status).toBe(0);
    let run = await doctor();
    expect(detail(run, "git floor")).toBe(
      "marker hooks missing from custom-hooks/ — core.hooksPath is yours (custom-hooks): " +
        "unset it with git config --unset core.hooksPath and run ai-eng init, or call the ai-eng shim from your own hook",
    );

    const outside = tempDir("ai-eng-doc-hookspath-");
    expect(spawnSync("git", ["config", "core.hooksPath", outside], { cwd: root }).status).toBe(0);
    run = await doctor();
    // A hookspath outside the repo is named in full, and the row promises the folder git
    // reads — so compare the folders, not their spelling: git, the filesystem and Windows
    // each resolve a temp path their own way (/var is /private/var on macOS).
    const shown = detail(run, "git floor").slice("marker hooks missing from ".length).split(" — ")[0]!;
    expect(detail(run, "git floor")).not.toContain(".git/hooks/");
    expect(namesFolder(shown.replace(/\/$/, ""), outside)).toBe(true);
  });

  test("from a linked worktree the repair runs init where the shared hooks folder lives", async () => {
    const home = tempDir("ai-eng-doc-home-");
    const main = tempDir("ai-eng-doc-main-");
    const wt = tempDir("ai-eng-doc-wt-");
    process.env.AI_ENG_HOME = home;
    const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });
    expect(git(main, "init", "-q").status).toBe(0);
    // A machine-wide init.templateDir can seed the floor into a fresh repo; this world is
    // one where init never ran, so the shims go.
    for (const name of FLOOR_HOOKS) rmSync(join(main, ".git", "hooks", name), { force: true });
    mkdirSync(join(main, ".ai-engineering"), { recursive: true });
    writeFileSync(join(main, ".ai-engineering", "config.toml"), GOVERNED);
    writeFileSync(join(main, "seed.txt"), "seed\n");
    commit(main, "seed");
    rmSync(wt, { recursive: true, force: true });
    expect(git(main, "worktree", "add", "-b", "lane", wt, "HEAD").status).toBe(0);
    gitleaks(0);
    const ownsMain = (text: string): void => {
      expect(namesFolder(text, main)).toBe(true);
    };

    let run = await doctor({ cwd: wt });
    expect(row(run, "git floor")).toContain("✗");
    const [shown, repair] = detail(run, "git floor").split(" — ");
    expect(namesFolder(shown!.replace("marker hooks missing from ", "").replace(/\/$/, ""), join(main, ".git", "hooks"))).toBe(true);
    expect(repair!.startsWith("run ai-eng init in the main checkout at ")).toBe(true);
    ownsMain(repair!.slice("run ai-eng init in the main checkout at ".length));

    const custom = tempDir("ai-eng-doc-wt-hooks-");
    expect(git(wt, "config", "core.hooksPath", custom).status).toBe(0);
    run = await doctor({ cwd: wt });
    const scoped = detail(run, "git floor").split(" — ")[1]!;
    expect(scoped).toContain("unset it with git config --unset core.hooksPath and run ai-eng init in the main checkout at ");
    const named = /the main checkout at (.+?), or call the ai-eng shim from your own hook$/.exec(scoped);
    expect(named).not.toBeNull();
    ownsMain(named![1]!);
  });
});

  test("a core.hooksPath from the environment is not sent to a local unset", async () => {
    const { root } = sandbox();
    gitleaks(0);
    expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
    const outside = tempDir("ai-eng-doc-env-hookspath-");
    process.env["GIT_CONFIG_COUNT"] = "1";
    process.env["GIT_CONFIG_KEY_0"] = "core.hooksPath";
    process.env["GIT_CONFIG_VALUE_0"] = outside;
    try {
      const run = await doctor();
      // git reads the value out of the environment, so the repair has to be the one that
      // reaches it: `git config --unset` without a scope would leave this value in place.
      expect(detail(run, "git floor")).toContain(
        ", environment): drop the GIT_CONFIG_COUNT override from the environment and run ai-eng init",
      );
      expect(detail(run, "git floor")).not.toContain("git config --unset");
    } finally {
      delete process.env["GIT_CONFIG_COUNT"];
      delete process.env["GIT_CONFIG_KEY_0"];
      delete process.env["GIT_CONFIG_VALUE_0"];
    }
  });

describe("doctor · receipts and overrides", () => {
  test("doctor opens its frame before reusing one raw receipt summary", async () => {
    sandbox();
    const events: string[] = [];
    const originalSummary = receiptsModule.summarizeReceipts;
    const summarize = spyOn(receiptsModule, "summarizeReceipts").mockImplementation((dir) => {
      events.push("summary");
      return originalSummary(dir);
    });
    const frame = spyOn(uiModule, "frame").mockImplementation(() => {
      events.push("frame");
    });

    // A spy on a module export outlives the file: in one `bun test` process the
    // next suite's frame() would stay this silent stub (the mutation dry run on Linux).
    try {
      await doctor();

      expect(summarize).toHaveBeenCalledTimes(1);
      expect(events.slice(0, 2)).toEqual(["frame", "summary"]);
    } finally {
      summarize.mockRestore();
      frame.mockRestore();
    }
  });

  test("receipts under the ceiling are ok; a slow one warns with the p95 that says so", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    writeFileSync(join(receipts, "fast.json"), receipt(2, "allow"));
    let run = await doctor();
    expect(row(run, "receipts")).toContain("✓");
    expect(detail(run, "receipts")).toMatch(/^last 14d: 2 runs · 0 denies · p50 \d+ms · p95 \d+ms \(ceiling 50\)$/);

    writeFileSync(join(receipts, "slow.json"), receipt(400, "deny"));
    run = await doctor();
    expect(row(run, "receipts")).toContain("▲");
    expect(detail(run, "receipts")).toMatch(/^last 14d: 4 runs · 1 denies · p50 \d+ms · p95 400ms \(ceiling 50\) · refused by chain 1$/);
  });

  // Intent: refusals are counted, and the call doctor makes to test the chain is not one.
  test("doctor run again and again counts no refusal and no repeat of its own", async () => {
    sandbox();
    await doctor();
    await doctor();
    const run = await doctor();
    expect(detail(run, "chain test")).toContain("DENY");
    expect(detail(run, "receipts")).toMatch(/^last 14d: 3 runs · 0 denies · p50 \d+ms · p95 \d+ms \(ceiling 50\)$/);
  });

  test("deviation: the receipts row WARNs with the spike named when 7-day denies pass 3x the prior week", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString();
    // A real baseline: last week happened, with one deny in the prior 7-day window.
    // The raw trail, not a summary file: the rule's baseline must be something the
    // adversary cannot rewrite (audit run-1 F1).
    writeFileSync(join(receipts, "p1.json"), denyReceipt("injection", day(9)));
    writeFileSync(join(receipts, "p2.json"), allowReceipt(day(9)));
    for (let i = 0; i < 4; i++) writeFileSync(join(receipts, `d${i}.json`), denyReceipt("injection"));
    const run = await doctor();
    expect(row(run, "receipts")).toContain("▲");
    // The fixture's 4: the call doctor makes to test the chain is refused too, and is not one of them.
    expect(detail(run, "receipts")).toContain("spike 4 vs 1 the week before (injection)");
  });

  test("deviation: a forged summary.json can neither silence nor fake the spike the way receipts can", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString();
    writeFileSync(join(receipts, "p1.json"), denyReceipt("injection", day(9)));
    for (let i = 0; i < 4; i++) writeFileSync(join(receipts, `d${i}.json`), denyReceipt("injection"));
    // The old attack: inflate the prior window in the aggregate the rule read.
    writeFileSync(join(receipts, "summary.json"), JSON.stringify({ daily: { [day(9).slice(0, 10)]: { runs: 5, denies: 100_000_000 } } }));
    let run = await doctor();
    expect(detail(run, "receipts")).toContain("spike"); // summary.json is not the baseline
    // And it cannot manufacture a spike either: empty today + giant string in summary.
    rmSync(join(receipts, "summary.json"));
    for (const f of ["p1.json", "d0.json", "d1.json", "d2.json", "d3.json"]) rmSync(join(receipts, f), { force: true });
    writeFileSync(join(receipts, "summary.json"), JSON.stringify({ daily: { [day(3).slice(0, 10)]: { runs: 0, denies: "999999" } } }));
    run = await doctor();
    expect(detail(run, "receipts")).not.toContain("spike"); // only the chain's own receipts count
  });

  test("the receipts line strips forged control bytes from attacker-written receipt keys", async () => {
    // Build a minimal governed repo with a receipt — no sandbox(), no process.chdir().
    // doctorMain({ cwd }) passes cwd to runChecks which passes it to repoRoot.
    const root = tempDir("ai-eng-canary-");
    mkdirSync(join(root, ".git", "hooks"), { recursive: true });
    mkdirSync(join(root, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(root, ".ai-engineering", "config.toml"), GOVERNED);
    writeFileSync(join(root, ".ai-engineering", "receipts", "x.json"), JSON.stringify({
      schema: "urn:ai-eng:receipt:2", operation_id: "deadbe01", event: "PreToolUse", surface: "claude-code",
      tool: "Write", guards: { ran: [], denied_by: "no-verify\n│  ✗ CANARY-injected-row" },
      outcome: "deny", latency_ms: 1, ts: new Date().toISOString(),
    }));
    const chunks: string[] = [];
    const stdout = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      chunks.push(String(chunk));
      return true;
    }) as never);
    const log = spyOn(console, "log").mockImplementation(((...args: unknown[]) => {
      chunks.push(`${args.map(String).join(" ")}\n`);
    }) as never);
    try {
      await doctorMain({ cwd: root });
      const out = plain(chunks.join(""));
      const canary = out.split("\n").filter((l) => l.includes("CANARY-injected-row"));
      expect(canary.length).toBe(1);
      expect(canary[0]).toContain("receipts ·");
    } finally {
      stdout.mockRestore();
      log.mockRestore();
    }
  });

  test("repeats: the ledger count rides the line, and forged shapes coerce to zero not NaN", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    writeFileSync(join(receipts, "denies.json"), JSON.stringify({
      a: { n: 3, last_seen: new Date().toISOString() },
      b: { n: "999", last_seen: new Date().toISOString() },
      c: { n: {}, last_seen: new Date().toISOString() },
    }));
    const run = await doctor();
    expect(detail(run, "receipts")).toContain("repeats 2"); // only the well-formed entry counts
  });

  test("no prior series means the deviation rule is silent: a repo that never collected still reports ok", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    writeFileSync(join(receipts, "d0.json"), denyReceipt("injection"));
    const run = await doctor();
    expect(row(run, "receipts")).toContain("✓");
    expect(detail(run, "receipts")).not.toContain("spike");
  });

  test("friction: reports denies per 1000 and false positives, and warns when a 50% deny rate or any false positive appears", async () => {
    const { root } = sandbox();
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    // 20 calls, 0 denies -> 0/1000 ok.
    for (let i = 0; i < 20; i++) writeFileSync(join(receipts, `a${i}.json`), allowReceipt());
    let run = await doctor();
    expect(row(run, "friction")).toContain("✓");
    expect(detail(run, "friction")).toBe("0 denies/1000 (0/20 calls · 0 false positives)");

    // Add 20 denies -> 20/40 = 500/1000 (50% deny rate) -> WARN, never passes silently.
    for (let i = 0; i < 20; i++) writeFileSync(join(receipts, `d${i}.json`), denyReceipt("injection"));
    run = await doctor();
    expect(row(run, "friction")).toContain("▲");
    expect(detail(run, "friction")).toBe("500 denies/1000 (20/40 calls · 0 false positives) · over budget (50/1000, 0 false positives)");

    // Reset to low deny rate (1/21 = 48/1000) BUT marked as false_positive -> still WARN.
    for (let i = 0; i < 20; i++) rmSync(join(receipts, `d${i}.json`), { force: true });
    writeFileSync(join(receipts, "fp0.json"), JSON.stringify({
      schema: "urn:ai-eng:receipt:2",
      operation_id: "fp000001",
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Read",
      guards: { ran: ["injection"], denied_by: "injection" },
      latency_ms: 2,
      outcome: "deny",
      false_positive: true,
      ts: new Date().toISOString(),
    }));
    run = await doctor();
    expect(row(run, "friction")).toContain("▲");
    expect(detail(run, "friction")).toBe("48 denies/1000 (1/21 calls · 1 false positives) · over budget (50/1000, 0 false positives)");
  });
  function denyReceipt(by: string, ts = new Date().toISOString()): string {
    return JSON.stringify({
      schema: "urn:ai-eng:receipt:2",
      operation_id: "deny0001",
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: [by], denied_by: by },
      latency_ms: 2,
      outcome: "deny",
      ts,
    });
  }

  function allowReceipt(ts = new Date().toISOString()): string {
    return JSON.stringify({
      schema: "urn:ai-eng:receipt:2", operation_id: "allow01", event: "PreToolUse", surface: "claude-code",
      tool: "Bash", guards: { ran: [], denied_by: null }, latency_ms: 2, outcome: "allow", ts,
    });
  }
  test("overrides: none is ok, and active, dateless and expired entries are each named", async () => {
    const { home, root } = sandbox();
    writeFileSync(join(root, "AGENTS.md"), agentsMd(6, 20));
    writeFloor(root);
    gitleaks(0);
    shipClaudeCarrier(home);
    let run = await doctor();
    expect(row(run, "overrides")).toContain("✓");
    expect(detail(run, "overrides")).toBe("none active");

    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const past = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    writeFileSync(
      join(root, ".ai-engineering", "overrides.toml"),
      [
        "[[guard.off]]",
        'name = "no-verify"',
        'reason = "migration window"',
        `until = "${future}"`,
        "",
        "[[guard.off]]",
        'name = "main-branch"',
        'reason = "long refactor"',
        "",
        "[[guard.off]]",
        'name = "injection"',
        'reason = "old exception"',
        `until = "${past}"`,
        "",
      ].join("\n"),
    );
    run = await doctor();
    expect(row(run, "overrides")).toContain("▲");
    expect(detail(run, "overrides")).toContain("no-verify — migration window (expires in ");
    expect(detail(run, "overrides")).toContain("main-branch — long refactor (refused: no until date — add an until)");
    expect(detail(run, "overrides")).toContain(`injection — expired ${past} → remove it from .ai-engineering/overrides.toml`);
    expect(run.code).toBe(0);
  });
});

describe("doctor · arch", () => {
  test("no code yet is fine; code with no layer rules points at the skill that proposes them (D-014)", async () => {
    const { root } = sandbox();
    let run = await doctor();
    expect(row(run, "arch")).toContain("✓");
    expect(detail(run, "arch")).toBe("no code yet — layer rules come once there is");

    // A flat Go module is code too: no src/ needed.
    writeFileSync(join(root, "go.mod"), "module example.com/x\n");
    run = await doctor();
    expect(row(run, "arch")).toContain("▲");
    expect(detail(run, "arch")).toBe("no layer rules — run /ai-refresh-project to propose them");
  });

  test("each language's standard tool holds the rules, and an empty legacy file holds none", async () => {
    const { root } = sandbox();
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, ".ai-engineering", "arch.rules.json"), '{"layers": {}, "rules": []}');
    expect(detail(await doctor(), "arch")).toBe("no layer rules — run /ai-refresh-project to propose them");

    writeFileSync(join(root, ".golangci.yml"), "linters:\n  enable: [govet]\n");
    expect(detail(await doctor(), "arch")).toBe("no layer rules — run /ai-refresh-project to propose them");
    writeFileSync(join(root, ".golangci.yml"), "linters:\n  enable: [depguard]\n");
    expect(detail(await doctor(), "arch")).toBe("layer rules in .golangci.yml");
    rmSync(join(root, ".golangci.yml"));

    writeFileSync(join(root, "pyproject.toml"), "[tool.importlinter]\nroot_package = \"app\"\n");
    expect(detail(await doctor(), "arch")).toBe("layer rules in pyproject.toml");
    rmSync(join(root, "pyproject.toml"));

    writeFileSync(join(root, ".ai-engineering", "arch.rules.json"), '{"layers": {"cli": "src/cli/**"}, "rules": [{"from": "cli"}]}');
    const run = await doctor();
    expect(row(run, "arch")).toContain("✓");
    expect(detail(run, "arch")).toBe("layer rules in .ai-engineering/arch.rules.json");
  });
});

describe("doctor · the web floor", () => {
  test("a page switches the floor on by detection, and the row names the evidence", async () => {
    const { root } = sandbox();
    let run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { start: "next start" } }));
    run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).toBe("a page by detection (next in package.json) — the a11y CI job runs the published engine, measuring the app its `start` script serves");

    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { react: "19.0.0" } }));
    run = await doctor();
    expect(detail(run, "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { start: "node server.js" } }));
    run = await doctor();
    expect(detail(run, "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    writeFileSync(join(root, "index.html"), "<!doctype html>\n");
    run = await doctor();
    expect(detail(run, "web floor")).toBe("a page by detection (index.html) — the a11y CI job runs the published engine, measuring the app its `start` script serves");
    rmSync(join(root, "index.html"));

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { "web:floor": "web-floor --dir docs" } }));
    run = await doctor();
    expect(detail(run, "web floor")).toBe("a page by detection (web:floor in package.json) — the a11y CI job runs web:floor");

    rmSync(join(root, "package.json"));
    writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "https://staging.example.com/" }));
    run = await doctor();
    expect(detail(run, "web floor")).toBe(
      "a page by detection (a reachable base in web-floor.config.json) — the a11y CI job runs the published engine, measuring the routes `web-floor.config.json` declares",
    );
  });

  test("doctor is green exactly when the generated job has a page to measure", async () => {
    const floorScratch: string[] = [];
    try {
      const { root: servedApp } = sandbox();
      writeFileSync(join(servedApp, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { start: "bun server.ts" } }));
      for (const [path, content] of Object.entries(SERVED_APP)) writeFileSync(join(servedApp, path), content);
      const served = runFloorStep("github-actions", servedApp, floorScratch);
      expect(served.status, served.stderr).toBe(0);
      expect(row(await doctor(), "web floor")).toContain("✓");

      const { root: library } = sandbox();
      writeFileSync(join(library, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { build: "echo built" } }));
      const jobs = (Bun.YAML.parse(gateOf("github-actions", library)) as { jobs: Record<string, unknown> }).jobs;
      expect(Object.keys(jobs)).not.toContain("a11y");
      const run = await doctor();
      expect(row(run, "web floor")).toContain("▲");
      expect(detail(run, "web floor")).toContain("cannot confirm the job has a page to measure");
    } finally {
      for (const dir of floorScratch) rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a framework template, a site's own config and a stack the job cannot measure are no page", async () => {
    const { root } = sandbox();
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "index.html"), "<!doctype html>\n");
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    rmSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "hugo.toml"), "baseURL = '/'" + "\n");
    mkdirSync(join(root, "content"));
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    rmSync(join(root, "hugo.toml"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { nuxt: "4.0.0" }, scripts: { build: "nuxt build" } }));
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");
  });

  test("a page the job cannot reach is a warning that names the gap the job will report", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { build: "next build" } }));
    const run = await doctor();
    expect(row(run, "web floor")).toContain("▲");
    expect(detail(run, "web floor")).toBe(
      "a page by detection (next in package.json), but doctor cannot confirm the job has a page to measure: no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, no reachable base URL in web-floor.config.json, and no start script it can serve — a start script counts only alongside a framework or a page. Declare the script that measures the pages, or the start script that serves them",
    );

    writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ storageState: ".auth/state.json" }));
    expect(detail(await doctor(), "web floor")).toContain("cannot confirm the job has a page to measure");

    writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "http://127.0.0.1:4399/" }));
    expect(detail(await doctor(), "web floor")).toContain("cannot confirm the job has a page to measure");

    writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "https://staging.example.com/" }));
    expect(detail(await doctor(), "web floor")).toBe(
      "a page by detection (next in package.json) — the a11y CI job runs the published engine, measuring the routes `web-floor.config.json` declares",
    );
  });

  test("a site generator whose own build writes the pages is a page doctor can confirm", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { astro: "5.0.0" }, scripts: { build: "astro build" } }));
    const run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).toBe("a page by detection (astro in package.json) — the a11y CI job runs the published engine, measuring the pages its build writes where the job looks");

    writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { astro: "5.0.0" }, scripts: { preview: "astro preview" } }));
    expect(detail(await doctor(), "web floor")).toBe(
      "a page by detection (astro in package.json), but doctor cannot confirm the job has a page to measure: no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, no reachable base URL in web-floor.config.json, and no start script it can serve — a start script counts only alongside a framework or a page. Declare the script that measures the pages, or the start script that serves them",
    );
  });

  test("a base set in a module config is a warning, because doctor never runs project code", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { build: "next build" } }));
    for (const name of ["web-floor.config.ts", "web-floor.config.js", "web-floor.config.mjs"]) {
      writeFileSync(join(root, name), 'export default { base: "https://staging.example.com/" };\n');
      const run = await doctor();
      expect(row(run, "web floor")).toContain("▲");
      expect(detail(run, "web floor")).toBe(
        "a page by detection (next in package.json), but doctor cannot confirm the job has a page to measure: a module config it does not run may set a base, and there is no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, and no start script it can serve — a start script counts only alongside a framework or a page",
      );
      rmSync(join(root, name));
    }

    rmSync(join(root, "package.json"));
    writeFileSync(join(root, "web-floor.config.ts"), 'export default { base: "https://staging.example.com/" };\n');
    const alone = await doctor();
    expect(row(alone, "web floor")).toContain("▲");
    expect(detail(alone, "web floor")).toBe(
      "a page by detection (web-floor.config.ts), but doctor cannot confirm the job has a page to measure: a module config it does not run may set a base, and there is no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, and no start script it can serve — a start script counts only alongside a framework or a page",
    );
  });

  test("an app's public folder is its static assets, not a built site", async () => {
    const { root } = sandbox();
    gitInit(root);
    mkdirSync(join(root, "public"));
    writeFileSync(join(root, "public", "404.html"), "<!doctype html>\n");
    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { build: "esbuild app/javascript/application.js --bundle" } }));
    spawnSync("git", ["-C", root, "add", "-A"], { encoding: "utf8" });
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node test.js" } }));
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    rmSync(join(root, "package.json"));
    expect(detail(await doctor(), "web floor")).toBe("a page by detection (public/404.html) — the a11y CI job runs the published engine, measuring the built pages git tracks");
  });

  test("an index.html at the root is the page, and the project's own script runs the floor", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "index.html"), "<!doctype html>\n");
    let run = await doctor();
    expect(detail(run, "web floor")).toBe("a page by detection (index.html) — the a11y CI job runs the published engine, measuring the root `index.html`");

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { "web:floor": "web-floor --dir ." } }));
    run = await doctor();
    expect(detail(run, "web floor")).toBe("a page by detection (index.html) — the a11y CI job runs web:floor");
  });

  test("a floor config overrides the engine and takes nothing away", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"] }));
    let run = await doctor();
    expect(row(run, "web floor")).toContain("\u25b2");
    expect(detail(run, "web floor")).toContain("declares a floor, but nothing here gives the job a page to open");

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { start: "node server.js" } }));
    run = await doctor();
    expect(row(run, "web floor")).toContain("\u25b2");
    expect(detail(run, "web floor")).not.toContain("start");
    rmSync(join(root, "package.json"));

    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { "web:floor": "web-floor" } }));
    run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).toBe(
      "a page by detection (next in package.json) — the a11y CI job runs web:floor, with web-floor.config.* as the override",
    );
  });

  test("a config the engine cannot load is not an override either", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { start: "next start" } }));
    writeFileSync(join(root, "web-floor.config.json.example"), "{}");
    const run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).not.toContain("override");
  });

  test("a site's own config selects nothing, and only a built site git tracks is measured", async () => {
    const { root } = sandbox();
    gitInit(root);
    for (const [config, content] of [
      ["hugo.toml", "baseURL = '/'" + "\n"],
      ["_config.yml", "title: site" + "\n"],
      ["config.toml", "baseURL = '/'" + "\n"],
    ] as const) {
      mkdirSync(join(root, "content"), { recursive: true });
      writeFileSync(join(root, config), content);
      expect(detail(await doctor(), "web floor"), config).toBe("no page to measure — the floor arrives with a web UI");
      rmSync(join(root, config));
    }
    rmSync(join(root, "content"), { recursive: true });

    mkdirSync(join(root, "_site", "about"), { recursive: true });
    writeFileSync(join(root, "_site", "about", "index.html"), "<!doctype html>\n");
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");

    spawnSync("git", ["-C", root, "add", "_site"], { encoding: "utf8" });
    expect(detail(await doctor(), "web floor")).toBe("a page by detection (_site/about/index.html) — the a11y CI job runs the published engine, measuring the built pages git tracks");
  });

  test("a storage state tracked by git warns whatever selects the job", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "16.4.2" }, scripts: { "web:floor": "web-floor" } }));
    writeFileSync(
      join(root, "web-floor.config.json"),
      JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"], storageState: ".auth/state.json" }),
    );
    mkdirSync(join(root, ".auth"));
    writeFileSync(join(root, ".auth", "state.json"), "{}");
    writeFileSync(join(root, ".gitignore"), ".auth/\n");
    gitInit(root);

    let run = await doctor();
    expect(row(run, "web floor")).toContain("\u2713");
    expect(detail(run, "web floor")).toContain("web-floor.config.* as the override");

    spawnSync("git", ["-C", root, "add", "-f", ".auth/state.json"], { encoding: "utf8" });
    commit(root, "track the session cookies by mistake");
    run = await doctor();
    expect(row(run, "web floor")).toContain("\u25b2");
    expect(detail(run, "web floor")).toContain("tracked by git");
    expect(detail(run, "web floor")).toContain(".auth/state.json");

    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { "web:floor": "web-floor" } }));
    run = await doctor();
    expect(row(run, "web floor")).toContain("▲");
    expect(detail(run, "web floor")).toContain("tracked by git");
    expect(detail(run, "web floor")).toContain(".auth/state.json");
  });

  test("a repository that renders nothing is held to nothing", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { express: "4.21.2" }, scripts: { test: "node test.js" } }));
    expect(detail(await doctor(), "web floor")).toBe("no page to measure — the floor arrives with a web UI");
  });
});

describe("doctor · surface carriers", () => {
  test("a core machine carrier missing is a FAIL; the bytes this binary ships are ok", async () => {
    const { home } = sandbox();
    let run = await doctor();
    expect(row(run, "surface claude-code")).toContain("✗");
    expect(detail(run, "surface claude-code")).toBe("machine carrier ~/.claude/settings.json missing → ai-eng update · enforced");
    expect(run.code).toBe(2);

    shipClaudeCarrier(home);
    run = await doctor();
    expect(row(run, "surface claude-code")).toContain("✓");
    expect(detail(run, "surface claude-code")).toBe("machine carrier ~/.claude/settings.json carries the ai-eng entries · enforced");
  });

  // Intent: a guard that breaks lets the action run (D-029), so the row proves the killed hook
  // left no verdict, and warns about a settings file that would still stop every action.
  test("the kill test kills a running Claude Code hook and reports that the action runs", async () => {
    healthy();
    const mark = join(tempDir("ai-eng-doc-kill-"), "started");
    if (process.platform !== "win32") blockingHook(mark);
    const run = await doctor();
    expect(row(run, "kill test")).toContain("✓");
    if (process.platform === "win32") {
      expect(detail(run, "kill test")).toBe("the Windows line answers an error when the guard cannot start (1 under PowerShell, 127 in Git Bash), and Claude Code runs the action · the kill itself is a live-host follow-up");
      return;
    }
    expect(readFileSync(mark, "utf8")).toBe("started\n");
    expect(detail(run, "kill test")).toBe("killed ai-eng chain PreToolUse mid-call → no verdict · Claude Code runs the action");
  });

  test("a hook that dies before the kill is a warning that names the recovery", async () => {
    healthy();
    if (process.platform === "win32") return;
    hookStandIn("exit 127");
    const run = await doctor();
    expect(row(run, "kill test")).toContain("▲");
    expect(detail(run, "kill test")).toBe(
      "the PreToolUse hook exited 127 before the kill, so nothing checks a tool call → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json",
    );
    expect(run.code).toBe(0);
  });

  test("an older settings file that blocks on a crash is a warning that names the fix, not a failure", async () => {
    healthy();
    const settings = JSON.parse(carrierFiles("claude-code")!.main) as { hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>> };
    for (const matcher of settings.hooks["PreToolUse"]!) for (const hook of matcher.hooks) hook["onFailure"] = "block";
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    writeFileSync(carrierPath(placement), `${JSON.stringify(settings, null, 2)}\n`);

    const run = await doctor();
    expect(row(run, "kill test")).toContain("▲");
    expect(detail(run, "kill test")).toBe(
      "a guard that breaks would stop every action (an older settings file: the PreToolUse hook says onFailure: block) → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json",
    );
    expect(run.code).toBe(0);
  });

  test("a settings file with the PreToolUse line gone warns that the guard is missing, never green", async () => {
    healthy();
    const settings = JSON.parse(carrierFiles("claude-code")!.main) as { hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>> };
    settings.hooks["PreToolUse"] = [];
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    writeFileSync(carrierPath(placement), `${JSON.stringify(settings, null, 2)}\n`);

    const run = await doctor();
    expect(row(run, "kill test")).toContain("▲");
    expect(detail(run, "kill test")).toBe(
      "the ai-eng PreToolUse hook is missing from ~/.claude/settings.json, so every tool call goes unguarded → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json",
    );
    expect(run.code).toBe(0);
  });

  test("a hook of your own that only mentions ai-eng is neither counted nor run", async () => {
    healthy();
    // Nothing of ours in the PreToolUse event, and one line of the user's that wraps our
    // command: the guard is missing, and doctor neither runs that line nor reads it as ours.
    const settings = JSON.parse(carrierFiles("claude-code")!.main) as { hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>> };
    settings.hooks["PreToolUse"] = [{ hooks: [{ type: "command", command: "my-wrapper.sh -- ai-eng chain PreToolUse", timeout: 5 }] }];
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    writeFileSync(carrierPath(placement), `${JSON.stringify(settings, null, 2)}\n`);

    const run = await doctor();
    expect(detail(run, "kill test")).toContain("the ai-eng PreToolUse hook is missing from ~/.claude/settings.json");
  });

  test("a settings file with no ai-eng hook at all still warns that the guard is gone", async () => {
    healthy();
    // The recovery this change names is to remove our entries: doctor must then say the guard
    // is gone, not drop the row and leave the change looking installed.
    const settings = JSON.parse(carrierFiles("claude-code")!.main) as { hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>> };
    for (const event of Object.keys(settings.hooks)) settings.hooks[event] = [];
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    writeFileSync(carrierPath(placement), `${JSON.stringify(settings, null, 2)}\n`);

    const run = await doctor();
    expect(row(run, "kill test")).toContain("▲");
    expect(detail(run, "kill test")).toBe(
      "the ai-eng PreToolUse hook is missing from ~/.claude/settings.json, so every tool call goes unguarded → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json",
    );
    expect(run.code).toBe(0);
  });

  test("a settings file that does not parse warns, never vanishes", async () => {
    healthy();
    // A hand-edit Claude Code cannot read is a file nothing guards: the row says so instead of
    // printing nothing and leaving the surface row's text probe to look green.
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    writeFileSync(carrierPath(placement), '{ "hooks": { "PreToolUse": [ }\n');

    const run = await doctor();
    expect(row(run, "kill test")).toContain("▲");
    expect(detail(run, "kill test")).toBe(
      "~/.claude/settings.json cannot be read as settings, so no ai-eng guard is in the host's hands → run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json",
    );
    expect(run.code).toBe(0);
  });

  test("a repo that does not use Claude Code has no kill test row", async () => {
    sandbox('[surfaces]\nenabled = ["cursor"]\n');
    const run = await doctor();
    expect(run.out).not.toContain("kill test");
  });

  test("agy is reported advisory, never enforced, and its row closes with the marker", async () => {
    sandbox('[surfaces]\nenabled = ["agy"]\n');
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "agy")!)!;
    expect(placement.path).toBe(".gemini/config/hooks.json");
    mkdirSync(dirname(carrierPath(placement)), { recursive: true });
    writeFileSync(carrierPath(placement), carrierFiles("agy")!.main);

    const run = await doctor({ verbose: true });
    const line = detail(run, "surface agy");
    // The carrier is checked like any other, then the note explains, then the verdict: the
    // marker is the last thing on the row, so a 900-character caveat cannot bury it.
    expect(line.startsWith("machine carrier ~/.gemini/config/hooks.json carries the ai-eng entries")).toBe(true);
    expect(line).toContain("declared advisory, and refused by init and config");
    expect(line.endsWith("advisory")).toBe(true);
    expect(line).not.toContain("enforced");
  });

  test("a machine carrier that calls a shim no longer on PATH is named (npm swapped for bun)", async () => {
    const { home } = sandbox('[surfaces]\nenabled = ["claude-code"]\n');
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    mkdirSync(join(home, ".claude"), { recursive: true });
    const shimDir = tempDir("ai-eng-doc-shim-");
    const previousPath = process.env.PATH;
    try {
      writeFileSync(carrierPath(placement), withLauncher(embeddedTemplate("settings.claude.json.tpl"), "ai-eng.exe", true));
      process.env.PATH = shimDir;
      // No ai-eng on PATH at all: not this check's finding.
      let run = await doctor();
      expect(detail(run, "surface claude-code")).not.toContain("not on PATH");

      // The other install's shim is what this PATH runs now.
      writeFileSync(join(shimDir, process.platform === "win32" ? "ai-eng.cmd" : "ai-eng"), "");
      run = await doctor();
      expect(row(run, "surface claude-code")).toContain("▲");
      expect(detail(run, "surface claude-code")).toContain("calls ai-eng.exe, which is not on PATH");

      writeFileSync(join(shimDir, "ai-eng.exe"), "");
      run = await doctor();
      expect(detail(run, "surface claude-code")).not.toContain("not on PATH");
    } finally {
      process.env.PATH = previousPath;
    }
  });

  // POSIX only: Windows hook lines keep the shim (adapters.ts hookLauncher).
  test.skipIf(process.platform === "win32")("a machine carrier that calls the packaged binary is ours, and warns when stale or gone", async () => {
    const { home } = sandbox('[surfaces]\nenabled = ["claude-code"]\n');
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "claude-code")!)!;
    mkdirSync(join(home, ".claude"), { recursive: true });
    const prebuilt = join(tempDir("ai-eng-doc-npm-"), "prebuilt");
    mkdirSync(prebuilt, { recursive: true });
    const binary = join(prebuilt, "ai-eng-linux-x64");
    const stamp = join(prebuilt, "BUILD-VERSION-ai-eng-linux-x64");
    writeFileSync(binary, "");
    writeFileSync(stamp, `${VERSION}\n`);
    writeFileSync(carrierPath(placement), withLauncher(embeddedTemplate("settings.claude.json.tpl"), `'${binary}'`, true));

    let run = await doctor();
    expect(detail(run, "surface claude-code")).toContain("carries the ai-eng entries");
    expect(detail(run, "surface claude-code")).not.toContain("no longer exists");
    expect(detail(run, "surface claude-code")).not.toContain("stamped");

    // A pinned binary left over from an older version (for instance an npx cache copy) stays on disk while drifting.
    writeFileSync(stamp, "0.0.0\n");
    run = await doctor();
    expect(row(run, "surface claude-code")).toContain("▲");
    expect(detail(run, "surface claude-code")).toContain(`calls ${binary}, stamped 0.0.0 instead of ${VERSION} → ai-eng update`);

    // `npm uninstall` or a cache clean takes the binary with it; the carrier still names it.
    rmSync(prebuilt, { recursive: true, force: true });
    run = await doctor();
    expect(row(run, "surface claude-code")).toContain("▲");
    expect(detail(run, "surface claude-code")).toContain(`calls ${binary}, which no longer exists → ai-eng update`);
  });

  test("a module carrier resolves through its agent dir, drifts on other bytes and matches its own", async () => {
    const agentDir = tempDir("ai-eng-doc-agentdir-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    sandbox('[surfaces]\nenabled = ["oh-my-pi"]\n');
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "oh-my-pi")!)!;
    const files = carrierFiles("oh-my-pi")!;
    const entry = carrierPath(placement);
    const chain = carrierPath(placement, placement.chain!);
    expect(entry.startsWith(agentDir)).toBe(true);
    mkdirSync(join(agentDir, "hooks", "pre"), { recursive: true });

    writeFileSync(entry, "# not what this binary ships\n");
    let run = await doctor();
    expect(row(run, "surface oh-my-pi")).toContain("▲");
    expect(detail(run, "surface oh-my-pi")).toBe("machine carrier ~/.omp/agent/hooks/pre/ai-eng.ts is NOT the one this binary ships → ai-eng update · enforced");

    writeFileSync(entry, files.main);
    writeFileSync(chain, files.chain!);
    run = await doctor();
    expect(row(run, "surface oh-my-pi")).toContain("✓");
    expect(detail(run, "surface oh-my-pi")).toBe("machine carrier ~/.omp/agent/hooks/pre/ai-eng.ts matches the binary · enforced");
  });

  test("a repo carrier is required for cursor, a warning for copilot with two carriers, and absent for zed", async () => {
    const { root } = sandbox('[surfaces]\nenabled = ["cursor", "copilot-cli", "zed"]\n');
    cursorAgent(CURSOR_OWN_CLI);
    let run = await doctor();
    expect(row(run, "surface cursor")).toContain("✗");
    expect(detail(run, "surface cursor")).toContain("repo carrier .cursor/hooks.json missing → ai-eng update");
    expect(row(run, "surface copilot-cli")).toContain("▲");
    expect(detail(run, "surface copilot-cli")).toContain("machine carrier ~/.copilot/hooks/ai-eng.json missing → ai-eng update");
    expect(detail(run, "surface copilot-cli")).toContain("repo carrier .github/hooks/ai-eng.json missing → ai-eng update");
    // The note is a paragraph with sources: a status row stays one line without --verbose.
    expect(detail(run, "surface copilot-cli")).not.toContain("the CLI and VS Code share");
    // The row closes with its verdict mark, so the note cannot sit between the reader and it.
    expect(detail(run, "surface copilot-cli").endsWith("enforced")).toBe(true);
    expect(row(run, "surface zed")).toContain("✓");
    expect(detail(run, "surface zed")).toContain("no carrier: guard wiring is not implemented for this host");
    expect(run.code).toBe(2);

    // --verbose adds it: the note says VS Code shares this surface's hook files, so nobody wires it twice.
    run = await doctor({ verbose: true });
    expect(detail(run, "surface copilot-cli")).toContain("the CLI and VS Code share — the same hook files");

    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, ".cursor", "hooks.json"), "{}");
    run = await doctor();
    expect(row(run, "surface cursor")).toContain("✓");
    expect(detail(run, "surface cursor")).toBe("repo carrier .cursor/hooks.json present · enforced");
  });

  /** A repo with Cursor's hook file in place, on a machine whose `cursor-agent` is Grok Build. */
  function grokBuildSandbox(): { home: string; root: string } {
    const box = sandbox('[surfaces]\nenabled = ["cursor"]\n');
    cursorAgent(GROK_BUILD_CLI);
    mkdirSync(join(box.root, ".cursor"), { recursive: true });
    writeFileSync(join(box.root, ".cursor", "hooks.json"), carrierFiles("cursor", "repo")!.main);
    return box;
  }

  test("a cursor-agent that is Grok Build fails the cursor row until its own hook file is there", async () => {
    const { home } = grokBuildSandbox();
    const run = await doctor();
    expect(row(run, "surface cursor")).toContain("✗");
    expect(detail(run, "surface cursor")).toBe(
      "machine carrier ~/.grok/hooks/ai-eng.json missing → ai-eng update · repo carrier .cursor/hooks.json present · cursor-agent on PATH is Grok Build 2.0.13, which runs ~/.grok/hooks/ai-eng.json and not Cursor's hook file · NOT enforced on this cursor-agent",
    );

    mkdirSync(join(home, ".grok", "hooks"), { recursive: true });
    writeFileSync(join(home, ".grok", "hooks", "ai-eng.json"), carrierFiles("cursor")!.main);
    const installed = await doctor();
    expect(row(installed, "surface cursor")).toContain("✓");
    expect(detail(installed, "surface cursor")).toBe(
      "machine carrier ~/.grok/hooks/ai-eng.json carries the ai-eng entries · repo carrier .cursor/hooks.json present · cursor-agent on PATH is Grok Build 2.0.13, which runs ~/.grok/hooks/ai-eng.json and not Cursor's hook file; an interactive session runs it once you trust the folder · enforced",
    );
  });

  test("a Grok hook file without the ai-eng entries is not enforcement", async () => {
    const { home } = grokBuildSandbox();
    mkdirSync(join(home, ".grok", "hooks"), { recursive: true });
    writeFileSync(join(home, ".grok", "hooks", "ai-eng.json"), "{}");
    const run = await doctor();
    expect(row(run, "surface cursor")).toContain("▲");
    expect(detail(run, "surface cursor")).toContain("machine carrier ~/.grok/hooks/ai-eng.json has no ai-eng entries → ai-eng update");
    expect(detail(run, "surface cursor").endsWith("NOT enforced on this cursor-agent")).toBe(true);
  });

  test("a Grok hook file that lost its Stop entry is not enforcement", async () => {
    const { home } = grokBuildSandbox();
    const file = JSON.parse(carrierFiles("cursor")!.main) as { hooks: Record<string, unknown> };
    delete file.hooks["Stop"];
    mkdirSync(join(home, ".grok", "hooks"), { recursive: true });
    writeFileSync(join(home, ".grok", "hooks", "ai-eng.json"), JSON.stringify(file));
    const run = await doctor();
    expect(row(run, "surface cursor")).toContain("▲");
    expect(detail(run, "surface cursor")).toContain("machine carrier ~/.grok/hooks/ai-eng.json is missing some ai-eng entries → ai-eng update");
    expect(detail(run, "surface cursor").endsWith("NOT enforced on this cursor-agent")).toBe(true);
  });

  test("a missing repo carrier still fails the cursor row when cursor-agent is Grok Build", async () => {
    const { home } = sandbox('[surfaces]\nenabled = ["cursor"]\n');
    cursorAgent(GROK_BUILD_CLI);
    mkdirSync(join(home, ".grok", "hooks"), { recursive: true });
    writeFileSync(join(home, ".grok", "hooks", "ai-eng.json"), carrierFiles("cursor")!.main);
    const run = await doctor();
    expect(row(run, "surface cursor")).toContain("✗");
    expect(detail(run, "surface cursor")).toContain("repo carrier .cursor/hooks.json missing → ai-eng update");
  });
});

describe("doctor · behaviors", () => {
  test("none declared is ok, a frontmatter that does not match its folder FAILs", async () => {
    const { root } = sandbox();
    let run = await doctor();
    expect(row(run, "behaviors")).toContain("✓");
    expect(detail(run, "behaviors")).toBe("no behaviors declared");

    const dir = join(root, ".agents", "behaviors", "verify-before-yield");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "BEHAVIOR.md"), "---\nname: wrong-name\ndescription: A behavior.\n---\nbody\n");
    run = await doctor();
    expect(row(run, "behaviors")).toContain("✗");
    expect(detail(run, "behaviors")).toBe("verify-before-yield: name=wrong-name ≠ folder verify-before-yield");
    expect(run.code).toBe(2);

    const other = join(root, ".agents", "behaviors", "no-frontmatter");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "BEHAVIOR.md"), "no frontmatter here\n");
    run = await doctor();
    expect(detail(run, "behaviors")).toContain("no-frontmatter: no frontmatter");

    writeFileSync(join(dir, "BEHAVIOR.md"), "---\nname: verify-before-yield\ndescription: A behavior.\n---\nbody\n");
    rmSync(other, { recursive: true, force: true });
    run = await doctor();
    expect(row(run, "behaviors")).toContain("✓");
    expect(detail(run, "behaviors")).toBe("frontmatter ok");
  });
});

describe("doctor --gc", () => {
  test("an empty repo collects nothing, and outside a repo it says there is no repo", async () => {
    sandbox();
    let run = await doctor({ gc: true });
    expect(run.code).toBe(0);
    expect(run.out).toContain("gc: nothing to collect");

    const bare = tempDir("ai-eng-doc-bare-");
    process.env.AI_ENG_HOME = tempDir("ai-eng-doc-home-");
    process.chdir(bare);
    run = await doctor({ gc: true });
    expect(run.code).toBe(0);
    expect(run.out).toContain("no repo: nothing to collect");
  });

  test("receipts past their ttl are aggregated into summary.json and deleted", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nreceipts_ttl = "30d"\n`);
    const receipts = join(root, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    const stale = join(receipts, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json");
    const fresh = join(receipts, "fresh.json");
    writeFileSync(stale, receipt(12, "allow"));
    writeFileSync(fresh, receipt(9, "allow"));
    const old = new Date(Date.now() - 60 * 86_400_000);
    utimesSync(stale, old, old);

    const run = await doctor({ gc: true });
    expect(run.out).toContain("receipts: 1 aggregated into summary.json and deleted (ttl 30d)");
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    const summary = JSON.parse(readFileSync(join(receipts, "summary.json"), "utf8")) as { total: number; gc?: unknown };
    expect(summary.total).toBe(2);
    expect(typeof summary.gc).toBe("string");
  });

  test("a receipts folder that is a link is named in a warning and nothing at its target is deleted", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nreceipts_ttl = "0d"\n`);
    const outside = tempDir("ai-eng-doc-outside-");
    const stale = join(outside, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json");
    writeFileSync(stale, receipt(12, "allow"));
    const old = new Date(Date.now() - 60 * 86_400_000);
    utimesSync(stale, old, old);
    symlinkSync(outside, join(root, ".ai-engineering", "receipts"), "dir");

    const run = await doctor({ gc: true });

    expect(run.code).toBe(0);
    expect(run.out).toContain("⚠ receipts: .ai-engineering/receipts is a link or resolves outside the repository — retention skipped, nothing deleted");
    expect(readdirSync(outside)).toEqual(["2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json"]);
    expect(readFileSync(stale, "utf8")).toBe(receipt(12, "allow"));
  });

  test("old artifacts are archived in git, cited ones stay, a full folder is flagged", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nmax_files = 1\nkeep_runs = 5\nolder_than = "90d"\n`);
    const ai = join(root, ".ai-engineering");
    mkdirSync(join(ai, "research"), { recursive: true });
    writeFileSync(join(ai, "research", "001-old.html"), "<html>old</html>");
    writeFileSync(join(ai, "research", "002-cited.html"), "<html>cited</html>");
    writeFileSync(join(root, "DECISIONS.md"), "D-002 cites research/002-cited.html.\n");
    for (let n = 1; n <= 6; n += 1) {
      mkdirSync(join(ai, "security", `run-${n}`), { recursive: true });
      writeFileSync(join(ai, "security", `run-${n}`, "findings.json"), "{}");
    }
    gitInit(root);
    commit(root, "old", { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });
    mkdirSync(join(ai, "reports"), { recursive: true });
    for (const name of ["a.md", "b.md", "c.md"]) writeFileSync(join(ai, "reports", name), "young\n");
    commit(root, "young");

    const run = await doctor({ gc: true });
    expect(run.out).toContain("research/: archived 1 in git and deleted (research/001-old.html)");
    expect(run.out).toContain("research/: 1 cited by a permanent governor — immune");
    expect(run.out).toContain("reports/: 3 > max_files=1 — review before the next pass");
    expect(run.out).toContain("security/: archived 1 in git and deleted (keeping the last 5)");
    expect(existsSync(join(ai, "research", "001-old.html"))).toBe(false);
    expect(existsSync(join(ai, "research", "002-cited.html"))).toBe(true);
    expect(existsSync(join(ai, "security", "run-1"))).toBe(false);
    expect(existsSync(join(ai, "security", "run-6"))).toBe(true);
  });

  test("security gc orders runs by number: with 12 runs and keep_runs 10, run-1 and run-2 die, run-10 survives", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nkeep_runs = 10\nolder_than = "0d"\n`);
    const ai = join(root, ".ai-engineering");
    for (let n = 1; n <= 12; n += 1) {
      mkdirSync(join(ai, "security", `run-${n}`), { recursive: true });
      writeFileSync(join(ai, "security", `run-${n}`, "findings.json"), "{}");
    }
    gitInit(root);
    commit(root, "runs", { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });

    const run = await doctor({ gc: true });

    // Lexicographic order would kill run-10/11/12 (they sort before run-2) — the newest, exactly backwards.
    expect(run.out).toContain("✓ security/: archived 2 in git and deleted (keeping the last 10)");
    for (let n = 1; n <= 12; n += 1) {
      expect(existsSync(join(ai, "security", `run-${n}`))).toBe(n > 2);
    }
  });

  test("a directory inside a gc folder is named in a warning and left alone, not unlinked", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nolder_than = "0d"\n`);
    const ai = join(root, ".ai-engineering");
    mkdirSync(join(ai, "research", "012-bundle"), { recursive: true });
    writeFileSync(join(ai, "research", "012-bundle", "index.html"), "<html>bundle</html>");
    gitInit(root);
    commit(root, "bundle", { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });

    const run = await doctor({ gc: true });

    // git tracks what is inside the directory, so the verdict is "collect" — the unlink used to throw EISDIR.
    expect(run.out).toContain("⚠ research/: 1 entries are not plain files — left alone (012-bundle)");
    expect(existsSync(join(ai, "research", "012-bundle", "index.html"))).toBe(true);
  });

  test("the verdict cache keeps the last week and old retention claims go; today's claim stays", async () => {
    const { root, home } = sandbox();
    const cache = join(root, ".ai-engineering", "cache");
    mkdirSync(join(cache, "verdicts"), { recursive: true });
    const stale = join(cache, "verdicts", "a".repeat(32) + ".json");
    const fresh = join(cache, "verdicts", "b".repeat(32) + ".json");
    const liveStale = join(home, "cache", "verdicts", "d".repeat(32) + ".json");
    mkdirSync(join(liveStale, ".."), { recursive: true });
    writeFileSync(stale, "{}");
    writeFileSync(fresh, "{}");
    writeFileSync(liveStale, "{}");
    const old = new Date(Date.now() - 8 * 86_400_000);
    utimesSync(stale, old, old);
    utimesSync(liveStale, old, old);
    const today = `receipts-retention-${new Date().toISOString().slice(0, 10)}`;
    writeFileSync(join(cache, "receipts-retention-2026-01-01"), "");
    writeFileSync(join(cache, today), "");
    // A link in the cache is never followed or removed.
    const outside = tempDir("ai-eng-doc-verdict-outside-");
    writeFileSync(join(outside, "keep.json"), "{}");
    symlinkSync(join(outside, "keep.json"), join(cache, "verdicts", "c".repeat(32) + ".json"));

    const run = await doctor({ gc: true });
    expect(run.out).toContain("✓ cache/verdicts/: 2 older than 7 days deleted");
    expect(run.out).toContain("✓ cache/: 1 old retention claim deleted");
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(liveStale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(join(cache, "receipts-retention-2026-01-01"))).toBe(false);
    expect(existsSync(join(cache, today))).toBe(true);
    expect(existsSync(join(outside, "keep.json"))).toBe(true);
  });

  test("workflow leftovers git already holds go past older_than, in every subfolder; cited and untracked stay", async () => {
    const { root } = sandbox(`${GOVERNED}\n[gc]\nolder_than = "90d"\n`);
    const workflow = join(root, ".ai-engineering", "workflow");
    mkdirSync(join(workflow, "test-plans"), { recursive: true });
    mkdirSync(join(workflow, "features", "old-feature"), { recursive: true });
    writeFileSync(join(workflow, "test-plans", "old-plan.json"), "{}");
    writeFileSync(join(workflow, "test-plans", "cited-plan.json"), "{}");
    writeFileSync(join(workflow, "features", "old-feature", "brainstorm.html"), "<html></html>");
    writeFileSync(join(root, "DECISIONS.md"), "D-007 keeps cited-plan.json.\n");
    gitInit(root);
    commit(root, "old", { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });
    const young = join(workflow, "test-plans", "young.json");
    writeFileSync(young, "{}");
    commit(root, "young");
    // Old on disk, never committed: git has no copy to fall back on.
    const untracked = join(workflow, "test-plans", "untracked.json");
    writeFileSync(untracked, "{}");
    const longAgo = new Date(Date.now() - 400 * 86_400_000);
    utimesSync(untracked, longAgo, longAgo);

    const run = await doctor({ gc: true });
    expect(run.out).toContain("✓ workflow/: archived 2 in git and deleted (workflow/features/old-feature/brainstorm.html, workflow/test-plans/old-plan.json)");
    expect(existsSync(join(workflow, "test-plans", "old-plan.json"))).toBe(false);
    expect(existsSync(join(workflow, "features", "old-feature"))).toBe(false); // emptied, so removed
    expect(existsSync(join(workflow, "test-plans", "cited-plan.json"))).toBe(true);
    expect(existsSync(young)).toBe(true);
    expect(existsSync(untracked)).toBe(true);
  });
});

describe("a half-installed module host is a report, not a crash", () => {
  test("a current entry with its chain bundle missing warns instead of rejecting", async () => {
    // The entry can be byte-perfect while the bundle beside it is gone — the state an
    // interrupted install leaves, and the state check 11 exists to name. It used to throw
    // ENOENT out of the read, so the whole health report died on the one host it had
    // something to say about.
    const agentDir = tempDir("ai-eng-doc-halfbundle-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    sandbox('[surfaces]\nenabled = ["oh-my-pi"]\n');
    const placement = machineCarrier(SURFACES.find((surface) => surface.id === "oh-my-pi")!)!;
    const files = carrierFiles("oh-my-pi")!;
    mkdirSync(join(agentDir, "hooks", "pre"), { recursive: true });
    writeFileSync(carrierPath(placement), files.main); // the bundle is deliberately absent

    const run = await doctor();

    // It reports at all — the read used to throw ENOENT out of doctorMain — and the row
    // it produced is the drift warning, not the crash.
    expect(run.out).toContain("surface oh-my-pi");
    expect(row(run, "surface oh-my-pi")).toContain("▲");
    expect(detail(run, "surface oh-my-pi")).toContain("is NOT the one this binary ships");
  });
});

describe("doctor · secrets allowlist against its recorded baseline", () => {
  test("the first look records the baseline from both allowlist files", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, ".gitleaksignore"), "# fixtures with fake values\n0b4827d003e5d1ae:.env:generic-api-key:1\n");
    writeFileSync(join(root, ".gitleaksrc.toml"), '[allowlist]\npaths = ["*.env", "tests/fixtures/**"]\n');

    const run = await doctor();

    expect(row(run, "secrets allowlist")).toContain("✓");
    expect(detail(run, "secrets allowlist")).toBe("baseline recorded (3 entries)");
    const baseline = readFileSync(join(root, ".ai-engineering", "allowlist-baseline.txt"), "utf8");
    expect(baseline).toContain("ignore:0b4827d003e5d1ae:.env:generic-api-key:1");
    expect(baseline).toContain("path:*.env");
    expect(baseline).toContain("path:tests/fixtures/**");
  });

  test("a widened allowlist warns naming the new entries; unchanged passes again", async () => {
    const { root } = sandbox();
    writeFileSync(join(root, ".gitleaksignore"), "0b4827d003e5d1ae:.env:generic-api-key:1\n");
    const recorded = await doctor();
    expect(detail(recorded, "secrets allowlist")).toBe("baseline recorded (1 entry)");

    // The two-commit bypass lives here: an entry the recorded baseline does not hold.
    writeFileSync(join(root, ".gitleaksignore"), "0b4827d003e5d1ae:.env:generic-api-key:1\n1111111111111111:.env.local:aws-access-key-id:2\n");
    const widened = await doctor();
    expect(row(widened, "secrets allowlist")).toContain("▲");
    expect(detail(widened, "secrets allowlist")).toContain("widened beyond the recorded baseline");
    expect(detail(widened, "secrets allowlist")).toContain("ignore:1111111111111111:.env.local:aws-access-key-id:2");
    expect(detail(widened, "secrets allowlist")).not.toContain("0b4827d0");

    // Narrowing back is never a warning.
    writeFileSync(join(root, ".gitleaksignore"), "0b4827d003e5d1ae:.env:generic-api-key:1\n");
    const steady = await doctor();
    expect(row(steady, "secrets allowlist")).toContain("✓");
    expect(detail(steady, "secrets allowlist")).toBe("1 entry matches the baseline");
  });

  test("a repo with no exemptions carries no row", async () => {
    sandbox();
    const run = await doctor();
    expect(row(run, "secrets allowlist")).toBe("(no row for secrets allowlist)");
  });
});
