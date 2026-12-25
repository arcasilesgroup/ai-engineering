// scripts/first-install-probe.ts — the first-install judge.
//
// Does what a person at a workshop does with the `ai-eng` on PATH: init a fresh repo
// per surface, then runs every hook line init wrote in the shells that host uses on
// this OS, with a real payload on stdin. A cell is green only when the hook exits 0,
// in time, without a deny for a harmless call. The checkout's CI never ran a written
// hook line through a host shell, which is how 3.0.0 shipped hooks that broke Windows.
//
// Run: bun scripts/first-install-probe.ts   (exit 1 when any cell is red)
// `init` rewrites hook settings and skills in the home folder, so a run gets a throwaway one.
// `--real-home` writes into yours, for a machine whose home is itself thrown away.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { hostTarget } from "../bin/ai-eng.js";
import { carrierPath, hookLauncher, type Carrier } from "../src/surfaces/adapters.ts";
import surfacesJson from "../src/surfaces/surfaces.json";
import { missedShippedHook, packedBinaryFiles, SHIPPED_TARGETS } from "./packed-binary.ts";

const IS_WINDOWS = process.platform === "win32";
const SURFACES = (process.env.PROBE_SURFACES ?? "claude-code,copilot-cli,codex,cursor,opencode,pi").split(",");
// A slow hook is a broken hook: a person waits on it at every tool call. Stricter than the
// hosts' own limits, which also have to fit a shell's first, cold start.
const MAX_HOOK_MS = Number(process.env.PROBE_MAX_HOOK_MS ?? 5000);

const USAGE = `usage: bun scripts/first-install-probe.ts [--real-home]
  (no flag)    probe inside a throwaway home folder; yours is not written
  --real-home  probe in your own home folder: init rewrites your hook settings and skills
  --help       print this and do nothing`;

/** The probe again, in a new process whose home is empty. A new process, because Bun's
 *  `homedir()` keeps the value it started with. */
function probeInThrowawayHome(): number {
  const root = mkdtempSync(join(tmpdir(), "first install home "));
  const home = join(root, "home");
  mkdirSync(home);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local") };
  // Each of these points a write back outside the home.
  const agentDirs = surfacesJson.surfaces.flatMap((s) => (s.carriers as Carrier[]).flatMap((c) => c.agentDirEnv ?? []));
  for (const name of Object.keys(env)) if (name === "AI_ENG_HOME" || name === "GIT_CONFIG_GLOBAL" || name.startsWith("XDG_") || agentDirs.includes(name)) delete env[name];
  if (IS_WINDOWS) shieldNpmShim(env, join(root, "shim"));
  console.log(`probing in the throwaway home ${home}`);
  const probe = spawnSync(process.execPath, [import.meta.filename, "--real-home"], { env, stdio: "inherit" });
  return probe.status ?? 1;
}

/** `init` deletes the first `ai-eng.ps1` on PATH when it is npm's, and npm's folder is
 *  outside the home. A copy placed first on PATH is what it deletes instead. */
function shieldNpmShim(env: NodeJS.ProcessEnv, folder: string): void {
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  const path = env[key] ?? "";
  const npmFolder = path.split(";").filter(Boolean).find((dir) => existsSync(join(dir, "ai-eng.ps1")));
  if (npmFolder === undefined || !existsSync(join(npmFolder, "ai-eng.cmd"))) return;
  mkdirSync(folder);
  writeFileSync(join(folder, "ai-eng.ps1"), readFileSync(join(npmFolder, "ai-eng.ps1")));
  writeFileSync(join(folder, "ai-eng.cmd"), `@"${join(npmFolder, "ai-eng.cmd")}" %*\r\n`);
  env[key] = `${folder};${path}`;
}

function readArguments(): { "real-home"?: boolean; help?: boolean } {
  try {
    return parseArgs({ options: { "real-home": { type: "boolean" }, help: { type: "boolean" } } }).values;
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    process.exit(2);
  }
}

// Ahead of every line that writes.
const args = readArguments();
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}
if (!args["real-home"]) process.exit(probeInThrowawayHome());

