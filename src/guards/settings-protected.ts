// build.settings-protected: one table of line patterns. A protected line that existed
// must still exist, and a new line may not loosen the setting. Changing an existing
// protected line is refused even when the change is stricter: that needs a person, who
// records a no-verify exception in .ai-engineering/overrides.toml.
// Shell writes to a protected file are refused: use the edit tool so the change is checked.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";

type Row = {
  readonly fileKind: string;
  readonly matches: (path: string) => boolean;
  readonly protected: (line: string, section: string) => boolean;
  readonly weakening: (line: string, section: string) => boolean;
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
const GRADLE_SETTING = /\b(?:allWarningsAsErrors|warningsAsErrors|abortOnError)\b(?:\s*\.set\s*)?(?:\s*(?:=|\()\s*|\s+)(true|false)\b/;
const SWIFTLINT_STRICT = /^strict\s*:\s*true\b/i;
const SWIFTLINT_WEAKENING = /^(?:disabled_rules\s*:\s*\[|warning_threshold\s*:\s*[1-9]\d*|strict\s*:\s*false\b)/;
const XML_PROTECTED = /<verify-(?:metadata|signatures)\b[^>]*>\s*true\b/i;
const XML_WEAKENING = /<verify-(?:metadata|signatures)\b[^>]*>\s*false\b/i;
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
    fileKind: "Directory.Build.props, Directory.Build.targets, *.csproj",
    matches: (path) => basename(path) === "Directory.Build.props" || basename(path) === "Directory.Build.targets" || path.endsWith(".csproj"),
    protected: (line) => MSBUILD_PROTECTED.test(line),
    weakening: (line) => MSBUILD_WEAKENING.test(line),
  },
  {
    fileKind: ".editorconfig",
    matches: (path) => basename(path) === ".editorconfig",
    protected: (line) => EDITORCONFIG_SEVERITY.test(line),
    weakening: (line) => EDITORCONFIG_LOWER.test(line),
  },
  {
    fileKind: "tsconfig*.json",
    matches: isTsconfig,
    protected: (line) => TSCONFIG_PROTECTED.test(line),
    weakening: (line) => TSCONFIG_WEAKENING.test(line),
  },
  {
    fileKind: "package.json",
    matches: (path) => basename(path) === "package.json",
    protected: (line) => PACKAGE_PROTECTED.test(line),
    weakening: (line) => PACKAGE_WEAKENING.test(line),
  },
  {
    fileKind: "Cargo.toml [lints]",
    matches: (path) => basename(path) === "Cargo.toml",
    protected: (line, section) => isLintsHeader(line) || (isLintsSection(section) && isContent(line)),
    weakening: (line, section) => isLintsSection(section) && LINT_LEVEL_LOWERED.test(line),
  },
  {
    fileKind: "deny.toml",
    matches: (path) => basename(path) === "deny.toml",
    protected: (line) => DENY_PROTECTED.test(line),
    weakening: (line) => DENY_WEAKENING.test(line),
  },
  {
    fileKind: "clippy.toml",
    matches: (path) => basename(path) === "clippy.toml",
    protected: (line) => CLIPPY_THRESHOLD_LINE.test(line),
    weakening: (line) => CLIPPY_THRESHOLD.test(line),
  },
  {
    fileKind: "*.gradle, *.gradle.kts",
    matches: (path) => path.endsWith(".gradle") || path.endsWith(".gradle.kts"),
    protected: (line) => GRADLE_SETTING.exec(line)?.[1] === "true",
    weakening: (line) => GRADLE_SETTING.exec(line)?.[1] === "false",
  },
  {
    fileKind: "verification-metadata.xml",
    matches: (path) => path.endsWith("verification-metadata.xml"),
    protected: (line) => XML_PROTECTED.test(line),
    weakening: (line) => XML_WEAKENING.test(line),
  },
  {
    fileKind: ".swiftlint.yml",
    matches: isSwiftlint,
    protected: (line, section) => SWIFTLINT_STRICT.test(line) || (section === "opt_in_rules" && /^-\s+\S+/.test(line)),
    weakening: (line, section) =>
      (section === "disabled_rules" && /^-\s+\S+/.test(line)) || SWIFTLINT_WEAKENING.test(line),
  },
  {
    fileKind: "*.xcconfig",
    matches: (path) => path.endsWith(".xcconfig"),
    protected: (line) => XCCONFIG_YES.test(line),
    weakening: (line) => XCCONFIG_NO.test(line),
  },
  {
    fileKind: ".shellcheckrc",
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

type ScannedLine = { readonly line: string; readonly section: string };

function scanLines(text: string): readonly ScannedLine[] {
  const scanned: ScannedLine[] = [];
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || COMMENT.test(line)) {
      scanned.push({ line, section });
      continue;
    }
    const bracket = /^\[([^\]]+)]$/.exec(line);
    if (bracket !== null) {
      scanned.push({ line, section });
      section = bracket[1] ?? "";
      continue;
    }
    const yamlKey = /^([A-Za-z_][\w-]*):\s*$/.exec(raw);
    if (yamlKey !== null) {
      scanned.push({ line, section });
      section = yamlKey[1] ?? "";
      continue;
    }
    scanned.push({ line, section });
  }
  return scanned;
}

