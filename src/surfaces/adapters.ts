// src/surfaces/adapters.ts — the surfaces registry and carrier table: the declared surfaces
// (SURFACES, from surfaces.json), where each host reads its carrier, and the template each
// carrier is written from (with this machine's hook launcher taken into account). The work
// that hangs off the table lives in its own modules: canon-install.ts (canon + mirrors),
// machine-state.ts (the machine.json record and its custody) and carriers-install.ts
// (writing and removing the carriers).

import surfacesJson from "./surfaces.json";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { basename, delimiter, dirname, join } from "node:path";
import { buildStampPath } from "../../bin/ai-eng.js";
import { machineBase, INFINITARY_SURFACE } from "../env.ts";
import { VERSION } from "../version.ts";
import { AGY_FAIL_SOFT_POSIX, EXIT_STATUS_DEFAULT, KEEP_EXIT_STATUS, agyFailSoftWindows, portableHookText, sha256 } from "../install.ts";
import {
  embeddedTemplate, embeddedChainBundle, isReleasedProgram,
} from "../embed.ts";
import type { Dialect } from "../chain/dialect.ts";

export type Surface = {
  readonly id: string;
  readonly label: string;
  /** The hosts this one surface serves, when it serves more than itself: the Copilot
   *  CLI and Copilot in VS Code read the same hook files, so they are one surface and two
   *  hosts. Absent means the surface is its only host. */
  readonly hosts?: readonly string[];
  /** The date a live probe on the measuring machine saw a denied call really denied
   *  (docs/surface-capability-matrix.md). Absent means never verified. The standing every
   *  document prints is derived from this and `can.deny` (surfaceStanding). */
  readonly verified?: string;
  /** The host's denial vocabulary in the chain (chain/dialect.ts). Absent for the
   *  hosts that run the chain in-process — their template turns the outcome into
   *  throw/block itself. */
  readonly dialect?: Dialect;
  readonly can: {
    /** `true` we deny · `"throw"` we deny by throwing (in-process hosts) · `"host-only"`
     *  the HOST can deny through its own permissions and we have no hook to run in — the
     *  two are different facts, and collapsing them made the picker print "can't block
     *  tool calls" about a host that can. */
    readonly deny: boolean | "throw" | "host-only";
    readonly rewriteOut: boolean | "total-replacement";
    /** The native goal loop — "unverified" means plausible but never
     *  measured with a receipt, "none" that the human loop is the honest mode
     *  there (Pi: extensions only; Zed: skills-only). Nothing is "native" until
     *  a receipt says so, and the field never guesses upward. */
    readonly loop: "native" | "unverified" | "none";
    /** The measurement behind `loop` — the installed version and the flag that
     *  grants it. A claim about a surface carries its evidence or it is a guess:
     *  the registry test refuses `native` and `none` without one. */
    readonly loopEvidence?: string;
  };
  readonly carriers: readonly Carrier[];
  readonly note?: string;
};

/** Where a host READS its carrier, and the evidence for it. A path claimed from memory
 *  fails in silence: a carrier written where the host never reads it, with doctor green.
 *  Every path here carries its source and the date it was read, so a stale claim is a
 *  delta against a recorded measurement instead of against somebody's memory. */
export type Carrier = {
  /** `machine` = the user's home, written once per machine; `repo` = inside the
   *  governed repo, for the readers that only exist there. */
  readonly scope: "repo" | "machine";
  /** `settings` files may already belong to the user and are MERGED into by marker;
   *  `module` files are ours whole. */
  readonly kind: "settings" | "module";
  /** Home-relative when scope is machine, repo-relative when repo. Never absolute:
   *  a machine path in a versioned file is a leak. */
  readonly path: string;
  /** The chain bundle that must sit beside an in-process carrier. */
  readonly chain?: string;
  /** The environment variable this host resolves its agent directory from (omp and pi:
   *  PI_CODING_AGENT_DIR). A relocatable agent dir is not a detail — the carrier has to
   *  land where the host will look, or it is the `.agents/hooks/` bug again. */
  readonly agentDirEnv?: string;
  /** The program that reads this carrier when it is not the surface's own: Grok Build
   *  installs itself as `cursor-agent` and does not run Cursor's hook file. */
  readonly reader?: "grok-build";
  readonly source: string;
  readonly measured: string;
};

