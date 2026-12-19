// The one marker table and the one home-path regex for design 10.10.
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
  readonly rule: typeof INTEGRITY_NO_SUPPRESSION;
  readonly pattern: RegExp;
  readonly example: string;
};

const joinText = (...parts: readonly string[]): string => parts.join("");
const compile = (...parts: readonly string[]): RegExp => new RegExp(parts.join(""));

export const SUPPRESSION_MARKERS: readonly SuppressionMarker[] = [
  // TypeScript and JavaScript
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("//\\s*eslint-", "disable", "(?!-next-line\\s+prettier)"),
    example: joinText("// eslint-", "disable-next-line no-console"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("/\\*\\s*eslint-", "disable", "(?!-next-line\\s+prettier)"),
    example: joinText("/* eslint-", "disable no-console */"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("@ts-", "(?:ignore|expect-error|nocheck)"),
    example: joinText("// @ts-", "ignore"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("//\\s*oxlint-", "disable\\b"),
    example: joinText("// oxlint-", "disable-next-line"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("/\\*\\s*oxlint-", "disable\\b"),
    example: joinText("/* oxlint-", "disable */"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("//\\s*biome-", "ignore\\b"),
    example: joinText("// biome-", "ignore lint: reason"),
  },
  {
    stack: "typescript",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("/\\*\\s*biome-", "ignore\\b"),
    example: joinText("/* biome-", "ignore lint: reason */"),
  },
  // Python
  {
    stack: "python",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#\\s*no", "qa\\b"),
    example: joinText("value = 1  # no", "qa: E501"),
  },
  {
    stack: "python",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#\\s*no", "sec\\b"),
    example: joinText("subprocess.run(cmd)  # no", "sec"),
  },
  {
    stack: "python",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#\\s*type:\\s*ig", "nore\\b"),
    example: joinText("value = 1  # type: ig", "nore"),
  },
  // C and C++ (clang-tidy)
  {
    stack: "cpp",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("\\bNOLINT", "NEXTLINE\\b"),
    example: joinText("int x; // NOLINT", "NEXTLINE"),
  },
  // Rust
  {
    stack: "rust",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#!?\\[\\s*al", "low\\s*\\("),
    example: joinText("#[al", "low(dead_code)]"),
  },
  // Go
  {
    stack: "go",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("//\\s*no", "lint\\b"),
    example: joinText("x := 1 // no", "lint:all"),
  },
  // C#
  {
    stack: "csharp",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#\\s*pragma\\s+warning\\s+dis", "able\\b"),
    example: joinText("#pragma warning dis", "able CS0168"),
  },
  {
    stack: "csharp",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("\\[\\s*(?:Unconditional)?Suppress", "Message\\s*\\("),
    example: joinText("[Suppress", "Message(\"Category\", \"Rule\")]"),
  },
  // Kotlin
  {
    stack: "kotlin",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("@Sup", "press\\s*\\("),
    example: joinText("@Sup", "press(\"Unused\")"),
  },
  // Java
  {
    stack: "java",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("@Suppress", "Warnings\\s*\\("),
    example: joinText("@Suppress", "Warnings(\"unchecked\")"),
  },
  // Swift (SwiftLint)
  {
    stack: "swift",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("//\\s*swiftlint:dis", "able\\b"),
    example: joinText("// swiftlint:dis", "able all"),
  },
  // Shell (ShellCheck)
  {
    stack: "shell",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("#\\s*shellcheck\\s+dis", "able\\b"),
    example: joinText("# shellcheck dis", "able=SC2086"),
  },
  // Existing configuration allow-list key
  {
    stack: "config",
    rule: INTEGRITY_NO_SUPPRESSION,
    pattern: compile("\"\\$allow-", "list\"\\s*:"),
    example: joinText("\"$allow-", "list\": {"),
  },
];

/** A macOS, Linux or Windows home-directory path. The leading boundary keeps a URL
 *  segment out, and the trailing name character requirement keeps placeholder prose
 *  from reading as a real path. */
export const MACHINE_PATH_PATTERN =
  /(?<![A-Za-z0-9._~-])(?:\/(?:Users|home)\/[A-Za-z0-9._~-]+|[A-Za-z]:[\\/]+Users[\\/]+[A-Za-z0-9._~-]+)/;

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

/** Judge the lines a unified diff adds, ignoring removed and context lines. */
export function scanAddedLines(diff: string): HygieneFinding[] {
  const findings: HygieneFinding[] = [];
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
      const marker = findSuppressionMarker(added);
      if (marker !== undefined) {
        findings.push({
          file,
          line: at,
          rule: marker.rule,
          message: `linter suppression marker (${marker.stack}) in an added line. Fix the finding, not silence it.`,
        });
      }
      if (MACHINE_PATH_PATTERN.test(added)) {
        findings.push({
          file,
          line: at,
          rule: PRIVACY_NO_MACHINE_PATHS,
          message: "machine-specific home path in an added line. Replace it with a neutral example. Fix the finding, not silence it.",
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
