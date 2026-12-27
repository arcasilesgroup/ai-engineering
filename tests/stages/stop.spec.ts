// The Stop stage (design 7.2 stage 2, 7.3): the checks at the end of a turn run through
// one stage, called by the Stop hook and by `ai-eng check run --stage stop`. Only the
// checks whose inputs changed since the last pass run; a pass is remembered per check and
// hash, failures and not-run checks are never remembered, and the .NET architecture test
// runs after the build inside the same 20 s budget.
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { checkMain } from "../../src/commands/check.ts";
import { CHECK_RESULT_SCHEMA, type CheckResultRecord } from "../../src/commands/check-result.ts";
import { embeddedTemplate } from "../../src/embed.ts";
import { STOP_BUDGET_MS, runStopStage } from "../../src/stages/stop.ts";

const CLI = join(import.meta.dir, "..", "..", "src", "cli.ts");
const TSCONFIG = '{\n  "compilerOptions": {\n    "strict": true\n  }\n}\n';
const ESLINT_CONFIG = "export default [];\n";
const CARGO_TOML = '[package]\nname = "planted"\nversion = "0.1.0"\n';
const DOTNET_PROPS = "<Project><PropertyGroup><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>\n";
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
  const root = scratch("stop-stage-");
  expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
  return root;
}

function commitTree(root: string): void {
  expect(spawnSync("git", ["add", "-A"], { cwd: root }).status).toBe(0);
  const committed = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base"],
    { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } },
  );
  expect(committed.status).toBe(0);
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

/** A stand-in tool that records each call in `log` and exits with `status`. */
function recordingTool(log: string, status: number, output = ""): string {
  return [
    'import { appendFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    output === "" ? "" : `process.stderr.write(${JSON.stringify(`${output}\\n`)});`,
    `process.exit(${status});`,
  ].join("\n");
}

/** Killing a Windows .cmd shim leaves the tool it started alive, and a live process keeps its
 *  working directory from being deleted. */
function endLeftoverTool(pidFile: string): void {
  if (!existsSync(pidFile)) return;
  try {
    process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

function calls(log: string): string[][] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as string[]);
}

/** The calls that build or lint, without the test runs of the same tool. */
function warningRuns(log: string): string[][] {
  return calls(log).filter((args) => args[0] !== "test");
}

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

/** A scratch PATH holding only git and the stand-in tools given. */
function isolatedPath(tools: Record<string, string>): { bin: string; cleanup: () => void } {
  const bin = scratch("stop-bin-");
  expect(addGitShim(bin)).toBe(true);
  for (const [name, script] of Object.entries(tools)) writeTool(bin, name, script);
  return { bin, cleanup: () => rmSync(bin, { recursive: true, force: true }) };
}