export const SURFACES: Surface[] = (surfacesJson as { surfaces: Surface[] }).surfaces;

/** The carrier this surface keeps in the repo (Cursor and Copilot, whose cloud readers
 *  only see the checkout). Null for everything else. */
export function repoCarrier(surface: Surface): Carrier | null {
  return surface.carriers.find((carrier) => carrier.scope === "repo") ?? null;
}

/** The carrier this surface keeps on the machine. Null for a host that only reads repo
 *  files. */
export function machineCarrier(surface: Surface): Carrier | null {
  return surface.carriers.find((carrier) => carrier.scope === "machine") ?? null;
}

/** Where a carrier's path is rooted: the machine base, unless this host resolves its
 *  agent directory from an environment variable that IS set — then that, because that is
 *  where the host will look. Installing a carrier the host never reads is the bug this
 *  whole table exists to end, and a relocatable agent dir is the same bug wearing a hat. */
export function carrierBase(placement: Carrier): string {
  if (placement.scope === "machine" && placement.agentDirEnv !== undefined) {
    const override = process.env[placement.agentDirEnv];
    if (override !== undefined && override.length > 0) return override;
  }
  return machineBase();
}

/** The absolute path of a carrier file (the entry, or its chain bundle). One function for
 *  the installer, the remover and doctor: two resolutions of the same path is how a
 *  carrier gets written somewhere and checked somewhere else. */
