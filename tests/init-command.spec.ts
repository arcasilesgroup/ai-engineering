// tests/init-command.spec.ts — behaviour gates for `ai-eng init`: the pure plan seams
// in src/commands/init-shared.ts and the two phases of initMain.
//
// Every claim here is observable: the exit code initMain returns, a file that now
// exists and its bytes, the global git config the floor wrote, and the lines a human
// reads. Prompt paths are driven through src/ui.ts's scriptedInput — the wrapper replays
// the pipe as keypress events, so a test feeds keys and synchronises on the prompt's own
// message appearing on stdout instead of guessing at timings.
//
// Sandbox: AI_ENG_HOME and PI_CODING_AGENT_DIR point into a mkdtemp() per test, so the
// canon, the machine carriers and — through template.ts's gitEnv — the global git config
// of the developer running the suite are never touched.

import { describe, test, expect, afterEach, afterAll, spyOn } from "bun:test";
import * as childProcess from "node:child_process";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { initMain } from "../src/commands/init.ts";
import { runChain } from "../src/chain/mod.ts";
import { repoRoot } from "../src/env.ts";
import {
  contractEntries,
  detectCommands,
  gitHookEntries,
  hasAdapter,
  planEntries,
  refuseLine,
  repoTemplateRoot,
  surfaceOptions,
} from "../src/commands/init-shared.ts";
import { parseLock, sha256 } from "../src/install.ts";
import { VERSION } from "../src/version.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";
import { usePrivateStdin } from "./fixtures/private-stdin.ts";
import { recordGitCommands } from "./fixtures/git-recorder.ts";

const cwdBefore = process.cwd();
const envBefore = snapshotSandboxEnv();
// The keys go through a stdin only this suite writes to: on the runner's real one, a stray
// byte from whatever launched `bun test` answers the open prompt (tests/fixtures/private-stdin.ts).
const stdin = usePrivateStdin();
const GIT_IDENTITY = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] as const;

process.env["NO_COLOR"] = "1";
process.env["CI"] = "1";
process.env["AI_ENG_NO_UPDATE_NOTICES"] = "1";

let sandbox: string | undefined;

/** A repo-shaped sandbox of its own and a machine of its own. Nothing outside it is
 *  written: AI_ENG_HOME redirects the canon and the carrier base, and template.ts puts
 *  the global git config under the same override — only while GIT_CONFIG_GLOBAL is
 *  unset, so the sandbox owns that variable too instead of writing to an inherited one. */
function sandboxed(): { cwd: string; machine: string } {
  sandbox = mkdtempSync(join(tmpdir(), "ai-eng-init-"));
  const cwd = join(sandbox, "project");
  const machine = join(sandbox, "machine");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(machine, { recursive: true });
  process.env["AI_ENG_HOME"] = machine;
  process.env["PI_CODING_AGENT_DIR"] = join(machine, "pi-agent");
  delete process.env["GIT_CONFIG_GLOBAL"];
  process.chdir(cwd);
  return { cwd, machine };
}

function gitIn(args: string[], cwd: string, env: Record<string, string> = {}): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return r.stdout ?? "";
}

const sleep = (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

/** Capture everything the frame writes. clack resolves `process.stdout` at call time,
 *  so patching its write is enough — and the patch is restored in `stop()`. */
function startCapture(): { chunks: string[]; stop: () => string } {
  const chunks: string[] = [];
  const out = process.stdout as unknown as { write: (chunk: unknown) => boolean };
  const original = out.write;
  out.write = (chunk: unknown) => {
    chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8"));
    return true;
  };
  let stopped = false;
  return {
    chunks,
    stop: () => {
      if (!stopped) {
        stopped = true;
        out.write = original;
      }
      return chunks.join("");
    },
  };
}

async function capture<T>(run: () => Promise<T>): Promise<{ result: T; out: string }> {
  const cap = startCapture();
  try {
    return { result: await run(), out: cap.stop() };
  } finally {
    cap.stop();
  }
}

/** A single word: clack wraps prompt text on spaces, so a short word is exactly the
 *  fragment that cannot be split across two lines. */
async function until(cap: { chunks: string[] }, fragment: string, ms = 3000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cap.chunks.join("").includes(fragment)) {
    if (Date.now() > deadline) throw new Error(`prompt "${fragment}" never appeared:\n${cap.chunks.join("")}`);
    await sleep(5);
  }
  await sleep(20); // the render that showed the message and the listener that reads the key are the same tick
}

/** Run initMain with no --yes, answering each prompt when it appears. */
async function driven(flags: Parameters<typeof initMain>[0], steps: Array<[string, string]>): Promise<{ result: number; out: string }> {
  const cap = startCapture();
  const run = initMain(flags);
  try {
    for (const [fragment, keys] of steps) {
      await until(cap, fragment);
      process.stdin.emit("data", Buffer.from(keys));
    }
    return { result: await run, out: cap.stop() };
  } finally {
    cap.stop();
  }
}

afterEach(() => {
  process.chdir(cwdBefore);
  restoreSandboxEnv(envBefore);
  for (const name of GIT_IDENTITY) delete process.env[name];
  // scriptedInput attaches one data listener per call; a suite that runs the verb a
  // dozen times would otherwise cross Node's cap of 10 and print a leak warning.
  process.stdin.removeAllListeners("data");
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
  sandbox = undefined;
});

afterAll(() => {
  stdin.restore();
});

const REPO_ROOT = resolve(import.meta.dir, "..");

function skillNames(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && existsSync(join(root, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
}

function filesBelow(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(path) : [path];
  });
}

type Execution = { command: string; args: string[]; cwd: string; isShell: boolean };

const INTERPRETERS = new Set(["sh", "bash", "zsh", "dash", "fish", "node", "bun", "bunx", "npx", "deno", "tsx", "python", "python3", "perl", "ruby", "pwsh", "powershell", "cmd", "env"]);

/** Every process the code under test starts, through node:child_process or Bun's own
 *  spawn, recorded and then run as asked. */
