// The Stop stage (design 7.2 stage 2, 7.3): one place for the checks at the end of a
// turn, called by the Stop hook and by `ai-eng check run --stage stop`. It compares
// protected settings with HEAD, runs the warning check of each stack whose files the
// turn changed, the project's architecture tool and then the tests of the changed
// packages, inside one 20 s budget.
//
// A check that passed is remembered by its hash: SHA-256 of HEAD plus the bytes of every
// changed file it reads and every configuration file that selects it, and the names of the
// ones the turn deleted, so a configuration change or a deletion is a cache miss.
// Failures, missing tools and timeouts are never remembered.

import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isolatedGit } from "../git/run.ts";
import { archRules, isDependencyCruiserConfig } from "../guards/arch-rules.ts";
import { isTsconfig, settingsAtStop } from "../guards/settings-protected.ts";

/** The ceiling of design 7.3 for every check the Stop stage runs, shared as one budget.
 *  Claude Code, Cursor and Grok Build end the turn when they kill a Stop hook, so the
 *  `timeout` of the Stop line in templates/settings.claude.json.tpl,
 *  templates/settings.cursor.json.tpl and templates/settings.grok.json.tpl must stay above it. */
export const STOP_BUDGET_MS = 20_000;
const STOP_BUDGET_MESSAGE = "the Stop budget of 20 s ran out";
const CACHE_PATH = join(".ai-engineering", "cache", "stop.json");

export type StopStageOutcome = "pass" | "fail" | "unverified";

export type StopStageResult = {
  readonly outcome: StopStageOutcome;
  readonly problems: readonly string[];
  readonly skipped: readonly string[];
};

const isEslintConfig = (path: string): boolean => {
  const name = basename(path);
  return name.startsWith(".eslintrc") || name.startsWith("eslint.config.") || name === "package.json";
};

const isSvelteConfig = (path: string): boolean => basename(path).startsWith("svelte.config.");

const isDotnetFile = (path: string): boolean => {
  const name = basename(path);
  return (
    /\.(?:cs|csproj)$/.test(path)
    || name === "Directory.Build.props"
    || name === "Directory.Build.targets"
    || name === "Directory.Packages.props"
    || name === ".editorconfig"
    || name === "global.json"
  );
};

const isCargoFile = (path: string): boolean => {
  const name = basename(path);
  return (
    path.endsWith(".rs")
    || name === "Cargo.toml"
    || name === "Cargo.lock"
    || name === "rust-toolchain"
    || name === "rust-toolchain.toml"
    || path.replaceAll("\\", "/").endsWith(".cargo/config.toml")
  );
};

const isActionlintConfig = (path: string): boolean =>
  path.replaceAll("\\", "/") === ".github/actionlint.yaml" || path.replaceAll("\\", "/") === ".github/actionlint.yml";

const isPackageManifest = (path: string): boolean => basename(path) === "package.json";

const isShellcheckConfig = (path: string): boolean => {
  const name = basename(path);
  return name === ".shellcheckrc" || name === "shellcheckrc";
};

type Stack = {
  readonly id: string;
  readonly display: (paths: readonly string[]) => string;
  readonly args: (paths: readonly string[]) => readonly string[];
  readonly tool: string;
  /** Every changed file the check reads, its configuration included: a hit here is a run. */
  readonly reads: (path: string) => boolean;
  readonly present: (root: string) => boolean;
  /** The tool refuses an empty file list, so a change to its configuration alone has nothing to check. */
  readonly needsFiles?: boolean;
};

