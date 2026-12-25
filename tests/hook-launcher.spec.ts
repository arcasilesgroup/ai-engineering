// The hook line a Windows host runs must name a shim PowerShell will start under the
// Restricted execution policy a fresh laptop ships with: a bare `ai-eng` resolves to npm's
// ai-eng.ps1, which that policy refuses to load (first-install probe, windows-latest, 3.0.0).
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { carrierFiles, hookLauncher, retireNpmPowerShellShim, withLauncher } from "../src/surfaces/adapters.ts";
import { canonicalSurfaceId } from "../src/env.ts";
import { isOurs, mergeSharedText, portableHookText, stripSharedText } from "../src/install.ts";
import { embeddedTemplate } from "../src/embed.ts";
import { VERSION } from "../src/version.ts";
import { envWithPath } from "./fixtures/fake-command.ts";

const sandbox = mkdtempSync(join(tmpdir(), "hook-launcher-"));
afterAll(() => rmSync(sandbox, { recursive: true, force: true }));

function binDir(name: string, files: string[]): string {
  const dir = join(sandbox, name);
  mkdirSync(dir, { recursive: true });
  for (const file of files) writeFileSync(join(dir, file), "");
  return dir;
}

/** The Windows render of a template, parsed the way its host reads it: event → the hook
 *  lines under it. */
function windowsEvents(template: string): Record<string, string[]> {
  const settings = JSON.parse(withLauncher(embeddedTemplate(template), "ai-eng.cmd", true)) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> };
  const events: Record<string, string[]> = {};
  for (const [event, matchers] of Object.entries(settings.hooks)) {
    events[event] = matchers.flatMap((matcher) => matcher.hooks.map((hook) => hook.command));
  }
  return events;
}

function mergeWith(user: string, ours: string): { text: string; changed: boolean } {
  const merged = mergeSharedText(user, ours);
  if ("refused" in merged) throw new Error(merged.refused);
  return merged;
}

/** The host's PowerShell, when this machine has one: the only way to observe what the
 *  Windows render exits with when the shim is not there. */
const POWER_SHELL = Bun.which("pwsh") ?? Bun.which("powershell");

describe("hookLauncher — the name a hook line calls", () => {
  test("is plain ai-eng off Windows", () => {
    expect(hookLauncher("darwin", "/usr/bin")).toBe("ai-eng");
    expect(hookLauncher("linux", "/usr/bin")).toBe("ai-eng");
  });

  test("on Windows is npm's .cmd shim, never the .ps1 beside it", () => {
    const npm = binDir("npm", ["ai-eng", "ai-eng.cmd", "ai-eng.ps1"]);
    expect(hookLauncher("win32", npm)).toBe("ai-eng.cmd");
  });

  test("on Windows is bun's .exe shim, first hit in PATH order", () => {
    const bun = binDir("bun", ["ai-eng.exe", "ai-eng.bunx"]);
    const npm = binDir("npm-second", ["ai-eng.cmd", "ai-eng.ps1"]);
    expect(hookLauncher("win32", `${bun};${npm}`)).toBe("ai-eng.exe");
    expect(hookLauncher("win32", `${npm};${bun}`)).toBe("ai-eng.cmd");
  });

  test("on Windows with nothing on PATH yet falls back to the .cmd npm will write", () => {
    expect(hookLauncher("win32", "")).toBe("ai-eng.cmd");
  });
});

/** An installed npm package's `prebuilt/ai-eng-<target>`, stamped with `version` the way
 *  scripts/pack-binary.ts stages it, with its `bin/ai-eng.js` entry and a PATH directory
 *  linking `ai-eng` to that entry (the global npm/bun layout). The executable echoes what
 *  it was asked, so a hook line run through a shell proves which program it reached. */
