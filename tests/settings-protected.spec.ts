// build.settings-protected compares the lines of a changed file before and after the edit:
// a protected line that was removed or changed, or a new weakening line, is refused.
// One refused edit and one allowed near miss per table row. A patch or shell write is
// compared with HEAD at Stop, and planted warnings are denied by the Stop handler too.
import { describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { runChain } from "../src/chain/mod.ts";
import { runCheckpointGuard } from "../src/guards/checkpoint.ts";
import { runNoVerify } from "../src/guards/no-verify.ts";
import { plantedWarnings } from "../src/guards/settings-protected.ts";
import type { GuardResult } from "../src/guards/result.ts";
import { normalise, type Payload } from "../src/payload.ts";

const PROPS = `<Project>
  <PropertyGroup>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
`;

const CSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net11.0</TargetFramework>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
`;

type Case = {
  readonly name: string;
  readonly file: string;
  readonly before: string;
  readonly refused: readonly [string, string];
  readonly allowed: readonly [string, string];
};

const CASES: readonly Case[] = [
  {
    name: "Directory.Build.props: adding NoWarn is refused, an unrelated property passes",
    file: "Directory.Build.props",
    before: PROPS,
    refused: ["<Nullable>enable</Nullable>", "<Nullable>enable</Nullable>\n    <NoWarn>CS8019</NoWarn>"],
    allowed: ["<Nullable>enable</Nullable>", "<Nullable>disable</Nullable>"],
  },
  {
    name: "csproj: adding NoWarn is refused, a target framework change passes",
    file: "src/App/App.csproj",
    before: CSPROJ,
    refused: ["<TargetFramework>net11.0</TargetFramework>", "<TargetFramework>net11.0</TargetFramework>\n    <NoWarn>CS8019</NoWarn>"],
    allowed: ["<TargetFramework>net11.0</TargetFramework>", "<TargetFramework>net10.0</TargetFramework>"],
  },
  {
    name: "Directory.Build.targets: adding NoWarn is refused, an unrelated property passes",
    file: "Directory.Build.targets",
    before: PROPS,
    refused: ["<Nullable>enable</Nullable>", "<Nullable>enable</Nullable>\n    <NoWarn>CS8019</NoWarn>"],
    allowed: ["<Nullable>enable</Nullable>", "<Nullable>disable</Nullable>"],
  },
  {
    name: "MSBuild: TreatWarningsAsErrors false is refused, a new stricter line passes",
    file: "Directory.Build.props",
    before: PROPS,
    refused: ["<TreatWarningsAsErrors>true</TreatWarningsAsErrors>", "<TreatWarningsAsErrors>false</TreatWarningsAsErrors>"],
    allowed: ["</PropertyGroup>", "  <CodeAnalysisTreatWarningsAsErrors>true</CodeAnalysisTreatWarningsAsErrors>\n  </PropertyGroup>"],
  },
  {
    name: "MSBuild: unpinning AnalysisLevel is refused, an unrelated property passes",
    file: "Directory.Build.props",
    before: PROPS.replace("  </PropertyGroup>", "    <AnalysisLevel>10</AnalysisLevel>\n  </PropertyGroup>"),
    refused: ["<AnalysisLevel>10</AnalysisLevel>", "<AnalysisLevel>latest</AnalysisLevel>"],
    allowed: ["<Nullable>enable</Nullable>", "<Nullable>disable</Nullable>"],
  },
  {
    name: ".editorconfig: lowering a severity is refused, an indent change passes",
    file: ".editorconfig",
    before: "root = true\n\n[*.cs]\nindent_size = 4\ndotnet_diagnostic.CA1000.severity = error\n",
    refused: ["dotnet_diagnostic.CA1000.severity = error", "dotnet_diagnostic.CA1000.severity = suggestion"],
    allowed: ["indent_size = 4", "indent_size = 2"],
  },
  {
    name: ".editorconfig: a new warning severity passes, a new suggestion is refused",
    file: ".editorconfig",
    before: "root = true\n\n[*.cs]\nindent_size = 4\n",
    refused: ["indent_size = 4\n", "indent_size = 4\ndotnet_diagnostic.CA1000.severity = suggestion\n"],
    allowed: ["indent_size = 4\n", "indent_size = 4\ndotnet_diagnostic.CA1000.severity = warning\n"],
  },
  {
    name: "tsconfig: loosening strictness is refused, changing the target passes",
    file: "tsconfig.json",
    before: '{\n  "compilerOptions": {\n    "strict": true,\n    "noUnusedLocals": true,\n    "target": "es2022"\n  }\n}\n',
    refused: ['"strict": true', '"strict": false'],
    allowed: ['"target": "es2022"', '"target": "es2020"'],
  },
  {
    name: "package.json: raising --max-warnings is refused, another script change passes",
    file: "package.json",
    before: '{\n  "scripts": {\n    "lint": "eslint src --max-warnings 0",\n    "build": "tsc"\n  }\n}\n',
    refused: ["--max-warnings 0", "--max-warnings 10"],
    allowed: ['"build": "tsc"', '"build": "tsc -p tsconfig.json"'],
  },
  {
    name: "Cargo.toml: lowering a lint is refused, a version bump passes",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints.rust]\nwarnings = "deny"\n',
    refused: ['warnings = "deny"', 'warnings = "warn"'],
    allowed: ['version = "0.1.0"', 'version = "0.2.0"'],
  },
  {
    name: "Cargo.toml: dropping workspace = true is refused, a version bump passes",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints]\nworkspace = true\n',
    refused: ["workspace = true\n", ""],
    allowed: ['version = "0.1.0"', 'version = "0.2.0"'],
  },
  {
    name: "Cargo.toml: a new allow lint line is refused, a new warn line passes",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints.clippy]\n',
    refused: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = \"allow\"\n"],
    allowed: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = \"warn\"\n"],
  },
  {
    name: "Cargo.toml: a single-quoted allow is refused, a single-quoted warn passes",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints.clippy]\n',
    refused: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = 'allow'\n"],
    allowed: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = 'warn'\n"],
  },
  {
    name: "Cargo.toml: a new inline level allow is refused, a new inline warn passes",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints.clippy]\n',
    refused: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = { level = \"allow\", priority = -1 }\n"],
    allowed: ["[lints.clippy]\n", "[lints.clippy]\nunwrap_used = { level = \"warn\", priority = -1 }\n"],
  },
  {
    name: "Cargo.toml: a commented [lints.rust] header still starts a lint section",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[lints.rust] # text\nwarnings = "deny"\n',
    refused: ['warnings = "deny"', 'warnings = "warn"'],
    allowed: ['version = "0.1.0"', 'version = "0.2.0"'],
  },
  {
    name: "Cargo.toml: a spaced [ lints.rust ] header still starts a lint section",
    file: "Cargo.toml",
    before: '[package]\nname = "planted"\nversion = "0.1.0"\n\n[ lints.rust ]\nwarnings = "deny"\n',
    refused: ['warnings = "deny"', 'warnings = "warn"'],
    allowed: ['version = "0.1.0"', 'version = "0.2.0"'],
  },
  {
    name: ".swiftlint.yml: a commented disabled_rules header still starts a list",
    file: ".swiftlint.yml",
    before: "disabled_rules: # text\n  - line_length\nstrict: true\nexcluded:\n  - Pods\n",
    refused: ["  - line_length\n", "  - line_length\n  - force_cast\n"],
    allowed: ["  - Pods\n", "  - Vendor\n"],
  },
  {
    name: "Cargo.toml: a key after an array table is not a lint, a lint change is refused",
    file: "Cargo.toml",
    before: '[lints.rust]\nwarnings = "deny"\n\n[[bin]]\nname = "planted"\npath = "src/main.rs"\n',
    refused: ['warnings = "deny"', 'warnings = "warn"'],
    allowed: ['path = "src/main.rs"', 'path = "src/bin.rs"'],
  },
  {
    name: "deny.toml: removing a deny value is refused, changing an unrelated value passes",
    file: "deny.toml",
    before: '[advisories]\nvulnerability = "deny"\nversion = 2\n',
    refused: ['vulnerability = "deny"\n', ""],
    allowed: ["version = 2\n", "version = 1\n"],
  },
  {
    name: "deny.toml: a new warn level passes, adding an allow is refused",
    file: "deny.toml",
    before: '[advisories]\nvulnerability = "deny"\n',
    refused: ['vulnerability = "deny"\n', 'vulnerability = "deny"\nyanked = "allow"\n'],
    allowed: ['vulnerability = "deny"\n', 'vulnerability = "deny"\nyanked = "warn"\n'],
  },
  {
    name: "clippy.toml: changing a threshold is refused, changing msrv passes",
    file: "clippy.toml",
    before: 'too-many-arguments-threshold = 7\nmsrv = "1.75.0"\n',
    refused: ["too-many-arguments-threshold = 7", "too-many-arguments-threshold = 10"],
    allowed: ['msrv = "1.75.0"', 'msrv = "1.80.0"'],
  },
  {
    name: "deny.toml: a single-quoted allow is refused, a single-quoted warn passes",
    file: "deny.toml",
    before: '[advisories]\nvulnerability = "deny"\n',
    refused: ['vulnerability = "deny"\n', 'vulnerability = "deny"\nyanked = \'allow\'\n'],
    allowed: ['vulnerability = "deny"\n', 'vulnerability = "deny"\nyanked = \'warn\'\n'],
  },
  {
    name: "Gradle Kotlin: allWarningsAsErrors false is refused, another compiler option passes",
    file: "build.gradle.kts",
    before: "kotlin {\n    compilerOptions {\n        allWarningsAsErrors = true\n        jvmTarget = JvmTarget.JVM_17\n    }\n}\n",
    refused: ["allWarningsAsErrors = true", "allWarningsAsErrors = false"],
    allowed: ["jvmTarget = JvmTarget.JVM_17", "jvmTarget = JvmTarget.JVM_21"],
  },
  {
    name: "Gradle Android: abortOnError false is refused, another option passes",
    file: "app/build.gradle",
    before: "android {\n    lint {\n        abortOnError = true\n    }\n    compileSdk = 35\n}\n",
    refused: ["abortOnError = true", "abortOnError = false"],
    allowed: ["compileSdk = 35", "compileSdk = 36"],
  },
  {
    name: "Gradle Android: abortOnError false without = is refused, another option passes",
    file: "app/build.gradle",
    before: "android {\n    lint {\n        abortOnError true\n    }\n    compileSdk = 35\n}\n",
    refused: ["abortOnError true", "abortOnError false"],
    allowed: ["compileSdk = 35", "compileSdk = 36"],
  },
  {
    name: "Gradle Android: a false setting later on the line is refused",
    file: "app/build.gradle",
    before: "android {\n    lint {\n        compileSdk = 35\n    }\n}\n",
    refused: ["compileSdk = 35", "compileSdk = 35\n        warningsAsErrors = true; abortOnError = false"],
    allowed: ["compileSdk = 35", "compileSdk = 35\n        warningsAsErrors = true; abortOnError = true"],
  },
  {
    name: "verification-metadata.xml: changing a checksum by hand is refused, a comment passes",
    file: "gradle/verification-metadata.xml",
    before: '<verification-metadata>\n  <verify-metadata>true</verify-metadata>\n  <verify-signatures>true</verify-signatures>\n  <components>\n    <component group="com.example" name="lib" version="1.0.0">\n      <artifact name="lib-1.0.0.jar">\n        <sha256 value="aaa" />\n      </artifact>\n    </component>\n  </components>\n</verification-metadata>\n',
    refused: ['value="aaa"', 'value="bbb"'],
    allowed: ["</verification-metadata>", "<!-- regenerated by Gradle -->\n</verification-metadata>"],
  },
  {
    name: ".swiftlint.yml: adding a disabled rule is refused, changing an excluded path passes",
    file: ".swiftlint.yml",
    before: "disabled_rules:\n  - line_length\nwarning_threshold: 10\nopt_in_rules:\n  - empty_count\nstrict: true\nexcluded:\n  - Pods\n",
    refused: ["  - line_length\n", "  - line_length\n  - force_cast\n"],
    allowed: ["  - Pods\n", "  - Vendor\n"],
  },
  {
    name: ".swiftlint.yml: shortening flow-style opt_in_rules is refused, another key passes",
    file: ".swiftlint.yml",
    before: "opt_in_rules: [empty_count, force_cast]\nexcluded:\n  - Pods\n",
    refused: ["opt_in_rules: [empty_count, force_cast]", "opt_in_rules: [empty_count]"],
    allowed: ["  - Pods", "  - Vendor"],
  },
  {
    name: ".xcconfig: SWIFT_TREAT_WARNINGS_AS_ERRORS NO is refused, another key passes",
    file: "Config.xcconfig",
    before: "SWIFT_TREAT_WARNINGS_AS_ERRORS = YES\nOTHER_CFLAGS = -Wall\n",
    refused: ["SWIFT_TREAT_WARNINGS_AS_ERRORS = YES", "SWIFT_TREAT_WARNINGS_AS_ERRORS = NO"],
    allowed: ["OTHER_CFLAGS = -Wall", "OTHER_CFLAGS = -Wextra"],
  },
  {
    name: ".shellcheckrc: adding a disabled check is refused, another setting passes",
    file: ".shellcheckrc",
    before: "disable=SC2086\n",
    refused: ["disable=SC2086", "disable=SC2086,SC2154"],
    allowed: ["disable=SC2086\n", "disable=SC2086\nshell=bash\n"],
  },
];

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "settings-protected-"));
}

function edit(
  root: string,
  file: string,
  before: string,
  from: string,
  to: string,
  extra: Record<string, unknown> = {},
): GuardResult {
  const absolute = join(root, file);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, before);
  return runNoVerify({
    tool_name: "Edit",
    tool_input: { file_path: file, old_string: from, new_string: to, ...extra },
  }, root);
}

function expectDenied(result: GuardResult): void {
  expect(result?.deny).toBe(true);
  if (result?.deny !== true) return;
  expect(result.reason).toContain("guardrail.denied");
  expect(result.reason).toContain("build.settings-protected");
}

function gitRepo(): string {
  const root = scratch();
  expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
  return root;
}

function commitTree(root: string, message = "base"): void {
  expect(spawnSync("git", ["add", "-A"], { cwd: root }).status).toBe(0);
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", message], {
    cwd: root,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  expect(result.status).toBe(0);
}

function stopDenied(root: string, session: string): string {
  const result = runCheckpointGuard({ ...STOP, session_id: session }, root);
  expect(result?.deny).toBe(true);
  if (result?.deny !== true) return "";
  expect(result.reason).toContain("build.settings-protected");
  return result.reason;
}

function writeTree(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const absolute = join(root, file);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, text);
  }
}

const TOOLS = ["tsc", "eslint", "svelte-check", "dotnet", "cargo", "actionlint", "shellcheck"] as const;

function writeFakeTool(directory: string, tool: string, script: string): void {
  const scriptPath = join(directory, `${tool}.mjs`);
  writeFileSync(scriptPath, script);
  if (process.platform === "win32") {
    writeFileSync(join(directory, `${tool}.cmd`), `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`);
    return;
  }
  const shim = join(directory, tool);
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`);
  chmodSync(shim, 0o755);
}