function recordExecutions(): { executions: Execution[]; restore: () => void } {
  const executions: Execution[] = [];
  const asStrings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  const optionsOf = (values: unknown[]): { cwd?: unknown; shell?: unknown } =>
    (values.find((value) => value !== null && typeof value === "object" && !Array.isArray(value)) ?? {}) as { cwd?: unknown; shell?: unknown };
  const recordNode = (command: unknown, rest: unknown[], isShellCommand: boolean) => {
    const options = optionsOf(rest);
    executions.push({
      command: String(command),
      args: asStrings(rest.find(Array.isArray)),
      cwd: typeof options.cwd === "string" ? options.cwd : process.cwd(),
      isShell: isShellCommand || Boolean(options.shell),
    });
  };
  const spies: Array<{ mockRestore: () => void }> = [];
  for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "fork"] as const) {
    const original = childProcess[name] as (...values: unknown[]) => unknown;
    spies.push(spyOn(childProcess, name).mockImplementation(((...values: unknown[]) => {
      recordNode(values[0], values.slice(1), false);
      return original(...values);
    }) as never));
  }
  for (const name of ["exec", "execSync"] as const) {
    const original = childProcess[name] as (...values: unknown[]) => unknown;
    spies.push(spyOn(childProcess, name).mockImplementation(((...values: unknown[]) => {
      recordNode(values[0], values.slice(1), true);
      return original(...values);
    }) as never));
  }
  for (const name of ["spawn", "spawnSync"] as const) {
    const original = Bun[name].bind(Bun) as (...values: unknown[]) => unknown;
    spies.push(spyOn(Bun, name).mockImplementation(((...values: unknown[]) => {
      const first = values[0] as { cmd?: unknown; cwd?: unknown } | unknown[];
      const command = Array.isArray(first) ? asStrings(first) : asStrings(first.cmd);
      const options = (Array.isArray(first) ? values[1] : first) as { cwd?: unknown } | undefined;
      executions.push({ command: command[0] ?? "", args: command.slice(1), cwd: typeof options?.cwd === "string" ? options.cwd : process.cwd(), isShell: false });
      return original(...values);
    }) as never));
  }
  return { executions, restore: () => { for (const spy of spies) spy.mockRestore(); } };
}

/** Proof that installing the canon ran nothing out of it: no started process names,
 *  or runs inside, the machine home, and none is a shell or an interpreter. */
function assertExecutedNothingFrom(machine: string, executions: Execution[]): void {
  const machinePaths = [machine, realpathSync(machine)];
  const isUnderMachine = (value: string) => machinePaths.some((path) => value === path || value.includes(`${path}/`));
  const touchingCanon = executions.filter((run) => [run.command, run.cwd, ...run.args].some(isUnderMachine));
  const interpreters = executions.filter((run) => run.isShell || run.command === process.execPath || INTERPRETERS.has(basename(run.command)));
  expect({ touchingCanon, interpreters }).toEqual({ touchingCanon: [], interpreters: [] });
}

/** The [canon].packs value as TOML itself reads it, or null when the document has none.
 *  Parsing instead of matching text means every layout TOML allows counts, so "writes no
 *  [canon].packs" cannot pass because the key was spelled in a shape a regex missed. */
function canonPacks(config: string): unknown[] | null {
  const document = Bun.TOML.parse(config) as Record<string, unknown>;
  const canon = document["canon"];
  if (typeof canon !== "object" || canon === null || !("packs" in canon)) return null;
  const packs: unknown = canon.packs;
  return Array.isArray(packs) ? packs : [packs];
}

/** The commands Cursor's hook file declares for one event, read as the JSON Cursor
 *  consumes: a hook spelled in another shape is not a hook that runs. */
function cursorHookCommands(cwd: string, event = "preToolUse"): string[] {
  const document = JSON.parse(readFileSync(join(cwd, ".cursor", "hooks.json"), "utf8")) as { hooks?: Record<string, unknown> };
  const entries = document.hooks?.[event];
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => (typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>)["command"] : undefined))
    .filter((command): command is string => typeof command === "string");
}

/** The [surfaces].enabled set the declaration itself reads, so a duplicate entry or a
 *  second [surfaces] table — which TOML rejects — cannot pass as the set a run asked for. */