function packagedInstall(
  name: string,
  version: string | null = VERSION,
  directory = "prebuilt",
): { binary: string; launcher: string; bin: string } {
  const pkg = join(sandbox, name, "lib", "node_modules", "ai-engineering");
  const prebuilt = join(pkg, directory);
  const pkgBin = join(pkg, "bin");
  const bin = join(sandbox, name, "bin");
  mkdirSync(prebuilt, { recursive: true });
  mkdirSync(pkgBin, { recursive: true });
  mkdirSync(bin, { recursive: true });
  const binary = join(prebuilt, "ai-eng-linux-x64");
  const launcher = join(pkgBin, "ai-eng.js");
  writeFileSync(launcher, "#!/usr/bin/env bun\n");
  chmodSync(launcher, 0o755);
  symlinkSync(launcher, join(bin, "ai-eng"));
  writeFileSync(binary, '#!/bin/sh\necho "packaged binary: $*"\n');
  chmodSync(binary, 0o755);
  if (version !== null) writeFileSync(join(prebuilt, "BUILD-VERSION-ai-eng-linux-x64"), `${version}\n`);
  return { binary, launcher, bin };
}

/** The hook commands of a JSON settings template rendered for `launcher`. */
function claudeCommands(launcher: string): string[] {
  const settings = JSON.parse(withLauncher(embeddedTemplate("settings.claude.json.tpl"), launcher, true)) as {
    hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
  };
  return Object.values(settings.hooks).flatMap((matchers) => matchers.flatMap((matcher) => matcher.hooks.map((hook) => hook.command)));
}

