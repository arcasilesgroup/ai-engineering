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
import { ciEntries, detectCommands } from "../src/commands/init-shared.ts";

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

/** A fixture repository carrying exactly these files. */
function fixtureWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(sandbox, "repo-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  return repo;
}

/** A fixture repository carrying exactly these files, and a real init inside it. The
 *  machine home is the sandbox's, so the canon never lands on the person's machine. */
function initWith(files: Record<string, string>, flags: string[] = []): string {
  const repo = fixtureWith(files);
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

/** An XcodeGen manifest as XcodeGen reads it: a project name and targets with a platform. */
const XCODEGEN_MANIFEST = [
  "name: Spacebar",
  "targets:",
  "  Spacebar:",
  "    type: application",
  "    platform: macOS",
  "    sources: [Spacebar]",
  "",
].join("\n");

/** The files that each say "this tree builds with Swift", one fixture per marker, and the
 *  build and test lines each must receive (docs/stacks.md, "Which Swift build"). */
const SWIFT_MARKERS: ReadonlyArray<readonly [string, Record<string, string>, string, string]> = [
  [
    "a SwiftPM manifest",
    { "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' },
    "swift build",
    "swift test",
  ],
  [
    "an Xcode project",
    { "Spacebar.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n" },
    "xcodebuild -project Spacebar.xcodeproj -scheme Spacebar build",
    "xcodebuild -project Spacebar.xcodeproj -scheme Spacebar test",
  ],
  [
    "an XcodeGen manifest",
    { "project.yml": XCODEGEN_MANIFEST },
    "xcodebuild -project Spacebar.xcodeproj -scheme Spacebar build",
    "xcodebuild -project Spacebar.xcodeproj -scheme Spacebar test",
  ],
];

describe("a Swift repository receives the Swift commands in its contract", () => {
  test("AGENTS.md names the build, both linters and the test runner", () => {
    const repo = initWith({ "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' });
    const agents = read(repo, "AGENTS.md");
    expect(agents).toContain("typecheck: swift build · lint:");
    // swift-format with no path reads standard input, so the contract names the tree.
    expect(agents).toContain("swift format lint --strict --recursive .");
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

  // The two linters disagree on trailing commas at their defaults, so the contract has to
  // tell an agent which one decides and where that is configured, or it fixes one linter's
  // complaint and breaks the other.
  test("AGENTS.md says swift format owns trailing commas and points at .swiftlint.yml", () => {
    const repo = initWith({ "Package.swift": '// swift-tools-version: 6.2\nimport PackageDescription\n' });
    const agents = read(repo, "AGENTS.md");
    expect(agents).toContain("`.swiftlint.yml`");
    expect(agents).toContain("`trailing_comma`");
  });

  // A command-line switch reaches remote dependencies, which are built with
  // -suppress-warnings; swiftc rejects "conflicting options '-warnings-as-errors' and
  // '-suppress-warnings'". The setting belongs to each target, never to the command.
  test("no generated build or test line carries a warnings-as-errors switch", () => {
    for (const [marker, files] of SWIFT_MARKERS) {
      const repo = initWith(files);
      const runs = runsOf(jobsOf(gateOf(repo)).swift as GateJob);
      for (const text of [read(repo, "AGENTS.md"), runs]) {
        expect(text, marker).not.toContain("-warnings-as-errors");
        expect(text, marker).not.toContain("SWIFT_TREAT_WARNINGS_AS_ERRORS=YES");
      }
    }
  });

  test("each Swift marker selects the pack with the build that marker needs", () => {
    for (const [marker, files, build, testLine] of SWIFT_MARKERS) {
      const agents = read(initWith(files), "AGENTS.md");
      expect(agents, marker).toContain(build);
      expect(agents, marker).toContain(testLine);
      expect(agents, marker).toContain("swift format lint --strict --recursive . · swiftlint --strict");
      expect(agents, marker).not.toContain("(detect your language here)");
    }
  });

  test("an XcodeGen tree generates its project before anything builds", () => {
    const agents = read(initWith({ "project.yml": XCODEGEN_MANIFEST }), "AGENTS.md");
    expect(agents).toContain("generate: xcodegen generate · typecheck: xcodebuild");
    expect(agents).not.toContain("swift build");
  });

  test("an Xcode name with a space reaches xcodebuild as one argument", () => {
    const agents = read(initWith({ "My App.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n" }), "AGENTS.md");
    expect(agents).toContain("xcodebuild -project 'My App.xcodeproj' -scheme 'My App' build");
  });

  test("an XcodeGen scheme is the application target, not the project name", () => {
    const manifest = [
      "name: Spacebar",
      "targets:",
      "  SpacebarPreview:",
      "    type: app-extension",
      "    platform: macOS",
      "  SpacebarApp:",
      "    type: application",
      "    platform: macOS",
      "",
    ].join("\n");
    const agents = read(initWith({ "project.yml": manifest }), "AGENTS.md");
    expect(agents).toContain("xcodebuild -project Spacebar.xcodeproj -scheme SpacebarApp build");
    expect(agents).toContain("xcodebuild -project Spacebar.xcodeproj -scheme SpacebarApp test");
  });

  test("a committed .xcodeproj builds its one shared scheme", () => {
    const agents = read(
      initWith({
        "Spacebar.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n",
        "Spacebar.xcodeproj/xcshareddata/xcschemes/SpacebarApp.xcscheme": "<Scheme/>\n",
      }),
      "AGENTS.md",
    );
    expect(agents).toContain("xcodebuild -project Spacebar.xcodeproj -scheme SpacebarApp build");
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
    expect(runs).toContain("swift build");
    expect(runs).toContain("swift test");
    // `.build` is generated code: linting after the build would fail on a toolchain's own output.
    expect(runs.indexOf("swift format lint")).toBeLessThan(runs.indexOf("swift build"));
  });

  // The gate runs both linters, and their defaults disagree on one rule: swift-format's
  // published default (`multiElementCollectionTrailingCommas: true`) demands a trailing
  // comma after the last element of a multi-line list, and SwiftLint's `trailing_comma`
  // rejects it. Left at defaults, no multi-line list (and `swift package init` writes some
  // in Package.swift) can pass the lint step. `mandatory_comma` is no answer either
  // (observed with SwiftLint 0.65.1 and swift-format 6.3 on a formatted `swift package init`
  // tree): SwiftLint demands a comma after the one `.library(...)` in `products:`, and
  // swift format answers "remove trailing comma from the last element in single line
  // collection literal". So SwiftLint leaves the rule to swift format.
  // SwiftLint lints `.build` unless told otherwise (observed with 0.65.1: a built package's
  // generated test runner fails `swiftlint --strict`), and AGENTS.md lists the build first,
  // so an agent following it locally lints after building.
  test("SwiftLint leaves trailing commas to swift format and skips SwiftPM's build output", () => {
    const config = Bun.YAML.parse(read(initWith({ "Package.swift": "// swift-tools-version: 6.2\n" }), ".swiftlint.yml"));
    expect(config).toEqual({ disabled_rules: ["trailing_comma"], excluded: [".build"] });
  });

  test("a project's own .swiftlint.yml is kept as it was", () => {
    const own = "opt_in_rules:\n  - empty_count\n";
    const repo = initWith({ "Package.swift": "// swift-tools-version: 6.2\n", ".swiftlint.yml": own });
    expect(read(repo, ".swiftlint.yml")).toBe(own);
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

  test("each Swift marker's job runs the build and test lines its contract names", () => {
    for (const [marker, files, build, testLine] of SWIFT_MARKERS) {
      const repo = initWith(files);
      const agents = read(repo, "AGENTS.md");
      const gate = gateOf(repo);
      const runs = runsOf(jobsOf(gate).swift as GateJob);
      expect(agents, marker).toContain(build);
      expect(runs, marker).toContain(build);
      expect(runs, marker).toContain(testLine);
      expect(runs, marker).not.toContain("exit 1");
      expect(gate, marker).not.toContain("{{swift_");
    }
  });

  test("XcodeGen is installed pinned and verified, then generates, only for an XcodeGen tree", () => {
    const xcodeGenRuns = runsOf(jobsOf(gateOf(initWith({ "project.yml": XCODEGEN_MANIFEST }))).swift as GateJob);
    expect(xcodeGenRuns).toMatch(/^ver=\d+\.\d+\.\d+$/m);
    expect(xcodeGenRuns).toMatch(/^echo "[0-9a-f]{64} {2}xcodegen\.zip" \| shasum -a 256 -c -$/m);
    expect(xcodeGenRuns.indexOf("xcodegen.zip\" | shasum")).toBeLessThan(xcodeGenRuns.indexOf("unzip -q xcodegen.zip"));
    expect(xcodeGenRuns.indexOf("xcodegen generate")).toBeLessThan(xcodeGenRuns.indexOf("xcodebuild"));

    for (const files of [{ "Package.swift": "// swift-tools-version: 6.2\n" }, { "Spacebar.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n" }]) {
      const gate = gateOf(initWith(files));
      expect(gate).not.toContain("xcodegen");
      expect(gate).not.toContain("# ai-eng:");
    }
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
      expect(existsSync(join(repo, ".swiftlint.yml"))).toBe(false);
    });
  }

  test("a Capacitor plugin (package.json beside Package.swift) stays JavaScript with no swift job", () => {
    const repo = initWith({ "package.json": '{"name":"plugin"}', "Package.swift": "// swift-tools-version: 5.9\n" });
    expect(read(repo, "AGENTS.md")).toContain("typecheck: tsc --noEmit · lint: oxlint · test: bun test");
    expect(read(repo, "AGENTS.md")).not.toContain("swift");
    expect(Object.keys(jobsOf(gateOf(repo)))).toEqual(["check", "security"]);
  });

  // No other stack manifest here, so only XcodeGen's own shape (a name and targets that
  // declare a platform or a type) decides whether project.yml selects Swift.
  const NOT_XCODEGEN: ReadonlyArray<readonly [string, string]> = [
    [
      "a spaCy project.yml",
      ["title: NER demo", "vars:", "  lang: en", "commands:", "  - name: train", "    script:", "      - python -m spacy train", ""].join("\n"),
    ],
    ["a project.yml with a name and no platform or type target", ["name: Spacebar", "targets:", "  Spacebar:", "    sources: [Spacebar]", ""].join("\n")],
  ];

  for (const [label, projectYml] of NOT_XCODEGEN) {
    test(`${label} is not XcodeGen: the tree keeps the placeholder and gets no swift job`, () => {
      const repo = initWith({ "requirements.txt": "spacy\n", "project.yml": projectYml });
      const agents = read(repo, "AGENTS.md");
      expect(agents).toContain("typecheck: (detect your language here) · test: (your runner)");
      expect(agents).not.toContain("swift");
      expect(Object.keys(jobsOf(gateOf(repo)))).toEqual(["check", "security"]);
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

// The same contract, read in this process through the functions `init` calls: a CLI run in
// a subprocess proves the wiring, but its lines never reach this run's coverage report.
describe("the stack pack, read in process through detectCommands and ciEntries", () => {
  const gateIn = (repo: string): string => ciEntries("github-actions", repo)[0]?.ours ?? "";

  test("each Swift marker yields its own build and test lines in the commands and the job", () => {
    for (const [marker, files, build, testLine] of SWIFT_MARKERS) {
      const repo = fixtureWith(files);
      const commands = detectCommands(repo);
      expect(commands, marker).toContain(`typecheck: ${build} · lint: swift format lint --strict --recursive . · swiftlint --strict · test: ${testLine}`);
      const swiftJob = jobsOf(gateIn(repo)).swift;
      expect(swiftJob?.["runs-on"], marker).toBe("macos-26");
      expect(runsOf(swiftJob as GateJob), marker).toContain(build);
      expect(runsOf(swiftJob as GateJob), marker).toContain(testLine);
    }
  });

  test("XcodeGen generates first and builds its application target", () => {
    const manifest = ["name: Spacebar", "targets:", "  SpacebarPreview:", "    type: app-extension", "  SpacebarApp:", "    type: application", ""].join("\n");
    expect(detectCommands(fixtureWith({ "project.yml": manifest }))).toContain(
      "generate: xcodegen generate · typecheck: xcodebuild -project Spacebar.xcodeproj -scheme SpacebarApp build",
    );
  });

  test("a committed .xcodeproj builds its one shared scheme, quoted when its name has a space", () => {
    const repo = fixtureWith({
      "My App.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n",
      "My App.xcodeproj/xcshareddata/xcschemes/My App Release.xcscheme": "<Scheme/>\n",
    });
    expect(detectCommands(repo)).toContain("xcodebuild -project 'My App.xcodeproj' -scheme 'My App Release' build");
    expect(runsOf(jobsOf(gateIn(repo)).swift as GateJob)).toContain("xcodebuild -project 'My App.xcodeproj' -scheme 'My App Release' test");
  });

  test("a project.yml that is not XcodeGen, or does not parse, selects nothing", () => {
    for (const projectYml of ["name: Spacebar\ntargets:\n  Spacebar:\n    sources: [Spacebar]\n", "title: NER demo\n", "name: [unclosed\n"]) {
      const repo = fixtureWith({ "project.yml": projectYml });
      expect(detectCommands(repo), projectYml).toBe("typecheck: (detect your language here) · test: (your runner)");
      expect(Object.keys(jobsOf(gateIn(repo))), projectYml).toEqual(["check", "security"]);
    }
  });

  // A compiled binary's default root is a virtual path with nothing on disk behind it.
  test("a root that cannot be listed selects nothing instead of throwing", () => {
    expect(detectCommands(join(sandbox, "missing"))).toBe("typecheck: (detect your language here) · test: (your runner)");
  });
});