function inProcessStop(root: string, json: boolean): { status: number; stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const writeOut = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  const previousCwd = process.cwd();
  process.stdout.write = ((chunk: unknown) => (out.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => (err.push(String(chunk)), true)) as typeof process.stderr.write;
  try {
    process.chdir(root);
    return { status: checkMain(["run"], { json, stage: "stop" }), stdout: out.join(""), stderr: err.join("") };
  } finally {
    process.chdir(previousCwd);
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

describe("the Stop stage runs only what changed", () => {
  test("[REQ-PIPE-002] nothing changed runs nothing", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const path = isolatedPath({ tsc: recordingTool(log, 0) });
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      rmSync(log, { force: true });
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.outcome).toBe("pass");
        expect(result.problems).toEqual([]);
        expect(result.skipped).toEqual([]);
      });
      expect(calls(log)).toEqual([]);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a change with no Rust file runs no Rust check", () => {
    const root = gitRepo();
    const tscLog = join(root, "tsc-calls.log");
    const cargoLog = join(root, "cargo-calls.log");
    const path = isolatedPath({
      tsc: recordingTool(tscLog, 0),
      cargo: recordingTool(cargoLog, 0),
    });
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "Cargo.toml": CARGO_TOML, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.problems).toEqual([]);
      });
      expect(calls(tscLog)).toHaveLength(1);
      expect(calls(cargoLog)).toEqual([]);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a second Stop with the same files runs nothing", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const path = isolatedPath({ tsc: recordingTool(log, 0) });
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("pass");
        expect(calls(log)).toHaveLength(1);
        expect(runStopStage(root).outcome).toBe("pass");
      });
      expect(calls(log)).toHaveLength(1);
      expect(existsSync(join(root, ".ai-engineering", "cache", "stop.json"))).toBe(true);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] an edited file runs its check again", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const path = isolatedPath({ tsc: recordingTool(log, 0) });
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("pass");
        writeFileSync(join(root, "planted.ts"), "export const planted = 2;\n");
        expect(runStopStage(root).outcome).toBe("pass");
      });
      expect(calls(log)).toHaveLength(2);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] deleting a file the check reads runs it again", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const path = isolatedPath({ tsc: recordingTool(log, 0) });
    try {
      writeTree(root, {
        "tsconfig.json": TSCONFIG,
        "planted.ts": "export const planted = 0;\n",
        "imported.ts": "export const imported = 0;\n",
      });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("pass");
        rmSync(join(root, "imported.ts"));
        expect(runStopStage(root).outcome).toBe("pass");
      });
      expect(calls(log)).toHaveLength(2);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a changed .shellcheckrc with no changed script leaves nothing to check", () => {
    const root = gitRepo();
    const log = join(root, "shellcheck-calls.log");
    const path = isolatedPath({ shellcheck: recordingTool(log, 3, "No files specified.") });
    try {
      writeTree(root, { ".shellcheckrc": "disable=SC2086\n" });
      commitTree(root);
      writeFileSync(join(root, ".shellcheckrc"), "disable=SC2086\n# shared scripts\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("pass");
      });
      expect(calls(log)).toEqual([]);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a failure is never remembered, so the next Stop runs it again", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const failure = "planted.ts:1:1 - error TS6133 planted is declared but never used";
    const path = isolatedPath({ tsc: recordingTool(log, 1, failure) });
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("fail");
        expect(runStopStage(root).outcome).toBe("fail");
      });
      expect(calls(log)).toHaveLength(2);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a broken cache file means run the check, never an error or a pass", () => {
    const root = gitRepo();
    const log = join(root, "tsc-calls.log");
    const path = isolatedPath({ tsc: recordingTool(log, 0) });
    try {
      writeTree(root, {
        "tsconfig.json": TSCONFIG,
        "planted.ts": "export const planted = 0;\n",
        ".ai-engineering/cache/stop.json": "{ not json",
      });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      withPath(path.bin, () => {
        const first = runStopStage(root);
        expect(first.outcome).toBe("pass");
        expect(calls(log)).toHaveLength(1);
        const second = runStopStage(root);
        expect(second.outcome).toBe("pass");
      });
      expect(calls(log)).toHaveLength(1);
      expect(JSON.parse(readFileSync(join(root, ".ai-engineering", "cache", "stop.json"), "utf8"))).toBeObject();
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Seven repositories, each running its tool twice, take 3 to 4 s on their own, so a busy
  // computer can pass Bun's 5 s default.
  test("[REQ-PIPE-002] a remembered pass does not survive a change of its own configuration", () => {
    const cases: readonly { name: string; initial: Record<string, string>; dirty: string; config: string; changed: string; tool: string; alsoInstalled?: string }[] = [
      { name: "tsconfig", initial: { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" }, dirty: "planted.ts", config: "tsconfig.json", changed: TSCONFIG.replace('"strict": true', '"strict": true,\n    "target": "es2022"'), tool: "tsc" },
      { name: "ESLint config", initial: { "package.json": '{ "devDependencies": { "eslint": "9.0.0" } }\n', "eslint.config.js": ESLINT_CONFIG, "planted.js": "export const planted = 0;\n" }, dirty: "planted.js", config: "eslint.config.js", changed: "export default [{ rules: {} }];\n", tool: "eslint" },
      { name: "Cargo.toml", initial: { "Cargo.toml": CARGO_TOML, "src/lib.rs": "pub fn planted() {}\n" }, dirty: "src/lib.rs", config: "Cargo.toml", changed: `${CARGO_TOML}[lints.rust]\nwarnings = "deny"\n`, tool: "cargo" },
      { name: "Directory.Build.props", initial: { "Directory.Build.props": DOTNET_PROPS, "Planted.cs": "public class Planted {}\n" }, dirty: "Planted.cs", config: "Directory.Build.props", changed: `${DOTNET_PROPS}<!-- stricter -->\n`, tool: "dotnet" },
      { name: "Directory.Packages.props", initial: { "Directory.Build.props": DOTNET_PROPS, "Directory.Packages.props": "<Project />\n", "Planted.cs": "public class Planted {}\n" }, dirty: "Planted.cs", config: "Directory.Packages.props", changed: "<Project></Project>\n", tool: "dotnet" },
      { name: "package.json for tsc", initial: { "package.json": "{}\n", "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" }, dirty: "planted.ts", config: "package.json", changed: '{ "type": "module" }\n', tool: "tsc" },
      { name: "tsconfig for ESLint", initial: { "package.json": '{ "devDependencies": { "eslint": "9.0.0" } }\n', "tsconfig.json": TSCONFIG, "planted.js": "export const planted = 0;\n" }, dirty: "planted.js", config: "tsconfig.json", changed: TSCONFIG.replace('"strict": true', '"strict": true,\n    "target": "es2022"'), tool: "eslint", alsoInstalled: "tsc" },
    ];
    for (const fixture of cases) {
      const root = gitRepo();
      const log = join(root, `${fixture.tool}-calls.log`);
      const path = isolatedPath({
        [fixture.tool]: recordingTool(log, 0),
        ...(fixture.alsoInstalled === undefined ? {} : { [fixture.alsoInstalled]: recordingTool(`${log}.other`, 0) }),
      });
      try {
        writeTree(root, fixture.initial);
        commitTree(root);
        // Make one source file dirty so the check runs once and is remembered.
        writeFileSync(join(root, fixture.dirty), `${fixture.initial[fixture.dirty]}\n`);
        withPath(path.bin, () => {
          expect(runStopStage(root).outcome, fixture.name).toBe("pass");
          expect(warningRuns(log), fixture.name).toHaveLength(1);
          writeFileSync(join(root, fixture.config), fixture.changed);
          expect(runStopStage(root).outcome, fixture.name).toBe("pass");
        });
        expect(warningRuns(log), fixture.name).toHaveLength(2);
      } finally {
        path.cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    }
  }, 20_000);

  test("[REQ-PIPE-002] a check that had to run and could not is unverified, never a pass", () => {
    const root = gitRepo();
    const path = isolatedPath({});
    try {
      writeTree(root, { "planted.sh": "#!/bin/sh\necho $UNQUOTED\n" });
      commitTree(root);
      writeFileSync(join(root, "planted.sh"), "#!/bin/sh\necho $OTHER\n");
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.outcome).toBe("unverified");
        expect(result.problems).toEqual([]);
        expect(result.skipped.join("\n")).toContain("shellcheck is not installed");
        const run = inProcessStop(root, true);
        expect(run.status).toBe(1);
        const record = JSON.parse(run.stdout) as CheckResultRecord;
        expect(record.schema).toBe(CHECK_RESULT_SCHEMA);
        expect(record.check).toBe("stage.stop");
        expect(record.outcome).toBe("unverified");
        expect(record.exitCode).toBe(1);
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("a changed dependency-cruiser rules file at Stop", () => {
  const RULES = "module.exports = {\n  forbidden: [],\n};\n";
  const CHANGED_RULES = `${RULES}// the domain knows nothing about storage\n`;
  const LAYERED_PROJECT = {
    ".dependency-cruiser.cjs": RULES,
    ".gitignore": "generated/\n*.log\n",
    "README.md": "notes\n",
    "docs/guide.md": "guide\n",
    "index.js": "export {};\n",
    "src/domain/order.ts": "export const order = 0;\n",
    "src/infra/store.ts": "export const store = 0;\n",
  };
  const cruise = (...paths: string[]): string[] => ["--config", ".dependency-cruiser.cjs", "--output-type", "err-long", ...paths];

  /** Commit the layered project, then run `turn` with only git and `depcruise` on PATH. */
  function withLayeredProject(
    depcruise: (log: string) => Record<string, string>,
    turn: (root: string, cruises: () => string[][]) => void,
    files: Record<string, string> = LAYERED_PROJECT,
  ): void {
    const root = gitRepo();
    const log = join(root, "depcruise-calls.log");
    const path = isolatedPath(depcruise(log));
    try {
      writeTree(root, files);
      commitTree(root);
      withPath(path.bin, () => turn(root, () => calls(log)));
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  }

  test("[REQ-PIPE-002] on its own it runs the architecture check over the project's JavaScript", () => {
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 0) }), (root, cruises) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES, "generated/bundle.js": "export {};\n" });
      expect(runStopStage(root)).toEqual({ outcome: "pass", problems: [], skipped: [] });
      expect(cruises()).toEqual([cruise("index.js", "src")]);
    });
  });

  test("[REQ-PIPE-002] code the turn did not touch is refused when it breaks the new rule", () => {
    const violation = "  error no-infra-from-domain: src/domain/order.ts → src/infra/store.ts\n    the domain knows nothing about storage";
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 1, violation) }), (root) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
      const report = runStopStage(root);
      expect(report.outcome).toBe("fail");
      expect(report.problems.join("\n")).toContain("src/domain/order.ts must not use src/infra/store.ts — the domain knows nothing about storage");
    });
  });

  test("[REQ-PIPE-002] a script changed in the same turn does not narrow the check to that script", () => {
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 0) }), (root, cruises) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES, "index.js": "export const changed = 1;\n", "scripts/new.mjs": "export {};\n" });
      expect(runStopStage(root).outcome).toBe("pass");
      expect(cruises()).toEqual([cruise("index.js", "scripts", "src")]);
    });
  });

  test("[REQ-PIPE-002] a script changed under unchanged rules is checked on its own", () => {
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 0) }), (root, cruises) => {
      writeTree(root, { "src/domain/order.ts": "export const order = 1;\n" });
      expect(runStopStage(root).outcome).toBe("pass");
      expect(cruises()).toEqual([cruise("src/domain/order.ts")]);
    });
  });

  test("[REQ-PIPE-002] its pass is remembered until the rules change again", () => {
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 0) }), (root, cruises) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
      expect(runStopStage(root).outcome).toBe("pass");
      expect(runStopStage(root).outcome).toBe("pass");
      expect(cruises()).toHaveLength(1);
      writeTree(root, { ".dependency-cruiser.cjs": `${CHANGED_RULES}// reviewed\n` });
      expect(runStopStage(root).outcome).toBe("pass");
      expect(cruises()).toHaveLength(2);
    });
  });

  test("[REQ-PIPE-002] a folder the turn deleted is not handed to the tool", () => {
    withLayeredProject((log) => ({ depcruise: recordingTool(log, 0) }), (root, cruises) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
      rmSync(join(root, "src"), { recursive: true });
      expect(runStopStage(root).outcome).toBe("pass");
      expect(cruises()).toEqual([cruise("index.js")]);
    });
  });

  test("[REQ-PIPE-002] a missing depcruise is unverified, never a pass", () => {
    withLayeredProject(() => ({}), (root) => {
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
      const report = runStopStage(root);
      expect(report.outcome).toBe("unverified");
      expect(report.skipped).toEqual([`depcruise ${cruise("index.js", "src").join(" ")} was not run: depcruise is not installed`]);
    });
  });

  test("[REQ-PIPE-002] a git that cannot list the project is unverified, never a pass", () => {
    const root = gitRepo();
    const bin = scratch("stop-bin-");
    const refusesProjectListing = [
      'import { spawnSync } from "node:child_process";',
      "const args = process.argv.slice(2);",
      'if (args.includes("ls-files") && args.includes("--cached")) process.exit(128);',
      `process.exit(spawnSync(${JSON.stringify(Bun.which("git"))}, args, { stdio: "inherit" }).status ?? 1);`,
    ].join("\n");
    try {
      writeTree(root, LAYERED_PROJECT);
      commitTree(root);
      writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
      writeTool(bin, "git", refusesProjectListing);
      withPath(bin, () => {
        expect(runStopStage(root)).toEqual({
          outcome: "unverified",
          problems: [],
          skipped: ["depcruise --config .dependency-cruiser.cjs was not run: git could not list the project's files"],
        });
      });
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a project with no JavaScript has nothing to check", () => {
    withLayeredProject(
      (log) => ({ depcruise: recordingTool(log, 1) }),
      (root, cruises) => {
        writeTree(root, { ".dependency-cruiser.cjs": CHANGED_RULES });
        expect(runStopStage(root)).toEqual({ outcome: "pass", problems: [], skipped: [] });
        expect(cruises()).toEqual([]);
      },
      { ".dependency-cruiser.cjs": RULES, "README.md": "notes\n" },
    );
  });
});

