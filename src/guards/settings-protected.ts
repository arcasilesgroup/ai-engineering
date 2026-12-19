// build.settings-protected: one table of line patterns. A protected line that existed
// must still exist, and a new line may not loosen the setting. Changing an existing
// protected line is refused even when the change is stricter: that needs a person, who
// records a no-verify exception in .ai-engineering/overrides.toml.
// Shell redirects, `tee` and in-place edits to a protected file are refused: use the edit
// tool so the change is checked. Other shell writes, like cp, mv, rm and git checkout, are
// not blocked by this guard; the change shows in the diff.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { isolatedGit } from "../git/run.ts";
import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";

type Row = {
  readonly matches: (path: string) => boolean;
  readonly protected: (line: string, section: string) => boolean;
  readonly weakening: (line: string, section: string) => boolean;
  readonly hint?: string;
};

const COMMENT = /^(?:#|\/\/|;|<!--|-->|\*|\/\*|<\?)/;
const isContent = (line: string): boolean => line !== "" && !COMMENT.test(line);

const MSBUILD_PROTECTED = /<(?:NoWarn|TreatWarningsAsErrors|CodeAnalysisTreatWarningsAsErrors|AnalysisLevel)\b/i;
const MSBUILD_WEAKENING = /<NoWarn\b[^>]*>\s*[^<\s]|<(?:TreatWarningsAsErrors|CodeAnalysisTreatWarningsAsErrors)\b[^>]*>\s*false\s*<|<AnalysisLevel\b[^>]*>\s*(?:latest|preview|none|\d(?:\.\d+)?)\s*</i;
const EDITORCONFIG_SEVERITY = /severity\s*=/i;
const EDITORCONFIG_LOWER = /severity\s*=\s*(?:none|silent|suggestion)\b/i;
const TS_FLAGS = "strict|noUnusedLocals|noUnusedParameters|noImplicitAny|strictNullChecks|strictFunctionTypes|strictBindCallApply|strictPropertyInitialization|noImplicitThis|useUnknownInCatchVariables|alwaysStrict|noImplicitReturns|noFallthroughCasesInSwitch|noUncheckedIndexedAccess|noImplicitOverride|exactOptionalPropertyTypes|noPropertyAccessFromIndexSignature";
const TSCONFIG_PROTECTED = new RegExp(`"(?:${TS_FLAGS})"\\s*:\\s*true\\b`);
const TSCONFIG_WEAKENING = new RegExp(`"(?:${TS_FLAGS})"\\s*:\\s*false\\b`);
const PACKAGE_PROTECTED = /--(?:max-warnings(?:=|\s+)\d+|fail-on-warnings)\b/;
const PACKAGE_WEAKENING = /--max-warnings(?:=|\s+)(?:[1-9]\d*|-\d+)/;
const LINT_LEVEL_LOWERED = /=\s*["']allow["']|^workspace\s*=\s*false\b/;
const DENY_PROTECTED = /=\s*["'](?:deny|warn)["']/i;
const DENY_WEAKENING = /^(?:allow|ignore)\s*=\s*\[(?!\])|^[a-z0-9-]+\s*=\s*["']allow["']/i;
const CLIPPY_THRESHOLD = /^[a-z0-9-]+-threshold\s*=\s*\d+/i;
const CLIPPY_THRESHOLD_LINE = /^[a-z0-9-]+-threshold\s*=/i;
const GRADLE_TRUE = /\b(?:allWarningsAsErrors|warningsAsErrors|abortOnError)\b(?:\s*\.set\s*)?(?:\s*(?:=|\()\s*|\s+)true\b/;
const GRADLE_FALSE = /\b(?:allWarningsAsErrors|warningsAsErrors|abortOnError)\b(?:\s*\.set\s*)?(?:\s*(?:=|\()\s*|\s+)false\b/;
const SWIFTLINT_STRICT = /^strict\s*:\s*true\b/i;
const SWIFTLINT_WEAKENING = /^(?:disabled_rules\s*:\s*\[|warning_threshold\s*:\s*[1-9]\d*|strict\s*:\s*false\b)/;
const XCCONFIG_YES = /SWIFT_TREAT_WARNINGS_AS_ERRORS\s*=\s*YES\b/i;
const XCCONFIG_NO = /SWIFT_TREAT_WARNINGS_AS_ERRORS\s*=\s*NO\b/i;
const SHELLCHECK_DISABLE = /^disable\s*=/i;
const SHELLCHECK_ADDED_DISABLE = /^disable\s*=\s*\S/i;

const isLintsHeader = (line: string): boolean => /^\[(?:workspace\.)?lints(?:\]|\.)/.test(line);
const isLintsSection = (section: string): boolean => /^(?:workspace\.)?lints(?:\.|$)/.test(section);
const isSwiftlint = (path: string): boolean => basename(path) === ".swiftlint.yml" || basename(path) === "swiftlint.yml";
const isShellcheckrc = (path: string): boolean => basename(path) === ".shellcheckrc" || basename(path) === "shellcheckrc";
const isTsconfig = (path: string): boolean => {
  const name = basename(path);
  return name === "tsconfig.json" || /^tsconfig\..+\.json$/.test(name);
};

const ROWS: readonly Row[] = [
  {
    matches: (path) => basename(path) === "Directory.Build.props" || basename(path) === "Directory.Build.targets" || path.endsWith(".csproj"),
    protected: (line) => MSBUILD_PROTECTED.test(line),
    weakening: (line) => MSBUILD_WEAKENING.test(line),
  },
  {
    matches: (path) => basename(path) === ".editorconfig",
    protected: (line) => EDITORCONFIG_SEVERITY.test(line),
    weakening: (line) => EDITORCONFIG_LOWER.test(line),
  },
  {
    matches: isTsconfig,
    protected: (line) => TSCONFIG_PROTECTED.test(line),
    weakening: (line) => TSCONFIG_WEAKENING.test(line),
  },
  {
    matches: (path) => basename(path) === "package.json",
    protected: (line) => PACKAGE_PROTECTED.test(line),
    weakening: (line) => PACKAGE_WEAKENING.test(line),
  },
  {
    matches: (path) => basename(path) === "Cargo.toml",
    protected: (line, section) => isLintsHeader(line) || (isLintsSection(section) && isContent(line)),
    weakening: (line, section) => isLintsSection(section) && LINT_LEVEL_LOWERED.test(line),
  },
  {
    matches: (path) => basename(path) === "deny.toml",
    protected: (line) => DENY_PROTECTED.test(line),
    weakening: (line) => DENY_WEAKENING.test(line),
  },
  {
    matches: (path) => basename(path) === "clippy.toml",
    protected: (line) => CLIPPY_THRESHOLD_LINE.test(line),
    weakening: (line) => CLIPPY_THRESHOLD.test(line),
  },
  {
    matches: (path) => path.endsWith(".gradle") || path.endsWith(".gradle.kts"),
    protected: (line) => GRADLE_TRUE.test(line),
    weakening: (line) => GRADLE_FALSE.test(line),
  },
  {
    matches: (path) => path.endsWith("verification-metadata.xml"),
    protected: () => true,
    weakening: () => true,
    hint: "Gradle writes this file with --write-verification-metadata",
  },
  {
    matches: isSwiftlint,
    protected: (line, section) => SWIFTLINT_STRICT.test(line) || (section === "opt_in_rules" && /^-\s+\S+/.test(line)) || /^opt_in_rules\s*:\s*\[[^\]]*\S[^\]]*]/.test(line),
    weakening: (line, section) =>
      (section === "disabled_rules" && /^-\s+\S+/.test(line)) || SWIFTLINT_WEAKENING.test(line),
  },
  {
    matches: (path) => path.endsWith(".xcconfig"),
    protected: (line) => XCCONFIG_YES.test(line),
    weakening: (line) => XCCONFIG_NO.test(line),
  },
  {
    matches: isShellcheckrc,
    protected: (line) => SHELLCHECK_DISABLE.test(line),
    weakening: (line) => SHELLCHECK_ADDED_DISABLE.test(line),
  },
];

function deny(reason: string): GuardResult {
  return { deny: true, reason: `guardrail.denied: build.settings-protected: ${reason}` };
}

function kindFor(path: string): Row | undefined {
  return ROWS.find((row) => row.matches(path.replaceAll("\\", "/").replace(/^\.\//, "")));
}

function scan(row: Row, text: string): { protectedLines: string[]; weakeningLines: string[] } {
  const protectedLines: string[] = [];
  const weakeningLines: string[] = [];
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/[,;]+$/, "");
    if (!isContent(line)) continue;
    if (row.protected(line, section)) protectedLines.push(line);
    if (row.weakening(line, section)) weakeningLines.push(line);
    const bracket = /^\[{1,2}([^\]]+)]{1,2}$/.exec(line);
    if (bracket !== null) section = bracket[1] ?? "";
    else {
      const yamlKey = /^([A-Za-z_][\w-]*):\s*$/.exec(raw);
      if (yamlKey !== null) section = yamlKey[1] ?? "";
    }
  }
  return { protectedLines, weakeningLines };
}

function countLines(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

function goneLine(before: readonly string[], after: readonly string[]): string | null {
  const next = countLines(after);
  for (const [line, count] of countLines(before)) {
    if ((next.get(line) ?? 0) < count) return line;
  }
  return null;
}

function newLine(before: readonly string[], after: readonly string[]): string | null {
  const previous = countLines(before);
  for (const [line, count] of countLines(after)) {
    if ((previous.get(line) ?? 0) < count) return line;
  }
  return null;
}

function weakenReason(path: string, before: string, after: string): string | null {
  const row = kindFor(path);
  if (row === undefined) return null;
  const previous = scan(row, before);
  const next = scan(row, after);
  const hint = row.hint === undefined ? "" : ` (${row.hint})`;
  const gone = goneLine(previous.protectedLines, next.protectedLines);
  if (gone !== null) {
    return `${path}: the protected line "${gone}" was removed or changed${hint}; a person must approve changing a protected warning setting, even to a stricter value: keep the line, or a person can record a no-verify exception in .ai-engineering/overrides.toml`;
  }
  const added = newLine(previous.weakeningLines, next.weakeningLines);
  if (added !== null) {
    return `${path}: the new line "${added}" weakens a protected warning setting${hint}; revert it, or a person can record a no-verify exception in .ai-engineering/overrides.toml`;
  }
  return null;
}

function insideRoot(root: string, cwd: string, target: string): string | null {
  if (target.startsWith("/dev/") || target === "-") return null;
  const absolute = resolve(cwd, target);
  const rel = relative(root, absolute);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
  return rel.replaceAll("\\", "/").replace(/^\.\//, "");
}

function readText(absolute: string): string {
  try {
    if (!statSync(absolute).isFile()) return "";
    return readFileSync(absolute, "utf8");
  } catch {
    return "";
  }
}

type PatchPart = { path: string; verb: "add" | "update" | "delete"; lines: string[]; moveTo?: string };

const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+)$/;
const PATCH_MOVE = /^\*\*\* Move to: (.+)$/;

function patchParts(patch: string): PatchPart[] {
  const parts: PatchPart[] = [];
  let part: PatchPart | null = null;
  for (const raw of patch.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const file = PATCH_FILE.exec(line);
    const move = PATCH_MOVE.exec(line);
    if (file !== null) {
      const verb = (file[1] ?? "").toLowerCase();
      part = { path: (file[2] ?? "").trim(), verb: verb === "add" ? "add" : verb === "delete" ? "delete" : "update", lines: [] };
      parts.push(part);
    } else if (move !== null && part?.verb === "update") part.moveTo = (move[1] ?? "").trim();
    else if (line === "*** Begin Patch" || line === "*** End Patch") part = null;
    else if (part !== null) part.lines.push(raw);
  }
  return parts;
}

function applyPatch(contents: string, lines: readonly string[]): string | null {
  let current = contents.replace(/\r\n?/g, "\n");
  let hunk: string[] = [];
  const flush = (): string | null => {
    const oldText = hunk.filter((line) => /^[ -]/.test(line)).map((line) => line.slice(1)).join("\n");
    const newText = hunk.filter((line) => /^[ +]/.test(line)).map((line) => line.slice(1)).join("\n");
    if (oldText === "") return current === "" ? newText : `${current}\n${newText}`;
    return applyEdit(current, { old_string: oldText, new_string: newText });
  };
  for (const raw of [...lines, "@@"]) {
    if (!raw.startsWith("@@")) {
      if (/^[ +-]/.test(raw)) hunk.push(raw);
      continue;
    }
    if (hunk.length > 0) {
      const next = flush();
      if (next === null) return null;
      current = next;
    }
    hunk = [];
  }
  return current;
}

function patchReason(repoRoot: string, cwd: string, part: PatchPart): string | null {
  const source = insideRoot(repoRoot, cwd, part.path);
  const sourceBefore = source === null ? "" : readText(resolve(repoRoot, source)).replace(/\r\n?/g, "\n");
  if (part.verb === "add") {
    if (source === null) return null;
    const added = part.lines.filter((line) => line.startsWith("+")).map((line) => line.slice(1)).join("\n");
    return weakenReason(source, sourceBefore, added);
  }
  if (part.verb === "delete") return source === null ? null : weakenReason(source, sourceBefore, "");
  const updated = applyPatch(sourceBefore, part.lines);
  if (updated === null) return null;
  if (part.moveTo === undefined) {
    return source === null ? null : weakenReason(source, sourceBefore, updated);
  }
  if (source !== null) {
    const removal = weakenReason(source, sourceBefore, "");
    if (removal !== null) return removal;
  }
  const destination = insideRoot(repoRoot, cwd, part.moveTo);
  return destination === null ? null : weakenReason(destination, readText(resolve(repoRoot, destination)).replace(/\r\n?/g, "\n"), updated);
}

export function applyEdit(contents: string, edit: Record<string, unknown>): string | null {
  const oldString = edit.old_string ?? edit.oldString;
  const newString = edit.new_string ?? edit.newString;
  if (typeof oldString !== "string" || oldString.length === 0 || typeof newString !== "string") return null;
  if (!contents.includes(oldString)) return null;
  if (edit.replace_all === true || edit.replaceAll === true) return contents.split(oldString).join(newString);
  return contents.replace(oldString, () => newString);
}

function nextContents(before: string, input: Record<string, unknown>): string | null {
  if (typeof input["content"] === "string" && typeof input["new_string"] !== "string") return input["content"];
  if (Array.isArray(input["edits"])) {
    let current = before;
    let applied = false;
    for (const edit of input["edits"]) {
      if (edit === null || typeof edit !== "object" || Array.isArray(edit)) return null;
      const next = applyEdit(current, edit as Record<string, unknown>);
      if (next === null) return null;
      current = next;
      applied = true;
    }
    return applied ? current : null;
  }
  return applyEdit(before, input);
}

const uncheckedWrite = (path: string): string => `${path} is a protected settings file. A shell write cannot be checked; use the edit tool, so the change can be checked`;

export function guardSettingsEdit(payload: Payload, repoRoot: string | null): GuardResult {
  if (repoRoot === null) return undefined;
  const input = payload.tool_input;
  const target = input["file_path"] ?? input["path"];
  const payloadCwd = payload["cwd"];
  const cwd = typeof payloadCwd === "string" && payloadCwd.length > 0 ? payloadCwd : repoRoot;
  const patch = input["patch"];
  if (typeof patch === "string") {
    const parts = patchParts(patch);
    const described = new Set(parts.flatMap((part) => part.moveTo === undefined ? [part.path] : [part.path, part.moveTo]).map((path) => insideRoot(repoRoot, cwd, path)));
    for (const part of parts) {
      const reason = patchReason(repoRoot, cwd, part);
      if (reason !== null) return deny(reason);
    }
    for (const rawPath of [target, ...(Array.isArray(input["file_paths"]) ? input["file_paths"] : [])]) {
      const path = typeof rawPath === "string" ? insideRoot(repoRoot, cwd, rawPath) : null;
      if (path !== null && kindFor(path) !== undefined && !described.has(path)) return deny(uncheckedWrite(path));
    }
    return undefined;
  }
  if (typeof target !== "string" || target.length === 0) return undefined;
  const path = insideRoot(repoRoot, cwd, target);
  if (path === null || kindFor(path) === undefined) return undefined;
  const before = readText(resolve(repoRoot, path));
  const after = nextContents(before, input);
  if (after === null) return undefined;
  const reason = weakenReason(path, before, after);
  return reason === null ? undefined : deny(reason);
}

export function guardShellSettings(repoRoot: string | null, cwd: string | null, targets: readonly string[]): GuardResult {
  if (repoRoot === null) return undefined;
  for (const target of targets) {
    const path = insideRoot(repoRoot, cwd ?? repoRoot, target);
    if (path === null || kindFor(path) === undefined) continue;
    return deny(uncheckedWrite(path));
  }
  return undefined;
}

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

/** The uncommitted files of the turn, checked by the stack each one belongs to. A failed
 *  tool stops the turn only when its output names a changed file of the stack; everything
 *  else is "not run", with its message. A tool given no file argument leaves other files to CI. */
export function plantedWarnings(root: string): { problems: string[]; skipped: string[] } {
  const deadline = Date.now() + 20_000;
  const dirty = dirtyPaths(root, deadline);
  if (dirty === null) {
    return { problems: [], skipped: ["the uncommitted files could not be read because git failed, so no planted warning was checked"] };
  }
  if (dirty.length === 0) return { problems: [], skipped: [] };
  const problems: string[] = [];
  const skipped: string[] = [];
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
      skipped.push(`${display} was not run: the Stop budget of 20 s ran out`);
      continue;
    }
    const args = stack.args(paths);
    // On Windows an npm-installed tool is a .cmd shim, which spawnSync cannot run without a shell.
    const shim = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(binary);
    const run = spawnSync(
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
    if (run.error !== undefined || run.status === null) {
      const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
      skipped.push(`${display} was not run: ${timedOut ? "the Stop budget of 20 s ran out" : (run.error?.message ?? "the command timed out")}`);
      continue;
    }
    if (run.status === 0) continue;
    const raw = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
    const detail = raw.replaceAll("\\", "/").replaceAll(`${root.replaceAll("\\", "/").replace(/\/+$/, "")}/`, "").replace(/\s+/g, " ").trim();
    if (!paths.some((path) => new RegExp(`(?:^|[\\s"'(\\[{])(?:\\.\\/)?${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?::\\d+|\\(\\d+|\\s+\\d+:\\d+|\\s+line\\s+\\d+)`).test(detail))) {
      skipped.push(`${display} was not run: ${detail.slice(0, 200)}`);
      continue;
    }
    problems.push(`a planted warning cannot end the turn: ${display} exited ${run.status}${detail === "" ? "" : `: ${detail.slice(0, 500)}`}`);
  }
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
  const paths = names.map((path) => path.replaceAll("\\", "/").replace(/^\.\//, "")).filter((path) => path !== "" && !/^(?:bin|obj|target|node_modules|dist)\//.test(path));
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
