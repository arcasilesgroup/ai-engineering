// The probe runs `ai-eng init`, which rewrites hook settings and skills in the home folder.
// These runs put a stand-in `ai-eng` on PATH and watch where its writes land.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import surfacesJson from "../src/surfaces/surfaces.json";

const PROBE = join(import.meta.dir, "..", "scripts", "first-install-probe.ts");
const ADAPTERS = join(import.meta.dir, "..", "src", "surfaces", "adapters.ts");
const IS_WINDOWS = process.platform === "win32";
// A probe starts each of the runner's shells, several of them on Windows.
const PROBE_TIMEOUT_MS = 60_000;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A person's machine: their home folder, and npm's folder with an `ai-eng` in it that does
 *  to the home and to PATH what `init` does. */
function machine(overrides: NodeJS.ProcessEnv = {}): { home: string; npm: string; calls: () => string[]; probe: (args: string[]) => { status: number | null; output: string } } {
  const root = mkdtempSync(join(tmpdir(), "probe-home-"));
  roots.push(root);
  const home = join(root, "home");
  const npm = join(root, "npm");
  const temp = join(root, "temp");
  for (const folder of [home, npm, temp]) mkdirSync(folder);
  const log = join(root, "calls.txt");
  const fake = join(root, "fake-ai-eng.ts");
  writeFileSync(fake, `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { retireNpmPowerShellShim } from ${JSON.stringify(ADAPTERS)};
appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");
if (process.argv[2] === "init") {
  mkdirSync(join(homedir(), ".ai-engineering", "skills"), { recursive: true });
  writeFileSync(join(homedir(), ".ai-engineering", "skills", "SKILL.md"), "stand-in");
}
// Asked for, \`init\` wires one Cursor hook line, and the line notes the session it was called in.
const sessions = process.env.STANDIN_SESSIONS;
if (sessions && process.argv[2] === "init") {
  mkdirSync(".cursor", { recursive: true });
  writeFileSync(".cursor/hooks.json", JSON.stringify({ hooks: { preToolUse: [{ command: "ai-eng chain PreToolUse" }] } }));
}
if (sessions && process.argv[2] === "chain") appendFileSync(sessions, JSON.parse(readFileSync(0, "utf8")).session_id + "\\n");
// On Windows the probe puts the shim back after \`init\` and expects \`update\` to remove it too.
if (process.argv[2] === "init" || process.argv[2] === "update") retireNpmPowerShellShim();
`);
  writeFileSync(join(npm, "ai-eng"), `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`);
  chmodSync(join(npm, "ai-eng"), 0o755);
  writeFileSync(join(npm, "ai-eng.cmd"), `@"${process.execPath}" "${fake}" %*\r\n`);
  writeFileSync(join(npm, "ai-eng.ps1"), "# node_modules/ai-engineering/bin/ai-eng.js\n");

  const pathKey = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, TMPDIR: temp, TMP: temp, TEMP: temp, PROBE_SURFACES: "claude-code" };
  // Bun itself caches compiled scripts under the home, whatever script it runs.
  env["BUN_RUNTIME_TRANSPILER_CACHE_PATH"] = "0";
  env[pathKey] = `${npm}${delimiter}${env[pathKey] ?? ""}`;
  delete env["AI_ENG_HOME"];
  delete env["GITHUB_STEP_SUMMARY"];
  delete env["PROBE_OUT"];
  delete env["PROBE_SURFACE_TABLE"];
  Object.assign(env, overrides);
  return {
    home,
    npm,
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []),
    probe: (args) => {
      const run = spawnSync(process.execPath, [PROBE, ...args], { cwd: temp, env, encoding: "utf8", timeout: PROBE_TIMEOUT_MS });
      return { status: run.status, output: `${run.stdout}${run.stderr}` };
    },
  };
}