function declaredSurfaces(cwd: string): string[] | null {
  const document = Bun.TOML.parse(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")) as Record<string, unknown>;
  const surfaces = document["surfaces"];
  if (typeof surfaces !== "object" || surfaces === null) return null;
  const enabled = (surfaces as Record<string, unknown>)["enabled"];
  return Array.isArray(enabled) ? enabled.filter((id): id is string => typeof id === "string") : null;
}

function assertCanon(home: string): void {
  const sourceSkills = join(REPO_ROOT, "skills");
  const installedSkills = join(home, "skills");
  const names = skillNames(sourceSkills);
  expect(names.length).toBeGreaterThan(0);
  expect(skillNames(installedSkills)).toEqual(names);
  for (const name of names) {
    const source = join(sourceSkills, name);
    const installed = join(installedSkills, name);
    for (const path of filesBelow(source).filter((file) => basename(file) !== ".DS_Store")) {
      expect(readFileSync(join(installed, relative(source, path)), "utf8")).toBe(readFileSync(path, "utf8"));
    }
  }

  const sourceAgents = join(REPO_ROOT, "agents");
  const installedAgents = join(home, "agents");
  const agentNames = readdirSync(sourceAgents).filter((name) => name.endsWith(".md")).sort();
  expect(existsSync(installedAgents)).toBe(true);
  expect(readdirSync(installedAgents).filter((name) => name.endsWith(".md")).sort()).toEqual(agentNames);
  for (const name of agentNames) {
    expect(readFileSync(join(installedAgents, name), "utf8")).toBe(readFileSync(join(sourceAgents, name), "utf8"));
  }
}

describe("init · the [canon].packs probe the no-pack assertions rely on", () => {
  const surfaces = '[surfaces]\nenabled = ["claude-code"]\n';
  for (const { layout, config } of [
    { layout: "standard table", config: `${surfaces}\n[canon]\npacks = ["triage", "review"]\n` },
    { layout: "standard table with spacing and a comment", config: `${surfaces}\n[canon]   # legacy\n  packs   =   [ "triage" , "review" ]  # chosen\n` },
    { layout: "inline table", config: `canon = { packs = ["triage", "review"] }\n${surfaces}` },
    { layout: "dotted key", config: `canon.packs = ["triage", "review"]\n${surfaces}` },
    { layout: "quoted dotted key", config: `"canon"."packs" = ["triage", "review"]\n${surfaces}` },
    { layout: "multiline array", config: `${surfaces}\n[canon]\npacks = [\n  "triage", # first\n  "review",\n]\n` },
    { layout: "CRLF line endings", config: `${surfaces}\n[canon]\npacks = ["triage", "review"]\n`.replaceAll("\n", "\r\n") },
  ]) {
    test(`detects [canon].packs in the ${layout} layout`, () => {
      expect(canonPacks(config)).toEqual(["triage", "review"]);
    });
  }

  test("detects an explicitly empty or non-array packs value, and reports only a truly absent key as null", () => {
    expect(canonPacks(`${surfaces}\n[canon]\npacks = []\n`)).toEqual([]);
    expect(canonPacks(`${surfaces}\n[canon]\npacks = "all"\n`)).toEqual(["all"]);
    expect(canonPacks(surfaces)).toBeNull();
    expect(canonPacks(`${surfaces}\n[canon]\n# packs = ["triage"]\n`)).toBeNull();
    expect(canonPacks(`${surfaces}\n[other]\npacks = ["triage"]\n`)).toBeNull();
  });
});

describe("init · the plan seams (src/commands/init-shared.ts)", () => {
  test("detectCommands reads the target tree", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-eng-py-"));
    try {
      writeFileSync(join(dir, "pyproject.toml"), "[project]\nname = \"sample\"\n");
      const line = detectCommands(dir);
      expect(line).toContain("pytest");
      expect(line).not.toContain("oxlint");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("repoTemplateRoot is this checkout, and detectCommands names its commands", () => {
    const root = repoTemplateRoot();
    expect(root).toBe(resolve(root));
    expect(existsSync(join(root, "package.json"))).toBe(true);
    expect(detectCommands()).toBe("typecheck: tsc --noEmit · lint: oxlint · test: bun test");
  });

  test("refuseLine names the reason and what the refusal costs", () => {
    const line = (reason: string) => refuseLine({ path: ".cursor/hooks.json", reason });
    expect(line("not-json")).toContain("not valid JSON");
    expect(line("reformat")).toContain("laid out in a style this installer would have to reformat");
    expect(line("not-object")).toContain("not a JSON object");
    for (const reason of ["not-json", "reformat", "not-object"]) {
      expect(line(reason)).toContain("⚠ .cursor/hooks.json — ");
      expect(line(reason)).toContain("left exactly as it is");
      expect(line(reason)).toContain("runs without guards");
    }
    // write-refused also covers a first create that never happened: nothing there to call ai-eng's.
    expect(line("write-refused")).toContain("nothing was written there, and the next ai-eng update retries it");
    expect(line("write-refused")).not.toContain("still ai-eng's");
  });

  test("gitHookEntries lands the three marker-managed shims in .git/hooks", () => {
    const entries = gitHookEntries();
    expect(entries.map((e) => e.path)).toEqual([".git/hooks/pre-commit", ".git/hooks/commit-msg", ".git/hooks/pre-push"]);
    for (const entry of entries) expect(entry.ours).toContain("ai-eng");
  });

  test("planEntries installs the floor and only the carriers read from the checkout", () => {
    const entries = planEntries(["claude-code", "cursor"], "github-actions");
    const paths = entries.map((e) => e.path);
    expect(paths).toContain(".ai-engineering/overrides.toml");
    expect(paths).not.toContain(".ai-engineering/arch.rules.json"); // layer rules live in the project's own tool (D-014)
    expect(paths).toContain(".ai-engineering/config.toml");
    expect(paths).toContain(".github/workflows/ai-eng-check.yml");
    expect(paths).toContain(".git/hooks/pre-commit");
    expect(paths).toContain(".cursor/hooks.json"); // repo-scoped carrier
    expect(paths).not.toContain(".claude/settings.json"); // machine-scoped: installMachineCarriers owns it
    expect(paths).not.toContain("AGENTS.md"); // contractEntries owns the contract, once

    const config = entries.find((e) => e.path === ".ai-engineering/config.toml");
    expect(config?.ours).toContain('enabled = ["claude-code", "cursor"]');
    // A settings file the user may already own goes in by marker, never whole.
    expect(entries.find((e) => e.path === ".cursor/hooks.json")?.merge).toBe(true);
    // A surface with nothing to enforce in the checkout adds no files at all.
    expect(planEntries(["zed"], "github-actions").map((e) => e.path)).toEqual(paths.filter((p) => p !== ".cursor/hooks.json"));
  });

  test("surfaceOptions offers only surfaces with an adapter behind them", () => {
    const options = surfaceOptions();
    const ids = options.map((s) => s.id);
    expect([...ids].sort()).toEqual(["claude-code", "codex", "copilot-cli", "cursor", "oh-my-pi", "opencode", "pi"]);
    expect(ids).not.toContain("zed"); // declared, but nothing generates for it
    for (const surface of options) expect(hasAdapter(surface.id)).toBe(true);
    expect(hasAdapter("zed")).toBe(false);
    expect(hasAdapter("nothing-by-that-name")).toBe(false);
  });

  test("contractEntries renders the contract files and leaves no placeholder behind", () => {
    const entries = contractEntries("2026-01-02");
    expect(entries.map((e) => e.path)).toEqual(["AGENTS.md", "DECISIONS.md", ".gitignore"]);
    const agents = entries[0]?.ours ?? "";
    expect(agents).toContain(`governed by {ai} Engineering (${VERSION})`);
    expect(agents).toContain("typecheck: tsc --noEmit");
    expect(agents).not.toContain("{{");
    const decisions = entries[1]?.ours ?? "";
    expect(decisions).toContain("Date: 2026-01-02");
    expect(decisions).toContain(VERSION);
    expect(decisions).not.toContain("{{");
    // The runtime state the chain creates must not dirty the user's git status.
    const gitignore = entries[2]?.ours ?? "";
    expect(gitignore).toContain(".DS_Store");
    expect(gitignore).toContain(".ai-engineering/receipts/");
    expect(gitignore).toContain(".ai-engineering/cache/");
    // Never ignore what ai-eng installs INTO the checkout.
    expect(gitignore).not.toContain(".github/");
    expect(gitignore).not.toContain(".cursor/");
  });
});


describe("init · initMain, phase 1 and phase 2", () => {
  test("--global installs the canon, leaves the repo alone, and a rerun is idempotent", async () => {
    const { cwd, machine: home } = sandboxed();
    const first = await capture(() => initMain({ yes: true, global: true }));
    expect(first.result).toBe(0);
    expect(existsSync(join(home, "skills"))).toBe(true);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false); // --global is the machine side only
    expect(first.out).toContain("global canon (the machine side)");

    // --global is the explicit ask, so a rerun re-installs: the point is that it stays
    // green and leaves the repo alone, not that it skips the work.
    const second = await capture(() => initMain({ yes: true, global: true }));
    expect(second.result).toBe(0);
    expect(existsSync(join(home, "skills"))).toBe(true);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
  });

  test("--yes in a bare folder creates the repo and leaves the whole contract for review", async () => {
    const { cwd, machine: home } = sandboxed();
    // OS droppings present before init stay ignored while project files await review.
    mkdirSync(join(cwd, "node_modules", "dep"), { recursive: true });
    writeFileSync(join(cwd, ".DS_Store"), "junk");
    writeFileSync(join(cwd, "node_modules", "dep", "index.js"), "junk");
    const globalConfig = join(home, "isolated-gitconfig");
    const globalConfigBefore = "[user]\n\tname = Isolated test\n";
    writeFileSync(globalConfig, globalConfigBefore);
    const machineSettings = join(home, ".claude", "settings.json");
    const machineSettingsBefore = '{\n  "user": "keep"\n}\n';
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(machineSettings, machineSettingsBefore);
    process.env["GIT_CONFIG_GLOBAL"] = globalConfig;
    for (const name of GIT_IDENTITY) process.env[name] = name === "GIT_AUTHOR_EMAIL" || name === "GIT_COMMITTER_EMAIL" ? "test@example.com" : "Test";
    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(existsSync(join(cwd, ".gitignore"))).toBe(true); // written once, like AGENTS.md
    expect(gitIn(["ls-files"], cwd)).not.toContain(".DS_Store");
    expect(gitIn(["ls-files"], cwd)).not.toContain("node_modules/dep/index.js");
    // The chain's runtime state, dropped after install, stays out of git status too.
    mkdirSync(join(cwd, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(cwd, ".ai-engineering", "receipts", "r.json"), "{}");
    const status = gitIn(["status", "--porcelain"], cwd);
    expect(status).toContain("?? AGENTS.md");
    expect(status).toContain("?? .ai-engineering/");
    expect(status).not.toContain(".DS_Store");
    expect(status).not.toContain("node_modules");
    expect(status).not.toContain("receipts");

    expect(existsSync(join(cwd, ".git"))).toBe(true); // it created the repo itself
    expect(gitIn(["rev-parse", "--verify", "HEAD"], cwd)).toBe("");
    expect(readFileSync(globalConfig, "utf8")).toBe(globalConfigBefore);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(true);
    const decisions = readFileSync(join(cwd, "DECISIONS.md"), "utf8");
    expect(decisions).toContain(`Date: ${new Date().toISOString().slice(0, 10)}`);
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");
    expect(config).toContain('enabled = ["claude-code"]');
    expect(canonPacks(config)).toBeNull();
    assertCanon(home);

    // Claude Code reads AGENTS.md natively now — no CLAUDE.md shim is written.
    expect(existsSync(join(cwd, "CLAUDE.md"))).toBe(false);

    // The lock is the ownership ledger: the floor and the carriers, never the contract.
    const lock = parseLock(readFileSync(join(cwd, ".ai-engineering", "ai-eng.lock"), "utf8"));
    expect(lock.version).toBe(VERSION);
    expect(Object.keys(lock.assets)).toContain(".git/hooks/pre-commit");
    expect(Object.keys(lock.assets)).not.toContain("AGENTS.md");

    // git silently ignores a hook that is not executable.
    for (const shim of ["pre-commit", "commit-msg", "pre-push"]) {
      const path = join(cwd, ".git", "hooks", shim);
      // Windows has no execute bit; Git for Windows runs a hook whatever its mode.
      if (process.platform !== "win32") expect(statSync(path).mode & 0o111).toBeGreaterThan(0);
      expect(readFileSync(path, "utf8")).toContain("ai-eng");
    }

    // The user's machine settings take our entries beside their own keys.
    expect(out).toContain("installed  ~/.claude/settings.json · machine carrier");
    const machineSettingsMerged = readFileSync(machineSettings, "utf8");
    expect(machineSettingsMerged).toMatch(/ai-eng(?:\.cmd|\.exe)? chain/);
    expect(machineSettingsMerged).not.toBe(machineSettingsBefore);
    for (const [key, value] of Object.entries(JSON.parse(machineSettingsBefore) as Record<string, unknown>)) {
      expect((JSON.parse(machineSettingsMerged) as Record<string, unknown>)[key]).toEqual(value);
    }
    expect(out).toContain("run /ai-refresh-project once there is code"); // layer rules are judgement (D-014)
  });

  test("init leaves the existing commit alone, spawns no commit, and leaves global config untouched", async () => {
    const { cwd, machine: home } = sandboxed();
    const globalConfig = join(home, "isolated-gitconfig");
    const globalConfigBefore = "[user]\n\tname = Isolated test\n";
    writeFileSync(globalConfig, globalConfigBefore);
    process.env["GIT_CONFIG_GLOBAL"] = globalConfig;

    gitIn(["init", "-q"], cwd);
    gitIn(["config", "user.name", "CP10 test"], cwd);
    gitIn(["config", "user.email", "cp10@example.com"], cwd);
    writeFileSync(join(cwd, "baseline.txt"), "review me\n");
    gitIn(["add", "baseline.txt"], cwd);
    gitIn(["commit", "-qm", "baseline"], cwd);

    const headBefore = gitIn(["rev-parse", "HEAD"], cwd).trim();
    const countBefore = gitIn(["rev-list", "--count", "HEAD"], cwd).trim();
    expect(headBefore).not.toBe("");
    const recorder = recordGitCommands(sandbox!);
    let result: number;
    try {
      result = (await capture(() => initMain({ yes: true }))).result;
    } finally {
      recorder.stop();
    }

    const commands = recorder.commands();
    expect({
      result,
      head: gitIn(["rev-parse", "HEAD"], cwd).trim(),
      commitCount: gitIn(["rev-list", "--count", "HEAD"], cwd).trim(),
      hasUncommittedChanges: gitIn(["status", "--porcelain"], cwd).trim().length > 0,
      spawnedCommit: commands.some((args) => /(^|\s)commit(\s|$)/.test(args)),
      spawnedNoVerify: commands.some((args) => /(^|\s)--no-verify(\s|$)/.test(args)),
      globalConfig: readFileSync(globalConfig, "utf8"),
    }).toEqual({
      result: 0,
      head: headBefore,
      commitCount: countBefore,
      hasUncommittedChanges: true,
      spawnedCommit: false,
      spawnedNoVerify: false,
      globalConfig: globalConfigBefore,
    });
  });

  test("a second --yes run hands off to update and never touches the contract", async () => {
    const { cwd } = sandboxed();
    expect(await initMain({ yes: true })).toBe(0);
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8");
    const decisions = readFileSync(join(cwd, "DECISIONS.md"), "utf8");

    // --surface naming exactly what is declared changes no setting, so the run is an update.
    const { result, out } = await capture(() => initMain({ yes: true, surface: ["claude-code"] }));
    expect(result).toBe(0);
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(agents);
    expect(readFileSync(join(cwd, "DECISIONS.md"), "utf8")).toBe(decisions);
    expect(out).toMatch(/nothing to sync|nothing written/); // the declared surfaces are already current or patches kept
  });

  test("in a declared subfolder of a governed repo, --yes creates no .git and keeps the declaration", async () => {
    const { cwd, machine } = sandboxed();
    mkdirSync(join(cwd, ".git"), { recursive: true });
    mkdirSync(join(cwd, ".ai-engineering"), { recursive: true });
    writeFileSync(join(cwd, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["cursor"]\n`);
    const app = join(cwd, "packages", "app");
    mkdirSync(join(app, ".ai-engineering"), { recursive: true });
    const declarationBytes = `[surfaces]\nenabled = ["claude-code"]\n`;
    writeFileSync(join(app, ".ai-engineering", "config.toml"), declarationBytes);
    process.chdir(app);

    expect(await initMain({ yes: true })).toBe(0);

    expect(existsSync(join(app, ".git"))).toBe(false);
    expect(repoRoot(app)).toBe(cwd);
    expect(existsSync(join(machine, "skills"))).toBe(true);
    expect(readFileSync(join(app, ".ai-engineering", "config.toml"), "utf8")).toBe(declarationBytes);
  });

  test("--yes in an undeclared subfolder creates a root that still answers to the host's stricter policy", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"), { recursive: true });
    mkdirSync(join(cwd, ".ai-engineering"), { recursive: true });
    writeFileSync(join(cwd, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "4444"\n\n[[guards.local_rules]]\nid = "no-deploy"\nname = "no deploy"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "forbidden-deploy"\naction = "block"\nrisk = 0.9\n`);
    const fresh = join(cwd, "packages", "fresh");
    mkdirSync(fresh, { recursive: true });
    process.chdir(fresh);

    expect(await initMain({ yes: true })).toBe(0);
    expect(existsSync(join(fresh, ".ai-engineering", "config.toml"))).toBe(true);
    expect(existsSync(join(fresh, ".git"))).toBe(true);

    const judged = (command: string) =>
      runChain({ tool_name: "Bash", tool_input: { command }, cwd: fresh, session_id: "init-subfolder-test" }, "PreToolUse", { surface: "claude-code", inProcess: true }).action;
    expect(judged("rm -rf /opt/foo")).toBe("deny");
    expect(judged("echo forbidden-deploy")).toBe("deny");
  });

  test("--yes --surface on a governed repo makes those hosts the declared set, with no question", async () => {
    const { cwd } = sandboxed();
    expect(await initMain({ yes: true })).toBe(0);
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8");

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["cursor"] }));
    expect(result).toBe(0);
    expect(declaredSurfaces(cwd)).toEqual(["cursor"]);
    expect(cursorHookCommands(cwd)).toContain("ai-eng chain PreToolUse --surface cursor");
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(agents);
    expect(out).toContain("Surfaces changed");
  });

  test("--yes keeps an AGENTS.md the project already had, byte for byte", async () => {
    const { cwd } = sandboxed();
    const mine = "# my own rules\n\nI decide what agents do here.\n";
    writeFileSync(join(cwd, "AGENTS.md"), mine);
    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(mine);
    expect(out).toContain("yours, untouched");
  });

  test("a first init names an existing AGENTS.md and a decline keeps it", async () => {
    const { cwd } = sandboxed();
    const mine = "# my own rules\n";
    writeFileSync(join(cwd, "AGENTS.md"), mine);
    const { result, out } = await driven({}, [
      ["Create", "y"],
      ["governed", " \n"],
      ["CI run", "\n"],
      ["AGENTS.md already exists", "n"],
    ]);
    expect(result).toBe(0);
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(mine);
    expect(out).toContain("yours, untouched");
  });

  test("answering yes replaces the existing AGENTS.md with the contract file", async () => {
    const { cwd } = sandboxed();
    writeFileSync(join(cwd, "AGENTS.md"), "# my own rules\n");
    const { result, out } = await driven({}, [
      ["Create", "y"],
      ["governed", " \n"],
      ["CI run", "\n"],
      ["AGENTS.md already exists", "y"],
    ]);
    expect(result).toBe(0);
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8");
    expect(agents).toContain("governed by {ai} Engineering");
    expect(agents).not.toContain("# my own rules");
    expect(out).toContain("replaced the file that was there");
  });

  test("a surface that cannot deny aborts before anything is promised", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    const { result, out } = await capture(() => initMain({ yes: true, surface: ["zed"] }));
    expect(result).toBe(2);
    expect(out).toContain('"zed" is advisory only: no hook of ours judges its calls yet');
    expect(out).not.toContain("cannot deny tools");
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(cwd, ".ai-engineering", "config.toml"))).toBe(false);
  });

  test("a --surface id that nothing declares is refused, and nothing is written", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    const { result, out } = await capture(() => initMain({ yes: true, surface: ["claud-code"] }));

    // The declaration is what the gate reads, so a typo declared there — with no carrier
    // behind it — is a repo governed by nothing. It used to be written at exit 0.
    expect(result).toBe(2);
    expect(out).toContain('"claud-code" is not a surface this release knows');
    expect(existsSync(join(cwd, ".ai-engineering", "config.toml"))).toBe(false);
  });

  test("a repo file the installer cannot merge is left byte-identical and named", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    mkdirSync(join(cwd, ".cursor"), { recursive: true });
    const userFile = "{ hooks: this is mine, not json }\n";
    writeFileSync(join(cwd, ".cursor", "hooks.json"), userFile);

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["cursor"] }));
    expect(result).toBe(0);
    expect(readFileSync(join(cwd, ".cursor", "hooks.json"), "utf8")).toBe(userFile);
    expect(out).toContain("not valid JSON");
    expect(out).toContain("left exactly as it is");
  });

  test("a machine settings file that cannot be merged is named, not overwritten", async () => {
    const { cwd, machine: home } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    mkdirSync(join(home, ".claude"), { recursive: true });
    const userSettings = "{ \"permissions\": torn }\n";
    writeFileSync(join(home, ".claude", "settings.json"), userSettings);

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["claude-code"] }));
    expect(result).toBe(0);
    expect(readFileSync(join(home, ".claude", "settings.json"), "utf8")).toBe(userSettings);
    expect(out).toContain("not valid JSON");
  });

  test("init over a lock it left behind keeps every recorded path ai-eng's: an edit is rewritten, a refused path keeps its entry", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    expect((await capture(() => initMain({ yes: true, surface: ["cursor"] }))).result).toBe(0);
    const lockPath = join(cwd, ".ai-engineering", "ai-eng.lock");
    const before = parseLock(readFileSync(lockPath, "utf8"));
    const workflow = join(cwd, ".github", "workflows", "ai-eng-check.yml");
    const ours = readFileSync(workflow, "utf8");
    writeFileSync(workflow, `${ours}# edited\n`);
    const hook = join(cwd, ".git", "hooks", "pre-push");
    rmSync(hook);
    symlinkSync(join(sandbox ?? cwd, "elsewhere-pre-push"), hook);
    // Half-uninstalled: no config.toml, so init scaffolds again instead of handing off to update.
    rmSync(join(cwd, ".ai-engineering", "config.toml"));

    expect((await capture(() => initMain({ yes: true, surface: ["cursor"] }))).result).toBe(0);
    const after = parseLock(readFileSync(lockPath, "utf8"));
    expect(readFileSync(workflow, "utf8")).toBe(ours);
    expect(after.assets[".github/workflows/ai-eng-check.yml"]).toBe(before.assets[".github/workflows/ai-eng-check.yml"]);
    expect(after.assets[".git/hooks/pre-push"]).toBe(before.assets[".git/hooks/pre-push"]);
  });

  test("init over a lock it left behind sweeps a recorded path it no longer writes: retired, or of a surface left out", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    expect((await capture(() => initMain({ yes: true, surface: ["cursor"] }))).result).toBe(0);
    const lockPath = join(cwd, ".ai-engineering", "ai-eng.lock");
    const retired = ".github/workflows/ai-eng-retired.yml";
    writeFileSync(join(cwd, retired), "name: retired\n# edited\n");
    writeFileSync(lockPath, `${readFileSync(lockPath, "utf8")}"${retired}" = "${sha256("name: retired\n")}"\n`);
    expect(existsSync(join(cwd, ".cursor", "hooks.json"))).toBe(true);
    rmSync(join(cwd, ".ai-engineering", "config.toml"));

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["claude-code"] }));
    expect(result).toBe(0);
    expect(out).toContain(retired);
    expect(existsSync(join(cwd, retired))).toBe(false);
    expect(existsSync(join(cwd, ".cursor", "hooks.json"))).toBe(false);
    const lock = readFileSync(lockPath, "utf8");
    expect(lock).not.toContain(retired);
    expect(lock).not.toContain(".cursor/hooks.json");
  });

  // Windows chmod cannot deny a delete, and root ignores the mode: nothing to refuse there.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("init over a lock it left behind keeps the entry of a retired file the filesystem will not delete", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    expect((await capture(() => initMain({ yes: true, surface: ["cursor"] }))).result).toBe(0);
    const lockPath = join(cwd, ".ai-engineering", "ai-eng.lock");
    const folder = join(cwd, ".ai-eng-retired");
    const retired = ".ai-eng-retired/old.txt";
    mkdirSync(folder);
    writeFileSync(join(cwd, retired), "old\n");
    writeFileSync(lockPath, `${readFileSync(lockPath, "utf8")}"${retired}" = "${sha256("old\n")}"\n`);
    rmSync(join(cwd, ".ai-engineering", "config.toml"));
    chmodSync(folder, 0o555);

    const { result } = await capture(() => initMain({ yes: true, surface: ["cursor"] })).finally(() => chmodSync(folder, 0o755));
    expect(result).toBe(0);
    expect(existsSync(join(cwd, retired))).toBe(true);
    expect(parseLock(readFileSync(lockPath, "utf8")).assets[retired]).toBe(sha256("old\n"));
  });

  test("a surface file the project already had is reported under Scaffolded, never as a contract file", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    mkdirSync(join(cwd, ".github", "workflows"), { recursive: true });
    writeFileSync(join(cwd, ".github", "workflows", "ai-eng-check.yml"), "name: mine\n");

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["cursor"] }));
    expect(result).toBe(0);
    const yoursRow = out.indexOf("unchanged  .github/workflows/ai-eng-check.yml · already here");
    expect(yoursRow).toBeGreaterThan(out.indexOf("Scaffolded"));
    expect(out.indexOf("Scaffolded")).toBeGreaterThan(out.indexOf("Your contract files"));
  });

  test("F11: a dangling machine settings link is refused and init still records its lock", async () => {
    const { cwd, machine: home } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    const settings = join(home, ".claude", "settings.json");
    const dotfilesTarget = join(home, "dotfiles", "claude-settings.json");
    mkdirSync(dirname(settings), { recursive: true });
    symlinkSync(dotfilesTarget, settings);

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["claude-code"] }));

    expect(result).toBe(0);
    expect(out).toContain("~/.claude/settings.json — unreadable, a dangling link, not a regular file, or changing while read; left untouched");
    expect(readlinkSync(settings)).toBe(dotfilesTarget);
    expect(existsSync(dotfilesTarget)).toBe(false);
    expect(parseLock(readFileSync(join(cwd, ".ai-engineering", "ai-eng.lock"), "utf8")).version).toBe(VERSION);
  });

  test("closing line names the next command", async () => {
    const { cwd } = sandboxed();
    gitIn(["init", "-q"], cwd);
    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(out).toContain("└  Next: ai-eng doctor");
    expect(out).toContain("Trust this workspace in your editor, or the hooks do not run.");
  });
});