type Shell = { name: string; argv: (command: string) => [string, string[]] };

function gitBash(): string | null {
  const candidates = ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files\\Git\\usr\\bin\\bash.exe"];
  return candidates.find((path) => existsSync(path)) ?? null;
}

/** The shells a host may hand a hook line to on this OS. Windows PowerShell 5.1 under
 *  the Restricted policy is the default on a fresh laptop, so it gets its own row. */
function shells(): Shell[] {
  if (!IS_WINDOWS) return [{ name: "sh", argv: (c) => ["/bin/sh", ["-c", c]] }];
  const rows: Shell[] = [
    { name: "powershell", argv: (c) => ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", c]] },
    { name: "powershell-restricted", argv: (c) => ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Restricted", "-Command", c]] },
    { name: "pwsh", argv: (c) => ["pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command", c]] },
    { name: "cmd", argv: (c) => ["cmd.exe", ["/d", "/s", "/c", c]] },
  ];
  const bash = gitBash();
  if (bash) rows.push({ name: "git-bash", argv: (c) => [bash, ["-c", c]] });
  return rows;
}

const POWERSHELLS = new Set(["powershell", "powershell-restricted", "pwsh"]);

/** Which of those shells this host hands this line to on Windows, per its own docs. A
 *  line is only judged where its host runs it. Codex documents no shell: every one. */
function hostRuns(host: string, key: string, shell: string): boolean {
  if (key === "powershell" || key === "windows") return POWERSHELLS.has(shell);
  if (!IS_WINDOWS) return true;
  if (key === "bash") return shell === "git-bash";
  // code.claude.com/docs/en/hooks: Git Bash, or PowerShell when Git Bash is absent.
  // Grok Build's hook guide: pwsh, Windows PowerShell or Git Bash, whichever it detects.
  if (host === "claude-code" || host === "grok-build") return shell === "git-bash" || POWERSHELLS.has(shell);
  // cursor.com/docs/hooks: "On Windows, the desktop app runs hook commands through PowerShell".
  if (host === "cursor") return POWERSHELLS.has(shell);
  return true;
}

function run(file: string, argv: string[], options: { cwd: string; input?: string }) {
  const started = performance.now();
  const result = spawnSync(file, argv, { cwd: options.cwd, input: options.input ?? "", encoding: "utf8", timeout: 60_000, shell: false });
  return {
    status: result.status,
    stdout: (result.stdout ?? "").trim(),
    stderr: ((result.stderr ?? "") + (result.error ? ` ${result.error.message}` : "")).trim(),
    ms: Math.round(performance.now() - started),
  };
}

/** `ai-eng` itself, resolved the way a terminal does (the .cmd shim on Windows). */
function aiEng(args: string, cwd: string) {
  return IS_WINDOWS ? run("cmd.exe", ["/d", "/s", "/c", `ai-eng ${args}`], { cwd }) : run("/bin/sh", ["-c", `ai-eng ${args}`], { cwd });
}

/** Every hook line in a JSON carrier, with the key it sits under (command, bash, powershell…). */
function hookLines(file: string): Array<{ key: string; line: string }> {
  const found: Array<{ key: string; line: string }> = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== "object") return;
    // Beside a `powershell` line the Copilot harness hands `command` to bash only.
    const hasPowerShell = typeof (node as Record<string, unknown>)["powershell"] === "string";
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string" && ["command", "bash", "powershell", "windows", "linux", "osx"].includes(key) && value.includes("ai-eng")) {
        found.push({ key: key === "command" && hasPowerShell ? "bash" : key, line: value });
      } else walk(value);
    }
  };
  walk(JSON.parse(readFileSync(file, "utf8")));
  return found;
}

let releasedCalls = 0;
/** A released package may still deny the same call repeated in one session, so each of its
 *  calls gets its own. The checkout has no such guard and keeps one. */
function sessionId(): string {
  return process.env.PROBE_SURFACE_TABLE ? `probe-${++releasedCalls}` : "probe";
}