// POSIX only: a Windows path carries backslashes, and Windows hook lines keep the shim.
describe.skipIf(process.platform === "win32")("the packaged binary — what an npm install's hook line calls (V0-05)", () => {
  test("a stamped prebuilt binary that PATH resolves to this package is called by its quoted path", () => {
    const installed = packagedInstall("npm-current");
    expect(hookLauncher("darwin", installed.bin, installed.binary)).toBe(`'${installed.binary}'`);
    expect(hookLauncher("linux", installed.bin, installed.binary)).toBe(`'${installed.binary}'`);
  });

  test("anything the launcher would not have run keeps the launcher", () => {
    // Stale bytes, unknown provenance, a dist/ build, the source under Bun.
    const stale = packagedInstall("npm-stale", "0.0.0");
    const unstamped = packagedInstall("npm-unstamped", null);
    const checkout = packagedInstall("checkout", VERSION, "dist");
    expect(hookLauncher("linux", stale.bin, stale.binary)).toBe("ai-eng");
    expect(hookLauncher("linux", unstamped.bin, unstamped.binary)).toBe("ai-eng");
    expect(hookLauncher("linux", checkout.bin, checkout.binary)).toBe("ai-eng");
    expect(hookLauncher("linux", stale.bin, process.execPath)).toBe("ai-eng");
  });

  test("a transient npx/bunx or shadowed package copy is never pinned into machine carriers", () => {
    const globalInstall = packagedInstall("global-install");
    const npxCache = packagedInstall("npx-cache");
    const npxBin = join(sandbox, "npx-cache", "node_modules", ".bin");
    mkdirSync(npxBin, { recursive: true });
    symlinkSync(npxCache.launcher, join(npxBin, "ai-eng"));

    // npx prepends .../_npx/<hash>/node_modules/.bin ahead of global PATH.
    expect(hookLauncher("linux", `${npxBin}:${globalInstall.bin}`, npxCache.binary)).toBe("ai-eng");
    // npx with no global install on PATH still resolves through node_modules/.bin.
    expect(hookLauncher("linux", npxBin, npxCache.binary)).toBe("ai-eng");
    // A second package copy running while global PATH resolves another copy keeps `ai-eng`.
    expect(hookLauncher("linux", globalInstall.bin, npxCache.binary)).toBe("ai-eng");
    // With no `ai-eng` on PATH at all, the carrier keeps `ai-eng`.
    expect(hookLauncher("linux", "/usr/bin", globalInstall.binary)).toBe("ai-eng");
  });

  test("a path the shell or the JSON would have to escape keeps the launcher", () => {
    const quoted = packagedInstall("it's-mine");
    expect(hookLauncher("linux", quoted.bin, quoted.binary)).toBe("ai-eng");
  });

  test("Windows keeps its shim even beside a packaged binary", () => {
    const npm = binDir("npm-packaged", ["ai-eng.cmd"]);
    const installed = packagedInstall("npm-windows");
    expect(hookLauncher("win32", npm, installed.binary)).toBe("ai-eng.cmd");
  });

  test("the rendered hook line runs the packaged binary, with no Windows status plumbing", () => {
    const installed = packagedInstall("npm-rendered");
    const commands = claudeCommands(hookLauncher("linux", installed.bin, installed.binary));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(command).not.toContain("LASTEXITCODE");
      const run = spawnSync("sh", ["-c", command], { encoding: "utf8" });
      expect(run.status).toBe(0);
      expect(run.stdout).toStartWith("packaged binary: chain ");
    }
  });

  test("the binary-path line is still ours: same marker, same definition as the plain one", () => {
    const installed = packagedInstall("npm-marker");
    const launcher = hookLauncher("linux", installed.bin, installed.binary);
    for (const command of claudeCommands(launcher)) expect(isOurs({ type: "command", command })).toBe(true);
    for (const templateName of ["settings.copilot.json.tpl", "settings.agy.json.tpl"] as const) {
      const original = embeddedTemplate(templateName);
      const rendered = withLauncher(original, launcher);
      expect(rendered).toContain(`command -v ${launcher} >/dev/null 2>&1`);
      expect(rendered).not.toContain("command -v ai-eng ");
      expect(portableHookText(rendered)).toBe(original);
    }
    const copilot = JSON.parse(withLauncher(embeddedTemplate("settings.copilot.json.tpl"), launcher)) as {
      hooks: Record<string, Array<{ command: string }>>;
    };
    for (const entries of Object.values(copilot.hooks)) {
      for (const entry of entries) expect(isOurs(entry)).toBe(true);
    }
    const agy = JSON.parse(withLauncher(embeddedTemplate("settings.agy.json.tpl"), launcher)) as {
      "ai-eng-guard": Record<string, Array<{ hooks: Array<{ type: string; command: string }> }>>;
    };
    for (const matchers of Object.values(agy["ai-eng-guard"])) {
      for (const matcher of matchers) {
        for (const hook of matcher.hooks) expect(isOurs(hook)).toBe(true);
      }
    }
  });

  test("Copilot and agy probes check the packaged binary itself: runs with empty PATH and fails soft once removed", () => {
    const installed = packagedInstall("npm-probe");
    const launcher = hookLauncher("linux", installed.bin, installed.binary);
    const copilot = JSON.parse(withLauncher(embeddedTemplate("settings.copilot.json.tpl"), launcher)) as {
      hooks: Record<string, Array<{ command: string }>>;
    };
    const agy = JSON.parse(withLauncher(embeddedTemplate("settings.agy.json.tpl"), launcher)) as {
      "ai-eng-guard": Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    const commands = [
      ...Object.values(copilot.hooks).flatMap((entries) => entries.map((entry) => entry.command)),
      ...Object.values(agy["ai-eng-guard"]).flatMap((matchers) => matchers.flatMap((matcher) => matcher.hooks.map((hook) => hook.command))),
    ];
    expect(commands.length).toBeGreaterThanOrEqual(4);

    // GUI host whose PATH omits the global bin dir: the probe still finds the absolute binary and runs it.
    for (const command of commands) {
      const run = spawnSync("/bin/sh", ["-c", command], { encoding: "utf8", env: { PATH: "" } });
      expect(run.status).toBe(0);
      expect(run.stdout).toStartWith("packaged binary: chain ");
    }

    // Install moved/switched: old packaged binary is gone while another `ai-eng` sits on PATH.
    // The probe must see the missing binary and fail soft (exit 0), never exit 127.
    unlinkSync(installed.binary);
    const replacementBin = binDir("replacement-ai-eng", []);
    const replacement = join(replacementBin, "ai-eng");
    writeFileSync(replacement, "#!/bin/sh\necho replacement\n");
    chmodSync(replacement, 0o755);
    for (const command of commands) {
      const run = spawnSync("/bin/sh", ["-c", command], { encoding: "utf8", env: { PATH: replacementBin } });
      expect(run.status).toBe(0);
      expect(run.stdout).toBe("");
    }
  });
});