const STACKS: readonly Stack[] = [
  {
    id: "tsc",
    display: () => "tsc --noEmit --pretty false",
    args: () => ["--noEmit", "--pretty", "false"],
    tool: "tsc",
    reads: (path) => /\.(?:[cm]?(?:ts|js)x?)$/.test(path) || isTsconfig(path) || isPackageManifest(path),
    present: (root) => existsSync(join(root, "tsconfig.json")) || readdirNames(root).some((name) => /^tsconfig\..+\.json$/.test(name)),
  },
  {
    id: "eslint",
    display: () => "eslint --max-warnings 0 .",
    args: () => ["--max-warnings", "0", "."],
    tool: "eslint",
    reads: (path) => /\.(?:[cm]?js|jsx|ts|tsx)$/.test(path) || isEslintConfig(path) || isTsconfig(path),
    present: (root) => packageDepends(root, "eslint"),
  },
  {
    id: "svelte-check",
    display: () => "svelte-check --fail-on-warnings",
    args: () => ["--fail-on-warnings"],
    tool: "svelte-check",
    reads: (path) => path.endsWith(".svelte") || /\.(?:js|ts)$/.test(path) || isSvelteConfig(path) || isTsconfig(path) || isPackageManifest(path),
    present: (root) => packageDepends(root, "svelte"),
  },
  {
    id: "dotnet-build",
    display: () => "dotnet build --nologo -v q",
    args: () => ["build", "--nologo", "-v", "q"],
    tool: "dotnet",
    reads: isDotnetFile,
    present: (root) => existsSync(join(root, "Directory.Build.props")) || existsSync(join(root, "Directory.Build.targets")) || walkFiles(root, (path) => path.endsWith(".csproj")).length > 0,
  },
  {
    id: "cargo",
    display: () => "cargo check --quiet --offline",
    args: () => ["check", "--quiet", "--offline"],
    tool: "cargo",
    reads: isCargoFile,
    present: (root) => existsSync(join(root, "Cargo.toml")),
  },
  {
    id: "actionlint",
    display: (paths) => `actionlint ${paths.filter((path) => path.startsWith(".github/workflows/")).join(" ")}`.trim(),
    args: (paths) => paths.filter((path) => path.startsWith(".github/workflows/")),
    tool: "actionlint",
    reads: (path) => (path.startsWith(".github/workflows/") && /\.ya?ml$/.test(path)) || isActionlintConfig(path),
    present: (root) => existsSync(join(root, ".github", "workflows")),
  },
  {
    id: "shellcheck",
    display: (paths) => `shellcheck ${paths.filter((path) => /\.(?:sh|bash)$/.test(path)).join(" ")}`.trim(),
    args: (paths) => paths.filter((path) => /\.(?:sh|bash)$/.test(path)),
    tool: "shellcheck",
    reads: (path) => /\.(?:sh|bash)$/.test(path) || isShellcheckConfig(path),
    present: () => true,
    needsFiles: true,
  },
];

function repoPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

function readText(absolute: string): string {
  try {
    if (!statSync(absolute).isFile()) return "";
    return readFileSync(absolute, "utf8");
  } catch {
    return "";
  }
}

