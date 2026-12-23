// src/surfaces/infinitary.ts — the guard inside Infinitary. Infinitary starts its agents
// without Claude Code's settings, but runs the user-level hooks its owner turns on, on every
// model it serves, speaking Claude Code's protocol. So the guard is two entries in that same
// settings file, told apart from Claude Code's own by `--surface infinitary`.

import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { machineBase, INFINITARY_SURFACE } from "../env.ts";
import { editSharedJson } from "../install.ts";
import { editMachineSettings, type MachineEdit } from "./carriers-install.ts";

const MARKER = `--surface ${INFINITARY_SURFACE}`;

const UNCHECKED =
  "ai-engineering could not check this action, so it did not run. "
  + "Fix: install the guard with `npm i -g ai-engineering`, "
  + "or turn this hook off in Infinitary under Settings, General, Hooks.";

/** Infinitary lets a call run on any exit other than 2, so every failure of the guard,
 *  a missing program included, has to leave as 2. A bare `ai-eng` on purpose: Infinitary
 *  copies each file a hook names and refuses one over 1 MiB, which the packaged binary is. */
export const PRE_TOOL_COMMAND =
  `ai-eng chain PreToolUse ${MARKER}; verdict=$?; [ $verdict -eq 0 ] && exit 0; `
  + `[ $verdict -eq 2 ] || echo '${UNCHECKED}' >&2; exit 2`;

/** Reads each result for injected instructions and leaked secrets, and lets the loop guard
 *  tell a repeated test run that made progress from a stuck one. */
export const POST_TOOL_COMMAND = `ai-eng chain PostToolUse ${MARKER}`;

/** Longer than Claude Code's own 5 s: Infinitary refuses the call when the limit passes, and
 *  the first call after an update starts cold. */
const TIMEOUT_SECONDS = 10;

const HOOKS = {
  // Every call: an empty matcher is what makes a missing guard stop all of them.
  PreToolUse: { matcher: "", command: PRE_TOOL_COMMAND },
  PostToolUse: {
    matcher: "Bash|PowerShell|shell|command|Monitor|Edit|Write|MultiEdit|NotebookEdit|Read|NotebookRead|ReadFile|WebFetch|Fetch|WebSearch|mcp__.*",
    command: POST_TOOL_COMMAND,
  },
} as const;

export function infinitarySettingsPath(): string {
  return join(machineBase(), ".claude", "settings.json");
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** A hook line of ours for Infinitary, this release's or an earlier one's. */
function isInfinitaryHook(hook: unknown): boolean {
  return isObject(hook) && typeof hook["command"] === "string"
    && hook["command"].startsWith("ai-eng chain ") && hook["command"].includes(MARKER);
}

/** The settings without our hooks; a group or event emptied by that goes too. */
function withoutOurs(settings: Json): Json {
  if (!isObject(settings["hooks"])) return settings;
  const events: Json = {};
  for (const [event, groups] of Object.entries(settings["hooks"])) {
    if (!Array.isArray(groups)) {
      events[event] = groups;
      continue;
    }
    const kept = groups.flatMap((group) => {
      if (!isObject(group) || !Array.isArray(group["hooks"]) || !group["hooks"].some(isInfinitaryHook)) return [group];
      const hooks = group["hooks"].filter((hook) => !isInfinitaryHook(hook));
      return hooks.length === 0 ? [] : [{ ...group, hooks }];
    });
    if (kept.length > 0 || groups.length === 0) events[event] = kept;
  }
  if (Object.keys(events).length > 0) return { ...settings, hooks: events };
  const { hooks: _emptied, ...others } = settings;
  return others;
}

function withOurs(settings: Json): Json {
  const cleaned = withoutOurs(settings);
  const events: Json = isObject(cleaned["hooks"]) ? { ...cleaned["hooks"] } : {};
  for (const [event, { matcher, command }] of Object.entries(HOOKS)) {
    const groups = Array.isArray(events[event]) ? events[event] : [];
    events[event] = [...groups, { matcher, hooks: [{ type: "command", command, timeout: TIMEOUT_SECONDS }] }];
  }
  return { ...cleaned, hooks: events };
}

export function addInfinitaryHooks(): MachineEdit {
  const path = infinitarySettingsPath();
  mkdirSync(dirname(path), { recursive: true });
  return editMachineSettings(path, (current) =>
    current === null ? { text: `${JSON.stringify(withOurs({}), null, 2)}\n` } : editSharedJson(current, withOurs));
}

/** The file stays, even emptied: nothing records whether the person had it before. */
export function removeInfinitaryHooks(): MachineEdit {
  const path = infinitarySettingsPath();
  // Without its folder the file cannot be opened for custody, which would read as a refusal.
  if (!existsSync(path)) return "unchanged";
  return editMachineSettings(path, (current) =>
    current === null ? { refused: "settings-unreadable" } : editSharedJson(current, withoutOurs));
}