describe("init · the git floor's own housekeeping", () => {
  test("a core.hooksPath we set ourselves is cleaned up, because it is ours", async () => {
    const { cwd } = sandboxed();
    gitIn(["init", "-q"], cwd);
    gitIn(["config", "core.hooksPath", ".ai-engineering/git-template/hooks"], cwd);

    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(out).toContain("updated    core.hooksPath · unset — was .ai-engineering/git-template/hooks");
    // git only reads .git/hooks while the setting is unset, so the floor runs again.
    expect(gitIn(["config", "--local", "--get", "core.hooksPath"], cwd).trim()).toBe("");
    expect(readFileSync(join(cwd, ".git", "hooks", "pre-commit"), "utf8")).toContain("ai-eng");
    // Windows has no execute bit; Git for Windows runs a hook whatever its mode.
    if (process.platform !== "win32") expect(statSync(join(cwd, ".git", "hooks", "pre-commit")).mode & 0o111).toBeGreaterThan(0);
  });

  test("a core.hooksPath the user set is named and never deleted", async () => {
    const { cwd } = sandboxed();
    gitIn(["init", "-q"], cwd);
    gitIn(["config", "core.hooksPath", ".husky/_"], cwd);

    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(gitIn(["config", "--local", "--get", "core.hooksPath"], cwd).trim()).toBe(".husky/_");
    expect(out).toContain("core.hooksPath is yours");
  });

  test("a path that merely contains ai-eng is the user's and is not unset", async () => {
    const { cwd } = sandboxed();
    gitIn(["init", "-q"], cwd);
    gitIn(["config", "--local", "core.hooksPath", "/tmp/ai-eng-hooks"], cwd);

    const { result, out } = await capture(() => initMain({ yes: true }));
    expect(result).toBe(0);
    expect(gitIn(["config", "--local", "--get", "core.hooksPath"], cwd).trim()).toBe("/tmp/ai-eng-hooks");
    expect(out).toContain("core.hooksPath is yours (/tmp/ai-eng-hooks)");
    expect(out).not.toContain("unset — was");
  });

  test("an environment core.hooksPath is not the repo's local value", async () => {
    const { cwd } = sandboxed();
    gitIn(["init", "-q"], cwd);
    const keys = ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"] as const;
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    process.env["GIT_CONFIG_COUNT"] = "1";
    process.env["GIT_CONFIG_KEY_0"] = "core.hooksPath";
    process.env["GIT_CONFIG_VALUE_0"] = "/tmp/from-the-environment";
    try {
      const { result, out } = await capture(() => initMain({ yes: true }));
      expect(result).toBe(0);
      expect(out).not.toContain("core.hooksPath");
      expect(gitIn(["config", "--local", "--get", "core.hooksPath"], cwd).trim()).toBe("");
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });

});

describe("init · non-interactive default skill installation", () => {
  test("fresh init installs every skill and resource without a pack prompt or config key, and runs none of them", async () => {
    const { cwd, machine: home } = sandboxed();
    const recorder = recordExecutions();
    let run: { result: number; out: string };
    try {
      run = await capture(() => initMain({ yes: true }));
    } finally {
      recorder.restore();
    }

    expect(run.result).toBe(0);
    expect(run.out).not.toMatch(/(?:which|select|choose)[^\n]*packs?/i);
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");
    expect(canonPacks(config)).toBeNull();
    assertCanon(home);
    // The recorder sees what init really starts: it created the repo with git itself.
    expect(recorder.executions.some((execution) => basename(execution.command) === "git" && execution.args.includes("init"))).toBe(true);
    assertExecutedNothingFrom(home, recorder.executions);
  });

  test("init --global installs the complete canon, runs none of it, and leaves an existing machine hook file alone", async () => {
    const { machine: home } = sandboxed();
    const settings = join(home, ".claude", "settings.json");
    const settingsBefore = '{\n  "user": "keep"\n}\n';
    mkdirSync(dirname(settings), { recursive: true });
    writeFileSync(settings, settingsBefore);
    const recorder = recordExecutions();
    let run: { result: number; out: string };
    try {
      run = await capture(() => initMain({ yes: true, global: true }));
    } finally {
      recorder.restore();
    }

    expect(run.result).toBe(0);
    expect(run.out).not.toMatch(/(?:which|select|choose)[^\n]*packs?/i);
    assertCanon(home);
    expect(readFileSync(settings, "utf8")).toBe(settingsBefore);
    assertExecutedNothingFrom(home, recorder.executions);
  });

  test("a machine without the canon gets it with no question, then the repo is governed (D-012)", async () => {
    const { cwd, machine: home } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    const { result, out } = await driven({}, [
      ["governed", " \n"],
      ["CI run", "\n"],
    ]);
    expect(result).toBe(0);
    expect(existsSync(join(home, "skills"))).toBe(true);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(true);
    expect(out).not.toContain("install it now");
  });

  test("declining git init ends the verb with the folder untouched", async () => {
    const { cwd } = sandboxed();
    const { result, out } = await driven({}, [["Create", "n"]]);
    expect(result).toBe(0);
    expect(existsSync(join(cwd, ".git"))).toBe(false);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
    expect(out).toContain("Inside a repo, ai-eng init governs it too");
  });

  test("the CI question installs the gate of the provider the human picks", async () => {
    const { cwd } = sandboxed();
    const { result, out } = await driven({}, [
      ["Create", "y"],
      ["governed", " \n"],
      ["CI run", "\u001b[B\n"], // one down from the GitHub suggestion: Azure Pipelines
    ]);
    expect(result).toBe(0);
    expect(existsSync(join(cwd, ".azure-pipelines", "ai-eng-check.yml"))).toBe(true);
    expect(existsSync(join(cwd, ".github", "workflows", "ai-eng-check.yml"))).toBe(false);
    expect(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")).toContain('provider = "azure-pipelines"');
    expect(out).toContain("Build validation");
  });

  test("a bare folder answered yes creates the repo, takes the surface the human picks, and asks nothing about packs", async () => {
    const { cwd, machine: home } = sandboxed();
    // Only the repo, surface and CI questions are answered: any further prompt leaves init waiting.
    const { result, out } = await driven({}, [
      ["Create", "y"],
      ["governed", " \n"],
      ["CI run", "\n"],
    ]);
    expect(result).toBe(0);
    expect(out).not.toMatch(/packs?\b/i);
    assertCanon(home);
    expect(existsSync(join(cwd, ".git"))).toBe(true);
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");
    expect(config).toContain('enabled = ["claude-code"]');
    expect(canonPacks(config)).toBeNull();
  });

  test("detected surfaces are ticked by default, and their home carriers are written with no question (D-012)", async () => {
    const { cwd, machine: home } = sandboxed();
    await initMain({ yes: true, global: true }); // a machine that already has the canon
    for (const marker of [".claude", ".cursor", ".opencode", join(".agents", "hooks")]) mkdirSync(join(cwd, marker), { recursive: true });
    gitIn(["init", "-q"], cwd);
    // A person's own Claude Code settings: kept, with ai-eng's hooks merged in beside them.
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), '{\n  "model": "mine"\n}\n');

    const { result, out } = await driven({}, [
      ["governed", "\n"],
      ["CI run", "\n"],
    ]);
    expect(result).toBe(0);
    expect(out).toContain("global canon intact");
    expect(out).not.toContain("only load hooks from your home folder");

    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");
    const enabled = JSON.parse(`[${/enabled = \[(.*)\]/.exec(config)?.[1] ?? ""}]`) as string[];
    expect(new Set(enabled)).toEqual(new Set(["claude-code", "oh-my-pi", "opencode", "cursor"]));
    expect(readFileSync(join(cwd, ".cursor", "hooks.json"), "utf8")).toContain("ai-eng chain");
    // The three whose readers live in the home get their carrier, and nothing is asked.
    const claude = readFileSync(join(home, ".claude", "settings.json"), "utf8");
    expect(claude).toContain('"model": "mine"');
    // The launcher is `ai-eng` on POSIX and `ai-eng.cmd` on Windows: match what follows it.
    expect(claude).toContain(" chain PreToolUse");
    // Oh My Pi's lands where PI_CODING_AGENT_DIR points (the sandbox redirects it): the row says so.
    expect(out).toContain(".omp/agent/hooks/pre/ai-eng.ts");
    expect(existsSync(join(home, ".config", "opencode", "plugins", "ai-eng.ts"))).toBe(true);
    expect(existsSync(join(home, "gitconfig"))).toBe(false); // init does not write global Git config
    expect(out).toContain("4 surfaces");

    // A second init writes nothing twice: the hook is there once, the person's key still there.
    expect(await initMain({ yes: true })).toBe(0);
    const again = readFileSync(join(home, ".claude", "settings.json"), "utf8");
    expect(again.split(" chain PreToolUse").length - 1).toBe(1);
    expect(again).toContain('"model": "mine"');
  });

  test("an already-governed repo: choosing Exit changes nothing", async () => {
    const { cwd } = sandboxed();
    expect(await initMain({ yes: true })).toBe(0);
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8");
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");

    // Two downs land on "Exit"; the select starts on "update".
    const { result, out } = await driven({}, [["governed", "\x1b[B\x1b[B\n"]]);
    expect(result).toBe(0);
    expect(out).toContain("Nothing changed.");
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(agents);
    expect(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")).toBe(config);
  });

  test("--surface alone ticks those hosts in the picker of a first install", async () => {
    const { cwd } = sandboxed();
    const { result } = await driven({ surface: ["cursor"] }, [
      ["Create", "y"],
      ["governed", "\n"], // Enter accepts the hosts --surface ticked
      ["CI run", "\n"],
    ]);
    expect(result).toBe(0);
    expect(declaredSurfaces(cwd)).toEqual(["cursor"]);
    expect(cursorHookCommands(cwd)).toContain("ai-eng chain PreToolUse --surface cursor");
  });

  test("--surface alone on a governed repo goes straight to the surface picker, ticked with those hosts", async () => {
    const { cwd } = sandboxed();
    expect(await initMain({ yes: true })).toBe(0);
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8");

    const { result, out } = await driven({ surface: ["cursor"] }, [["surfaces", "\n"]]);
    expect(result).toBe(0);
    expect(out).not.toContain("already governed. What do you want to do?");
    expect(declaredSurfaces(cwd)).toEqual(["cursor"]);
    expect(cursorHookCommands(cwd)).toContain("ai-eng chain PreToolUse --surface cursor");
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(agents);
  });

  test("an unknown --surface id is refused before any question, governed or not", async () => {
    const { cwd } = sandboxed();
    const fresh = await capture(() => initMain({ surface: ["claud-code"] }));
    expect(fresh.result).toBe(2);
    expect(fresh.out).toContain('"claud-code" is not a surface this release knows');
    expect(existsSync(join(cwd, ".git"))).toBe(false);
    expect(existsSync(join(cwd, ".ai-engineering"))).toBe(false);

    expect(await initMain({ yes: true })).toBe(0);
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");
    const governed = await capture(() => initMain({ surface: ["claud-code"] }));
    expect(governed.result).toBe(2);
    expect(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")).toBe(config);
  });

  test("--ci is refused on an already-governed repo and changes nothing", async () => {
    const { cwd } = sandboxed();
    // A first install still honours --ci: only a re-init has nowhere to write it.
    expect((await capture(() => initMain({ yes: true, ci: "azure-pipelines" }))).result).toBe(0);
    expect(existsSync(join(cwd, ".azure-pipelines", "ai-eng-check.yml"))).toBe(true);
    const config = readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8");

    const alone = await capture(() => initMain({ ci: "github-actions" }));
    const withSurface = await capture(() => initMain({ surface: ["cursor"], ci: "github-actions" }));
    for (const run of [alone, withSurface]) {
      expect(run.result).toBe(2);
      expect(run.out).toContain("ai-eng config --ci");
    }
    expect(existsSync(join(cwd, ".cursor"))).toBe(false);
    expect(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")).toBe(config);
  });

  test("--ci naming no provider is refused before the repo is created", async () => {
    const { cwd } = sandboxed();
    const { result, out } = await capture(() => initMain({ ci: "jenkins" }));
    expect(result).toBe(2);
    expect(out).toContain('"jenkins" is not a CI provider');
    expect(existsSync(join(cwd, ".git"))).toBe(false);
    expect(existsSync(join(cwd, ".ai-engineering"))).toBe(false);
  });

  test("--surface lists a host once in the declaration however often it is passed", async () => {
    const { cwd } = sandboxed();
    expect(await initMain({ yes: true })).toBe(0);

    expect((await capture(() => initMain({ yes: true, surface: ["cursor", "cursor"] }))).result).toBe(0);
    expect(declaredSurfaces(cwd)).toEqual(["cursor"]);

    // The declaration is the set the flag names, so passing it again changes no setting.
    const again = await capture(() => initMain({ yes: true, surface: ["cursor"] }));
    expect(again.result).toBe(0);
    expect(again.out).not.toContain("Surfaces changed");
    expect(declaredSurfaces(cwd)).toEqual(["cursor"]);
  });

  test("--surface in a declared folder that is no repository refuses instead of changing the repo around it", async () => {
    const { cwd: outer } = sandboxed();
    expect(await initMain({ yes: true, surface: ["cursor"] })).toBe(0); // the outer repo governs cursor
    const outerConfig = readFileSync(join(outer, ".ai-engineering", "config.toml"), "utf8");
    const outerHooks = readFileSync(join(outer, ".cursor", "hooks.json"), "utf8");
    const outerLock = readFileSync(join(outer, ".ai-engineering", "ai-eng.lock"), "utf8");

    // A declaration written into a subfolder by hand: init itself would make the folder a
    // repository first. With no .git it owns no git toplevel, so the outer repo governs it.
    const inner = join(outer, "packages", "app");
    mkdirSync(join(inner, ".ai-engineering"), { recursive: true });
    writeFileSync(join(inner, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    process.chdir(inner);
    expect(repoRoot(inner)).toBe(outer);

    // A set that differs from the subfolder's declaration: it would rewrite the repo that governs.
    const { result, out } = await capture(() => initMain({ yes: true, surface: ["opencode"] }));
    expect(result).toBe(2);
    expect(out).toContain(realpathSync(outer));
    expect(out).toContain(realpathSync(inner));

    expect(readFileSync(join(outer, ".ai-engineering", "config.toml"), "utf8")).toBe(outerConfig);
    expect(readFileSync(join(outer, ".cursor", "hooks.json"), "utf8")).toBe(outerHooks);
    expect(readFileSync(join(outer, ".ai-engineering", "ai-eng.lock"), "utf8")).toBe(outerLock);
    expect(declaredSurfaces(inner)).toEqual(["claude-code"]);
  });

  test("--surface in a nested governed repo changes that repo's declaration, never the outer one", async () => {
    const { cwd: outer } = sandboxed();
    expect(await initMain({ yes: true, surface: ["cursor"] })).toBe(0); // the outer repo governs cursor
    const outerConfig = readFileSync(join(outer, ".ai-engineering", "config.toml"), "utf8");
    const outerHooks = readFileSync(join(outer, ".cursor", "hooks.json"), "utf8");
    const outerLock = readFileSync(join(outer, ".ai-engineering", "ai-eng.lock"), "utf8");

    const inner = join(outer, "packages", "app");
    mkdirSync(inner, { recursive: true });
    process.chdir(inner);
    expect(await initMain({ yes: true })).toBe(0); // init makes it a repository that governs claude-code
    expect(declaredSurfaces(inner)).toEqual(["claude-code"]);
    expect(repoRoot(inner)).toBe(inner);

    // The nested repository declares itself, so it is its own root: the settings change
    // lands in its declaration, and the outer repo keeps every byte it had.
    const { result, out } = await capture(() => initMain({ yes: true, surface: ["opencode"] }));
    expect(result).toBe(0);
    // The settings step named the nested repo, not the host: it is the repo it rewrote.
    expect(out).toContain(`config · ${basename(inner)} ·`);

    expect(declaredSurfaces(inner)).toEqual(["opencode"]);
    expect(readFileSync(join(outer, ".ai-engineering", "config.toml"), "utf8")).toBe(outerConfig);
    expect(readFileSync(join(outer, ".cursor", "hooks.json"), "utf8")).toBe(outerHooks);
    expect(readFileSync(join(outer, ".ai-engineering", "ai-eng.lock"), "utf8")).toBe(outerLock);
  });

  test("--surface on a config.toml that declares no surfaces never routes into config's refusal", async () => {
    const { cwd } = sandboxed();
    mkdirSync(join(cwd, ".git"));
    mkdirSync(join(cwd, ".ai-engineering"));
    const config = 'version = "one"\n';
    writeFileSync(join(cwd, ".ai-engineering", "config.toml"), config);

    const { result, out } = await capture(() => initMain({ yes: true, surface: ["cursor"] }));
    expect(result).toBe(2);
    expect(out).not.toContain("you are not in a governed repo");
    expect(out).toContain("not in a governed repo — nothing written");
    expect(existsSync(join(cwd, ".cursor"))).toBe(false);
    expect(readFileSync(join(cwd, ".ai-engineering", "config.toml"), "utf8")).toBe(config);
  });

  test("cancelling the surface picker installs nothing", async () => {
    const { cwd } = sandboxed();
    await initMain({ yes: true, global: true }); // a healthy machine: straight to the picker
    mkdirSync(join(cwd, ".git"));
    const { result, out } = await driven({}, [["governed", "\x03"]]); // ctrl-c on the multiselect
    expect(result).toBe(0);
    expect(out).toContain("Cancelled");
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(cwd, ".ai-engineering"))).toBe(false);
  });

  // A read-only folder is a POSIX mode: Windows ignores 0o555 on a directory, so git init succeeds there.
  test.skipIf(process.platform === "win32")("git init failing is a hard stop, not a silent half-install", async () => {
    const { cwd } = sandboxed();
    chmodSync(cwd, 0o555);
    try {
      const { result, out } = await capture(() => initMain({ yes: true }));
      expect(result).toBe(2);
      expect(out).toContain("git init failed");
      expect(existsSync(join(cwd, ".ai-engineering"))).toBe(false);
    } finally {
      chmodSync(cwd, 0o755);
    }
  });
});