function scan(row: Row, text: string): { protectedLines: string[]; weakeningLines: string[] } {
  const protectedLines: string[] = [];
  const weakeningLines: string[] = [];
  for (const { line, section } of scanLines(text)) {
    if (!isContent(line)) continue;
    if (row.protected(line, section)) protectedLines.push(line);
    if (row.weakening(line, section)) weakeningLines.push(line);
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

function removedProtectedReason(path: string, line: string): string {
  return `${path}: the protected line "${line}" was removed or changed; a person must approve changing a protected warning setting, even to a stricter value: keep the line, or a person can record a no-verify exception in .ai-engineering/overrides.toml`;
}

function addedWeakeningReason(path: string, line: string): string {
  return `${path}: the new line "${line}" weakens a protected warning setting; revert it, or a person can record a no-verify exception in .ai-engineering/overrides.toml`;
}

function weakenReason(path: string, before: string, after: string): string | null {
  const row = kindFor(path);
  if (row === undefined) return null;
  const previous = scan(row, before);
  const next = scan(row, after);
  const gone = goneLine(previous.protectedLines, next.protectedLines);
  if (gone !== null) return removedProtectedReason(path, gone);
  const added = newLine(previous.weakeningLines, next.weakeningLines);
  if (added !== null) return addedWeakeningReason(path, added);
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

type PatchSection = {
  readonly path: string;
  readonly kind: "add" | "update" | "delete";
  readonly lines: string[];
  moveTo?: string;
};

const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+)$/;
const PATCH_MOVE = /^\*\*\* Move to: (.+)$/;

function patchSections(patch: string): PatchSection[] {
  const sections: PatchSection[] = [];
  let current: PatchSection | null = null;
  for (const raw of patch.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const file = PATCH_FILE.exec(line);
    if (file !== null) {
      const verb = (file[1] ?? "").toLowerCase();
      current = {
        path: (file[2] ?? "").trim(),
        kind: verb === "add" ? "add" : verb === "delete" ? "delete" : "update",
        lines: [],
      };
      sections.push(current);
      continue;
    }
    const move = PATCH_MOVE.exec(line);
    if (move !== null && current !== null && current.kind === "update") {
      current.moveTo = (move[1] ?? "").trim();
      continue;
    }
    if (line === "*** Begin Patch" || line === "*** End Patch") {
      current = null;
      continue;
    }
    if (current !== null) current.lines.push(raw);
  }
  return sections;
}

type PatchLine = { readonly prefix: string; readonly content: string; readonly text: string };

function patchLine(raw: string): PatchLine | null {
  if (raw.startsWith("@@") || raw.startsWith("***")) return null;
  const prefix = raw.charAt(0);
  if (prefix !== "+" && prefix !== "-" && prefix !== " ") return null;
  const content = raw.slice(1);
  return { prefix, content, text: content.trim() };
}

function patchHeaderSection(content: string, text: string): string | null {
  const bracket = /^\[([^\]]+)]$/.exec(text);
  if (bracket !== null) return bracket[1] ?? "";
  const yamlKey = /^([A-Za-z_][\w-]*):\s*$/.exec(content);
  return yamlKey === null ? null : (yamlKey[1] ?? "");
}

function diskSection(scanned: readonly ScannedLine[], text: string): string | null {
  for (const entry of scanned) {
    if (entry.line === text) return entry.section;
  }
  return null;
}

function updatePatchReason(path: string, row: Row, lines: readonly string[], before: string): string | null {
  const scannedDisk = scanLines(before);
  const hunks: PatchLine[][] = [];
  let hunk: PatchLine[] = [];
  for (const raw of lines) {
    if (raw.startsWith("@@")) {
      if (hunk.length > 0) hunks.push(hunk);
      hunk = [];
      continue;
    }
    const entry = patchLine(raw);
    if (entry !== null) hunk.push(entry);
  }
  if (hunk.length > 0) hunks.push(hunk);
  for (const current of hunks) {
    let section: string | null = null;
    const anchor = current.find((entry) => entry.prefix !== "+");
    if (anchor !== undefined) section = diskSection(scannedDisk, anchor.text);
    for (const entry of current) {
      if (section === null && entry.prefix !== "+") section = diskSection(scannedDisk, entry.text);
      const effective = section ?? "";
      if (entry.prefix === "-" && row.protected(entry.text, effective)) {
        return removedProtectedReason(path, entry.text);
      }
      if (entry.prefix === "+" && row.weakening(entry.text, effective)) {
        return addedWeakeningReason(path, entry.text);
      }
      const nextSection = patchHeaderSection(entry.content, entry.text);
      if (nextSection !== null && entry.prefix !== "-") section = nextSection;
    }
  }
  return null;
}

function patchReason(repoRoot: string, cwd: string, path: string, row: Row, sections: readonly PatchSection[]): string | null {
  for (const section of sections) {
    const sectionPath = insideRoot(repoRoot, cwd, section.path);
    const movedPath = section.moveTo === undefined ? null : insideRoot(repoRoot, cwd, section.moveTo);
    if (sectionPath !== path && movedPath !== path) continue;
    if (section.kind === "add") {
      const added = section.lines.filter((line) => line.startsWith("+")).map((line) => line.slice(1)).join("\n");
      const reason = weakenReason(path, "", added);
      if (reason !== null) return reason;
      continue;
    }
    const before = readText(resolve(repoRoot, path));
    if (section.kind === "delete") {
      const reason = weakenReason(path, before, "");
      if (reason !== null) return reason;
      continue;
    }
    const reason = updatePatchReason(path, row, section.lines, before);
    if (reason !== null) return reason;
  }
  return null;
}

export function applyEdit(contents: string, edit: Record<string, unknown>): string | null {
  const oldString = edit.old_string ?? edit.oldString;
  const newString = edit.new_string ?? edit.newString;
  if (typeof oldString !== "string" || oldString.length === 0 || typeof newString !== "string") return null;
  if (!contents.includes(oldString)) return null;
  if (edit.replace_all === true || edit.replaceAll === true) return contents.split(oldString).join(newString);
  return contents.replace(oldString, newString);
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

function cwdOf(payload: Payload, fallback: string): string {
  const cwd = payload["cwd"];
  return typeof cwd === "string" && cwd.length > 0 ? cwd : fallback;
}

export function guardSettingsEdit(payload: Payload, repoRoot: string | null): GuardResult {
  if (repoRoot === null) return undefined;
  const input = payload.tool_input;
  const target = input["file_path"] ?? input["path"];
  const cwd = cwdOf(payload, repoRoot);
  const patch = input["patch"];
  if (typeof patch === "string") {
    const sections = patchSections(patch);
    const listed = [
      ...(typeof target === "string" ? [target] : []),
      ...(Array.isArray(input["file_paths"]) ? input["file_paths"] : []),
      ...sections.flatMap((section) => section.moveTo === undefined ? [section.path] : [section.path, section.moveTo]),
    ].filter((value): value is string => typeof value === "string" && value.length > 0);
    for (const rawPath of new Set(listed)) {
      const path = insideRoot(repoRoot, cwd, rawPath);
      if (path === null) continue;
      const row = kindFor(path);
      if (row === undefined) continue;
      const reason = patchReason(repoRoot, cwd, path, row, sections);
      if (reason !== null) return deny(reason);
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

export function guardShellSettings(
  repoRoot: string | null,
  cwd: string | null,
  targets: readonly string[],
): GuardResult {
  if (repoRoot === null) return undefined;
  for (const target of targets) {
    const path = insideRoot(repoRoot, cwd ?? repoRoot, target);
    if (path === null || kindFor(path) === undefined) continue;
    return deny(`${path} is a protected settings file. A shell write cannot be checked; use the edit tool, so the change can be checked`);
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
    touched: (path) => /\.(?:jsx|tsx)$/.test(path),
    present: (root) => packageDepends(root, "react"),
  },
  {
    display: () => "svelte-check --fail-on-warnings",
    args: () => ["--fail-on-warnings"],
    tool: "svelte-check",
    touched: (path) => path.endsWith(".svelte"),
    present: (root) => packageDepends(root, "svelte"),
  },
  {
    display: () => "dotnet build --nologo -v q",
    args: () => ["build", "--nologo", "-v", "q"],
    tool: "dotnet",
    touched: (path) =>
      path.endsWith(".cs") || path.endsWith(".csproj")
      || basename(path) === "Directory.Build.props" || basename(path) === "Directory.Build.targets",
    present: (root) =>
      existsSync(join(root, "Directory.Build.props"))
      || existsSync(join(root, "Directory.Build.targets"))
      || walkFiles(root, (path) => path.endsWith(".csproj")).length > 0,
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

const NOT_RUN_OUTPUT = /configuration (?:error|problem)|no configuration|could not find .*config|cannot find .*config|error TS5\d{3}|command not found|not recognized as an internal/i;

/** The uncommitted files of the turn, checked by the stack each one belongs to. A planted
 *  warning is a problem `checkStop` denies; a tool that cannot start or reports a
 *  configuration error is "not run", with its message, never a warning. */
export function plantedWarnings(root: string): { problems: string[]; skipped: string[] } {
  const deadline = Date.now() + 20_000;
  const dirty = dirtyPaths(root, deadline);
  if (dirty === null || dirty.length === 0) return { problems: [], skipped: [] };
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
    const run = spawnSync(binary, stack.args(paths), {
      cwd: root,
      encoding: "utf8",
      timeout: remaining,
      env: {
        ...process.env,
        CARGO_NET_OFFLINE: "true",
        DOTNET_CLI_TELEMETRY_OPTOUT: "1",
        DOTNET_NOLOGO: "1",
        CARGO_TERM_COLOR: "never",
      },
    });
    if (run.error !== undefined || run.status === null) {
      const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
      skipped.push(`${display} was not run: ${timedOut ? "the Stop budget of 20 s ran out" : (run.error?.message ?? "the command timed out")}`);
      continue;
    }
    if (run.status === 0) continue;
    const detail = `${run.stdout ?? ""}\n${run.stderr ?? ""}`.replace(/\s+/g, " ").trim();
    if (NOT_RUN_OUTPUT.test(detail)) {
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
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  const run = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], {
    cwd: root,
    encoding: "utf8",
    timeout: Math.min(5_000, remaining),
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  if (run.status !== 0) return null;
  const paths: string[] = [];
  const fields = (run.stdout ?? "").split("\0");
  for (let index = 0; index < fields.length; index++) {
    const entry = fields[index] ?? "";
    if (entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const raw = entry.slice(3);
    if (status.includes("R") || status.includes("C")) index++;
    if (status.includes("D")) continue;
    const normalized = raw.replaceAll("\\", "/").replace(/^\.\//, "");
    if (normalized === "" || /^(?:bin|obj|target|node_modules|dist)\//.test(normalized)) continue;
    paths.push(normalized);
  }
  return paths;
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