function payloadFor(host: string, cwd: string, event: string, command = "git status"): string {
  // Grok Build names its events and its shell its own way beside Claude Code's keys.
  const grokEvent = host === "grok-build" ? { hookEventName: event.replace(/(?<!^)[A-Z]/g, "_$&").toLowerCase() } : {};
  const base = { session_id: sessionId(), cwd, hook_event_name: event, ...grokEvent };
  if (event === "UserPromptSubmit") return JSON.stringify({ ...base, prompt: "/ai-brainstorm hello" });
  if (event === "Stop") return JSON.stringify({ ...base, stop_hook_active: false });
  const shellTool = host === "grok-build" ? "run_terminal_command" : "Bash";
  const tool = host === "copilot-cli" ? { toolName: "bash", toolArgs: JSON.stringify({ command }) } : { tool_name: shellTool, tool_input: { command } };
  return JSON.stringify({ ...base, ...tool });
}

/** A hook that exits 0 on everything also exits 0 when it never ran: stdin lost between
 *  shells, a crash an `|| exit 0` swallowed, `exit $null` after a shim that did not start.
 *  So every PreToolUse line must also refuse a call that is always refused, in the shape
 *  its host reads: exit 2 with a silent stdout for Claude Code and Grok Build, deny JSON
 *  with exit 0 elsewhere. */
const ALWAYS_REFUSED = "git commit --no-verify -m probe";
function refusesInHostShape(host: string, result: { status: number | null; stdout: string }): boolean {
  if (host === "claude-code" || host === "grok-build") return result.status === 2 && result.stdout === "";
  return result.status === 0 && isDeny(result.stdout);
}

function eventOf(line: string): string {
  return /chain\s+(\w+)/.exec(line)?.[1] ?? "PreToolUse";
}

function isDeny(stdout: string): boolean {
  return /"(?:permissionDecision|decision|permission)"\s*:\s*"(?:deny|block)"|"continue"\s*:\s*false/.test(stdout);
}

/** The surface table of the package under test. A published release is older than this
 *  checkout, so it names its own; unset, the checkout's table is the one that shipped. */
const surfaceTable: typeof surfacesJson = process.env.PROBE_SURFACE_TABLE
  ? JSON.parse(readFileSync(process.env.PROBE_SURFACE_TABLE, "utf8"))
  : surfacesJson;

/** `host` is the program that reads the file: a surface can have a second one, as `cursor`
 *  has Grok Build, and each has its own payload and its own way to read a refusal. */
function carriersOf(surface: string, repo: string): Array<{ absolute: string; chain: string | undefined; scope: Carrier["scope"]; host: string }> {
  const row = surfaceTable.surfaces.find((s) => s.id === surface) as { carriers?: Carrier[] } | undefined;
  const at = (carrier: Carrier, relative: string): string =>
    carrier.scope === "repo" ? join(repo, relative) : carrierPath(carrier, relative);
  return (row?.carriers ?? []).map((carrier) => ({
    absolute: at(carrier, carrier.path),
    chain: carrier.chain === undefined ? undefined : at(carrier, carrier.chain),
    scope: carrier.scope,
    host: carrier.reader ?? surface,
  }));
}