function readBytes(absolute: string): Buffer {
  try {
    return readFileSync(absolute);
  } catch {
    return Buffer.alloc(0);
  }
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

function collapseOutput(raw: string, root: string): string {
  const rootPrefix = `${stripTrailingSlashes(root.replaceAll("\\", "/"))}/`;
  return raw.replaceAll("\\", "/").replaceAll(rootPrefix, "").replace(/\s+/g, " ").trim();
}

function runLocal(binary: string, args: readonly string[], cwd: string, remaining: number, isTestRun: boolean) {
  // On Windows an npm-installed tool is a .cmd shim, which spawnSync cannot run without a shell.
  const shim = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(binary);
  // A test runner starts its own processes, and killing only the runner leaves them working
  // past the budget: its own process group lets all of them be ended together.
  const hasOwnGroup = isTestRun && process.platform !== "win32";
  // The types list `detached` for spawn only; spawnSync honors it too.
  const options: SpawnSyncOptionsWithStringEncoding & { detached: boolean } = {
    cwd,
    detached: hasOwnGroup,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: remaining,
    // spawnSync waits for the tool to exit after its timeout, and SIGTERM, its default, can
    // be ignored: only SIGKILL ends the wait at the budget.
    killSignal: "SIGKILL",
    shell: shim,
    env: {
      ...process.env,
      CARGO_NET_OFFLINE: "true",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_NOLOGO: "1",
      CARGO_TERM_COLOR: "never",
      // Without it a test runner may stay watching for changes until the budget ends.
      ...(isTestRun ? { CI: "1" } : {}),
    },
  };
  const run = spawnSync(shim ? [binary, ...args].map((part) => `"${part}"`).join(" ") : binary, shim ? [] : args, options);
  if (hasOwnGroup && run.error !== undefined && run.pid > 0) endProcessGroup(run.pid);
  return run;
}

function endProcessGroup(leader: number): void {
  try {
    process.kill(-leader, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

const isJsSource = (path: string): boolean => /\.(?:[cm]?[jt]sx?)$/.test(path) && !basename(path).startsWith(".");

type ToolOutcome =
  | { readonly kind: "cached" }
  | { readonly kind: "pass" }
  | { readonly kind: "fail"; readonly status: number; readonly output: string }
  | { readonly kind: "not_run"; readonly reason: string };

type CacheState = {
  readonly isFresh: (key: string, hash: string | null) => boolean;
  readonly remember: (key: string, hash: string | null, didPass: boolean) => void;
};

type CacheFile = { readonly checks: Record<string, string> };

/** A missing, broken or unreadable cache is an empty one: the check runs, never an error. */
function readCache(root: string): Record<string, string> {
  try {
    const parsed = JSON.parse(readFileSync(join(root, CACHE_PATH), "utf8")) as Partial<CacheFile> | null;
    const checks = parsed?.checks;
    if (typeof checks !== "object" || checks === null || Array.isArray(checks)) return {};
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(checks as Record<string, unknown>)) {
      if (typeof value === "string") entries[key] = value;
    }
    return entries;
  } catch {
    return {};
  }
}

/** An unwritable cache only costs a rerun later: never an error and never a pass. */
function writeCache(root: string, checks: Record<string, string>): void {
  try {
    const path = join(root, CACHE_PATH);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify({ checks } satisfies CacheFile, null, 2)}\n`);
  } catch {
    // The next Stop simply runs the check again.
  }
}

const byName = (a: string, b: string): number => a.localeCompare(b, "en");

function checkHash(root: string, head: string, paths: readonly string[], deleted: readonly string[]): string {
  const hash = createHash("sha256").update(`head:${head}\n`);
  for (const path of [...deleted].sort(byName)) hash.update(`deleted:${path}\n`);
  for (const path of [...new Set(paths)].sort(byName)) {
    hash.update(`path:${path}\n`);
    hash.update(readBytes(join(root, path)));
    hash.update("\n");
  }
  return hash.digest("hex");
}

function headCommit(root: string, deadline: number): string | null {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  const result = isolatedGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"], {
    timeout: Math.min(5_000, remaining),
    maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) return null;
  return result.stdout.trim() || null;
}

type ToolRun = {
  readonly tool: string;
  readonly args: readonly string[];
  /** The folder the tool runs in, when it is not the repository root. */
  readonly folder?: string;
  readonly isTestRun?: boolean;
};

function runTool(root: string, { tool, args, folder = "", isTestRun = false }: ToolRun, remaining: number): ToolOutcome {
  const binary = localTool(root, tool);
  if (binary === null) return { kind: "not_run", reason: `${tool} is not installed` };
  if (remaining <= 0) return { kind: "not_run", reason: STOP_BUDGET_MESSAGE };
  const run = runLocal(binary, args, join(root, folder), remaining, isTestRun);
  if (run.error !== undefined || run.status === null) {
    const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    return { kind: "not_run", reason: timedOut ? STOP_BUDGET_MESSAGE : (run.error?.message ?? "the command timed out") };
  }
  if (run.status === 0) return { kind: "pass" };
  return { kind: "fail", status: run.status, output: `${run.stdout ?? ""}\n${run.stderr ?? ""}` };
}

/** Run a check unless its hash already passed; remember a pass and forget everything else. */
function runCheckedTool(
  root: string,
  check: ToolRun & { readonly key: string; readonly hash: string | null },
  deadline: number,
  cache: CacheState,
): ToolOutcome {
  if (cache.isFresh(check.key, check.hash)) return { kind: "cached" };
  const outcome = runTool(root, check, deadline - Date.now());
  cache.remember(check.key, check.hash, outcome.kind === "pass");
  return outcome;
}

type CruiserViolation = { readonly rule: string; readonly from: string; readonly to: string; readonly reason: string };

/** Read dependency-cruiser's `err-long` output: each violation is an error line with the
 *  rule name and the two modules, followed by the rule's own comment indented below it. */
function cruiserViolations(output: string): CruiserViolation[] {
  const lines = output.split(/\r?\n/);
  const violations: CruiserViolation[] = [];
  for (let index = 0; index < lines.length; index++) {
    const text = (lines[index] ?? "").trim();
    const severity = /^(?:error|warn)[ \t]+/.exec(text);
    if (severity === null) continue;
    const body = text.slice(severity[0].length);
    const colon = body.indexOf(":");
    if (colon === -1) continue;
    const rule = body.slice(0, colon).trim();
    const rest = body.slice(colon + 1).trim();
    const arrow = rest.indexOf("→");
    if (arrow === -1) continue;
    const next = lines[index + 1] ?? "";
    const comment = /^\s{4,}\S/.test(next) && !/^\s*(?:error|warn)\s/.test(next) ? next.trim() : "";
    violations.push({
      rule,
      from: rest.slice(0, arrow).trim(),
      to: rest.slice(arrow + 1).trim(),
      reason: comment === "" ? `rule ${rule}` : comment,
    });
  }
  return violations;
}

function stripCrateVersion(crate: string): string {
  return (crate.split(" = ")[0] ?? crate).trim();
}

/** The `reason` a cargo-deny bans entry gives for a banned crate, read from deny.toml. */
function banReason(denyToml: string, banned: string): string {
  const lines = denyToml.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (!line.includes(banned)) continue;
    const inline = /\breason\s*=\s*["']([^"']+)["']/.exec(line);
    if (inline?.[1] !== undefined) return inline[1];
    for (let next = index + 1; next < Math.min(lines.length, index + 6); next++) {
      const candidate = lines[next] ?? "";
      if (candidate.trim() === "" || candidate.trim().startsWith("]")) break;
      const found = /\breason\s*=\s*["']([^"']+)["']/.exec(candidate);
      if (found?.[1] !== undefined) return found[1];
    }
  }
  return "no reason given in deny.toml";
}

type RustViolation = { readonly parent: string; readonly banned: string; readonly reason: string };

function rustViolations(output: string, denyToml: string): RustViolation[] {
  const violations: RustViolation[] = [];
  const add = (parent: string, banned: string): void => {
    if (violations.some((entry) => entry.parent === parent && entry.banned === banned)) return;
    violations.push({ parent, banned, reason: banReason(denyToml, banned) });
  };
  for (const match of output.matchAll(/direct parent '([^']+)' of banned crate '([^']+)' was not marked as a wrapper/g)) {
    add(stripCrateVersion(match[1] ?? ""), stripCrateVersion(match[2] ?? ""));
  }
  if (violations.length === 0) {
    for (const match of output.matchAll(/error\[banned\]: crate '([^']+)' is explicitly banned/g)) {
      add("a crate", stripCrateVersion(match[1] ?? ""));
    }
  }
  return violations;
}

type ArchStop = { problems: string[]; skipped: string[] };

function emptyArchStop(): ArchStop {
  return { problems: [], skipped: [] };
}

function notRun(display: string, reason: string): ArchStop {
  return { problems: [], skipped: [`${display} was not run: ${reason}`] };
}

/** The top-level files and folders that hold the project's JavaScript, or null when git
 *  failed. Folders, not every file: a Windows command line holds about 8,000 characters. */
function jsRoots(root: string, deadline: number): readonly string[] | null {
  const listed = boundedGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], deadline);
  if (listed.status !== 0) return null;
  const topLevel = pathList(listed.stdout).filter(isJsSource).map((path) => path.split("/")[0] ?? path);
  // The index still lists a file the turn deleted, and depcruise refuses a path that is gone.
  return [...new Set(topLevel)].filter((entry) => existsSync(join(root, entry))).sort(byName);
}

/** The changed files are enough while the rules stand; a changed rule can be broken by code
 *  the turn never touched, so it is checked against the whole project. */
function jsArchitectureStop(
  root: string,
  rulesFile: string,
  dirty: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): ArchStop {
  const js = dirty.filter(isJsSource);
  const paths = dirty.includes(rulesFile) ? jsRoots(root, deadline) : js;
  if (paths === null) {
    const reason = Date.now() >= deadline ? STOP_BUDGET_MESSAGE : "git could not list the project's files";
    return notRun(`depcruise --config ${rulesFile}`, reason);
  }
  if (paths.length === 0) return emptyArchStop();
  const args = ["--config", rulesFile, "--output-type", "err-long", ...paths];
  const display = `depcruise ${args.join(" ")}`;
  const hash = head === null ? null : checkHash(root, head, [...js, rulesFile], deleted.filter(isJsSource));
  const outcome = runCheckedTool(root, { key: "arch:depcruise", hash, tool: "depcruise", args }, deadline, cache);
  if (outcome.kind === "cached" || outcome.kind === "pass") return emptyArchStop();
  if (outcome.kind === "not_run") return notRun(display, outcome.reason);
  const violations = cruiserViolations(outcome.output);
  if (violations.length === 0) {
    return { problems: [], skipped: [`${display} was not run: ${collapseOutput(outcome.output, root).slice(0, 200)}`] };
  }
  return {
    problems: violations.map((violation) =>
      `layer rule ${violation.rule}: ${violation.from} must not use ${violation.to} — ${violation.reason}; fix: remove the import or move the code into a layer that may use it`,
    ),
    skipped: [],
  };
}

function rustArchitectureStop(
  root: string,
  rulesFile: string,
  rust: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): ArchStop {
  if (rust.length === 0) return emptyArchStop();
  const display = "cargo-deny check bans";
  const hash = head === null ? null : checkHash(root, head, [...rust, rulesFile], deleted);
  const outcome = runCheckedTool(
    root,
    { key: "arch:cargo-deny", hash, tool: "cargo-deny", args: ["check", "bans"] },
    deadline,
    cache,
  );
  if (outcome.kind === "cached" || outcome.kind === "pass") return emptyArchStop();
  if (outcome.kind === "not_run") return notRun(display, outcome.reason);
  const violations = rustViolations(outcome.output, readText(join(root, rulesFile)));
  if (violations.length === 0) {
    return { problems: [], skipped: [`${display} was not run: ${collapseOutput(outcome.output, root).slice(0, 200)}`] };
  }
  return {
    problems: violations.map((violation) =>
      `layer rule: crate ${violation.parent} must not use ${violation.banned} — ${violation.reason}; fix: remove the ${violation.banned} dependency from ${violation.parent}/Cargo.toml or move the code behind an allowed layer`,
    ),
    skipped: [],
  };
}

/** Run `dotnet test` on the ArchUnitNET project after the stack build. A non-zero exit is
 *  a failed architecture test; a missing dotnet or an expired budget is "not run". */
function dotnetArchitectureStop(
  root: string,
  rulesFile: string,
  dotnet: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): ArchStop {
  if (dotnet.length === 0) return emptyArchStop();
  const args = ["test", rulesFile, "--nologo", "-v", "q"];
  const display = `dotnet ${args.join(" ")}`;
  const hash = head === null ? null : checkHash(root, head, [...dotnet, rulesFile], deleted);
  const outcome = runCheckedTool(root, { key: "arch:dotnet", hash, tool: "dotnet", args }, deadline, cache);
  if (outcome.kind === "cached" || outcome.kind === "pass") return emptyArchStop();
  if (outcome.kind === "not_run") return notRun(display, outcome.reason);
  const detail = collapseOutput(outcome.output, root);
  return {
    problems: [
      `a layer rule violation cannot end the turn: ${exitLine(display, outcome.status, detail)}`,
    ],
    skipped: [],
  };
}

/** The project's architecture tool at Stop: one stack, inside the shared budget. */
function architectureAtStop(
  root: string,
  dirty: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): ArchStop {
  const isRust = (path: string) => isCargoFile(path) || basename(path) === "deny.toml";
  const hasJsChange = dirty.some((path) => isJsSource(path) || isDependencyCruiserConfig(path));
  const rust = dirty.filter(isRust);
  const dotnet = dirty.filter(isDotnetFile);
  if (!hasJsChange && rust.length === 0 && dotnet.length === 0) return emptyArchStop();
  const rules = archRules(root);
  if (rules === null) return emptyArchStop();
  if (rules.stack === "js") return jsArchitectureStop(root, rules.file, dirty, deleted, deadline, head, cache);
  if (rules.stack === "rust") return rustArchitectureStop(root, rules.file, rust, deleted.filter(isRust), deadline, head, cache);
  if (rules.stack === "dotnet") return dotnetArchitectureStop(root, rules.file, dotnet, deleted.filter(isDotnetFile), deadline, head, cache);
  return emptyArchStop();
}

type TestCheck = {
  readonly id: string;
  readonly reads: (path: string) => boolean;
  /** The package folder that holds a changed file, "" for the root, null when none has tests. */
  readonly packageOf: (root: string, path: string) => string | null;
  readonly command: (root: string) => { readonly tool: string; readonly args: readonly string[] };
  /** Whether a non-zero exit is a test or a build that failed, not a runner that never started. */
  readonly isFailure: (status: number, output: string) => boolean;
};

/** The nearest folder, from the file's own up to the root, that `holds` accepts. */
function nearestFolder(path: string, holds: (folder: string) => boolean): string | null {
  let folder = dirname(path);
  while (folder !== ".") {
    if (holds(folder)) return folder;
    folder = dirname(folder);
  }
  return holds("") ? "" : null;
}

function declaresTests(manifest: string): boolean {
  try {
    const script = (JSON.parse(readText(manifest)) as { scripts?: { test?: unknown } }).scripts?.test;
    // `npm init` writes a test script that only says there is none.
    return typeof script === "string" && !script.includes("no test specified");
  } catch {
    return false;
  }
}

/** The package manager whose lockfile the repository commits. */
function packageManager(root: string): string {
  if (existsSync(join(root, "bun.lock")) || existsSync(join(root, "bun.lockb"))) return "bun";
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
  return existsSync(join(root, "yarn.lock")) ? "yarn" : "npm";
}

const isSolutionFile = (name: string): boolean => /\.slnx?$/.test(name);

const holdsFile = (folder: string, accept: (name: string) => boolean): boolean => readdirNames(folder).some(accept);

/** The root when it names a solution or project; else the solution above the changed file,
 *  which also names the sibling test projects; else the changed file's own project. */
function dotnetPackage(root: string, path: string): string | null {
  const isProject = (name: string): boolean => name.endsWith(".csproj");
  if (holdsFile(root, (name) => isSolutionFile(name) || isProject(name))) return "";
  return nearestFolder(path, (folder) => holdsFile(join(root, folder), isSolutionFile))
    ?? nearestFolder(path, (folder) => holdsFile(join(root, folder), isProject));
}

const isJsLockfile = (path: string): boolean => /^(?:bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(basename(path));

/** One test command per stack (design 9.2). YAML and Bash have no test runner of their own. */
const TEST_CHECKS: readonly TestCheck[] = [
  {
    id: "js",
    reads: (path) => isJsSource(path) || path.endsWith(".svelte") || isPackageManifest(path) || isJsLockfile(path),
    packageOf: (root, path) => nearestFolder(path, (folder) => declaresTests(join(root, folder, "package.json"))),
    command: (root) => ({ tool: packageManager(root), args: ["run", "test"] }),
    // 127 is the shell's "command not found": the dependencies are not installed.
    isFailure: (status) => status !== 127,
  },
  {
    id: "cargo",
    reads: isCargoFile,
    packageOf: (root, path) => nearestFolder(path, (folder) => existsSync(join(root, folder, "Cargo.toml"))),
    command: () => ({ tool: "cargo", args: ["test", "--quiet", "--offline"] }),
    isFailure: (_status, output) => /test result: FAILED|error: test failed|error\[E\d+\]|could not compile/.test(output),
  },
  {
    id: "dotnet",
    reads: (path) => isDotnetFile(path) || isSolutionFile(path),
    packageOf: dotnetPackage,
    command: () => ({ tool: "dotnet", args: ["test", "--nologo", "-v", "q"] }),
    isFailure: (_status, output) => /Failed!|Test Run (?:Failed|Aborted)|test run was aborted|Test host process crashed|error (?:CS|FS|BC)\d+/.test(output),
  },
];

/** The tests of the changed packages. They run last, on what the other checks left of the
 *  budget, so a slow suite never keeps a warning or a layer rule from being checked. */
function testsAtStop(
  root: string,
  dirty: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): { problems: string[]; skipped: string[] } {
  const problems: string[] = [];
  const skipped: string[] = [];
  for (const check of TEST_CHECKS) {
    const changed = dirty.filter(check.reads);
    const folders = new Set(changed.map((path) => check.packageOf(root, path)).filter((folder) => folder !== null));
    for (const folder of folders) {
      const { tool, args } = check.command(root);
      const display = `${tool} ${args.join(" ")}${folder === "" ? "" : ` in ${folder}`}`;
      const hash = head === null ? null : checkHash(root, head, changed, deleted.filter(check.reads));
      const outcome = runCheckedTool(
        root,
        { key: `test:${check.id}:${folder}`, hash, tool, args, folder, isTestRun: true },
        deadline,
        cache,
      );
      if (outcome.kind === "cached" || outcome.kind === "pass") continue;
      if (outcome.kind === "not_run") {
        skipped.push(`${display} was not run: ${outcome.reason}`);
        continue;
      }
      const detail = collapseOutput(outcome.output, root);
      if (!check.isFailure(outcome.status, detail)) {
        skipped.push(`${display} was not run: ${detail.slice(-200)}`);
        continue;
      }
      // A test runner reports what failed at the end of its output, not at the start.
      problems.push(`a failing test cannot end the turn: ${exitLine(display, outcome.status, detail.slice(-500))}`);
    }
  }
  return { problems, skipped };
}

function namesChangedFile(detail: string, paths: readonly string[]): boolean {
  return paths.some((path) => {
    const literalPath = path.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    return new RegExp(String.raw`(?:^|[\s"'(\[{])(?:\.\/)?${literalPath}(?::\d+|\(\d+|\s+\d+:\d+|\s+line\s+\d+)`).test(detail);
  });
}

/** How a failed tool reads in a problem line: its command, exit code and the start of its output. */
function exitLine(display: string, status: number | null, detail: string): string {
  const exit = `${display} exited ${status}`;
  return detail === "" ? exit : `${exit}: ${detail.slice(0, 500)}`;
}

/** The Stop stage: the protected-settings comparison always runs; each stack check and the
 *  architecture tool and the tests run only when the turn changed one of their inputs and
 *  no pass is remembered for that hash. */
export function runStopStage(root: string, budgetMs: number = STOP_BUDGET_MS): StopStageResult {
  const deadline = Date.now() + budgetMs;
  const dirty = dirtyPaths(root, deadline);
  if (dirty === null) {
    return {
      outcome: "unverified",
      problems: [],
      skipped: ["the uncommitted files could not be read because git failed, so no planted warning was checked and build.settings-protected was not run"],
    };
  }
  const settings = settingsAtStop(root, dirty, deadline);
  const problems: string[] = [...settings.problems];
  const skipped: string[] = [...settings.skipped];
  if (dirty.length === 0) return finalize(problems, skipped);

  const deleted = deletedPaths(root, deadline);
  const head = headCommit(root, deadline);
  const { cache, save } = openCache(root, head);
  const stacks = stackChecksAtStop(root, dirty, deleted, deadline, head, cache);
  const architecture = architectureAtStop(root, dirty, deleted, deadline, head, cache);
  const tests = testsAtStop(root, dirty, deleted, deadline, head, cache);
  problems.push(...stacks.problems, ...architecture.problems, ...tests.problems);
  skipped.push(...stacks.skipped, ...architecture.skipped, ...tests.skipped);
  save();
  return finalize(problems, skipped);
}

/** The remembered passes of this checkout; without a commit nothing is read or written. */
function openCache(root: string, head: string | null): { cache: CacheState; save: () => void } {
  const checks = head === null ? {} : readCache(root);
  let cacheChanged = false;
  const cache: CacheState = {
    isFresh: (key, hash) => hash !== null && checks[key] === hash,
    remember: (key, hash, didPass) => {
      if (hash === null) return;
      if (didPass) {
        if (checks[key] === hash) return;
        checks[key] = hash;
        cacheChanged = true;
        return;
      }
      if (key in checks) {
        delete checks[key];
        cacheChanged = true;
      }
    },
  };
  const save = () => {
    if (cacheChanged) writeCache(root, checks);
  };
  return { cache, save };
}

function stackChecksAtStop(
  root: string,
  dirty: readonly string[],
  deleted: readonly string[],
  deadline: number,
  head: string | null,
  cache: CacheState,
): { problems: string[]; skipped: string[] } {
  const problems: string[] = [];
  const skipped: string[] = [];
  for (const stack of STACKS) {
    const paths = dirty.filter(stack.reads);
    if (paths.length === 0 || !stack.present(root)) continue;
    if (stack.needsFiles === true && stack.args(paths).length === 0) continue;
    const display = stack.display(paths);
    const hash = head === null ? null : checkHash(root, head, paths, deleted.filter(stack.reads));
    const outcome = runCheckedTool(
      root,
      { key: `stack:${stack.id}`, hash, tool: stack.tool, args: stack.args(paths) },
      deadline,
      cache,
    );
    if (outcome.kind === "cached" || outcome.kind === "pass") continue;
    if (outcome.kind === "not_run") {
      skipped.push(`${display} was not run: ${outcome.reason}`);
      continue;
    }
    const detail = collapseOutput(outcome.output, root);
    if (!namesChangedFile(detail, paths)) {
      skipped.push(`${display} was not run: ${detail.slice(0, 200)}`);
      continue;
    }
    problems.push(`a planted warning cannot end the turn: ${exitLine(display, outcome.status, detail)}`);
  }
  return { problems, skipped };
}

function finalize(problems: readonly string[], skipped: readonly string[]): StopStageResult {
  return { outcome: stopOutcome(problems, skipped), problems, skipped };
}

function stopOutcome(problems: readonly string[], skipped: readonly string[]): StopStageOutcome {
  if (problems.length > 0) return "fail";
  return skipped.length > 0 ? "unverified" : "pass";
}

function localTool(root: string, tool: string): string | null {
  const names = process.platform === "win32" ? [`${tool}.cmd`, tool] : [tool];
  for (const name of names) {
    const candidate = join(root, "node_modules", ".bin", name);
    if (existsSync(candidate)) return candidate;
  }
  return Bun.which(tool, { PATH: process.env.PATH ?? "" });
}

const isBuildOutput = (path: string): boolean => /^(?:bin|obj|target|node_modules|dist)\//.test(path);

function pathList(names: string): readonly string[] {
  return [...new Set(names.split("\0").map(repoPath).filter((path) => path !== "" && !isBuildOutput(path)))];
}

/** A git listing that ends inside the Stop budget and may name every file of a large repository. */
function boundedGit(root: string, args: string[], deadline: number) {
  return isolatedGit(root, args, {
    timeout: Math.min(5_000, Math.max(1, deadline - Date.now())),
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Read only once a check may run, so a turn that changed nothing pays for no extra git call.
 *  Without a commit git fails here, and nothing is remembered that a deletion could stale. */
function deletedPaths(root: string, deadline: number): readonly string[] {
  const removed = boundedGit(root, ["diff", "--name-only", "--relative", "--no-renames", "--diff-filter=D", "-z", "HEAD"], deadline);
  return removed.status === 0 ? pathList(removed.stdout) : [];
}

function dirtyPaths(root: string, deadline: number): readonly string[] | null {
  if (deadline - Date.now() <= 0) return null;
  const git = (args: string[]) => boundedGit(root, args, deadline);
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]);
  if (untracked.status !== 0) return null;
  // A branch with no commit yet has no HEAD to diff against: its staged files are the
  // turn's changes, and `diff --cached` reads them without needing a commit.
  let tracked = git(["diff", "--name-only", "--relative", "--diff-filter=d", "-z", "HEAD"]);
  if (tracked.status !== 0) {
    tracked = git(["diff", "--cached", "--name-only", "--relative", "--diff-filter=d", "-z"]);
    if (tracked.status !== 0) return null;
  }
  return pathList(`${tracked.stdout}\0${untracked.stdout}`);
}

function packageDepends(root: string, name: string): boolean {
  try {
    const parsed = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      const block = parsed[field];
      if (typeof block === "object" && block !== null && !Array.isArray(block) && name in block) return true;
    }
  } catch {
    // No package.json, or one that cannot be read, declares no dependency.
  }
  return false;
}

function readdirNames(root: string): string[] {
  try {
    return readdirSync(root);
  } catch {
    return [];
  }
}

function walkFiles(root: string, accept: (path: string) => boolean): string[] {
  const found: string[] = [];
  const skip = new Set(["node_modules", ".git", "bin", "obj", "dist", "target", "coverage"]);
  const visit = (directory: string, prefix: string, depth: number): void => {
    if (depth > 4 || found.length > 40) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (skip.has(entry.name) || entry.isSymbolicLink()) continue;
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) visit(join(directory, entry.name), path, depth + 1);
      else if (accept(path)) found.push(path);
    }
  };
  visit(root, "", 0);
  return found;
}
