// `ai-eng infinitary add | remove` — the guard inside Infinitary. A machine command, not a
// repo one: Infinitary reads its owner's settings, and the guard judges only governed repos.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addInfinitaryHooks, infinitarySettingsPath, PRE_TOOL_COMMAND, removeInfinitaryHooks } from "../surfaces/infinitary.ts";
import { verbUsage } from "../shared-verbs.ts";
import * as ui from "../ui.ts";
import { VERSION } from "../version.ts";

const NOT_COVERED = [
  "Infinitary's first mate, and what the app does itself (merges, secret runs, its own git): no hook runs there",
  "folders with no .ai-engineering/config.toml: the guard allows every call in them",
  "what a program started by an allowed command does, and crew computers running Windows",
];

/** A Windows hook line runs in cmd.exe, where this line would let a failing guard pass. */
function refusedOnThisSystem(platform: NodeJS.Platform): string | null {
  return platform === "win32"
    ? "Infinitary on Windows runs hooks with cmd.exe, and ai-eng has no line proven to fail closed there."
    : null;
}

export function infinitaryMain(args: string[], platform: NodeJS.Platform = process.platform): number {
  const action = args[0];
  if (args.length !== 1 || (action !== "add" && action !== "remove")) {
    process.stderr.write(`${verbUsage("infinitary")}\n`);
    return 2;
  }
  ui.frame(ui.frameTitle(`infinitary ${action}`, "this machine", VERSION));
  return action === "add" ? add(platform) : remove();
}

function add(platform: NodeJS.Platform): number {
  const refused = refusedOnThisSystem(platform);
  if (refused !== null) {
    ui.fail(refused);
    ui.end("Nothing changed.");
    return 2;
  }
  // Before writing: Claude Code reads the same file, so a line that cannot decide would stop it too.
  const probe = probeGuard();
  if (probe === null) {
    ui.fail("The hook line did not deny a forbidden action. Check that `ai-eng` on PATH is this release.");
    ui.end("Nothing changed.");
    return 1;
  }
  const path = infinitarySettingsPath();
  const result = addInfinitaryHooks();
  if (typeof result === "object") return leftAlone(path, result.refused);
  ui.file(result === "written" ? "updated" : "unchanged", path, "two hooks: before each action and after it");
  ui.section("Checked here", [
    { mark: "ok", text: "a forbidden action is denied" },
    { mark: "info", text: `first action ${probe.firstMs} ms, then ${probe.typicalMs} ms each (median of ${probe.samples})` },
  ]);
  ui.section("Not covered", NOT_COVERED.map((text) => ({ mark: "warn" as const, text })));
  ui.end("Next, in Infinitary: Settings, General, Hooks. Turn Hooks on, then Turn on both ai-eng hooks. Nothing is guarded until you do.");
  return 0;
}

function remove(): number {
  const path = infinitarySettingsPath();
  const result = removeInfinitaryHooks();
  if (typeof result === "object") return leftAlone(path, result.refused);
  if (result === "unchanged") ui.file("unchanged", path, "it held no Infinitary hooks");
  else ui.file("updated", path, "Infinitary hooks removed, yours kept");
  ui.end("Infinitary keeps the copy you turned on: in Settings, General, Hooks, turn off both ai-eng hooks.");
  return 0;
}

function leftAlone(path: string, reason: string): number {
  ui.fail(`${path} left alone (${reason}): it is not a plain JSON file this command can rewrite without reformatting it.`);
  ui.end("Nothing changed.");
  return 1;
}

export type Probe = { firstMs: number; typicalMs: number; samples: number };

const SAMPLES = 9;

/** Runs the hook line as Infinitary would, in a throwaway governed folder: one denial,
 *  then ordinary calls, each timed. Null when the denial did not happen. The first call is
 *  apart because it pays for a cold program. */
export function probeGuard(): Probe | null {
  const folder = mkdtempSync(join(tmpdir(), "ai-eng-infinitary-"));
  try {
    const repo = join(folder, "repo");
    mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
    mkdirSync(join(repo, ".git"));
    writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    // Outside the repo, where the guard accepts it: the probe leaves nothing in the person's own.
    const env = { ...process.env, AI_ENG_HOME: join(folder, "home") };
    const run = (command: string): { status: number | null; ms: number } => {
      const started = performance.now();
      const { status } = spawnSync("/bin/sh", ["-c", PRE_TOOL_COMMAND], {
        cwd: repo,
        env,
        input: JSON.stringify({ session_id: "ai-eng-probe", cwd: repo, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }),
        timeout: 10_000,
      });
      return { status, ms: Math.round(performance.now() - started) };
    };
    const first = run("git commit --no-verify -m probe");
    if (first.status !== 2) return null;
    // Each call differs, so the loop guard does not count them as one repeated call.
    const rest = Array.from({ length: SAMPLES }, (_, index) => run(`ls # ${index}`));
    if (rest.some((call) => call.status !== 0)) return null;
    const sorted = rest.map((call) => call.ms).sort((a, b) => a - b);
    return { firstMs: first.ms, typicalMs: sorted[Math.floor(SAMPLES / 2)]!, samples: SAMPLES };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