export function carrierPath(placement: Carrier, relative?: string): string {
  const rel = relative ?? placement.path;
  const base = carrierBase(placement);
  if (base === machineBase()) return join(base, rel);
  // The host's agent dir already IS the `.omp/agent`, `.pi/agent` or `.grok` the path names.
  return join(base, rel.replace(/^\.(?:(?:omp|pi)\/agent|grok)\//, ""));
}

/** surface id → the entry template and whether the host needs the chain bundle
 *  beside it. Copilot's one template carries a `command` plus a `powershell` form, so the
 *  same repo file guards both shells; it exits 0 when `ai-eng` is not on PATH (fail OPEN
 *  on a missing binary, on purpose — a machine without it is not locked out). Null for a
 *  surface with no generator: no adapter, no offer. */
type CarrierTemplate = { main: string; chain: boolean; isExitStatusRead?: boolean };

const CARRIER_TEMPLATES: Record<string, CarrierTemplate> = {
  // Claude denies by exit status (2); every other JSON host but Grok Build reads the verdict
  // from stdout.
  "claude-code": { main: "settings.claude.json.tpl", chain: false, isExitStatusRead: true },
  "oh-my-pi": { main: "plugin.omp.ts.tpl", chain: true },
  opencode: { main: "plugin.opencode.ts.tpl", chain: true },
  pi: { main: "plugin.pi.ts.tpl", chain: true },
  codex: { main: "settings.codex.json.tpl", chain: false },
  cursor: { main: "settings.cursor.json.tpl", chain: false },
  copilot: { main: "settings.copilot.json.tpl", chain: false },
  // Advisory, so init and config refuse it: the carrier ships fail-soft, ready for the day
  // a mapping exists, and cannot be wired up by an accident of the picker.
  agy: { main: "settings.agy.json.tpl", chain: false },
};

/** Grok Build reads Claude Code's hook protocol, exit status included. */
const GROK_TEMPLATE: CarrierTemplate = { main: "settings.grok.json.tpl", chain: false, isExitStatusRead: true };

function carrierTemplate(id: string, scope: Carrier["scope"]): CarrierTemplate | undefined {
  const reader = SURFACES.find((surface) => surface.id === id)?.carriers.find((carrier) => carrier.scope === scope)?.reader;
  if (reader === "grok-build") return GROK_TEMPLATE;
  // The surface id is copilot-cli; the template row kept the short name.
  return CARRIER_TEMPLATES[id === "copilot-cli" ? "copilot" : id];
}

/** Whether a file of exactly this name sits in a PATH directory. */
export function isOnPath(name: string, path: string = process.env["PATH"] ?? process.env["Path"] ?? ""): boolean {
  return path.split(delimiter).filter(Boolean).some((dir) => existsSync(join(dir, name)));
}

/** The version recorded in a packaged binary's build stamp, or null when absent or unreadable. */
export function packagedBinaryStamp(binaryPath: string): string | null {
  try {
    return readFileSync(buildStampPath(binaryPath), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** The release binary the npm package ships, when this very process is it AND `ai-eng`
 *  on PATH resolves to this same package's `bin/ai-eng.js` (never a transient `npx`/
 *  `bunx` or project-local `node_modules/.bin` copy). A hook line that calls it by path
 *  skips the Bun start the launcher costs on every tool call (V0-05). Anything else —
 *  the source under Bun, a dist/ build, a transient cache copy, a shadowed package —
 *  answers null and the hook calls the launcher. A path the hook's shell or JSON would
 *  have to escape is passed over the same way. */
export function packagedHookBinary(
  execPath: string = process.execPath,
  path: string = process.env["PATH"] ?? process.env["Path"] ?? "",
): string | null {
  if (basename(dirname(execPath)) !== "prebuilt" || !/^ai-eng-[a-z0-9-]+$/.test(basename(execPath))) return null;
  if (/['"\\]/.test(execPath)) return null;
  if (packagedBinaryStamp(execPath) !== VERSION) return null;
  try {
    const launcher = realpathSync(join(dirname(dirname(execPath)), "bin", "ai-eng.js"));
    const onPath = path
      .split(delimiter)
      .filter(Boolean)
      .map((dir) => join(dir, "ai-eng"))
      .find((candidate) => existsSync(candidate));
    if (onPath === undefined) return null;
    const binDir = dirname(onPath);
    if (basename(binDir) === ".bin" && basename(dirname(binDir)) === "node_modules") return null;
    return realpathSync(onPath) === launcher ? execPath : null;
  } catch {
    return null;
  }
}

/** The launcher a hook line must call on this machine. On POSIX: the packaged binary by
 *  its quoted path when there is one, `ai-eng` otherwise. On Windows a bare `ai-eng`
 *  resolves, in PowerShell, to npm's `ai-eng.ps1` — and the Restricted execution policy a
 *  fresh Windows laptop ships with refuses to load it, so every hook errors and the
 *  fail-closed hosts deny every tool call. The `.exe` (bun) or `.cmd` (npm) shim beside it
 *  runs under any policy, in PowerShell, cmd and Git Bash alike. First hit in PATH order,
 *  the way the shell will resolve it; `.cmd` when nothing is on PATH yet (npm's shim).
 *  Windows keeps the shim even beside a packaged binary: PowerShell and cmd.exe quote a
 *  path two different ways, and the release packs on Linux. */
export function hookLauncher(
  platform: NodeJS.Platform = process.platform,
  path: string = process.env["PATH"] ?? process.env["Path"] ?? "",
  execPath: string = process.execPath,
): string {
  if (platform !== "win32") {
    const binary = packagedHookBinary(execPath, path);
    return binary === null ? "ai-eng" : `'${binary}'`;
  }
  for (const dir of path.split(";").filter(Boolean)) {
    for (const name of ["ai-eng.exe", "ai-eng.cmd"]) if (existsSync(join(dir, name))) return name;
  }
  return "ai-eng.cmd";
}

/** npm writes three shims for `ai-eng` on Windows, and PowerShell resolves the bare name to
 *  `ai-eng.ps1` first. The Restricted policy a fresh laptop ships with refuses to load it, and
 *  under `-Command` it hands the program no stdin, so a hook gets an empty payload. Every
 *  PowerShell host hits it (Cursor's repo line has no per-OS key), and so does a person
 *  typing `ai-eng init` in PowerShell. The `ai-eng.cmd` beside it does the same job under
 *  any policy. Only a .ps1 that launches this package goes, and only beside its .cmd; npm
 *  writes it again on the next install, and the next init or update takes it out again. */
export function retireNpmPowerShellShim(platform: NodeJS.Platform = process.platform, path: string = process.env["PATH"] ?? process.env["Path"] ?? ""): string | null {
  if (platform !== "win32") return null;
  for (const dir of path.split(";").filter(Boolean)) {
    const shim = join(dir, "ai-eng.ps1");
    if (!existsSync(shim)) continue;
    // Only the first .ps1 on PATH is the one PowerShell runs; removing a later one fixes nothing.
    if (!existsSync(join(dir, "ai-eng.cmd"))) return null;
    try {
      if (!/ai-engineering[\\/]+bin[\\/]+ai-eng\.js/.test(readFileSync(shim, "utf8"))) return null;
      unlinkSync(shim);
      return `✓ removed npm's ${shim}: PowerShell now runs ai-eng.cmd, under any execution policy`;
    } catch {
      return `⚠ ${shim} could not be removed: PowerShell hosts will run it, and the Restricted policy refuses it — delete it, or install with bun`;
    }
  }
  return null;
}

/** `powershell -Command` turns a native exit 2 into exit 1, and Claude reads exit 1 as a
 *  non-blocking error: the denial becomes an allow (first-install probe, windows-latest).
 *  Passing the status on by hand keeps it 2, and the default in front of the tool-call line
 *  keeps a shim that never started from answering 0 there (EXIT_STATUS_DEFAULT). Git Bash
 *  reads the same text the same way: `$LASTEXITCODE` is unset there, so `exit` returns the
 *  chain's own status. */

const WINDOWS_SHIM = /^ai-eng\.(?:cmd|exe)$/;

/** A settings template with its hook lines calling `launcher`. For a POSIX packaged binary
 *  path, both `command -v ai-eng` availability probes and `ai-eng chain` calls name that
 *  binary so the probe checks the executable the line actually invokes. For Windows shims,
 *  the `command -v ai-eng` / `Get-Command ai-eng` probes look for any form on PATH, while
 *  the agy guard uses cmd.exe's `where` and probes the shim the call actually names. */
export function withLauncher(template: string, launcher: string = hookLauncher(), isExitStatusRead = false): string {
  if (launcher === "ai-eng") return template;
  if (!WINDOWS_SHIM.test(launcher)) {
    return template
      .replaceAll("command -v ai-eng ", `command -v ${launcher} `)
      .replaceAll("ai-eng chain ", `${launcher} chain `);
  }
  const guarded = template.replaceAll(AGY_FAIL_SOFT_POSIX, agyFailSoftWindows(launcher));
  const renamed = guarded.replaceAll("ai-eng chain ", `${launcher} chain `);
  if (!isExitStatusRead) return renamed;
  // Only the line that judges a tool call may block: Stop and UserPromptSubmit treat exit 2 as
  // "refuse the turn" and "erase the prompt", so the same missing shim must not answer 2 there.
  return renamed
    .replace(/"command": "([^"]+ chain PreToolUse)"/g, `"command": "${EXIT_STATUS_DEFAULT}$1"`)
    .replace(/"command": "([^"]+ chain [A-Za-z]+)"/g, `"command": "$1${KEEP_EXIT_STATUS}"`);
}

/** The definition machine.json records for a carrier: its hash with this machine's launcher
 *  taken out, so a PATH that puts the bun or the npm shim first changes nothing. */
export function carrierDefinition(main: string): string {
  return sha256(portableHookText(main));
}

/** OpenCode 1.x keeps the 1.x template; 2.x gets the one this binary ships as `main`. */
const OPENCODE_V1_TEMPLATE = "plugin.opencode.v1.ts.tpl";

/** Which OpenCode plugin API the host on PATH speaks. 2.x takes a default `{ id, setup }`
 *  definition; 1.x calls each exported function and keeps the hooks it returns. The two
 *  are mutually exclusive — the wrong file stops the host at startup, which is exactly what
 *  3.0.x shipped — so the carrier follows the binary. `AI_ENG_OPENCODE_MAJOR` pins the
 *  answer for source runs in a checkout and tests; the released program always probes the host. */
let probedOpencodeMajor: number | null | undefined;

function opencodeMajor(): number | null {
  const pinned = isReleasedProgram() ? undefined : process.env["AI_ENG_OPENCODE_MAJOR"];
  if (pinned !== undefined) return /^\d+$/.test(pinned) ? Number(pinned) : null;
  if (probedOpencodeMajor === undefined) {
    // On Windows an npm install is an `opencode.cmd` shim, which spawnSync cannot execute
    // without a shell; the probe failing there would hand a 1.x host the 2.x file.
    const probe = spawnSync("opencode", ["--version"], { encoding: "utf8", timeout: 5000, shell: process.platform === "win32" });
    const match = /^v?(\d+)/.exec((probe.stdout ?? "").trim());
    probedOpencodeMajor = match === null ? null : Number(match[1]);
  }
  return probedOpencodeMajor;
}

/** The template this host will load. Unknown counts as the current major: a host that is
 *  not installed reads nothing, and the next update corrects the file once it is. */
export function carrierFiles(id: string, scope: Carrier["scope"] = "machine"): { main: string; chain: string | null } | null {
  const row = carrierTemplate(id, scope);
  if (!row) return null;
  const template = embeddedTemplate(id === "opencode" && (opencodeMajor() ?? 2) < 2 ? OPENCODE_V1_TEMPLATE : row.main);
  // Only this machine's own files name this machine's launcher. A repo file is committed
  // and read on every teammate's OS: `ai-eng.cmd` there is "command not found" on a Mac.
  // Module carriers run the chain in-process: there is no hook line to rename.
  const main = scope === "machine" && row.main.endsWith(".json.tpl") ? withLauncher(template, hookLauncher(), row.isExitStatusRead === true) : template;
  return { main, chain: row.chain ? embeddedChainBundle() : null };
}

/** What the chain must write when this surface denies. Default: claude. */
export function surfaceDialect(id: string | undefined): Dialect {
  if (id === INFINITARY_SURFACE) return "infinitary";
  return SURFACES.find((s) => s.id === id)?.dialect ?? "claude";
}

/** init aborts if the chosen surface cannot carry a required guard: better not to
 *  promise than to promise falsely. */
export function surfaceCanGovern(surface: Surface): boolean {
  // Only the hosts that RUN us can be governed: a host that denies on its own, without
  // calling our chain, has nowhere for a guard to stand.
  return surface.can.deny === true || surface.can.deny === "throw";
}

/** True when nothing of ours judges this host's calls: its `can.deny` is `host-only`, so
 *  the host denies through its own permissions and the payload names no tool of ours. A
 *  payload the chain cannot read there must be ALLOWED, not denied, because the host
 *  denies on any non-zero exit: one unreadable payload would otherwise deny every tool
 *  call of a person who enabled the surface (see "Where the agent still can" in README.md
 *  and docs/surface-capability-matrix.md). */
export function surfaceHasNoJudge(id: string | undefined): boolean {
  const surface = SURFACES.find((candidate) => candidate.id === id);
  return surface !== undefined && !surfaceCanGovern(surface);
}

/** The one fact doctor owes the user per surface: does this host run our chain and
 *  block the call synchronously (enforced), or only let us observe / rely on the host's
 *  own permissions (advisory)? A surface is advisory when it has no synchronous pre-tool
 *  deny we can reach — its `can.deny` is `host-only` or absent — or declares no carrier to
 *  put one in. The capability matrix (docs/surface-capability-matrix.md) records the same
 *  split, with the fail-open / fail-closed nuance per host. */
export function surfaceEnforcement(surface: Surface): "enforced" | "advisory" {
  return surfaceCanGovern(surface) && surface.carriers.length > 0 ? "enforced" : "advisory";
}

/** The one host taxonomy. The README, docs/configuration.md and doctor all print it from
 *  here, so no document carries a label of its own that can disagree with the registry. */
export type Standing = "enforced, verified" | "enforced, unverified" | "advisory";

export function surfaceStanding(surface: Surface): Standing {
  if (surfaceEnforcement(surface) === "advisory") return "advisory";
  return surface.verified === undefined ? "enforced, unverified" : "enforced, verified";
}

export function surfaceHosts(surface: Surface): readonly string[] {
  return surface.hosts ?? [surface.id];
}