function fakeTools(failing: Record<string, string> = {}): string {
  const bin = mkdtempSync(join(tmpdir(), "settings-tools-"));
  for (const tool of TOOLS) writeFakeTool(bin, tool, failing[tool] ?? "process.exit(0);\n");
  return bin;
}

function withPath<T>(path: string, run: () => T): T {
  const previous = process.env.PATH ?? "";
  process.env.PATH = path;
  try {
    return run();
  } finally {
    process.env.PATH = previous;
  }
}

function failingTool(signal: string, exitCode = 1): string {
  return `process.stderr.write(${JSON.stringify(`${signal}\n`)});\nprocess.exit(${exitCode});\n`;
}

describe("build.settings-protected", () => {
  for (const entry of CASES) {
    test(entry.name, () => {
      const root = scratch();
      try {
        expectDenied(edit(root, entry.file, entry.before, ...entry.refused));
        expect(edit(root, entry.file, entry.before, ...entry.allowed)).toBeUndefined();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  test("verification-metadata.xml: every hand edit is refused, with the Gradle remedy", () => {
    const root = scratch();
    const before = '<verification-metadata>\n  <verify-metadata>true</verify-metadata>\n  <verify-signatures>true</verify-signatures>\n  <components>\n    <component group="com.example" name="lib" version="1.0.0">\n      <artifact name="lib-1.0.0.jar">\n        <sha256 value="aaa" />\n      </artifact>\n    </component>\n  </components>\n</verification-metadata>\n';
    try {
      for (const [from, to] of [
        ["<verify-metadata>true</verify-metadata>", "<verify-metadata>false</verify-metadata>"],
        ['<sha256 value="aaa" />', ''],
        ["</components>", '  <component group="evil" name="x" version="1.0" />\n  </components>'],
      ] as const) {
        const result = edit(root, "gradle/verification-metadata.xml", before, from, to);
        expectDenied(result);
        if (result?.deny === true) expect(result.reason).toContain("--write-verification-metadata");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("new_source is ignored when old_string and new_string drive the edit", () => {
    const root = scratch();
    try {
      writeFileSync(join(root, "Directory.Build.props"), PROPS);
      const result = runNoVerify({
        tool_name: "Edit",
        tool_input: {
          file_path: "Directory.Build.props",
          old_string: "<Nullable>enable</Nullable>",
          new_string: "<Nullable>disable</Nullable>",
          new_source: PROPS.replace("</PropertyGroup>", "<NoWarn>CS8019</NoWarn>\n  </PropertyGroup>"),
        },
      }, root);
      expect(result).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a trailing comma after a protected setting is not a change", () => {
    const root = scratch();
    try {
      const result = edit(root, "tsconfig.json", '{\n  "compilerOptions": {\n    "strict": true\n  }\n}\n', '"strict": true', '"strict": true,');
      expect(result).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("Edit with replace_all lowers every occurrence, not only the first", () => {
    const root = scratch();
    try {
      writeTree(root, { ".editorconfig": "# severity = error\nroot = true\n\n[*.cs]\ndotnet_diagnostic.CA1000.severity = error\n" });
      const result = runNoVerify({
        tool_name: "Edit",
        tool_input: {
          file_path: ".editorconfig",
          old_string: "severity = error",
          new_string: "severity = suggestion",
          replace_all: true,
        },
      }, root);
      expectDenied(result);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a no-verify entry in overrides.toml allows the edit, a trailer in the payload does not", () => {
    const root = gitRepo();
    const home = scratch();
    const previousHome = process.env.AI_ENG_HOME;
    try {
      writeTree(root, {
        ".ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n',
        "Directory.Build.props": PROPS,
      });
      process.env.AI_ENG_HOME = home;
      const payload = {
        tool_name: "Edit",
        tool_input: {
          file_path: "Directory.Build.props",
          old_string: "<Nullable>enable</Nullable>",
          new_string: "<Nullable>enable</Nullable>\n    <NoWarn>CS8019</NoWarn>",
          trailer: "Governance-Override: build.settings-protected (until 2099-01-01) — ok",
        },
        cwd: root,
        session_id: "settings-override",
      };
      const typed = runChain(payload, "PreToolUse", { inProcess: true });
      expect(typed.action).toBe("deny");
      if (typed.action === "deny") {
        expect(typed.reason).toContain("guardrail.denied");
        expect(typed.reason).toContain("no-verify exception");
      }
      const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      writeFileSync(
        join(root, ".ai-engineering", "overrides.toml"),
        `[[guard.off]]\nname = "no-verify"\nreason = "owner approved this warning"\nuntil = "${until}"\n`,
      );
      const approved = {
        ...payload,
        tool_input: { ...payload.tool_input, new_string: "<Nullable>enable</Nullable>\n    <NoWarn>CS0168</NoWarn>" },
      };
      expect(runChain(approved, "PreToolUse", { inProcess: true }).action).toBe("allow");
    } finally {
      if (previousHome === undefined) delete process.env.AI_ENG_HOME;
      else process.env.AI_ENG_HOME = previousHome;
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });
});

const STOP: Payload = { tool_name: "", tool_input: {}, hook_event_name: "Stop", _event: "Stop", session_id: "settings-stop" };

describe("build.settings-protected compares uncommitted settings with HEAD at Stop", () => {
  const EDITORCONFIG = "root = true\n\n[*.cs]\ndotnet_diagnostic.CA1000.severity = error\n";

  test.skipIf(Bun.which("sed") === null)("a file weakened by sed -i is refused at Stop", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": EDITORCONFIG });
      commitTree(root);
      const sed = spawnSync("sed", ["-i.bak", "s/severity = error/severity = suggestion/", ".editorconfig"], { cwd: root, encoding: "utf8" });
      expect(sed.status).toBe(0);
      const reason = stopDenied(root, "settings-stop-sed");
      expect(reason).toContain(".editorconfig");
      expect(reason).toContain("restore the line");
      expect(reason).toContain("ask a person");
      expect(reason).toContain("checkpoint exception");
      expect(reason).not.toContain("no-verify exception");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a file weakened by a patch is refused at Stop, not predicted before it runs", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": EDITORCONFIG });
      commitTree(root);
      const patch = "*** Begin Patch\n*** Update File: .editorconfig\n@@\n-dotnet_diagnostic.CA1000.severity = error\n+dotnet_diagnostic.CA1000.severity = suggestion\n*** End Patch";
      expect(runNoVerify(normalise({ tool_name: "apply_patch", tool_input: { input: patch } }), root)).toBeUndefined();
      writeFileSync(join(root, ".editorconfig"), EDITORCONFIG.replace("severity = error", "severity = suggestion"));
      expect(stopDenied(root, "settings-stop-patch")).toContain(".editorconfig");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")("a file weakened through a symlink is refused at Stop", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": EDITORCONFIG });
      commitTree(root);
      symlinkSync(".editorconfig", join(root, "alias.txt"));
      writeFileSync(join(root, "alias.txt"), EDITORCONFIG.replace("severity = error", "severity = suggestion"));
      expect(stopDenied(root, "settings-stop-symlink")).toContain(".editorconfig");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a deleted protected file is refused at Stop", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": EDITORCONFIG });
      commitTree(root);
      rmSync(join(root, ".editorconfig"));
      const reason = stopDenied(root, "settings-stop-delete");
      expect(reason).toContain(".editorconfig");
      expect(reason).toContain("removed or changed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a moved protected file is compared as a deletion and a new file", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": EDITORCONFIG });
      commitTree(root);
      expect(spawnSync("git", ["mv", ".editorconfig", "notes.txt"], { cwd: root }).status).toBe(0);
      expect(stopDenied(root, "settings-stop-move")).toContain(".editorconfig");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a new protected file is compared with an empty HEAD, so a weakening line is refused", () => {
    const root = gitRepo();
    try {
      writeTree(root, { "README.md": "notes\n" });
      commitTree(root);
      writeFileSync(join(root, ".editorconfig"), "root = true\n\n[*.cs]\ndotnet_diagnostic.CA1000.severity = suggestion\n");
      expect(stopDenied(root, "settings-stop-new")).toContain("weakens a protected warning setting");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a file that became stricter only by a new line passes", () => {
    const root = gitRepo();
    try {
      writeTree(root, { ".editorconfig": "root = true\n\n[*.cs]\nindent_size = 4\n" });
      commitTree(root);
      writeFileSync(join(root, ".editorconfig"), "root = true\n\n[*.cs]\nindent_size = 4\ndotnet_diagnostic.CA1000.severity = warning\n");
      expect(runCheckpointGuard({ ...STOP, session_id: "settings-stop-stricter" }, root)).toEqual({ deny: false });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a repository with no commit yet is reported as not run", () => {
    const root = gitRepo();
    const warnings: string[] = [];
    const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
      warnings.push(String(chunk));
      return true;
    }) as never);
    try {
      writeTree(root, { ".editorconfig": "root = true\n\n[*.cs]\ndotnet_diagnostic.CA1000.severity = suggestion\n" });
      expect(runCheckpointGuard({ ...STOP, session_id: "settings-stop-unborn" }, root)).toEqual({ deny: false });
      expect(warnings.join("\n")).toContain("build.settings-protected was not run");
      expect(warnings.join("\n")).toContain("no commit");
    } finally {
      spy.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const PLANTED: readonly { readonly name: string; readonly tool: string; readonly signal: string; readonly files: Record<string, string> }[] = [
  { name: "TypeScript", tool: "tsc", signal: "planted.ts:1:1 - error TS6133 planted is declared but never used", files: { "tsconfig.json": "{}\n", "planted.ts": "export const planted = 0;\n" } },
  { name: "React", tool: "eslint", signal: "planted.jsx:1:1 no-unused-vars planted is unused", files: { "package.json": '{ "dependencies": { "react": "19.0.0" }, "devDependencies": { "eslint": "9.0.0" } }\n', "planted.jsx": "export const planted = 0;\n" } },
  { name: "JavaScript", tool: "eslint", signal: "planted.js:1:1 no-unused-vars planted is unused", files: { "package.json": '{ "devDependencies": { "eslint": "9.0.0" } }\n', "planted.js": "export const planted = 0;\n" } },
  { name: "Svelte", tool: "svelte-check", signal: "Planted.svelte:1:1 svelte-check warning: planted is unused", files: { "package.json": '{ "devDependencies": { "svelte": "5.0.0" } }\n', "Planted.svelte": "<script>const planted = 0;</script>\n" } },
  { name: ".NET", tool: "dotnet", signal: "Planted.cs:1:1 CS0219 planted is assigned but never used", files: { "Directory.Build.props": "<Project></Project>\n", "Planted.cs": "public class Planted {}\n" } },
  { name: "Rust", tool: "cargo", signal: "src/lib.rs:1:1 unused_value is never read", files: { "Cargo.toml": '[package]\nname = "planted"\nversion = "0.1.0"\n', "src/lib.rs": "pub fn planted() {}\n" } },
  { name: "YAML", tool: "actionlint", signal: ".github/workflows/planted.yml:1:1 ubuntu-latst is not a valid runner label", files: { ".github/workflows/planted.yml": "name: planted\n" } },
  { name: "Bash", tool: "shellcheck", signal: "planted.sh:1:1 SC2086 double quote to prevent globbing", files: { "planted.sh": "#!/bin/sh\necho $UNQUOTED\n" } },
];

describe("planted warnings cannot end the turn", () => {
  for (const fixture of PLANTED) {
    test(fixture.name, () => {
      const root = gitRepo();
      const bin = fakeTools({ [fixture.tool]: failingTool(fixture.signal) });
      try {
        writeTree(root, fixture.files);
        withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
          const report = plantedWarnings(root);
          expect(report.problems.join("\n")).toContain(fixture.signal);
          const stop = runCheckpointGuard({ ...STOP, session_id: `settings-${fixture.name}` }, root);
          expect(stop?.deny).toBe(true);
          if (stop?.deny === true) {
            expect(stop.reason).toContain(fixture.signal);
            expect(stop.reason).toContain("build.settings-protected");
            expect(stop.reason).toContain("fix the warning");
            expect(stop.reason).not.toContain("Checkpoint cannot pass");
          }
        });
      } finally {
        rmSync(bin, { recursive: true, force: true });
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  test("an interrupted turn is allowed, and the same warning stops one after the block limit", () => {
    const root = gitRepo();
    const bin = fakeTools({ tsc: failingTool("planted.ts:1:1 TS6133 planted is declared but never used") });
    try {
      writeTree(root, { "tsconfig.json": "{}\n", "planted.ts": "export const planted = 0;\n" });
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const session = { ...STOP, session_id: "settings-limit" };
        expect(runCheckpointGuard({ ...session, stop_reason: "user_interrupt" }, root)).toEqual({ deny: false });
        for (let block = 1; block <= 3; block++) expect(runCheckpointGuard(session, root)?.deny).toBe(true);
        expect(runCheckpointGuard(session, root)).toEqual({ deny: false });
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a missing tool is not run, with its message, not a warning", () => {
    const root = gitRepo();
    const bin = mkdtempSync(join(tmpdir(), "settings-bin-"));
    const git = Bun.which("git");
    expect(git).not.toBeNull();
    let searchPath = bin;
    try {
      writeTree(root, PLANTED[1]!.files);
      if (git !== null) {
        if (process.platform === "win32") searchPath = [bin, dirname(git)].join(delimiter);
        else symlinkSync(git, join(bin, "git"));
      }
      const warnings: string[] = [];
      const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
        warnings.push(String(chunk));
        return true;
      }) as never);
      try {
        withPath(searchPath, () => {
          const report = plantedWarnings(root);
          expect(report.problems).toEqual([]);
          expect(report.skipped.join("\n")).toContain("eslint is not installed");
          const session = { ...STOP, session_id: "settings-missing" };
          expect(runCheckpointGuard(session, root)).toEqual({ deny: false });
          expect(runCheckpointGuard(session, root)).toEqual({ deny: false });
        });
      } finally {
        spy.mockRestore();
      }
      expect(warnings.filter((line) => line.includes("eslint is not installed")).length).toBe(1);
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a tool in the project's node_modules/.bin is found before PATH", () => {
    const root = gitRepo();
    const bin = fakeTools();
    try {
      writeTree(root, { "tsconfig.json": "{}\n", "planted.ts": "export const planted = 0;\n" });
      const local = join(root, "node_modules", ".bin");
      mkdirSync(local, { recursive: true });
      writeFakeTool(local, "tsc", failingTool("planted.ts:1:1 TS6133 planted is declared but never used"));
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = plantedWarnings(root);
        expect(report.problems.join("\n")).toContain("planted.ts:1:1 TS6133 planted is declared but never used");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a diagnostic in an unchanged file is not attributed to a changed file", () => {
    const root = gitRepo();
    const bin = fakeTools({ tsc: failingTool("data.ts:1:1 error TS6133 planted") });
    try {
      writeTree(root, { "tsconfig.json": "{}\n", "a.ts": "export const planted = 0;\n" });
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = plantedWarnings(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped.join("\n")).toContain("data.ts:1:1");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a manifest error without a diagnostic position is not a warning", () => {
    const root = gitRepo();
    const bin = fakeTools({ cargo: failingTool("Cargo.toml: error: failed to parse manifest") });
    try {
      writeTree(root, { "Cargo.toml": '[package]\nname = "planted"\nversion = "0.1.0"\n' });
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = plantedWarnings(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped.join("\n")).toContain("failed to parse manifest");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a deleted script is not passed to shellcheck", () => {
    const root = gitRepo();
    const bin = fakeTools({ shellcheck: failingTool("removed.sh:1:1 SC2086 planted") });
    try {
      writeTree(root, { "removed.sh": "#!/bin/sh\necho hi\n" });
      expect(spawnSync("git", ["add", "removed.sh"], { cwd: root }).status).toBe(0);
      expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base"], { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } }).status).toBe(0);
      rmSync(join(root, "removed.sh"));
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        expect(plantedWarnings(root).problems).toEqual([]);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a hostile GIT_DIR from the hook environment does not hide dirty paths", () => {
    const root = gitRepo();
    const other = gitRepo();
    const bin = fakeTools({ shellcheck: failingTool("planted.sh:1:1 SC2086 planted") });
    const previous = process.env.GIT_DIR;
    try {
      writeTree(root, { "planted.sh": "#!/bin/sh\necho $X\n" });
      process.env.GIT_DIR = join(other, ".git");
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        expect(plantedWarnings(root).problems.join("\n")).toContain("planted.sh:1:1 SC2086 planted");
      });
    } finally {
      if (previous === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previous;
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
      rmSync(other, { recursive: true, force: true });
    }
  });

  test("a path with spaces is read unquoted from git status", () => {
    const root = gitRepo();
    const bin = fakeTools({ shellcheck: failingTool("my file.sh:1:1 SC2086 planted") });
    try {
      writeTree(root, { "my file.sh": "#!/bin/sh\necho hi\n" });
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        expect(plantedWarnings(root).problems.join("\n")).toContain("my file.sh:1:1 SC2086 planted");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the dirty paths are relative to a declared folder inside a parent repository", () => {
    const parent = gitRepo();
    const bin = fakeTools();
    try {
      writeTree(parent, { "sub/script.sh": "#!/bin/sh\necho hi\n" });
      expect(spawnSync("git", ["add", "."], { cwd: parent }).status).toBe(0);
      expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base"], { cwd: parent, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } }).status).toBe(0);
      writeTree(parent, { "sub/script.sh": "#!/bin/sh\necho bye\n" });
      writeFakeTool(
        bin,
        "shellcheck",
        [
          'import { existsSync } from "node:fs";',
          'const file = process.argv[2] ?? "";',
          "if (existsSync(file)) {",
          '  process.stderr.write(file + ":1:1: SC2086 planted\\n");',
          "  process.exit(1);",
          "}",
          "process.exit(2);",
        ].join("\n"),
      );
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        expect(plantedWarnings(join(parent, "sub")).problems.join("\n")).toContain("script.sh:1:1: SC2086 planted");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(parent, { recursive: true, force: true });
    }
  });

  test("a staged planted warning in a repo with no commits yet still stops the turn", () => {
    const root = gitRepo();
    const bin = fakeTools({ shellcheck: failingTool("planted.sh:1:1 SC2086 planted") });
    try {
      writeTree(root, { "planted.sh": "#!/bin/sh\necho $X\n" });
      expect(spawnSync("git", ["add", "planted.sh"], { cwd: root }).status).toBe(0);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        expect(plantedWarnings(root).problems.join("\n")).toContain("planted.sh:1:1 SC2086 planted");
        expect(runCheckpointGuard({ ...STOP, session_id: "settings-unborn" }, root)?.deny).toBe(true);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("an unreadable git is reported as skipped instead of a clean turn", () => {
    const root = gitRepo();
    const bin = mkdtempSync(join(tmpdir(), "settings-nogit-"));
    try {
      writeTree(root, { "tsconfig.json": "{}\n", "planted.ts": "export const planted = 0;\n" });
      withPath(bin, () => {
        const report = plantedWarnings(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped.join("\n")).toContain("git failed");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a tool that reports a configuration error is not run, with its message, not a warning", () => {
    const root = gitRepo();
    const bin = fakeTools({ eslint: failingTool("ESLint couldn't find an eslint.config.(js|mjs|cjs) file.", 2) });
    try {
      writeTree(root, PLANTED[1]!.files);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = plantedWarnings(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped.join("\n")).toContain("couldn't find an eslint.config");
        expect(runCheckpointGuard({ ...STOP, session_id: "settings-config" }, root)).toEqual({ deny: false });
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
});
