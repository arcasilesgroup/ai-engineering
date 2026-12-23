// The guard inside Infinitary. Intent: the person's ask that ai-engineering's guard stops any
// Infinitary model through its hooks, set up and removed with one command, with nothing
// passing unchecked when the guard is missing.
//
// Infinitary's contract, read from 0.8.20 (docs/hooks.md): a hook gets Claude Code's input
// without a call id, exit 2 stops the call, any other exit lets it run.

import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { infinitaryMain } from "../src/commands/infinitary.ts";
import { PRE_TOOL_COMMAND, POST_TOOL_COMMAND, addInfinitaryHooks, removeInfinitaryHooks } from "../src/surfaces/infinitary.ts";
import { carrierFiles } from "../src/surfaces/adapters.ts";
import { mergeSharedText } from "../src/install.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

const cli = join(import.meta.dir, "..", "src", "cli.ts");
const before = snapshotSandboxEnv();
const scratch = mkdtempSync(join(tmpdir(), "ai-eng-infinitary-spec-"));
const machine = join(scratch, "home");
const settings = join(machine, ".claude", "settings.json");

/** A PATH holding `sh`'s own tools and, when given one, an `ai-eng` with this body. */
function pathWith(name: string, body: string | null): string {
  const bin = join(scratch, name);
  mkdirSync(bin, { recursive: true });
  if (body !== null) {
    writeFileSync(join(bin, "ai-eng"), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, "ai-eng"), 0o755);
  }
  return `${bin}:/usr/bin:/bin`;
}

let sourcePath = "";
beforeAll(() => {
  process.env["AI_ENG_HOME"] = machine;
  mkdirSync(join(machine, ".claude"), { recursive: true });
  sourcePath = pathWith("source", `exec '${process.execPath}' '${cli}' "$@"`);
});
afterAll(() => {
  restoreSandboxEnv(before);
  rmSync(scratch, { recursive: true, force: true });
});

function governedRepo(name: string): string {
  const repo = join(scratch, name);
  mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
  mkdirSync(join(repo, ".git"), { recursive: true });
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  return repo;
}

type Call = { repo: string; tool: string; input: Record<string, unknown>; session?: string; response?: unknown };