describe("retireNpmPowerShellShim — PowerShell runs the .cmd, never the .ps1", () => {
  const OURS = '#!/usr/bin/env pwsh\n& "bun$exe"  "$basedir/node_modules/ai-engineering/bin/ai-eng.js" $args\n';

  test("removes npm's .ps1 for this package when its .cmd is beside it", () => {
    const dir = binDir("retire-ours", ["ai-eng", "ai-eng.cmd"]);
    writeFileSync(join(dir, "ai-eng.ps1"), OURS);
    expect(retireNpmPowerShellShim("win32", dir)).toStartWith("✓ removed npm's ");
    expect(existsSync(join(dir, "ai-eng.ps1"))).toBe(false);
    expect(existsSync(join(dir, "ai-eng.cmd"))).toBe(true);
  });

  test("keeps a .ps1 that launches something else, one with no .cmd to fall back on, and everything off Windows", () => {
    const foreign = binDir("retire-foreign", ["ai-eng.cmd"]);
    writeFileSync(join(foreign, "ai-eng.ps1"), "& my-own-tool $args\n");
    expect(retireNpmPowerShellShim("win32", foreign)).toBeNull();
    expect(existsSync(join(foreign, "ai-eng.ps1"))).toBe(true);

    const lonely = binDir("retire-lonely", []);
    writeFileSync(join(lonely, "ai-eng.ps1"), OURS);
    expect(retireNpmPowerShellShim("win32", lonely)).toBeNull();
    expect(existsSync(join(lonely, "ai-eng.ps1"))).toBe(true);

    // The first .ps1 on PATH is the one PowerShell runs: a later one is not touched for it.
    const later = binDir("retire-later", ["ai-eng.cmd"]);
    writeFileSync(join(later, "ai-eng.ps1"), OURS);
    expect(retireNpmPowerShellShim("win32", `${lonely};${later}`)).toBeNull();
    expect(existsSync(join(later, "ai-eng.ps1"))).toBe(true);

    const posix = binDir("retire-posix", ["ai-eng.cmd"]);
    writeFileSync(join(posix, "ai-eng.ps1"), OURS);
    expect(retireNpmPowerShellShim("darwin", posix)).toBeNull();
    expect(existsSync(join(posix, "ai-eng.ps1"))).toBe(true);
  });
});