describe("the first-install probe's home folder", () => {
  test("an argument it does not know is refused before anything runs or is written", () => {
    const person = machine();
    for (const args of [["--dry-run"], ["claude-code"], ["--real-home=no"], ["--real-home", "--verbose"]]) {
      const run = person.probe(args);
      expect({ args, status: run.status }).toEqual({ args, status: 2 });
      expect(run.output).toContain("usage:");
    }
    expect(person.calls()).toEqual([]);
    expect(readdirSync(person.home)).toEqual([]);
  });

  test("--help prints the usage and does nothing", () => {
    const person = machine();
    const run = person.probe(["--help"]);
    expect(run.status).toBe(0);
    expect(run.output).toContain("--real-home");
    expect(person.calls()).toEqual([]);
    expect(readdirSync(person.home)).toEqual([]);
  });

  test("with no flag, init writes into a throwaway home and npm's folder stays whole", () => {
    const person = machine();
    const run = person.probe([]);
    expect(person.calls()).toContain("init --yes --surface claude-code");
    expect(run.output).toContain("| 🟢 | - | skills canon |");
    expect(readdirSync(person.home)).toEqual([]);
    expect(existsSync(join(person.npm, "ai-eng.ps1"))).toBe(true);
  }, PROBE_TIMEOUT_MS);

  test("--real-home writes into the person's home, as an install there does", () => {
    const person = machine();
    person.probe(["--real-home"]);
    expect(existsSync(join(person.home, ".ai-engineering", "skills", "SKILL.md"))).toBe(true);
    expect(existsSync(join(person.home, ".claude", "settings.json"))).toBe(true);
    // Only Windows has a .ps1 shim for init to retire.
    expect(existsSync(join(person.npm, "ai-eng.ps1"))).toBe(!IS_WINDOWS);
  }, PROBE_TIMEOUT_MS);
});

// Intent (nightly run): the probe of a published release expects the hook files that release
// lists. npm's 5.1.0 has no Grok Build carrier; the repository's table does.
describe("the hook files the first-install probe expects", () => {
  const grokCarrier = `carrier ${join("~", ".grok", "hooks", "ai-eng.json")} | - | missing`;
  const cursorCarrier = `carrier ${join("<repo>", ".cursor", "hooks.json")} | - | missing`;

  test("with no table named, every carrier the repository lists", () => {
    const run = machine({ PROBE_SURFACES: "cursor" }).probe(["--real-home"]);
    expect(run.output).toContain(cursorCarrier);
    expect(run.output).toContain(grokCarrier);
  }, PROBE_TIMEOUT_MS);

  /** The table npm's 5.1.0 ships: the repository's, before the Grok Build carrier. */
  function releasedTable(): string {
    const folder = mkdtempSync(join(tmpdir(), "probe-table-"));
    roots.push(folder);
    const released = {
      surfaces: surfacesJson.surfaces.map((surface) => ({
        ...surface,
        carriers: surface.carriers.filter((carrier) => !carrier.path.startsWith(".grok/")),
      })),
    };
    writeFileSync(join(folder, "surfaces.json"), JSON.stringify(released));
    return join(folder, "surfaces.json");
  }

  function sessionsOfHookCalls(table: Record<string, string>): string[] {
    const folder = mkdtempSync(join(tmpdir(), "probe-sessions-"));
    roots.push(folder);
    const log = join(folder, "sessions.txt");
    machine({ ...table, PROBE_SURFACES: "cursor", STANDIN_SESSIONS: log }).probe(["--real-home"]);
    return readFileSync(log, "utf8").trim().split("\n");
  }

  test("a released package is called in a new session each time, the checkout in one", () => {
    const released = sessionsOfHookCalls({ PROBE_SURFACE_TABLE: releasedTable() });
    expect(released.length).toBeGreaterThan(1);
    expect(new Set(released).size).toBe(released.length);
    expect(new Set(sessionsOfHookCalls({}))).toEqual(new Set(["probe"]));
  }, PROBE_TIMEOUT_MS);

  test("with a package's table named, only the carriers that package lists", () => {
    const run = machine({ PROBE_SURFACES: "cursor", PROBE_SURFACE_TABLE: releasedTable() }).probe(["--real-home"]);
    expect(run.output).toContain(cursorCarrier);
    expect(run.output).not.toContain(".grok");
  }, PROBE_TIMEOUT_MS);
});