describe("the .NET architecture test at Stop", () => {
  test("[REQ-PIPE-002] runs dotnet test on the ArchUnitNET project after the build", () => {
    const root = gitRepo();
    const log = join(root, "dotnet-calls.log");
    const path = isolatedPath({ dotnet: recordingTool(log, 0) });
    try {
      writeTree(root, {
        "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT,
        "tests/Shop.ArchitectureTests/DomainTests.cs": "public class DomainTests {}\n",
      });
      commitTree(root);
      writeFileSync(join(root, "tests/Shop.ArchitectureTests/DomainTests.cs"), "public class DomainTests { int x; }\n");
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.problems).toEqual([]);
        expect(result.skipped).toEqual([]);
      });
      const commands = calls(log);
      expect(commands[0]?.[0]).toBe("build");
      const test = commands.find((args) => args[0] === "test");
      expect(test).toContain("tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj");
      expect(commands.indexOf(test ?? [])).toBeGreaterThan(0);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a failing dotnet test is a failure, not a skip", () => {
    const root = gitRepo();
    const log = join(root, "dotnet-calls.log");
    const path = isolatedPath({
      dotnet: [
        'import { appendFileSync } from "node:fs";',
        `appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
        'if (process.argv[2] === "test") { process.stdout.write("Failed!  - Failed: 1\\n"); process.exit(1); }',
        "process.exit(0);",
      ].join("\n"),
    });
    try {
      writeTree(root, {
        "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT,
        "tests/Shop.ArchitectureTests/DomainTests.cs": "public class DomainTests {}\n",
      });
      commitTree(root);
      writeFileSync(join(root, "tests/Shop.ArchitectureTests/DomainTests.cs"), "public class DomainTests { int x; }\n");
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.outcome).toBe("fail");
        expect(result.problems.join("\n")).toContain("dotnet test");
        expect(result.skipped).toEqual([]);
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] a missing dotnet records the architecture test as not run, never a pass", () => {
    const root = gitRepo();
    const path = isolatedPath({});
    try {
      writeTree(root, {
        "tests/Shop.ArchitectureTests/Shop.ArchitectureTests.csproj": ARCHUNIT_PROJECT,
        "tests/Shop.ArchitectureTests/DomainTests.cs": "public class DomainTests {}\n",
      });
      commitTree(root);
      writeFileSync(join(root, "tests/Shop.ArchitectureTests/DomainTests.cs"), "public class DomainTests { int x; }\n");
      withPath(path.bin, () => {
        const result = runStopStage(root);
        expect(result.outcome).toBe("unverified");
        expect(result.problems).toEqual([]);
        expect(result.skipped.join("\n")).toContain("dotnet test");
        expect(result.skipped.join("\n")).toContain("not run");
        expect(result.skipped.join("\n")).toContain("dotnet is not installed");
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("ai-eng check run --stage stop", () => {
  test("[REQ-PIPE-002] reports pass with --json on a clean checkout and fails on a planted warning", () => {
    const root = gitRepo();
    const log = join(root, "shellcheck-calls.log");
    const path = isolatedPath({
      shellcheck: recordingTool(log, 1, "planted.sh:1:1: SC2086 double quote to prevent globbing"),
    });
    try {
      writeTree(root, { "planted.sh": "#!/bin/sh\necho $UNQUOTED\n" });
      commitTree(root);
      withPath(path.bin, () => {
        const clean = inProcessStop(root, true);
        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        const cleanRecord = JSON.parse(clean.stdout) as CheckResultRecord;
        expect(cleanRecord.check).toBe("stage.stop");
        expect(cleanRecord.outcome).toBe("pass");
        expect(cleanRecord.exitCode).toBe(0);
        expect(cleanRecord.findings).toEqual([]);

        writeFileSync(join(root, "planted.sh"), "#!/bin/sh\necho $ANOTHER\n");
        const failed = inProcessStop(root, true);
        expect(failed.status).toBe(1);
        const failedRecord = JSON.parse(failed.stdout) as CheckResultRecord;
        expect(failedRecord.outcome).toBe("fail");
        expect(failedRecord.exitCode).toBe(1);
        expect(failedRecord.findings.map((finding) => finding.message).join("\n")).toContain("planted.sh:1:1");
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PIPE-002] an unknown stage or a missing check id exits 2", () => {
    expect(checkMain(["run"], { json: false, stage: "commit" })).toBe(2);
    expect(checkMain(["run"], { json: false })).toBe(2);
  });
});

describe("[REQ-PERF-004] the Stop stage fits its 20 s budget", () => {
  test("[REQ-PERF-004] the budget is 20 s and an unchanged tree finishes the stage far inside it", () => {
    expect(STOP_BUDGET_MS).toBe(20_000);
    const root = gitRepo();
    const path = isolatedPath({});
    try {
      writeTree(root, { "tsconfig.json": TSCONFIG, "planted.ts": "export const planted = 0;\n" });
      commitTree(root);
      const samples: number[] = [];
      withPath(path.bin, () => {
        for (let index = 0; index < 10; index++) {
          const started = performance.now();
          expect(runStopStage(root).outcome).toBe("pass");
          samples.push(performance.now() - started);
        }
      });
      samples.sort((left, right) => left - right);
      expect(samples[Math.ceil(samples.length * 0.95) - 1]).toBeLessThan(5_000);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("[REQ-PERF-004] a tool that ignores the termination signal is ended at the budget, and the failure found before it still counts", () => {
    // Room for two tools to start on a slow runner: a tool cut off before it installs its
    // signal handler proves nothing, which the pid file below checks.
    const budgetMs = 8_000;
    const outsideBudgetMs = 5_000;
    const root = gitRepo();
    const pidFile = join(root, "eslint.pid");
    const path = isolatedPath({
      tsc: recordingTool(join(root, "tsc-calls.log"), 2, "planted.ts(1,14): error TS6133: 'planted' is never read."),
      eslint: [
        'import { writeFileSync } from "node:fs";',
        'process.on("SIGTERM", () => {});',
        `writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
        `await new Promise((resolve) => setTimeout(resolve, ${budgetMs * 3}));`,
      ].join("\n"),
    });
    try {
      writeTree(root, {
        "tsconfig.json": TSCONFIG,
        "package.json": '{ "devDependencies": { "eslint": "9.0.0" } }\n',
        "planted.ts": "export const planted = 0;\n",
      });
      commitTree(root);
      writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
      const started = performance.now();
      const result = withPath(path.bin, () => runStopStage(root, budgetMs));
      const elapsedMs = performance.now() - started;
      expect(existsSync(pidFile)).toBe(true);
      expect(elapsedMs).toBeLessThan(budgetMs + outsideBudgetMs);
      expect(result.outcome).toBe("fail");
      expect(result.problems.join("\n")).toContain("planted.ts(1,14)");
      expect(result.skipped.join("\n")).toContain("eslint --max-warnings 0 . was not run: the Stop budget");
    } finally {
      endLeftoverTool(pidFile);
      path.cleanup();
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 40_000);
});

