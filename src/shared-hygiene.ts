// The one marker table and the one home-path rule for design 10.10.
//
// The agent guard, the commit hook and the CI diff check all read this file, so a
// stack added here is guarded in all three places at once. Marker literals are
// assembled from fragments at run time: the commit and CI scans judge added lines,
// and this file must be able to name every marker without blocking itself.

export const INTEGRITY_NO_SUPPRESSION = "integrity.no-suppression";
export const PRIVACY_NO_MACHINE_PATHS = "privacy.no-machine-paths";

export type HygieneRule = typeof INTEGRITY_NO_SUPPRESSION | typeof PRIVACY_NO_MACHINE_PATHS;

export type SuppressionMarker = {
  readonly stack: string;
  readonly pattern: RegExp;
};

const compile = (...parts: readonly string[]): RegExp => new RegExp(parts.join(""));

export const SUPPRESSION_MARKERS: readonly SuppressionMarker[] = [
  // TypeScript and JavaScript
  { stack: "typescript", pattern: compile("//\\s*eslint-", "disable", "(?!-next-line\\s+prettier)") },
  { stack: "typescript", pattern: compile("/\\*\\s*eslint-", "disable", "(?!-next-line\\s+prettier)") },
  { stack: "typescript", pattern: compile("@ts-", "(?:ignore|expect-error|nocheck)") },
  { stack: "typescript", pattern: compile("//\\s*oxlint-", "disable\\b") },
  { stack: "typescript", pattern: compile("/\\*\\s*oxlint-", "disable\\b") },
  { stack: "typescript", pattern: compile("//\\s*biome-", "ignore\\b") },
  { stack: "typescript", pattern: compile("/\\*\\s*biome-", "ignore\\b") },
  // Python
  { stack: "python", pattern: compile("#\\s*no", "qa\\b") },
  { stack: "python", pattern: compile("#\\s*no", "sec\\b") },
  { stack: "python", pattern: compile("#\\s*type:\\s*ig", "nore\\b") },
  // C and C++ (clang-tidy)
  { stack: "cpp", pattern: compile("\\bNOLINT", "NEXTLINE\\b") },
  // Rust
  { stack: "rust", pattern: compile("#!?\\[\\s*al", "low\\s*\\(") },
  // Go
  { stack: "go", pattern: compile("//\\s*no", "lint\\b") },
  // C#
  { stack: "csharp", pattern: compile("#\\s*pragma\\s+warning\\s+dis", "able\\b") },
  { stack: "csharp", pattern: compile("\\[\\s*(?:Unconditional)?Suppress", "Message\\s*\\(") },
  // Kotlin
  { stack: "kotlin", pattern: compile("@Sup", "press\\s*\\(") },
  // Java
  { stack: "java", pattern: compile("@Suppress", "Warnings\\s*\\(") },
  // Swift (SwiftLint)
  { stack: "swift", pattern: compile("//\\s*swiftlint:dis", "able\\b") },
  // Shell (ShellCheck)
  { stack: "shell", pattern: compile("#\\s*shellcheck\\s+dis", "able\\b") },
  // Existing configuration allow-list key
  { stack: "config", pattern: compile("\"\\$allow-", "list\"\\s*:") },
];

/** A macOS or Windows home-directory path, with a separator after the account name
 *  and the shared system account left alone. The leading boundary keeps a URL
 *  segment out. */
export const MACHINE_PATH_PATTERN =
  /(?<![A-Za-z0-9._~-])(?:\/Users\/(?!Shared(?:\/|$))[A-Za-z0-9._~-]+\/|[A-Za-z]:[\\/]+[Uu][Ss][Ee][Rr][Ss][\\/]+(?![Ss][Hh][Aa][Rr][Ee][Dd](?:[\\/]|$))[A-Za-z0-9._~-]+[\\/])/;

const LINUX_HOME_ROOT = /^\/(?:home)\//;
const DOCUMENT_FILE = /\.(?:md|mdx)$/i;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The committing person's own Linux home, only when that home lives under the Linux
 *  home root. CI passes no home, so the runner's home is never a rule there. */
function linuxHomePattern(homeDirectory: string | undefined): RegExp | null {
  if (homeDirectory === undefined) return null;
  const home = homeDirectory.replace(/[\\/]+$/, "");
  if (!LINUX_HOME_ROOT.test(home)) return null;
  return new RegExp(`(?<![A-Za-z0-9._~-])${escapeRegExp(home)}[\\\\/]`);
}

export type HygieneFinding = {
  readonly file: string;
  readonly line: number;
  readonly rule: HygieneRule;
  readonly message: string;
};

export function findSuppressionMarker(text: string): SuppressionMarker | undefined {
  return SUPPRESSION_MARKERS.find((marker) => marker.pattern.test(text));
}

function diffPath(line: string): string | null {
  const raw = line.slice(4).trimEnd();
  if (raw === "/dev/null") return null;
  const unquoted = raw.startsWith("\"") && raw.endsWith("\"") ? raw.slice(1, -1).replace(/\\"/g, "\"") : raw;
  return unquoted.startsWith("b/") ? unquoted.slice(2) : unquoted;
}

const SUPPRESSION_OUTCOME =
  "Fix the finding, not silence it. A person can record a dated no-verify exception in .ai-engineering/overrides.toml.";
const PATH_OUTCOME =
  "Replace it with a neutral example. Fix the finding, not silence it. A person can record a dated no-verify exception in .ai-engineering/overrides.toml.";

/** Judge the lines a unified diff adds, ignoring removed and context lines. */
export function scanAddedLines(diff: string, options: { readonly homeDirectory?: string } = {}): HygieneFinding[] {
  const findings: HygieneFinding[] = [];
  const linuxPattern = linuxHomePattern(options.homeDirectory);
  let file = "";
  let lineNumber = 0;
  let inHunk = false;
  for (const rawLine of diff.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith("diff --git ")) {
      file = "";
      lineNumber = 0;
      inHunk = false;
      continue;
    }
    if (!inHunk) {
      if (line.startsWith("+++ ")) {
        file = diffPath(line) ?? "";
        continue;
      }
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (hunk !== null) {
        lineNumber = Number.parseInt(hunk[1] ?? "0", 10);
        inHunk = true;
      }
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk !== null) {
      lineNumber = Number.parseInt(hunk[1] ?? "0", 10);
      continue;
    }
    if (line.startsWith("\\")) continue;
    if (line.startsWith("+")) {
      const added = line.slice(1);
      const at = lineNumber;
      lineNumber += 1;
      if (file === "") continue;
      const marker = DOCUMENT_FILE.test(file) ? undefined : findSuppressionMarker(added);
      if (marker !== undefined) {
        findings.push({
          file,
          line: at,
          rule: INTEGRITY_NO_SUPPRESSION,
          message: `linter suppression marker (${marker.stack}) in an added line. ${SUPPRESSION_OUTCOME}`,
        });
      }
      if (MACHINE_PATH_PATTERN.test(added) || linuxPattern?.test(added) === true) {
        findings.push({
          file,
          line: at,
          rule: PRIVACY_NO_MACHINE_PATHS,
          message: `machine-specific home path in an added line. ${PATH_OUTCOME}`,
        });
      }
      continue;
    }
    if (line.startsWith("-")) continue;
    if (line.startsWith(" ")) lineNumber += 1;
  }
  return findings;
}

export function formatHygieneFinding(finding: HygieneFinding): string {
  return `${finding.file}:${finding.line}: ${finding.rule}: ${finding.message}`;
}