describe("withLauncher — only the call is renamed", () => {
  test("every hook line calls the shim, and the guards still probe for any ai-eng", () => {
    const rendered = withLauncher(embeddedTemplate("settings.claude.json.tpl"), "ai-eng.cmd");
    expect(rendered).not.toContain('"ai-eng chain ');
    expect(rendered).toContain('"ai-eng.cmd chain PreToolUse"');
    const copilot = withLauncher(embeddedTemplate("settings.copilot.json.tpl"), "ai-eng.cmd");
    expect(copilot).toContain("command -v ai-eng >/dev/null 2>&1 || exit 0; ai-eng.cmd chain PreToolUse");
  });

  test("a repo carrier is the same bytes on every OS: only machine files name the launcher", () => {
    // Run on any OS: the repo render never depends on this machine's PATH.
    expect(carrierFiles("cursor", "repo")!.main).toBe(embeddedTemplate("settings.cursor.json.tpl"));
    expect(carrierFiles("copilot-cli", "repo")!.main).toBe(embeddedTemplate("settings.copilot.json.tpl"));
  });

  test("3.0.0's Copilot lines are ours: a re-init replaces them instead of adding a second hook", () => {
    const legacy = (event: string) => ({ type: "command", command: `command -v ai-eng >/dev/null 2>&1 && ai-eng chain ${event} --surface copilot-cli || exit 0`, timeoutSec: 10 });
    const old = `${JSON.stringify({ version: 1, hooks: { preToolUse: [legacy("PreToolUse")], postToolUse: [legacy("PostToolUse")] } }, null, 2)}\n`;
    const merged = mergeSharedText(old, embeddedTemplate("settings.copilot.json.tpl"));
    if ("refused" in merged) throw new Error(merged.refused);
    const hooks = (JSON.parse(merged.text) as { hooks: Record<string, unknown[]> }).hooks;
    expect(hooks["preToolUse"]).toHaveLength(1);
    expect(hooks["postToolUse"]).toHaveLength(1);
  });

  test("a Windows-rendered entry is ours: a re-init replaces it, uninstall takes it out", () => {
    const windows = withLauncher(embeddedTemplate("settings.claude.json.tpl"), "ai-eng.cmd", true);
    // PowerShell would hand Claude exit 1 for the chain's 2, so every line passes the status on.
    // A shim that was never started leaves $LASTEXITCODE unset, and 1 is the exit Claude Code
    // shows as a hook error while the action runs: a missing guard is seen and stops nobody.
    for (const [event, commands] of Object.entries(windowsEvents("settings.claude.json.tpl"))) {
      expect(commands).toEqual([`set LASTEXITCODE 1; ai-eng.cmd chain ${event}; exit $LASTEXITCODE`]);
    }
    expect(withLauncher(embeddedTemplate("settings.codex.json.tpl"), "ai-eng.cmd")).not.toContain("LASTEXITCODE");

    const user = `${JSON.stringify({ model: "opus" }, null, 2)}\n`;
    const installed = mergeWith(user, windows);
    const reinstalled = mergeWith(installed.text, windows);
    expect(reinstalled.changed).toBe(false);
    expect(stripSharedText(installed.text)).toBe(user);
  });

  // Earlier releases wrote no status default, then a default of 2 on the tool-call line that
  // refused the call. Update and removal must know both, or the shim runs twice or never comes out.
  test.each([
    ["without a status default", "ai-eng.cmd chain PreToolUse; exit $LASTEXITCODE"],
    ["with the default that refused the call", "set LASTEXITCODE 2; ai-eng.cmd chain PreToolUse; exit $LASTEXITCODE"],
  ])("an earlier Windows line %s is still ours: update replaces it and uninstall takes every line out", (_form, earlierLine) => {
    const current = withLauncher(embeddedTemplate("settings.claude.json.tpl"), "ai-eng.cmd", true);
    const previous = current
      .replace("set LASTEXITCODE 1; ai-eng.cmd chain PreToolUse; exit $LASTEXITCODE", earlierLine)
      .replaceAll("set LASTEXITCODE 1; ", "");
    expect(previous).toContain(`"${earlierLine}"`);
    const user = `${JSON.stringify({ model: "opus" }, null, 2)}\n`;

    const updated = mergeWith(mergeWith(user, previous).text, current);
    const hooks = (JSON.parse(updated.text) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }).hooks;
    const commands = Object.values(hooks).flatMap((matchers) => matchers.flatMap((matcher) => matcher.hooks.map((hook) => hook.command)));
    expect([...commands].sort()).toEqual(Object.values(windowsEvents("settings.claude.json.tpl")).flat().sort());
    expect(stripSharedText(updated.text)).toBe(user);
  });

  // Judged by the status alone, so the child's output is dropped: on Linux Bun returns from
  // spawnSync only once the output pipes reach EOF, and this child's answer outlived them on
  // ubuntu-latest (status null at the limit). The limits below are hang guards, not a speed
  // assertion: a cold PowerShell start took 2.65 s on an idle runner and was still unanswered
  // at 10 s on a contended one for this same commit, so a tight clock reports a slow machine as
  // a wrong status. The child's limit stays under the test's, so a PowerShell that never answers
  // is reported here instead of timing the test out.
  test("PowerShell exits 1 when the shim is not on PATH, so the action runs and the session shows the hook error", () => {
    if (POWER_SHELL === null) return; // no PowerShell on this machine: nothing to observe
    const command = windowsEvents("settings.claude.json.tpl")["PreToolUse"]![0]!;
    // The machine after an npm reinstall that left no .cmd: `ai-eng.cmd` cannot start. 2 would
    // stop the call and 0 would hide the fault.
    const withoutShim = mkdtempSync(join(sandbox, "no-shim-"));
    const unguarded = spawnSync(POWER_SHELL, ["-NoProfile", "-NonInteractive", "-Command", command], {
      env: envWithPath(process.env, withoutShim),
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "git commit --no-verify -m probe" } }),
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 90_000,
    });
    // A child Bun had to kill never answered, which is a machine too slow to observe, not a
    // status: the signal in the message says which one happened.
    expect({ status: unguarded.status, signal: unguarded.signal ?? null }).toEqual({ status: 1, signal: null });
  }, { timeout: 120_000 });

  test("the same line in the POSIX shell keeps the chain's status, and a shim that cannot start is an error, never a stop", () => {
    if (process.platform === "win32") return; // Git Bash and PowerShell are the Windows pair
    const command = windowsEvents("settings.claude.json.tpl")["PreToolUse"]![0]!;
    // The oracle is the chain's own status: an allow stays an allow, a deny stays a deny.
    for (const chainStatus of [0, 2]) {
      const shimDir = binDir(`shim-status-${chainStatus}`, ["ai-eng.cmd"]);
      const shim = join(shimDir, "ai-eng.cmd");
      writeFileSync(shim, `#!/bin/sh\nexit ${chainStatus}\n`);
      chmodSync(shim, 0o755);
      const ran = spawnSync("/bin/sh", ["-c", command], { env: envWithPath(process.env, shimDir), encoding: "utf8", input: "{}" });
      expect(ran.status).toBe(chainStatus);
    }
    const noShim = mkdtempSync(join(sandbox, "no-shim-posix-"));
    const missing = spawnSync("/bin/sh", ["-c", command], { env: envWithPath(process.env, noShim), encoding: "utf8", input: "{}" });
    expect(missing.status).toBe(127);
  });
});