function installedPackageRoot(): string | null {
  for (const dir of (process.env["PATH"] ?? "").split(delimiter).filter(Boolean)) {
    const candidate = join(dir, "ai-eng");
    if (!existsSync(candidate)) continue;
    if (basename(dir) === ".bin" && basename(dirname(dir)) === "node_modules") return null;
    try {
      const real = realpathSync(candidate);
      return basename(real) === "ai-eng.js" ? dirname(dirname(real)) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** The shipped target this install actually runs a packaged binary for, or null when
 *  the install runs the source (a dev checkout, a target with no binary, an unstamped
 *  or other-tree binary): a source install writes `ai-eng` on purpose. */
function packagedTarget(): string | null {
  const target = hostTarget();
  if (target === null || !SHIPPED_TARGETS.some((shipped) => shipped === target)) return null;
  const root = installedPackageRoot();
  if (root === null || existsSync(join(root, "scripts", "build.ts"))) return null;
  const { binary, stamp } = packedBinaryFiles(target);
  const binaryPath = join(root, binary);
  const stampPath = join(root, stamp);
  if (!existsSync(binaryPath) || !existsSync(stampPath)) return null;
  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
    if (typeof manifest.version !== "string") return null;
    return readFileSync(stampPath, "utf8").trim() === manifest.version ? target : null;
  } catch {
    return null;
  }
}

function countFiles(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
}

type Cell = { surface: string; check: string; shell: string; ok: boolean; detail: string };
const cells: Cell[] = [];
const work = mkdtempSync(join(tmpdir(), "first install "));
const bare = join(work, "not governed");
mkdirSync(bare);

// Everyone who already uses Claude Code has this file: 3.0.0 refused to merge into it and
// installed no hooks at all. Seeded the way Claude Code writes it, unless one is there.
const userSettings = join(homedir(), ".claude", "settings.json");
if (!existsSync(userSettings)) {
  mkdirSync(join(homedir(), ".claude"), { recursive: true });
  writeFileSync(userSettings, `${JSON.stringify({ model: "opus" }, null, 2)}\n`);
}
// Codex too: a hooks file of the person's own, so the probe walks the merge, not the create.
const codexHooks = join(homedir(), ".codex", "hooks.json");
if (!existsSync(codexHooks)) {
  mkdirSync(join(homedir(), ".codex"), { recursive: true });
  writeFileSync(codexHooks, `${JSON.stringify({ hooks: {} }, null, 2)}\n`);
}

// npm's PowerShell shim, read before the first init removes it, to plant it back later.
const npmShim = IS_WINDOWS ? (process.env["PATH"] ?? "").split(";").map((dir) => join(dir, "ai-eng.ps1")).find((path) => existsSync(path)) : undefined;
const npmShimText = npmShim === undefined ? null : readFileSync(npmShim, "utf8");

const version = aiEng("--version", work);
cells.push({ surface: "-", check: "ai-eng --version", shell: IS_WINDOWS ? "cmd" : "sh", ok: version.status === 0, detail: (version.stdout || version.stderr).slice(0, 160) });
const shippedTarget = packagedTarget();

// A fresh machine's first Windows PowerShell start takes seconds (2.3 to 7.6 s measured on
// windows-latest, under 1 s afterwards), and it lands on whichever hook line runs first. Each
// shell starts once here, on its own row, so a hook's time limit measures the hook. The
// launcher is the one hook lines call: a bare `ai-eng` in PowerShell is npm's .ps1, which the
// Restricted policy refuses until init removes it.
for (const shell of shells()) {
  const [file, argv] = shell.argv(`${hookLauncher()} --version`);
  const first = run(file, argv, { cwd: work });
  cells.push({ surface: "-", check: "first start of the shell", shell: shell.name, ok: first.status === 0, detail: `exit ${first.status} ${first.ms}ms ${first.status === 0 ? "" : first.stderr.slice(0, 160)}` });
}

for (const surface of SURFACES) {
  const repo = join(work, `repo ${surface}`);
  mkdirSync(repo);
  run("git", ["init", "-q"], { cwd: repo });
  const init = aiEng(`init --yes --surface ${surface}`, repo);
  cells.push({ surface, check: "init", shell: "-", ok: init.status === 0, detail: `exit ${init.status} ${init.ms}ms ${init.stderr.split("\n").slice(-2).join(" ").slice(0, 200)}` });

  for (const placement of carriersOf(surface, repo)) {
    const carrier = placement.absolute;
    if (!existsSync(carrier)) {
      cells.push({ surface, check: `carrier ${carrier.replace(homedir(), "~").replace(repo, "<repo>")}`, shell: "-", ok: false, detail: "missing" });
      continue;
    }
    if (!carrier.endsWith(".json")) {
      // The chain sits where the surface table says: beside the entry for the hosts that
      // read it there, one directory up for OpenCode, whose plugin folder loads every file.
      const chain = placement.chain;
      const isPresent = chain !== undefined && existsSync(chain);
      cells.push({ surface, check: "module carrier + chain bundle", shell: "-", ok: isPresent, detail: chain === undefined ? "no chain in the surface table" : isPresent ? "present" : `no ${chain}` });
      continue;
    }
    const lines = hookLines(carrier);
    cells.push({ surface: placement.host, check: `hook lines in ${carrier.replace(homedir(), "~").replace(repo, "<repo>")}`, shell: "-", ok: lines.length > 0, detail: `${lines.length} line(s)` });
    const missed = placement.scope === "machine" ? missedShippedHook(lines.map((row) => row.line), shippedTarget) : null;
    if (missed !== null) cells.push({ surface: placement.host, check: missed.check, shell: "-", ok: false, detail: missed.detail });
    for (const { key, line } of lines) {
      const event = eventOf(line);
      // A line judged in no shell would pass in silence (a runner without Git Bash). A
      // PowerShell line off Windows is no such line: no host hands it to anything there.
      const judgedIn = shells().filter((shell) => hostRuns(placement.host, key, shell.name));
      const isForThisOs = IS_WINDOWS || (key !== "powershell" && key !== "windows");
      if (judgedIn.length === 0 && isForThisOs) cells.push({ surface: placement.host, check: `${key}:${event} judged`, shell: "-", ok: false, detail: "no shell its host uses is on this runner" });
      for (const shell of judgedIn) {
        for (const [where, cwd] of [["governed", repo], ["ungoverned", bare]] as const) {
          const [file, argv] = shell.argv(line);
          const r = run(file, argv, { cwd, input: payloadFor(placement.host, cwd, event) });
          const ok = r.status === 0 && r.ms <= MAX_HOOK_MS && !isDeny(r.stdout);
          cells.push({ surface: placement.host, check: `${key}:${event} ${where}`, shell: shell.name, ok, detail: `exit ${r.status} ${r.ms}ms ${(r.stderr || r.stdout).replace(/\s+/g, " ").slice(0, 160)}` });
        }
        if (event !== "PreToolUse") continue;
        const [file, argv] = shell.argv(line);
        const refused = run(file, argv, { cwd: repo, input: payloadFor(placement.host, repo, event, ALWAYS_REFUSED) });
        cells.push({ surface: placement.host, check: `${key}:${event} refuses --no-verify`, shell: shell.name, ok: refusesInHostShape(placement.host, refused), detail: `exit ${refused.status} stdout ${refused.stdout.slice(0, 80) || "(empty)"}` });
      }
    }
  }
}

// The docs/troubleshooting.md fix for a .ps1 npm wrote back on a reinstall: `ai-eng.cmd update`, with the
// canon already healthy. Planted back, it must be gone again after that one command.
if (npmShim !== undefined && npmShimText !== null) {
  const initRemoved = !existsSync(npmShim);
  cells.push({ surface: "-", check: "init removed npm's ai-eng.ps1", shell: "-", ok: initRemoved, detail: npmShim });
  writeFileSync(npmShim, npmShimText);
  const update = run("cmd.exe", ["/d", "/s", "/c", "ai-eng.cmd update --yes"], { cwd: join(work, `repo ${SURFACES[0]}`) });
  cells.push({ surface: "-", check: "update removes a reinstalled ai-eng.ps1", shell: "cmd", ok: !existsSync(npmShim), detail: `exit ${update.status} ${update.stderr.slice(-120)}` });
}

const skills = countFiles(join(homedir(), ".ai-engineering", "skills"));
cells.push({ surface: "-", check: "skills canon", shell: "-", ok: skills > 0, detail: `${skills} files in ~/.ai-engineering/skills` });

const red = cells.filter((c) => !c.ok);
const table = ["| ok | surface | check | shell | detail |", "|---|---|---|---|---|", ...cells.map((c) => `| ${c.ok ? "🟢" : "🔴"} | ${c.surface} | ${c.check} | ${c.shell} | ${c.detail.replace(/\|/g, "\\|")} |`)].join("\n");
const summary = `## first-install probe · ${process.platform}-${process.arch}\n\n${cells.length - red.length}/${cells.length} green\n\n${table}\n`;
console.log(summary);
writeFileSync(join(process.env.PROBE_OUT ?? work, `probe-${process.platform}.json`), JSON.stringify(cells, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
process.exit(red.length === 0 ? 0 : 1);
