// The Stop stage (design 7.2 stage 2, 7.3): one place for the checks at the end of a
// turn, called by the Stop hook and by `ai-eng check run --stage stop`. It compares
// protected settings with HEAD, runs the warning check of each stack whose files the
// turn changed, and runs the project's architecture tool, inside one 20 s budget.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { isolatedGit } from "../git/run.ts";
import { archRules } from "../guards/arch-rules.ts";
import { isTsconfig, settingsAtStop } from "../guards/settings-protected.ts";

type Stack = {
  readonly display: (paths: readonly string[]) => string;
  readonly args: (paths: readonly string[]) => readonly string[];
  readonly tool: string;
  readonly touched: (path: string) => boolean;
  readonly present: (root: string) => boolean;
};

const STACKS: readonly Stack[] = [
  {
    display: () => "tsc --noEmit --pretty false",
    args: () => ["--noEmit", "--pretty", "false"],
    tool: "tsc",
    touched: (path) => /\.(?:[cm]?(?:ts|js)x?)$/.test(path) || isTsconfig(path),
    present: (root) => existsSync(join(root, "tsconfig.json")) || readdirNames(root).some((name) => /^tsconfig\..+\.json$/.test(name)),
  },
  {
    display: () => "eslint --max-warnings 0 .",
    args: () => ["--max-warnings", "0", "."],
    tool: "eslint",
    touched: (path) => /\.(?:[cm]?js|jsx|ts|tsx)$/.test(path),
    present: (root) => packageDepends(root, "eslint"),
  },
  {
    display: () => "svelte-check --fail-on-warnings",
    args: () => ["--fail-on-warnings"],
    tool: "svelte-check",
    touched: (path) => path.endsWith(".svelte") || /\.(?:js|ts)$/.test(path),
    present: (root) => packageDepends(root, "svelte"),
  },
  {
    display: () => "dotnet build --nologo -v q",
    args: () => ["build", "--nologo", "-v", "q"],
    tool: "dotnet",
    touched: (path) => /\.(?:cs|csproj)$/.test(path) || basename(path) === "Directory.Build.props" || basename(path) === "Directory.Build.targets",
    present: (root) => existsSync(join(root, "Directory.Build.props")) || existsSync(join(root, "Directory.Build.targets")) || walkFiles(root, (path) => path.endsWith(".csproj")).length > 0,
  },
  {
    display: () => "cargo check --quiet --offline",
    args: () => ["check", "--quiet", "--offline"],
    tool: "cargo",
    touched: (path) => path.endsWith(".rs") || basename(path) === "Cargo.toml",
    present: (root) => existsSync(join(root, "Cargo.toml")),
  },
  {
    display: (paths) => `actionlint ${paths.filter((path) => path.startsWith(".github/workflows/")).join(" ")}`.trim(),
    args: (paths) => paths.filter((path) => path.startsWith(".github/workflows/")),
    tool: "actionlint",
    touched: (path) => path.startsWith(".github/workflows/") && /\.ya?ml$/.test(path),
    present: (root) => existsSync(join(root, ".github", "workflows")),
  },
  {
    display: (paths) => `shellcheck ${paths.filter((path) => /\.(?:sh|bash)$/.test(path)).join(" ")}`.trim(),
    args: (paths) => paths.filter((path) => /\.(?:sh|bash)$/.test(path)),
    tool: "shellcheck",
    touched: (path) => /\.(?:sh|bash)$/.test(path),
    present: () => true,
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

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

function collapseOutput(raw: string, root: string): string {
  const rootPrefix = `${stripTrailingSlashes(root.replaceAll("\\", "/"))}/`;
  return raw.replaceAll("\\", "/").replaceAll(rootPrefix, "").replace(/\s+/g, " ").trim();
}

function runLocal(binary: string, args: readonly string[], root: string, remaining: number) {
  // On Windows an npm-installed tool is a .cmd shim, which spawnSync cannot run without a shell.
  const shim = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(binary);
  return spawnSync(
    shim ? [binary, ...args].map((part) => `"${part}"`).join(" ") : binary,
    shim ? [] : args,
    {
      cwd: root,
      encoding: "utf8",
      timeout: remaining,
      shell: shim,
      env: {
        ...process.env,
        CARGO_NET_OFFLINE: "true",
        DOTNET_CLI_TELEMETRY_OPTOUT: "1",
        DOTNET_NOLOGO: "1",
        CARGO_TERM_COLOR: "never",
      },
    },
  );
}

const JS_SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const DOTNET_SOURCE = /\.(?:cs|csproj)$/;
const STOP_BUDGET_MESSAGE = "the Stop budget of 20 s ran out";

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

type ArchToolRun =
  | { skipped: string }
  | { skipped: null; ok: boolean; output: string };

function emptyArchStop(): ArchStop {
  return { problems: [], skipped: [] };
}

function runArchTool(
  root: string,
  tool: string,
  display: string,
  args: readonly string[],
  deadline: number,
): ArchToolRun {
  const binary = localTool(root, tool);
  if (binary === null) return { skipped: `${display} was not run: ${tool} is not installed` };
  const remaining = deadline - Date.now();
  if (remaining <= 0) return { skipped: `${display} was not run: ${STOP_BUDGET_MESSAGE}` };
  const run = runLocal(binary, args, root, remaining);
  if (run.error !== undefined || run.status === null) {
    const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    return { skipped: `${display} was not run: ${timedOut ? STOP_BUDGET_MESSAGE : (run.error?.message ?? "the command timed out")}` };
  }
  if (run.status === 0) return { skipped: null, ok: true, output: "" };
  return { skipped: null, ok: false, output: `${run.stdout ?? ""}\n${run.stderr ?? ""}` };
}

function jsArchitectureStop(root: string, rulesFile: string, js: readonly string[], deadline: number): ArchStop {
  const paths = js.filter((path) => path !== rulesFile);
  if (paths.length === 0) return emptyArchStop();
  const args = ["--config", rulesFile, "--output-type", "err-long", ...paths];
  const display = `depcruise ${args.join(" ")}`;
  const run = runArchTool(root, "depcruise", display, args, deadline);
  if (run.skipped !== null) return { problems: [], skipped: [run.skipped] };
  if (run.ok) return emptyArchStop();
  const violations = cruiserViolations(run.output);
  if (violations.length === 0) {
    return { problems: [], skipped: [`${display} was not run: ${collapseOutput(run.output, root).slice(0, 200)}`] };
  }
  return {
    problems: violations.map((violation) =>
      `layer rule ${violation.rule}: ${violation.from} must not use ${violation.to} — ${violation.reason}; fix: remove the import or move the code into a layer that may use it`,
    ),
    skipped: [],
  };
}

function rustArchitectureStop(root: string, rulesFile: string, rust: readonly string[], deadline: number): ArchStop {
  if (rust.length === 0) return emptyArchStop();
  const display = "cargo-deny check bans";
  const run = runArchTool(root, "cargo-deny", display, ["check", "bans"], deadline);
  if (run.skipped !== null) return { problems: [], skipped: [run.skipped] };
  if (run.ok) return emptyArchStop();
  const violations = rustViolations(run.output, readText(join(root, rulesFile)));
  if (violations.length === 0) {
    return { problems: [], skipped: [`${display} was not run: ${collapseOutput(run.output, root).slice(0, 200)}`] };
  }
  return {
    problems: violations.map((violation) =>
      `layer rule: crate ${violation.parent} must not use ${violation.banned} — ${violation.reason}; fix: remove the ${violation.banned} dependency from ${violation.parent}/Cargo.toml or move the code behind an allowed layer`,
    ),
    skipped: [],
  };
}

/** The project's own architecture tool at Stop: only the stacks whose tool needs no build,
 *  only when the turn changed a file of that stack, inside the Stop budget. .NET needs a
 *  build, so it is recorded as not run here until V2-03. */
function architectureAtStop(root: string, dirty: readonly string[], deadline: number): ArchStop {
  const js = dirty.filter((path) => JS_SOURCE.test(path) && !basename(path).startsWith("."));
  const rust = dirty.filter((path) => path.endsWith(".rs") || basename(path) === "Cargo.toml" || basename(path) === "deny.toml");
  const dotnet = dirty.filter((path) => DOTNET_SOURCE.test(path));
  if (js.length === 0 && rust.length === 0 && dotnet.length === 0) return emptyArchStop();
  const rules = archRules(root);
  if (rules === null) return emptyArchStop();
  if (rules.stack === "js") return jsArchitectureStop(root, rules.file, js, deadline);
  if (rules.stack === "rust") return rustArchitectureStop(root, rules.file, rust, deadline);
  if (rules.stack === "dotnet" && dotnet.length > 0) {
    return {
      problems: [],
      skipped: [`dotnet test ${rules.file} was not run: the .NET architecture test needs a build, so it belongs to V2-03; CI runs it`],
    };
  }
  return emptyArchStop();
}
/** The uncommitted files of the turn, checked by the stack each one belongs to. A failed
 *  tool stops the turn only when its output names a changed file of the stack; everything
 *  else is "not run", with its message. A tool given no file argument leaves other files to CI. */
export function plantedWarnings(root: string): { problems: string[]; skipped: string[] } {
  const deadline = Date.now() + 20_000;
  const dirty = dirtyPaths(root, deadline);
  if (dirty === null) {
    return { problems: [], skipped: ["the uncommitted files could not be read because git failed, so no planted warning was checked and build.settings-protected was not run"] };
  }
  const settings = settingsAtStop(root, dirty, deadline);
  if (dirty.length === 0) return settings;
  const problems: string[] = [...settings.problems];
  const skipped: string[] = [...settings.skipped];
  for (const stack of STACKS) {
    const paths = dirty.filter(stack.touched);
    if (paths.length === 0 || !stack.present(root)) continue;
    const display = stack.display(paths);
    const binary = localTool(root, stack.tool);
    if (binary === null) {
      skipped.push(`${display} was not run: ${stack.tool} is not installed`);
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      skipped.push(`${display} was not run: ${STOP_BUDGET_MESSAGE}`);
      continue;
    }
    const args = stack.args(paths);
    const run = runLocal(binary, args, root, remaining);
    if (run.error !== undefined || run.status === null) {
      const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
      skipped.push(`${display} was not run: ${timedOut ? STOP_BUDGET_MESSAGE : (run.error?.message ?? "the command timed out")}`);
      continue;
    }
    if (run.status === 0) continue;
    const raw = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
    const detail = collapseOutput(raw, root);
    if (!paths.some((path) => new RegExp(`(?:^|[\\s"'(\\[{])(?:\\.\\/)?${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?::\\d+|\\(\\d+|\\s+\\d+:\\d+|\\s+line\\s+\\d+)`).test(detail))) {
      skipped.push(`${display} was not run: ${detail.slice(0, 200)}`);
      continue;
    }
    problems.push(`a planted warning cannot end the turn: ${display} exited ${run.status}${detail === "" ? "" : `: ${detail.slice(0, 500)}`}`);
  }
  const architecture = architectureAtStop(root, dirty, deadline);
  problems.push(...architecture.problems);
  skipped.push(...architecture.skipped);
  return { problems, skipped };
}

function localTool(root: string, tool: string): string | null {
  const names = process.platform === "win32" ? [`${tool}.cmd`, tool] : [tool];
  for (const name of names) {
    const candidate = join(root, "node_modules", ".bin", name);
    if (existsSync(candidate)) return candidate;
  }
  return Bun.which(tool, { PATH: process.env.PATH ?? "" });
}

function dirtyPaths(root: string, deadline: number): readonly string[] | null {
  if (deadline - Date.now() <= 0) return null;
  const git = (args: string[]) => isolatedGit(root, args, {
    timeout: Math.min(5_000, Math.max(1, deadline - Date.now())),
    maxBuffer: 64 * 1024 * 1024,
  });
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]);
  if (untracked.status !== 0) return null;
  // A branch with no commit yet has no HEAD to diff against: its staged files are the
  // turn's changes, and `diff --cached` reads them without needing a commit.
  let tracked = git(["diff", "--name-only", "--relative", "--diff-filter=d", "-z", "HEAD"]);
  if (tracked.status !== 0) {
    tracked = git(["diff", "--cached", "--name-only", "--relative", "--diff-filter=d", "-z"]);
    if (tracked.status !== 0) return null;
  }
  const names = [
    ...(tracked.stdout ?? "").split("\0"),
    ...(untracked.stdout ?? "").split("\0"),
  ];
  const paths = names.map(repoPath).filter((path) => path !== "" && !/^(?:bin|obj|target|node_modules|dist)\//.test(path));
  return [...new Set(paths)];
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
