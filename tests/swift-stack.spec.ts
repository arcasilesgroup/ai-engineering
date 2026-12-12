// The Swift stack pack, read through the public interface: a real `ai-eng init` in a
// fixture repository, then what that repository received. The commands and the macOS job
// are the contract, so every assertion reads the installed files — never the template.
//
// The pack is additive on purpose. A repository that is not Swift keeps the gate it
// already had, byte for byte, and that half is a regression test here as much as the new
// half: a stack pack that changes another stack's CI is a bug.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const GATE = join(".github", "workflows", "ai-eng-check.yml");
const PIPELINE = join(".azure-pipelines", "ai-eng-check.yml");
const AZURE_FIXTURE = join(import.meta.dir, "fixtures", "ci", "non-frontend-azure-pipelines.yml");

/** One `run:` string per step of one job, in the order the gate declares them. */
type GateJob = { "runs-on"?: string; steps?: Array<{ uses?: string; run?: string }> };
type Gate = { jobs: Record<string, GateJob> };

let sandbox: string;
let home: string;

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "ai-eng-swift-"));
  home = join(sandbox, "home");
  mkdirSync(home, { recursive: true });
});

afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

/** A fixture repository carrying exactly these files, and a real init inside it. The
 *  machine home is the sandbox's, so the canon never lands on the person's machine. */
function initWith(files: Record<string, string>, flags: string[] = []): string {
  const repo = mkdtempSync(join(sandbox, "repo-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  const run = spawnSync(process.execPath, [CLI, "init", "--yes", "--surface", "claude-code", ...flags], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
  });
  if (run.status !== 0) throw new Error(`init failed in ${repo}: ${run.stderr}`);
  return repo;
}

const read = (repo: string, path: string): string => readFileSync(join(repo, path), "utf8");
const gateOf = (repo: string): string => read(repo, GATE);
const jobsOf = (gate: string): Record<string, GateJob> => (Bun.YAML.parse(gate) as Gate).jobs;
const runsOf = (job: GateJob): string => (job.steps ?? []).map((step) => step.run ?? "").join("\n");

