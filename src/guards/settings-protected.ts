// build.settings-protected: one table of line patterns; a protected line must still exist
// and a new line may not loosen it. An Edit or Write is judged before it runs; at Stop,
// uncommitted protected files are compared with HEAD. A turn-internal commit or no Stop hook escapes.

import { readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { isolatedGit } from "../git/run.ts";
import { realDestination } from "./real-path.ts";
import type { Payload } from "../payload.ts";
import type { GuardResult } from "./result.ts";

type Row = {
  readonly matches: (path: string) => boolean;
  readonly protected: (line: string, section: string) => boolean;
  readonly weakening: (line: string, section: string) => boolean;
  /** Judge the file only when the version at HEAD says it is ours (an ArchUnitNET test). */
  readonly onlyWhen?: (before: string) => boolean;
  /** A generated first file (depcruise --init) may carry weakening values; judge only edits. */
  readonly weakeningNeedsPriorVersion?: boolean;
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
const CRUISER_WEAKENING = /\b(?:allowed\s*:\s*true|severity\s*:\s*["'](?:warn|info|ignore)["']|pathNot\s*:|exclude\s*:|doNotFollow\s*:)/i;
const ARCHUNIT_REFERENCE = /<PackageReference\b[^>]*\bInclude\s*=\s*["'](?:[A-Z0-9-]+\.)*ArchUnitNET(?:\.[^"']+)?["']/i;
const ARCHUNIT_ASSERTION = /\.Should\s*\(\)|\b(?:NotDependOnAny|NotReferToAny|Because)\s*\(/;
const ARCHUNIT_USING = /^[ \t]*using[ \t]+ArchUnitNET\b/m;
const ARCHUNIT_DRIVER = /^\[(?:Fact|Theory|Test|TestMethod)\b/;
const ARCHUNIT_WEAKENING = /\[Ignore\b|\bSkip\s*=/;
const BANS_WEAKENING = /^(?:allow|skip|skip-tree)\s*=/i;

const isLintsHeader = (line: string): boolean => /^\[{1,2}\s*(?:workspace\.)?lints(?:\]|\.)/.test(line);
const isLintsSection = (section: string): boolean => /^(?:workspace\.)?lints(?:\.|$)/.test(section);
const isBansSection = (section: string): boolean => /^bans(?:\.|$)/.test(section);
const isSwiftlint = (path: string): boolean => basename(path) === ".swiftlint.yml" || basename(path) === "swiftlint.yml";
const isShellcheckrc = (path: string): boolean => basename(path) === ".shellcheckrc" || basename(path) === "shellcheckrc";
export const isTsconfig = (path: string): boolean => {
  const name = basename(path);
  return name === "tsconfig.json" || /^tsconfig\..+\.json$/.test(name);
};

const ROWS: readonly Row[] = [
  {
    matches: (path) => basename(path) === "Directory.Build.props" || basename(path) === "Directory.Build.targets" || path.endsWith(".csproj"),
    protected: (line) => MSBUILD_PROTECTED.test(line) || ARCHUNIT_REFERENCE.test(line),
    weakening: (line) => MSBUILD_WEAKENING.test(line),
  },
  {
    matches: (path) => path.endsWith(".cs"),
    protected: (line) => ARCHUNIT_ASSERTION.test(line) || ARCHUNIT_USING.test(line) || ARCHUNIT_DRIVER.test(line),
    weakening: (line) => ARCHUNIT_WEAKENING.test(line),
    onlyWhen: (before) => ARCHUNIT_USING.test(before),
  },
  {
    matches: (path) => /(?:^|\/)\.dependency-cruiser(?:\.[cm]?js|\.json)$/.test(path),
    protected: (line) => isContent(line),
    weakening: (line) => CRUISER_WEAKENING.test(line),
    weakeningNeedsPriorVersion: true,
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
    protected: (line, section) => DENY_PROTECTED.test(line) || (isBansSection(section) && isContent(line)),
    weakening: (line, section) => DENY_WEAKENING.test(line) || (isBansSection(section) && BANS_WEAKENING.test(line)),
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
    const bracket = /^\[{1,2}([^\]]+)]{1,2}\s*(?:#.*)?$/.exec(line);
    if (bracket !== null) section = (bracket[1] ?? "").trim();
    else {
      const yamlKey = /^([A-Za-z_][\w-]*)\s*:\s*(?:#.*)?$/.exec(raw);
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

type OverrideKey = "no-verify" | "checkpoint";

function weakenReason(path: string, before: string, after: string, overrideKey: OverrideKey): string | null {
  const row = kindFor(path);
  if (row === undefined) return null;
  if (row.onlyWhen !== undefined && !row.onlyWhen(before)) return null;
  const previous = scan(row, before);
  const next = scan(row, after);
  const hint = row.hint === undefined ? "" : ` (${row.hint})`;
  const gone = goneLine(previous.protectedLines, next.protectedLines);
  if (gone !== null) {
    return `${path}: the protected line "${gone}" was removed or changed${hint}; restore the line, or ask a person, who commits the change or records a ${overrideKey} exception in .ai-engineering/overrides.toml`;
  }
  if (row.weakeningNeedsPriorVersion === true && before === "") return null;
  const added = newLine(previous.weakeningLines, next.weakeningLines);
  if (added !== null) {
    return `${path}: the new line "${added}" weakens a protected warning setting${hint}; remove it, or ask a person, who commits the change or records a ${overrideKey} exception in .ai-engineering/overrides.toml`;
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

export function guardSettingsEdit(payload: Payload, repoRoot: string | null): GuardResult {
  if (repoRoot === null) return undefined;
  const input = payload.tool_input;
  if (typeof input["patch"] === "string") return undefined;
  const target = input["file_path"] ?? input["path"];
  const payloadCwd = payload["cwd"];
  const cwd = typeof payloadCwd === "string" && payloadCwd.length > 0 ? payloadCwd : repoRoot;
  if (typeof target !== "string" || target.length === 0) return undefined;
  // Both names count: a link called something else still edits the settings it points at, and
  // a settings file that is itself a link to a file elsewhere stays protected by its name.
  const landing = insideRoot(realDestination(repoRoot), realDestination(cwd), realDestination(isAbsolute(target) ? target : `${cwd}/${target}`));
  const path = [landing, insideRoot(repoRoot, cwd, target)].find((name) => name !== null && kindFor(name) !== undefined);
  if (path === undefined || path === null) return undefined;
  const before = readText(resolve(repoRoot, path));
  const after = nextContents(before, input);
  if (after === null) return undefined;
  const reason = weakenReason(path, before, after, "no-verify");
  return reason === null ? undefined : deny(reason);
}


function repoPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

/** A file absent at HEAD reads as empty; any other git failure says why it could not be read. */
function committedText(git: (args: string[]) => ReturnType<typeof isolatedGit>, path: string): { text: string } | { unreadable: string } {
  const shown = git(["show", `HEAD:./${path}`]);
  if (shown.status === 0) return { text: shown.stdout };
  const listed = git(["ls-tree", "--name-only", "-z", "HEAD", "--", `./${path}`]);
  if (listed.status === 0 && listed.stdout === "") return { text: "" };
  return { unreadable: (shown.stderr || listed.stderr).trim() || `git exited ${shown.status}` };
}

export function settingsAtStop(root: string, paths: readonly string[], deadline: number): { problems: string[]; skipped: string[] } {
  const problems: string[] = [];
  const skipped: string[] = [];
  if (deadline - Date.now() <= 0) {
    skipped.push("build.settings-protected was not run: the Stop budget of 20 s ran out");
    return { problems, skipped };
  }
  const git = (args: string[]) => isolatedGit(root, args, {
    timeout: Math.min(5_000, Math.max(1, deadline - Date.now())),
    maxBuffer: 64 * 1024 * 1024,
  });
  const head = git(["rev-parse", "--verify", "--quiet", "HEAD"]);
  if (head.status !== 0) {
    const detail = head.stderr.trim();
    skipped.push(`build.settings-protected was not run: ${detail === "" ? "the repository has no commit yet" : detail}`);
    return { problems, skipped };
  }
  const deleted = git(["diff", "--name-only", "--relative", "--no-renames", "--diff-filter=D", "-z", "HEAD"]);
  if (deleted.status !== 0) {
    skipped.push(`build.settings-protected was not run: ${deleted.stderr.trim() || "git could not list the deleted files"}`);
    return { problems, skipped };
  }
  const removed = new Set(
    deleted.stdout.split("\0").map(repoPath).filter((path) => path !== "" && !/^(?:bin|obj|target|node_modules|dist)\//.test(path)),
  );
  const candidates = [...new Set([...paths, ...removed])].filter((path) => kindFor(path) !== undefined);
  for (const path of candidates) {
    if (deadline - Date.now() <= 0) {
      skipped.push("build.settings-protected was not run: the Stop budget of 20 s ran out");
      break;
    }
    const committed = committedText(git, path);
    if ("unreadable" in committed) {
      skipped.push(`build.settings-protected was not run: git could not read ${path} at HEAD (${committed.unreadable})`);
      continue;
    }
    const after = removed.has(path) ? "" : readText(resolve(root, path));
    const reason = weakenReason(path, committed.text, after, "checkpoint");
    if (reason !== null) problems.push(reason);
  }
  return { problems, skipped };
}