type StopHook = { args: string[]; timeoutMs: number };

/** The arguments a carrier's Stop line passes to ai-eng and the time its host allows. */
function stopHook(line: { command: string; timeout: number }): StopHook {
  return { args: line.command.split(" ").slice(1), timeoutMs: line.timeout * 1000 };
}

/** Claude Code and Grok Build files hold the same matcher groups under `Stop`. */
function groupedStopHook(template: string): StopHook {
  const settings = JSON.parse(embeddedTemplate(template)) as {
    hooks: { Stop: Array<{ hooks: Array<{ command: string; timeout: number }> }> };
  };
  return stopHook(settings.hooks.Stop[0]!.hooks[0]!);
}

const claudeStopHook = (): StopHook => groupedStopHook("settings.claude.json.tpl");
const grokStopHook = (): StopHook => groupedStopHook("settings.grok.json.tpl");

function cursorStopHook(): StopHook {
  const settings = JSON.parse(embeddedTemplate("settings.cursor.json.tpl")) as {
    hooks: { stop: Array<{ command: string; timeout: number }> };
  };
  return stopHook(settings.hooks.stop[0]!);
}

/** Runs a Stop line as its host does, against a type check that fails after `failsAfterMs`,
 *  and kills it at the time the carrier allows. */
function runSlowFailingStop(surface: string, hook: StopHook, failsAfterMs: number, hostPayload: Record<string, unknown>) {
  const root = gitRepo();
  const machineHome = scratch("stop-home-");
  const slowFailure = [
    `await new Promise((resolve) => setTimeout(resolve, ${failsAfterMs}));`,
    "process.stdout.write(\"planted.ts(1,14): error TS6133: 'planted' is never read.\\n\");",
    "process.exit(2);",
  ].join("\n");
  const path = isolatedPath({ tsc: slowFailure });
  try {
    writeTree(root, {
      ".ai-engineering/config.toml": `[surfaces]\nenabled = ["${surface}"]\n`,
      "tsconfig.json": TSCONFIG,
      "planted.ts": "export const planted = 0;\n",
    });
    commitTree(root);
    writeFileSync(join(root, "planted.ts"), "export const planted = 1;\n");
    return withPath(path.bin, () => spawnSync(process.execPath, [CLI, ...hook.args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, AI_ENG_HOME: machineHome },
      input: JSON.stringify({ session_id: "slow-stop", cwd: root, ...hostPayload }),
      timeout: hook.timeoutMs,
    }));
  } finally {
    path.cleanup();
    rmSync(machineHome, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
}

/** Intent: V2-04 of docs/v6/design.md (25.4), "the tests of the changed packages that 7.2
 *  names belong here, one test command per stack". */
describe("the Stop stage runs the tests of the changed packages", () => {
  const testScript = '{ "name": "cart", "scripts": { "test": "bun test" } }\n';
  const sumTest = (expected: number): string =>
    `import { expect, test } from "bun:test";\nimport { total } from "./cart.js";\ntest("total adds the prices", () => expect(total([2, 3])).toBe(${expected}));\n`;

  test("a failing test of the changed package cannot end the turn, and a passing one can", () => {
    const root = gitRepo();
    try {
      writeTree(root, {
        "bun.lock": "",
        "packages/cart/package.json": testScript,
        "packages/cart/cart.js": "export const total = (prices) => prices.reduce((sum, price) => sum + price, 0);\n",
        "packages/cart/cart.test.js": sumTest(5),
      });
      commitTree(root);
      writeFileSync(join(root, "packages/cart/cart.js"), "export const total = (prices) => prices[0];\n");
      const planted = runStopStage(root);
      expect(planted.outcome).toBe("fail");
      expect(planted.problems).toHaveLength(1);
      expect(planted.problems[0]).toStartWith("a failing test cannot end the turn: bun run test in packages/cart exited 1");
      expect(planted.problems[0]).toContain("total adds the prices");
      writeFileSync(join(root, "packages/cart/cart.js"), "export const total = (prices) => prices.reduce((a, b) => a + b, 0);\n");
      expect(runStopStage(root)).toEqual({ outcome: "pass", problems: [], skipped: [] });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("only the changed package is tested, and the placeholder npm writes is not a test", () => {
    const root = gitRepo();
    const log = join(root, "npm-calls.log");
    const path = isolatedPath({ npm: recordingTool(log, 1, 'Error: no test specified') });
    try {
      writeTree(root, {
        "package.json": '{ "scripts": { "test": "echo \\"Error: no test specified\\" && exit 1" } }\n',
        "packages/cart/package.json": testScript,
        "packages/cart/cart.js": "export const cart = 0;\n",
        "tools/seed.js": "export const seed = 0;\n",
      });
      commitTree(root);
      writeFileSync(join(root, "tools/seed.js"), "export const seed = 1;\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe("pass");
      });
      expect(calls(log)).toEqual([]);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Each output is the runner's own wording for that case.
  test.each([
    ["cargo", "test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out", "fail"],
    ["cargo", "error: test failed, to rerun pass `--lib`", "fail"],
    ["cargo", "error: no matching package named `serde` found", "unverified"],
    ["dotnet", "Failed!  - Failed:     1, Passed:     0, Skipped:     0, Total:     1", "fail"],
    ["dotnet", "The active test run was aborted. Reason: Test host process crashed", "fail"],
    ["dotnet", "error NU1301: Unable to load the service index for source", "unverified"],
  ] as const)("a %s run that prints %p leaves the turn %s", (tool, output, outcome) => {
    const root = gitRepo();
    // The warning build passes and the test run exits as the real runner does on this output.
    const script = [
      'if (process.argv[2] !== "test") process.exit(0);',
      `process.stderr.write(${JSON.stringify(`${output}\n`)});`,
      "process.exit(1);",
    ].join("\n");
    const path = isolatedPath({ [tool]: script });
    const [files, changed] = tool === "cargo"
      ? [{ "Cargo.toml": CARGO_TOML, "src/lib.rs": "pub fn planted() {}\n" }, "src/lib.rs"]
      : [{ "Shop.slnx": "<Solution />\n", "Shop.csproj": "<Project />\n", "Shop.cs": "public class Shop {}\n" }, "Shop.cs"];
    try {
      writeTree(root, files);
      commitTree(root);
      writeFileSync(join(root, changed), "// changed\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).outcome).toBe(outcome);
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.each([
    ["only the solution changed", "Shop.slnx", "Shop.slnx", "dotnet test --nologo -v q"],
    ["the solution sits below the root", "backend/Shop.slnx", "backend/src/Shop/Shop.cs", "dotnet test --nologo -v q in backend"],
    ["there is only a nested project", "backend/Shop.csproj", "backend/Shop.cs", "dotnet test --nologo -v q in backend"],
  ])("the .NET tests run when %s", (_case, entry, changed, command) => {
    const root = gitRepo();
    const failing = [
      'if (process.argv[2] !== "test") process.exit(0);',
      'process.stderr.write("Failed!  - Failed: 1\\n");',
      "process.exit(1);",
    ].join("\n");
    const path = isolatedPath({ dotnet: failing });
    try {
      writeTree(root, { [entry]: "<Solution />\n", [changed]: "<Solution />\n" });
      commitTree(root);
      writeFileSync(join(root, changed), "<!-- changed -->\n");
      withPath(path.bin, () => {
        expect(runStopStage(root).problems.join("\n")).toContain(`a failing test cannot end the turn: ${command} exited 1`);
      });
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a changed lockfile runs the remembered tests again", () => {
    const root = gitRepo();
    const log = join(root, "bun-calls.log");
    const path = isolatedPath({ bun: recordingTool(log, 0, "") });
    try {
      writeTree(root, { "bun.lock": "", "package.json": testScript, "cart.js": "export const cart = 0;\n" });
      commitTree(root);
      writeFileSync(join(root, "cart.js"), "export const cart = 1;\n");
      withPath(path.bin, () => {
        runStopStage(root);
        writeFileSync(join(root, "bun.lock"), "changed\n");
        runStopStage(root);
      });
      expect(calls(log)).toHaveLength(2);
    } finally {
      path.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Process groups are how the budget reaches a runner's own children; Windows has none.
  test.skipIf(process.platform === "win32")("a suite that outlives the budget leaves no process running", async () => {
    const root = gitRepo();
    const pidFile = join(root, "worker.pid");
    try {
      writeTree(root, {
        "bun.lock": "",
        "package.json": '{ "scripts": { "test": "sleep 30 & echo $! > worker.pid; wait" } }\n',
        "cart.js": "export const cart = 0;\n",
      });
      commitTree(root);
      writeFileSync(join(root, "cart.js"), "export const cart = 1;\n");
      const result = runStopStage(root, 2_000);
      expect(result.outcome).toBe("unverified");
      expect(result.skipped).toEqual(["bun run test was not run: the Stop budget of 20 s ran out"]);
      const worker = Number(readFileSync(pidFile, "utf8"));
      // Signal 0 only asks whether the process exists; reaping it takes the system a moment.
      const deadline = Date.now() + 3_000;
      let isAlive = true;
      while (isAlive && Date.now() < deadline) {
        try {
          process.kill(worker, 0);
          await Bun.sleep(20);
        } catch {
          isAlive = false;
        }
      }
      expect(isAlive).toBe(false);
    } finally {
      endLeftoverTool(pidFile);
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("[REQ-PERF-004] the hosts wait for the Stop stage", () => {
  // Claude Code ignores `onFailure` on Stop and Cursor answers a timed-out `failClosed` stop
  // hook with an empty reply. Every host here ends the turn when it kills the hook, so a
  // timeout shorter than the budget lets every slow failing check through.
  test.each([
    ["Claude Code", claudeStopHook],
    ["Cursor", cursorStopHook],
    ["Grok Build", grokStopHook],
  ])("[REQ-PERF-004] the %s hook timeout outlasts the whole budget and the work around it", (_host, readHook) => {
    const outsideBudgetMs = 5_000;
    expect(readHook().timeoutMs).toBeGreaterThanOrEqual(STOP_BUDGET_MS + outsideBudgetMs);
  });

  test("[REQ-PERF-004] a check that fails after more than 5 s still blocks the turn on Claude Code", () => {
    const run = runSlowFailingStop("claude-code", claudeStopHook(), 5_500, { hook_event_name: "Stop", stop_hook_active: false });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("planted.ts(1,14)");
  }, 40_000);

  test("[REQ-PERF-004] a check that fails after more than 10 s still sends its follow-up message on Cursor", () => {
    const run = runSlowFailingStop("cursor", cursorStopHook(), 10_500, { hook_event_name: "stop", status: "completed", loop_count: 0 });
    expect(run.status).toBe(0);
    const reply = JSON.parse(run.stdout) as { followup_message?: string };
    expect(reply.followup_message).toContain("planted.ts(1,14)");
  }, 40_000);
});