/** The files that each say "this tree builds with Swift", one fixture per marker. */
const SWIFT_MARKERS: ReadonlyArray<readonly [string, Record<string, string>]> = [
  ["a SwiftPM manifest", { "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' }],
  ["an Xcode project", { "Spacebar.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n" }],
  ["an XcodeGen manifest", { "project.yml": "name: Spacebar\n" }],
];

describe("a Swift repository receives the Swift commands in its contract", () => {
  test("AGENTS.md names the build, both linters and the test runner", () => {
    const repo = initWith({ "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' });
    const agents = read(repo, "AGENTS.md");
    expect(agents).toContain("swift build -Xswiftc -warnings-as-errors");
    expect(agents).toContain("swift format lint --strict");
    expect(agents).toContain("swiftlint --strict");
    expect(agents).toContain("swift test");
    expect(agents).not.toContain("(detect your language here)");
    expect(agents).not.toContain("oxlint");
  });

  test("AGENTS.md says where warnings become errors, because a warning alone fails nothing", () => {
    const repo = initWith({ "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' });
    const agents = read(repo, "AGENTS.md");
    expect(agents).toContain(".treatAllWarnings(as: .error)");
    expect(agents).toContain("SWIFT_TREAT_WARNINGS_AS_ERRORS = YES");
  });

  test("each Swift marker selects the pack: manifest, Xcode project or XcodeGen", () => {
    for (const [marker, files] of SWIFT_MARKERS) {
      const agents = read(initWith(files), "AGENTS.md");
      expect(agents, marker).toContain("swift build -Xswiftc -warnings-as-errors");
      expect(agents, marker).not.toContain("(detect your language here)");
    }
  });

  test("a Swift manifest outranks a package.json, which in an Xcode repo is tooling", () => {
    const agents = read(initWith({ "Package.swift": "// swift-tools-version: 6.2\n", "package.json": '{"scripts":{}}' }), "AGENTS.md");
    expect(agents).toContain("swift build -Xswiftc -warnings-as-errors");
    expect(agents).not.toContain("oxlint");
  });
});

describe("a Swift repository receives the macOS job, and the Linux gate stays", () => {
  test("the gate gains one job, on the named macOS image, and keeps check and security", () => {
    const jobs = jobsOf(gateOf(initWith({ "Package.swift": "// swift-tools-version: 6.2\n" })));
    expect(Object.keys(jobs)).toEqual(["check", "swift", "security"]);
    expect(jobs.swift?.["runs-on"]).toBe("macos-26");
    expect(jobs.security?.["runs-on"]).toBe("ubuntu-latest");
    expect(jobs.check?.["runs-on"]).toBe("ubuntu-latest");
  });

  test("the job runs the commands the contract names, lint before build", () => {
    const jobs = jobsOf(gateOf(initWith({ "Package.swift": "// swift-tools-version: 6.2\n" })));
    const runs = runsOf(jobs.swift as GateJob);
    expect(runs).toContain("swift format lint --strict");
    expect(runs).toContain("swiftlint --strict");
    expect(runs).toContain("swift build -Xswiftc -warnings-as-errors");
    expect(runs).toContain("swift test");
    // `.build` is generated code: linting after the build would fail on a toolchain's own output.
    expect(runs.indexOf("swift format lint")).toBeLessThan(runs.indexOf("swift build"));
  });

  test("SwiftLint is a pinned version whose bytes are verified before use", () => {
    const runs = runsOf(jobsOf(gateOf(initWith({ "Package.swift": "// swift-tools-version: 6.2\n" }))).swift as GateJob);
    const version = runs.match(/^ver=(\d+\.\d+\.\d+)$/m)?.[1];
    if (version === undefined) throw new Error("the job installs SwiftLint without a pinned version");
    expect(runs).toContain(`/releases/download/\${ver}/portable_swiftlint.zip`);
    const checksum = runs.match(/^echo "([0-9a-f]{64}) {2}swiftlint\.zip"/m)?.[1];
    expect(checksum, "the job must compare the archive against a sha256").toBeString();
    expect(runs).toContain("shasum -a 256 -c -");
    // The checksum line has to come before the binary is unpacked, or it proves nothing.
    expect(runs.indexOf("shasum -a 256 -c -")).toBeLessThan(runs.indexOf("unzip -q swiftlint.zip"));
  });

  test("every action the gate declares is pinned by commit SHA, and no marker line ships", () => {
    const gate = gateOf(initWith({ "Package.swift": "// swift-tools-version: 6.2\n" }));
    const refs = Object.values(jobsOf(gate)).flatMap((job) =>
      (job.steps ?? []).flatMap((step) => (step.uses === undefined ? [] : [step.uses])),
    );
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.filter((ref) => !/@[0-9a-f]{40}/.test(ref))).toEqual([]);
    expect(gate).not.toContain("# ai-eng:");
  });

  test("both optional jobs arrive when a project is Swift and opted into the floor", () => {
    const repo = initWith({
      "Package.swift": "// swift-tools-version: 6.2\n",
      "web-floor.config.json": JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"] }),
    });
    const gate = gateOf(repo);
    expect(Object.keys(jobsOf(gate))).toEqual(["check", "swift", "security", "a11y"]);
    expect(gate).not.toContain("# ai-eng:");
  });

  test("an Xcode-only tree fails loudly instead of passing a job that builds nothing", () => {
    const runs = runsOf(jobsOf(gateOf(initWith({ "Spacebar.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n" }))).swift as GateJob);
    expect(runs).toContain("no Package.swift");
    expect(runs).toContain("exit 1");
  });
});

describe("a repository that is not Swift keeps the stack and the gate it already had", () => {
  const STACKS: ReadonlyArray<readonly [string, Record<string, string>, string]> = [
    ["JavaScript", { "package.json": '{"name":"app"}' }, "oxlint"],
    ["Rust", { "Cargo.toml": '[package]\nname = "x"\n' }, "cargo test"],
    ["Go", { "go.mod": "module example.com/x\n" }, "go test"],
    ["Python", { "pyproject.toml": '[project]\nname = "x"\n' }, "pytest"],
  ];

  for (const [stack, files, ownCommand] of STACKS) {
    test(`${stack}: the commands are its own and no macOS job appears`, () => {
      const repo = initWith(files);
      const agents = read(repo, "AGENTS.md");
      expect(agents).toContain(ownCommand);
      expect(agents).not.toContain("swift");

      const gate = gateOf(repo);
      expect(Object.keys(jobsOf(gate))).toEqual(["check", "security"]);
      expect(gate).not.toContain("macos-26");
      expect(gate).not.toContain("SwiftLint");
    });
  }

  test("a tree with no stack at all still says where to fill the commands in", () => {
    const agents = read(initWith({ "README.md": "# notes\n" }), "AGENTS.md");
    expect(agents).toContain("typecheck: (detect your language here) · test: (your runner)");
  });

  // Azure DevOps has no macOS job yet: a Swift project there receives the pipeline it
  // always did. The gap is recorded as a follow-up, and this test is what makes closing it
  // a deliberate edit rather than a silent drift.
  test("an Azure pipeline is unchanged even for a Swift tree", () => {
    const repo = initWith({ "Package.swift": "// swift-tools-version: 6.2\n" }, ["--ci", "azure-pipelines"]);
    expect(existsSync(join(repo, GATE))).toBe(false);
    const withoutPin = (text: string): string => text.replace(/^( *AI_ENG_VERSION: )v\S+$/m, "$1<value>");
    expect(withoutPin(read(repo, PIPELINE))).toBe(withoutPin(readFileSync(AZURE_FIXTURE, "utf8")));
  });
});