describe("the Copilot template — one file the CLI and VS Code both read", () => {
  const toolCallHook = (JSON.parse(embeddedTemplate("settings.copilot.json.tpl")) as { hooks: { preToolUse: Array<{ command: string; powershell: string }> } }).hooks.preToolUse[0]!;

  /** What each state of the installed guard answers: Copilot refuses a call on any exit but 0,
   *  so only the chain's own 2 may leave the line. Null is a machine without `ai-eng`. */
  const ANSWERS: Array<[string, number | null, number]> = [
    ["allows", 0, 0],
    ["stops the call", 2, 2],
    ["crashes", 1, 0],
    ["is killed", 137, 0],
    ["is missing", null, 0],
  ];

  function pathWhereChainExits(status: number | null): string {
    const folder = binDir(`copilot-${status}`, []);
    if (status === null) return folder;
    writeFileSync(join(folder, "ai-eng"), `#!/bin/sh\nexit ${status}\n`);
    chmodSync(join(folder, "ai-eng"), 0o755);
    return folder;
  }

  test.skipIf(process.platform === "win32").each(ANSWERS)("the tool-call line when ai-eng %s (exit %p) leaves as %p", (_state, chainStatus, expected) => {
    const env = envWithPath(process.env, pathWhereChainExits(chainStatus));
    expect(spawnSync("/bin/sh", ["-c", toolCallHook.command], { env, input: "{}" }).status).toBe(expected);
  });

  // Off Windows PowerShell starts the same shims; on Windows a shim needs a .cmd, which the
  // PowerShell test above already starts.
  test.skipIf(process.platform === "win32" || POWER_SHELL === null).each(ANSWERS)("its PowerShell twin when ai-eng %s (exit %p) leaves as %p", (_state, chainStatus, expected) => {
    const env = envWithPath(process.env, pathWhereChainExits(chainStatus));
    const run = spawnSync(POWER_SHELL!, ["-NoProfile", "-NonInteractive", "-Command", toolCallHook.powershell], { env, input: "{}", stdio: ["pipe", "ignore", "ignore"], timeout: 90_000 });
    expect({ status: run.status, signal: run.signal ?? null }).toEqual({ status: expected, signal: null });
  }, { timeout: 120_000 });

  test("VS Code selects the Copilot surface: one carrier set, so no hook runs twice", () => {
    expect(canonicalSurfaceId("vscode")).toBe("copilot-cli");
    expect(canonicalSurfaceId("copilot-vscode")).toBe("copilot-cli");
    expect(canonicalSurfaceId("copilot")).toBe("copilot-cli");
  });
});