/** One hook line run as Infinitary runs it: `sh -c`, in the working copy, its input on stdin. */
function hook(command: string, call: Call, path = sourcePath, extra: Record<string, unknown> = {}) {
  const event = command === POST_TOOL_COMMAND ? "PostToolUse" : "PreToolUse";
  const run = spawnSync("/bin/sh", ["-c", command], {
    cwd: call.repo,
    env: { PATH: path, HOME: machine, AI_ENG_HOME: machine, AI_ENG_NO_UPDATE_NOTICES: "1" },
    input: JSON.stringify({
      session_id: call.session ?? "crew-1",
      cwd: call.repo,
      hook_event_name: event,
      tool_name: call.tool,
      tool_input: call.input,
      ...(call.response === undefined ? {} : { tool_response: call.response }),
      ...extra,
    }),
    encoding: "utf8",
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

describe.skipIf(process.platform === "win32")("the installed hook line", () => {
  test("denies a forbidden action with the guard's reason and nothing about a fix", () => {
    const run = hook(PRE_TOOL_COMMAND, { repo: governedRepo("deny"), tool: "Bash", input: { command: "git commit --no-verify -m x" } });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("[ai-eng] no-verify:");
    expect(run.stderr).not.toContain("could not check");
  });

  test("lets normal work pass", () => {
    const repo = governedRepo("pass");
    expect(hook(PRE_TOOL_COMMAND, { repo, tool: "Bash", input: { command: "ls -la" } }).status).toBe(0);
    expect(hook(PRE_TOOL_COMMAND, { repo, tool: "Edit", input: { file_path: join(repo, "a.ts"), old_string: "1", new_string: "2" } }).status).toBe(0);
    expect(hook(PRE_TOOL_COMMAND, { repo, tool: "Grep", input: { pattern: "age" } }).status).toBe(0);
  });

  test("stops every action and names the fix when the program is missing", () => {
    const run = hook(PRE_TOOL_COMMAND, { repo: governedRepo("missing"), tool: "Bash", input: { command: "ls" } }, pathWith("none", null));
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("npm i -g ai-engineering");
    expect(run.stderr).toContain("Settings, General, Hooks");
  });

  test("stops the action when the program breaks with an exit Infinitary would let pass", () => {
    const run = hook(PRE_TOOL_COMMAND, { repo: governedRepo("broken"), tool: "Bash", input: { command: "ls" } }, pathWith("broken", "exit 1"));
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("could not check this action");
  });

  test("judges a command a Claude agent runs through Monitor", () => {
    const run = hook(PRE_TOOL_COMMAND, { repo: governedRepo("monitor"), tool: "Monitor", input: { command: "git commit --no-verify -m x" } });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("no-verify");
  });

  test("lets a test run repeat while its output changes", () => {
    const repo = governedRepo("repeat");
    const call = { repo, tool: "Bash", input: { command: "make check" }, session: "repeat" };
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect(hook(PRE_TOOL_COMMAND, call).status).toBe(0);
      expect(hook(POST_TOOL_COMMAND, { ...call, response: { stdout: `${attempt} failures left` } }).status).toBe(0);
    }
  });

  test("keeps its own loop count beside Claude Code's hook in the same session", () => {
    const repo = governedRepo("books");
    const call = { repo, tool: "Bash", input: { command: "make build" }, session: "books" };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(hook("ai-eng chain PreToolUse", call, sourcePath, { tool_use_id: `use-${attempt}`, permission_mode: "default" }).status).toBe(0);
      expect(hook(PRE_TOOL_COMMAND, call).status).toBe(0);
    }
  });

  test("never claims it redacted a result, which Infinitary cannot replace", () => {
    const token = ["ghp", ["A1b2", "C3d4", "E5f6", "G7h8", "I9j0", "K1l2", "M3n4", "O5p6"].join("")].join("_");
    const run = hook(POST_TOOL_COMMAND, { repo: governedRepo("secret"), tool: "Bash", input: { command: "env" }, response: { stdout: `TOKEN=${token}` } });
    expect(run.stderr).toContain("spoken-secret");
    expect(run.stderr).not.toContain("redacted");
    expect(run.stdout + run.stderr).not.toContain("A1b2C3d4E5f6G7h8");
    expect(run.stdout).not.toContain("updatedToolOutput");
  });
});

const PERSONAL = `${JSON.stringify({ model: "opus", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "my-own-check" }] }] } }, null, 2)}\n`;

describe("adding and removing", () => {
  const commandsIn = (event: string): string[] =>
    (JSON.parse(readFileSync(settings, "utf8")) as { hooks: Record<string, { hooks: { command: string }[] }[]> })
      .hooks[event]!.flatMap((group) => group.hooks.map((entry) => entry.command));

  test("adds its two hooks once beside the person's own, and removing restores the file", () => {
    writeFileSync(settings, PERSONAL);
    expect(addInfinitaryHooks()).toBe("written");
    expect(addInfinitaryHooks()).toBe("unchanged");
    expect(commandsIn("PreToolUse")).toEqual(["my-own-check", PRE_TOOL_COMMAND]);
    expect(commandsIn("PostToolUse")).toEqual([POST_TOOL_COMMAND]);
    expect(removeInfinitaryHooks()).toBe("written");
    expect(readFileSync(settings, "utf8")).toBe(PERSONAL);
  });

  test("survives Claude Code's carrier being written again, and leaves that carrier on removal", () => {
    const claude = carrierFiles("claude-code")!.main;
    writeFileSync(settings, claude);
    addInfinitaryHooks();
    const merged = mergeSharedText(readFileSync(settings, "utf8"), claude);
    if ("refused" in merged) throw new Error(merged.refused);
    writeFileSync(settings, merged.text);
    expect(commandsIn("PreToolUse")).toContain(PRE_TOOL_COMMAND);
    removeInfinitaryHooks();
    expect(commandsIn("PreToolUse").join()).not.toContain("infinitary");
    expect(commandsIn("PreToolUse")).toHaveLength(1);
  });

  test("never deletes the settings file, which may have been the person's before", () => {
    writeFileSync(settings, "{}\n");
    addInfinitaryHooks();
    expect(removeInfinitaryHooks()).toBe("written");
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({});
  });

  test("has nothing to remove where there is no settings folder", () => {
    rmSync(dirname(settings), { recursive: true, force: true });
    expect(removeInfinitaryHooks()).toBe("unchanged");
    expect(existsSync(dirname(settings))).toBe(false);
    mkdirSync(dirname(settings));
  });

  test("leaves a file it cannot rewrite exactly as it was", () => {
    const commented = '{\n  // mine\n  "model": "opus"\n}\n';
    writeFileSync(settings, commented);
    expect(addInfinitaryHooks()).toEqual({ refused: "not-json" });
    expect(readFileSync(settings, "utf8")).toBe(commented);
    rmSync(settings);
  });

  test("refuses to set up on Windows, where no line is proven to fail closed", () => {
    expect(infinitaryMain(["add"], "win32")).toBe(2);
    expect(existsSync(settings)).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("ai-eng infinitary", () => {
  const eng = (args: string[], path: string) =>
    spawnSync(process.execPath, [cli, "infinitary", ...args], {
      env: { PATH: path, HOME: machine, AI_ENG_HOME: machine, AI_ENG_NO_UPDATE_NOTICES: "1" },
      encoding: "utf8",
    });

  /** In process, so the command's own lines are measured; the hook line it probes still
   *  finds `ai-eng` on the given PATH. */
  const command = (action: "add" | "remove", path: string) => {
    let said = "";
    const keptPath = process.env["PATH"];
    const spies = [process.stdout, process.stderr].map((stream) =>
      spyOn(stream, "write").mockImplementation((chunk: string | Uint8Array) => {
        said += String(chunk);
        return true;
      }));
    process.env["PATH"] = path;
    try {
      const status = infinitaryMain([action]);
      return { status, said: said.replace(/\s+/g, " ") };
    } finally {
      process.env["PATH"] = keptPath;
      for (const spy of spies) spy.mockRestore();
    }
  };

  test("add says what it wrote, where, how long an action takes and what is not covered", () => {
    rmSync(settings, { force: true });
    rmSync(join(machine, "cache", "loop"), { recursive: true, force: true });
    const added = command("add", sourcePath);
    expect(added.status).toBe(0);
    expect(added.said).toContain("settings.json");
    expect(added.said).toMatch(/first action \d+ ms, then \d+ ms each/);
    expect(added.said).toContain("first mate");
    // The check before writing runs in a machine home of its own.
    expect(existsSync(join(machine, "cache", "loop"))).toBe(false);
    const removed = command("remove", sourcePath);
    expect(removed.status).toBe(0);
    expect(removed.said).toContain("turn off both");
    expect(readFileSync(settings, "utf8")).not.toContain("--surface infinitary");
  });

  test("add writes nothing when the program on PATH does not deny", () => {
    rmSync(settings, { force: true });
    const run = command("add", pathWith("permissive", "exit 0"));
    expect(run.status).toBe(1);
    expect(run.said).toContain("did not deny");
    expect(existsSync(settings)).toBe(false);
  });

  test("prints its usage for anything but add and remove", () => {
    const run = eng(["install"], sourcePath);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("usage: ai-eng infinitary add | remove");
  });
});
