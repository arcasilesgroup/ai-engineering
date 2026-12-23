// Architecture rules, native per stack (design 9.4, D-014).
// One place finds a project's rules: archRulesFile. doctor reports it, init picks the CI
// jobs from it, and the Stop hook runs the project's own tool when the turn touched that
// stack. Tests cover the three stacks — dependency-cruiser, cargo-deny and ArchUnitNET —
// with the real tool where the machine has it and a recorded "not run" where it does not.
import { describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import * as archRulesModule from "../src/guards/arch-rules.ts";
import { archRulesFile } from "../src/guards/arch-rules.ts";
import { runCheckpointGuard } from "../src/guards/checkpoint.ts";
import { runNoVerify } from "../src/guards/no-verify.ts";
import { runStopStage } from "../src/stages/stop.ts";
import { ciEntries } from "../src/commands/init-shared.ts";
import type { GuardResult } from "../src/guards/result.ts";
import type { Payload } from "../src/payload.ts";

const ROOT = resolve(import.meta.dir, "..");

function scratch(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeTree(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const absolute = join(root, file);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, text);
  }
}

function gitRepo(): string {
  const root = scratch("arch-rules-");
  expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
  return root;
}

function writeTool(directory: string, name: string, script: string): void {
  const scriptPath = join(directory, `${name}.mjs`);
  writeFileSync(scriptPath, script);
  if (process.platform === "win32") {
    writeFileSync(join(directory, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`);
    return;
  }
  const shim = join(directory, name);
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`);
  chmodSync(shim, 0o755);
}

/** Put git in a scratch PATH directory so a replaced PATH can still read the turn's files. */
function addGitShim(directory: string): boolean {
  const git = Bun.which("git");
  if (git === null) return false;
  if (process.platform === "win32") writeFileSync(join(directory, "git.cmd"), `@echo off\r\n"${git}" %*\r\n`);
  else symlinkSync(git, join(directory, "git"));
  return true;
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

const DEPCRUISER_CONFIG = `module.exports = {
  forbidden: [
    {
      name: "no-infra-from-domain",
      severity: "error",
      comment: "the domain is the core and knows nothing about storage",
      from: { path: "^src/domain" },
      to: { path: "^src/infra" },
    },
  ],
  options: { doNotFollow: { path: "node_modules" } },
};
`;

const DENY_TOML = `[bans]
deny = [
  { crate = "infra-db", wrappers = ["app"], reason = "only the app layer may use infrastructure" },
]
`;

const ARCHUNIT_PROJECT = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <IsTestProject>true</IsTestProject>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.12.0" />
    <PackageReference Include="TngTech.ArchUnitNET.xUnit" Version="0.13.5" />
  </ItemGroup>
</Project>
`;

describe("archRulesFile finds the rules once for every stack", () => {
  test("dependency-cruiser config is the JavaScript rules file", () => {
    const root = scratch("arch-js-");
    try {
      writeTree(root, { ".dependency-cruiser.cjs": DEPCRUISER_CONFIG });
      expect(archRulesFile(root)).toBe(".dependency-cruiser.cjs");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("deny.toml with a bans entry that has wrappers is the Rust rules file", () => {
    const root = scratch("arch-rust-");
    try {
      writeTree(root, { "deny.toml": DENY_TOML });
      expect(archRulesFile(root)).toBe("deny.toml");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a deny.toml without wrappers is not a layer rule", () => {
    const root = scratch("arch-rust-empty-");
    try {
      writeTree(root, { "deny.toml": '[bans]\ndeny = [{ crate = "openssl", reason = "use rustls" }]\n' });
      expect(archRulesFile(root)).toBeNull();
      writeTree(root, { "deny.toml": "[advisories]\nvulnerability = \"deny\"\n" });
      expect(archRulesFile(root)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a test project that references ArchUnitNET is the .NET rules file", () => {
    const root = scratch("arch-dotnet-");
    try {
      writeTree(root, { "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT });
      expect(archRulesFile(root)).toBe("tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a library that merely references ArchUnitNET is not a test project", () => {
    const root = scratch("arch-dotnet-lib-");
    try {
      writeTree(root, {
        "src/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj":
          '<Project Sdk="Microsoft.NET.Sdk">\n  <ItemGroup><PackageReference Include="TngTech.ArchUnitNET" Version="0.13.5" /></ItemGroup>\n</Project>\n',
      });
      expect(archRulesFile(root)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a project with no rules is not blocked", () => {
    const root = scratch("arch-none-");
    try {
      writeTree(root, {
        "package.json": "{}\n",
        "Cargo.toml": '[package]\nname = "planted"\nversion = "0.1.0"\n',
        "src/a.js": "export const a = 1;\n",
        "src/lib.rs": "pub fn a() {}\n",
      });
      expect(archRulesFile(root)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const CI_STEPS = {
  js: { config: { ".dependency-cruiser.cjs": DEPCRUISER_CONFIG } },
  rust: { config: { "deny.toml": DENY_TOML } },
  dotnet: { config: { "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT } },
};

type WorkflowStep = { run?: string; bash?: string; uses?: string };

/** Every step of the generated gate, read through YAML rather than searched as text. */
function gateSteps(gate: string): WorkflowStep[] {
  const parsed = Bun.YAML.parse(gate) as { jobs?: unknown };
  const jobs = parsed.jobs;
  const entries = Array.isArray(jobs) ? jobs : Object.values((jobs ?? {}) as Record<string, unknown>);
  return entries.flatMap((job) => (job as { steps?: WorkflowStep[] }).steps ?? []);
}

/** The command lines the gate's steps run, one per line, trimmed. */
function gateCommands(gate: string): string[] {
  return gateSteps(gate)
    .flatMap((step) => (step.run ?? step.bash ?? "").split("\n"))
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

describe("init puts the native architecture run in CI only when the rules exist", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    test(`${provider}: Rust and .NET rules each add their pinned run, none without rules`, () => {
      const root = scratch("arch-ci-");
      try {
        const plain = gateCommands(ciEntries(provider, root)[0]?.ours ?? "");
        expect(plain.some((line) => line.includes("cargo-deny"))).toBe(false);
        expect(plain.some((line) => line.includes("ArchitectureTests"))).toBe(false);

        writeTree(root, CI_STEPS.rust.config);
        const rust = gateCommands(ciEntries(provider, root)[0]?.ours ?? "");
        expect(rust).toContain("./cargo-deny check bans");
        expect(rust).toContain("ver=0.22.3");
        expect(rust.some((line) => line.includes("f035cdae94653ba549241b4ef9e442b35649e9f7f5c1ee462381571763a9ff8c") && line.includes("sha256sum -c -"))).toBe(true);
        expect(rust.some((line) => line.includes("ArchitectureTests"))).toBe(false);

        rmSync(join(root, "deny.toml"));
        writeTree(root, CI_STEPS.dotnet.config);
        const dotnetGate = ciEntries(provider, root)[0]?.ours ?? "";
        const dotnet = gateCommands(dotnetGate);
        expect(dotnet).toContain('dotnet test "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj" --nologo');
        expect(dotnet.some((line) => line.includes("cargo-deny"))).toBe(false);
        const sdkInstall = gateSteps(dotnetGate).filter(
          (step) => /setup-dotnet/.test(step.uses ?? "") || /dotnet-install|dotnet-sdk/.test(step.run ?? step.bash ?? ""),
        );
        expect(sdkInstall).toEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    test(`${provider}: a deny.toml without wrappers adds no Rust run`, () => {
      const root = scratch("arch-ci-rust-none-");
      try {
        writeTree(root, { "deny.toml": '[advisories]\nvulnerability = "deny"\n' });
        expect(gateCommands(ciEntries(provider, root)[0]?.ours ?? "").some((line) => line.includes("cargo-deny"))).toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

const JS_VIOLATION = {
  "package.json": '{ "name": "shop", "private": true, "devDependencies": { "dependency-cruiser": "18.9.1" } }\n',
  ".dependency-cruiser.cjs": DEPCRUISER_CONFIG,
  "src/domain/c.js": "import { b } from '../infra/b.js';\nexport const c = b;\n",
  "src/infra/b.js": "export const b = 2;\n",
};

const JS_CLEAN = {
  ...JS_VIOLATION,
  "src/domain/c.js": "export const c = 1;\n",
};

const RUST_VIOLATION = {
  "Cargo.toml": '[workspace]\nresolver = "2"\nmembers = ["domain", "infra-db", "app"]\n',
  "deny.toml": DENY_TOML,
  "domain/Cargo.toml": '[package]\nname = "domain"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ninfra-db = { path = "../infra-db" }\n',
  "domain/src/lib.rs": "pub fn domain() {}\n",
  "infra-db/Cargo.toml": '[package]\nname = "infra-db"\nversion = "0.1.0"\nedition = "2021"\n',
  "infra-db/src/lib.rs": "pub fn infra() {}\n",
  "app/Cargo.toml": '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n',
  "app/src/lib.rs": "pub fn app() {}\n",
};

const RUST_CLEAN = {
  ...RUST_VIOLATION,
  "domain/Cargo.toml": '[package]\nname = "domain"\nversion = "0.1.0"\nedition = "2021"\n',
};

const DEPCRUISER_FAILING = `import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
const filesIn = (path) => (statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => filesIn(path + "/" + name)) : [path]);
const files = process.argv.slice(2).filter((arg) => !arg.startsWith("-") && existsSync(arg)).flatMap(filesIn);
const broken = files.find((file) => readFileSync(file, "utf8").includes("../infra/"));
if (broken) {
  process.stdout.write("  error no-infra-from-domain: src/domain/c.js → src/infra/b.js\\n    the domain is the core and knows nothing about storage\\n\\nx 1 dependency violations (1 errors, 0 warnings).\\n");
  process.exit(1);
}
process.exit(0);
`;

const CARGO_DENY_FAILING = `import { readFileSync, existsSync } from "node:fs";
const manifest = existsSync("domain/Cargo.toml") ? readFileSync("domain/Cargo.toml", "utf8") : "";
if (manifest.includes("infra-db")) {
  process.stdout.write("warning[unmatched-wrapper]: direct parent 'domain = 0.1.0' of banned crate 'infra-db = 0.1.0' was not marked as a wrapper\\nerror[banned]: crate 'infra-db = 0.1.0' is explicitly banned\\nbans FAILED\\n");
  process.exit(2);
}
process.exit(0);
`;

const STOP: Payload = { tool_name: "", tool_input: {}, hook_event_name: "Stop", _event: "Stop", session_id: "arch-stop" };

describe("a planted layer violation stops the turn, and its clean copy passes", () => {
  test("dependency-cruiser: the refusal is one line naming file, layer, reason and fix", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-js-");
    try {
      writeTree(root, JS_VIOLATION);
      writeTool(bin, "depcruise", DEPCRUISER_FAILING);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        const problem = report.problems.join("\n");
        expect(problem).toContain("src/domain/c.js");
        expect(problem).toContain("src/infra/b.js");
        expect(problem).toContain("the domain is the core and knows nothing about storage");
        expect(problem).toContain("no-infra-from-domain");
        expect(problem.toLowerCase()).toContain("remove");
        expect(report.problems.every((line) => !line.includes("\n"))).toBe(true);
        const stop = runCheckpointGuard(STOP, root);
        expect(stop?.deny).toBe(true);
        if (stop?.deny === true) expect(stop.reason).toContain("src/domain/c.js");
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("dependency-cruiser: the clean copy passes", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-js-clean-");
    try {
      writeTree(root, JS_CLEAN);
      writeTool(bin, "depcruise", DEPCRUISER_FAILING);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("cargo-deny: the refusal is one line naming crate, layer, reason and fix", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-rust-");
    try {
      writeTree(root, RUST_VIOLATION);
      writeTool(bin, "cargo", "process.exit(0);\n");
      writeTool(bin, "cargo-deny", CARGO_DENY_FAILING);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        const problem = report.problems.join("\n");
        expect(problem).toContain("domain");
        expect(problem).toContain("infra-db");
        expect(problem).toContain("only the app layer may use infrastructure");
        expect(problem.toLowerCase()).toContain("remove");
        expect(report.problems.every((line) => !line.includes("\n"))).toBe(true);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("cargo-deny: the clean copy passes", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-rust-clean-");
    try {
      writeTree(root, RUST_CLEAN);
      writeTool(bin, "cargo", "process.exit(0);\n");
      writeTool(bin, "cargo-deny", CARGO_DENY_FAILING);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a tool that is not installed is reported as not run, never as passed", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-missing-");
    try {
      writeTree(root, JS_VIOLATION);
      expect(addGitShim(bin)).toBe(true);
      const warnings: string[] = [];
      const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
        warnings.push(String(chunk));
        return true;
      }) as never);
      try {
        withPath(bin, () => {
          const report = runStopStage(root);
          expect(report.problems).toEqual([]);
          expect(report.skipped.join("\n")).toContain("depcruise");
          expect(report.skipped.join("\n")).toContain("not run");
          expect(runCheckpointGuard(STOP, root)).toEqual({ deny: false });
        });
      } finally {
        spy.mockRestore();
      }
      expect(warnings.join("\n")).toMatch(/depcruise .* was not run: depcruise is not installed/);
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the .NET architecture test runs at Stop after the build", () => {
    const root = gitRepo();
    // The settings comparison reads HEAD, so a clean result needs a repository with a commit.
    const committed = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "base"],
      { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } },
    );
    expect(committed.status).toBe(0);
    const bin = scratch("arch-bin-dotnet-");
    const log = join(scratch("arch-dotnet-log-"), "calls.log");
    try {
      writeTree(root, {
        "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT,
        "tests/Shop.ArchitectureTests/DomainTests.cs": "public class DomainTests {}\n",
      });
      writeTool(
        bin,
        "dotnet",
        `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");\nprocess.exit(0);\n`,
      );
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped).toEqual([]);
      });
      const calls = readFileSync(log, "utf8").split("\n").filter((line) => line !== "");
      expect(calls[0]?.startsWith("build ")).toBe(true);
      const test = calls.findIndex((line) => line.startsWith("test tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj"));
      expect(test).toBeGreaterThan(0);
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
      rmSync(dirname(log), { recursive: true, force: true });
    }
  });

  test("a turn that changed no source of any architecture stack never looks for rules", () => {
    const root = gitRepo();
    try {
      writeTree(root, {
        "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT,
        "README.md": "notes\n",
      });
      expect(spawnSync("git", ["add", "-A"], { cwd: root }).status).toBe(0);
      expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base"], { cwd: root }).status).toBe(0);
      writeFileSync(join(root, "README.md"), "changed notes\n");
      const spy = spyOn(archRulesModule, "archRules").mockImplementation(() => null);
      try {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a turn that changed no file of the stack runs no tool of that stack", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-untouched-");
    try {
      writeTree(root, { ...JS_VIOLATION, "README.md": "notes\n" });
      writeTree(root, { ...RUST_VIOLATION, "README.md": "notes\n" });
      writeTool(bin, "cargo", "process.exit(0);\n");
      writeTool(bin, "depcruise", "process.exit(1);\n");
      writeTool(bin, "cargo-deny", "process.exit(1);\n");
      // Only README.md is dirty: stage and commit everything else.
      expect(spawnSync("git", ["add", "-A"], { cwd: root }).status).toBe(0);
      expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base"], { cwd: root }).status).toBe(0);
      writeFileSync(join(root, "README.md"), "changed notes\n");
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped).toEqual([]);
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a project with no rules is not blocked", () => {
    const root = gitRepo();
    const bin = scratch("arch-bin-norules-");
    try {
      writeTree(root, {
        "package.json": "{}\n",
        "src/domain/c.js": "import { b } from '../infra/b.js';\nexport const c = b;\n",
        "src/infra/b.js": "export const b = 2;\n",
      });
      writeTool(bin, "depcruise", DEPCRUISER_FAILING);
      withPath([bin, process.env.PATH ?? ""].join(delimiter), () => {
        const report = runStopStage(root);
        expect(report.problems).toEqual([]);
        expect(report.skipped.join("\n")).not.toContain("depcruise");
        expect(runCheckpointGuard(STOP, root)).toEqual({ deny: false });
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the real tool proves the fixture where the machine has it", () => {
  test("dependency-cruiser", () => {
    const tool = Bun.which("depcruise");
    if (tool === null) {
      const root = gitRepo();
      const bin = scratch("arch-bin-real-js-");
      try {
        writeTree(root, JS_VIOLATION);
        expect(addGitShim(bin)).toBe(true);
        withPath(bin, () => {
          const report = runStopStage(root);
          expect(report.problems).toEqual([]);
          expect(report.skipped.join("\n")).toContain("was not run: depcruise is not installed");
        });
      } finally {
        rmSync(bin, { recursive: true, force: true });
        rmSync(root, { recursive: true, force: true });
      }
      return;
    }
    for (const [files, shouldFail] of [[JS_VIOLATION, true], [JS_CLEAN, false]] as const) {
      const root = gitRepo();
      try {
        writeTree(root, files);
        const report = runStopStage(root);
        if (shouldFail) expect(report.problems.join("\n")).toContain("src/domain/c.js");
        else expect(report.problems).toEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("cargo-deny", () => {
    const tool = Bun.which("cargo-deny");
    if (tool === null) {
      const root = gitRepo();
      const bin = scratch("arch-bin-real-rust-");
      try {
        writeTree(root, RUST_VIOLATION);
        expect(addGitShim(bin)).toBe(true);
        writeTool(bin, "cargo", "process.exit(0);\n");
        withPath(bin, () => {
          const report = runStopStage(root);
          expect(report.problems).toEqual([]);
          expect(report.skipped.join("\n")).toContain("was not run: cargo-deny is not installed");
        });
      } finally {
        rmSync(bin, { recursive: true, force: true });
        rmSync(root, { recursive: true, force: true });
      }
      return;
    }
    for (const [files, shouldFail] of [[RUST_VIOLATION, true], [RUST_CLEAN, false]] as const) {
      const root = gitRepo();
      try {
        writeTree(root, files);
        const report = runStopStage(root);
        if (shouldFail) expect(report.problems.join("\n")).toContain("infra-db");
        else expect(report.problems).toEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});

describe("the rule files are protected settings", () => {
  function edit(root: string, file: string, before: string, from: string, to: string): GuardResult {
    const absolute = join(root, file);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, before);
    return runNoVerify({
      tool_name: "Edit",
      tool_input: { file_path: file, old_string: from, new_string: to },
    }, root);
  }

  function expectDenied(result: GuardResult): void {
    expect(result?.deny).toBe(true);
    if (result?.deny !== true) return;
    expect(result.reason).toContain("guardrail.denied");
    expect(result.reason).toContain("build.settings-protected");
  }

  test("removing a dependency-cruiser rule is refused, adding a stricter rule passes", () => {
    const root = scratch("arch-guard-js-");
    try {
      const rule = '      name: "no-infra-from-domain",\n';
      expectDenied(edit(root, ".dependency-cruiser.cjs", DEPCRUISER_CONFIG, rule, ""));
      expect(
        edit(
          root,
          ".dependency-cruiser.cjs",
          DEPCRUISER_CONFIG,
          "  forbidden: [\n",
          '  forbidden: [\n    { name: "no-cycles", severity: "error", from: {}, to: { circular: true } },\n',
        ),
      ).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the first dependency-cruiser file, as depcruise --init writes it, is allowed", () => {
    const root = scratch("arch-guard-js-init-");
    try {
      const generated = readFileSync(join(ROOT, "tests", "fixtures", "arch", "depcruise-init.js"), "utf8");
      expect(generated).toContain("pathNot");
      expect(generated).toContain("severity: 'warn'");
      expect(generated).toContain("severity: 'info'");
      expect(
        runNoVerify(
          { tool_name: "Write", tool_input: { file_path: ".dependency-cruiser.js", content: generated } },
          root,
        ),
      ).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a FluentAssertions test edit passes, because only ArchUnitNET files hold layer rules", () => {
    const root = scratch("arch-guard-fluent-");
    try {
      const before = `using FluentAssertions;\n[Fact]\npublic void Works()\n{\n    result.Should().Be(1);\n}\n`;
      expect(
        edit(root, "tests/OrdinaryTests.cs", before, "result.Should().Be(1);", "result.Should().Be(2);"),
      ).toBeUndefined();
      expect(edit(root, "tests/OrdinaryTests.cs", before, "result.Should().Be(1);\n", "")).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("lowering a dependency-cruiser rule to warn is refused", () => {
    const root = scratch("arch-guard-js-warn-");
    try {
      expectDenied(edit(root, ".dependency-cruiser.cjs", DEPCRUISER_CONFIG, 'severity: "error"', 'severity: "warn"'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("removing a cargo-deny wrappers ban is refused, changing an unrelated setting passes", () => {
    const root = scratch("arch-guard-rust-");
    try {
      const ban = '  { crate = "infra-db", wrappers = ["app"], reason = "only the app layer may use infrastructure" },\n';
      expectDenied(edit(root, "deny.toml", DENY_TOML, ban, ""));
      expect(
        edit(root, "deny.toml", `${DENY_TOML}[advisories]\nvulnerability = "deny"\n`, "[advisories]\nvulnerability = \"deny\"\n", "[advisories]\nvulnerability = \"deny\"\nversion = 2\n"),
      ).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("dropping the ArchUnitNET package reference is refused, another package passes", () => {
    const root = scratch("arch-guard-dotnet-ref-");
    try {
      const reference = '    <PackageReference Include="TngTech.ArchUnitNET.xUnit" Version="0.13.5" />\n';
      expectDenied(edit(root, "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj", ARCHUNIT_PROJECT, reference, ""));
      expect(
        edit(
          root,
          "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj",
          ARCHUNIT_PROJECT,
          '<PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.12.0" />',
          '<PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.13.0" />',
        ),
      ).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("removing an ArchUnitNET assertion is refused, another test line passes", () => {
    const root = scratch("arch-guard-dotnet-assert-");
    try {
      const before = `using ArchUnitNET.Domain;
using ArchUnitNET.Loader;
using ArchUnitNET.xUnit;
using Xunit;

public class DomainLayerTests
{
    public void DomainDoesNotDependOnInfrastructure()
    {
        Types().That().ResideInNamespace("Shop.Domain")
            .Should().NotDependOnAny(Types().That().ResideInNamespace("Shop.Infrastructure"))
            .Because("the domain is the core and knows nothing about storage")
            .Check(Architecture);
    }
}
`;
      const assertion = '            .Should().NotDependOnAny(Types().That().ResideInNamespace("Shop.Infrastructure"))\n';
      expectDenied(edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", before, assertion, ""));
      expectDenied(edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", before, "using ArchUnitNET.Domain;\n", ""));
      expect(
        edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", before, "public class DomainLayerTests", "public sealed class DomainLayerTests"),
      ).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const ARCHUNIT_WITH_FACT = `using ArchUnitNET.Domain;
using ArchUnitNET.xUnit;
using Xunit;

public class DomainLayerTests
{
    [Fact]
    public void DomainDoesNotDependOnInfrastructure()
    {
        Types().That().ResideInNamespace("Shop.Domain")
            .Should().NotDependOnAny(Types().That().ResideInNamespace("Shop.Infrastructure"))
            .Because("the domain is the core and knows nothing about storage")
            .Check(Architecture);
    }
}
`;

  test("deleting the test attribute from an ArchUnitNET file is refused", () => {
    const root = scratch("arch-guard-dotnet-fact-");
    try {
      expectDenied(edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", ARCHUNIT_WITH_FACT, "    [Fact]\n", ""));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("skipping an ArchUnitNET test with Skip or Ignore is refused", () => {
    const root = scratch("arch-guard-dotnet-skip-");
    try {
      const header = "public class DomainLayerTests\n{\n";
      expectDenied(
        edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", ARCHUNIT_WITH_FACT, header, `${header}    [Fact(Skip = "later")]\n    public void Later() { }\n\n`),
      );
      expectDenied(
        edit(root, "tests/ArchitectureTests/DomainLayerTests.cs", ARCHUNIT_WITH_FACT, header, `${header}    [Ignore]\n    public void Later() { }\n\n`),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("excluding modules from dependency-cruiser is refused", () => {
    const root = scratch("arch-guard-js-exclude-");
    try {
      const tail = '  options: { doNotFollow: { path: "node_modules" } },\n};\n';
      expectDenied(
        edit(
          root,
          ".dependency-cruiser.cjs",
          DEPCRUISER_CONFIG,
          tail,
          '  options: { doNotFollow: { path: "node_modules" } },\n  exclude: { path: "^src/legacy" },\n};\n',
        ),
      );
      expectDenied(
        edit(
          root,
          ".dependency-cruiser.cjs",
          DEPCRUISER_CONFIG,
          tail,
          '  options: { doNotFollow: { path: "node_modules" } },\n  doNotFollow: { path: "^src/legacy" },\n};\n',
        ),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("skipping a banned crate in deny.toml is refused", () => {
    const root = scratch("arch-guard-rust-skip-");
    try {
      expectDenied(edit(root, "deny.toml", DENY_TOML, "[bans]\n", '[bans]\nskip = ["infra-db"]\n'));
      expectDenied(edit(root, "deny.toml", DENY_TOML, "[bans]\n", '[bans]\nskip-tree = ["infra-*"]\n'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
