// What the npm tarball may carry, as rules and then as the real package.
//
// A developer pack carries the host's binary. A release pack carries the shipped
// targets, linux-x64 and darwin-arm64, each vouched for by the stamp beside it,
// inside a stated size. The last case packs this checkout exactly as a developer
// `npm pack` would and holds the answer to the host rule.
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostTarget } from "../bin/ai-eng.js";
import { dryRunInventory } from "../scripts/package-consumer-smoke.ts";
import { RELEASE_ARTIFACT_DIR, stageShippedCompanions } from "../scripts/pack-binary.ts";
import {
  hookOmitsShippedBinary,
  missedShippedHook,
  megabytes,
  missingShippedTargets,
  PACKED_TARBALL_BUDGET_BYTES,
  PACKED_UNPACKED_BUDGET_BYTES,
  packedBinaryFailures,
  packedBinaryFiles,
  packedExecutable,
  SHIPPED_TARGETS,
  type PackedInventory,
} from "../scripts/packed-binary.ts";

const VERSION = "4.0.0";
const SMALL = 1024;

/** An inventory that passes every rule, so each case below adds exactly one defect. */
function shipped(overrides: Partial<PackedInventory> = {}): PackedInventory {
  return {
    files: [
      "package.json",
      "bin/ai-eng.js",
      "src/cli.ts",
      "prebuilt/ai-eng-darwin-arm64",
      "prebuilt/BUILD-VERSION-ai-eng-darwin-arm64",
    ],
    hostTarget: "darwin-arm64",
    version: VERSION,
    stamps: { "darwin-arm64": `${VERSION}\n` },
    sizeBytes: SMALL,
    unpackedBytes: SMALL,
    ...overrides,
  };
}

/** The release set: both shipped targets, each stamp naming this manifest. */
function bothShipped(): PackedInventory {
  return shipped({
    files: [
      ...shipped().files,
      "prebuilt/ai-eng-linux-x64",
      "prebuilt/BUILD-VERSION-ai-eng-linux-x64",
    ],
    stamps: { "darwin-arm64": `${VERSION}\n`, "linux-x64": `${VERSION}\n` },
  });
}

describe("the two binaries a release carries", () => {
  test("linux-x64 and darwin-arm64, and no other target", () => {
    expect([...SHIPPED_TARGETS]).toEqual(["linux-x64", "darwin-arm64"]);
  });

  test("a developer pack may omit one; a release may not", () => {
    expect(missingShippedTargets(shipped().files)).toEqual([
      "tarball ships no prebuilt/ai-eng-linux-x64: a release carries linux-x64 and darwin-arm64",
    ]);
    expect(missingShippedTargets(bothShipped().files)).toEqual([]);
  });

  test("the budgets hold the two measured binaries", () => {
    // darwin-arm64 of v5.1.0 is 96 MB unpacked and 44 MB compressed; linux-x64 is about 94 and 42.
    expect(PACKED_UNPACKED_BUDGET_BYTES).toBeGreaterThanOrEqual((96 + 94) * 1024 * 1024);
    expect(PACKED_TARBALL_BUDGET_BYTES).toBeGreaterThanOrEqual((44 + 42) * 1024 * 1024);
  });

  test("a hook line on a shipped target names that target's binary", () => {
    const darwin = "'/opt/ai-engineering/prebuilt/ai-eng-darwin-arm64' chain PreToolUse";
    const launcher = "ai-eng chain PreToolUse";
    expect(hookOmitsShippedBinary(darwin, "darwin-arm64")).toBe(false);
    expect(hookOmitsShippedBinary(launcher, "darwin-arm64")).toBe(true);
    expect(hookOmitsShippedBinary(launcher, "linux-x64")).toBe(true);
    expect(hookOmitsShippedBinary("'/opt/ai-engineering/prebuilt/ai-eng-linux-x64' chain PreToolUse", "linux-x64")).toBe(false);
    // A machine the package does not ship a binary for still runs the source.
    expect(hookOmitsShippedBinary(launcher, "windows-x64")).toBe(false);
    expect(missedShippedHook([launcher], "darwin-arm64")).toEqual({
      check: "hook lines name prebuilt/ai-eng-darwin-arm64",
      detail: launcher,
    });
    expect(missedShippedHook([darwin], "darwin-arm64")).toBeNull();
    expect(missedShippedHook([], "darwin-arm64")).toBeNull();
    expect(missedShippedHook([launcher], "windows-x64")).toBeNull();
    expect(missedShippedHook([launcher], null)).toBeNull();
    const copilotBash = "command -v ai-eng >/dev/null 2>&1 || exit 0; ai-eng chain PreToolUse --surface copilot-cli";
    const copilotPowerShell =
      "$c = Get-Command ai-eng -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($null -eq $c) { exit 0 }; & $c.Source chain PreToolUse --surface copilot-cli";
    const rewrittenCopilotBash = "command -v '/opt/ai-engineering/prebuilt/ai-eng-darwin-arm64' >/dev/null 2>&1 || exit 0; '/opt/ai-engineering/prebuilt/ai-eng-darwin-arm64' chain PreToolUse --surface copilot-cli";
    expect(hookOmitsShippedBinary(copilotBash, "darwin-arm64")).toBe(true);
    expect(hookOmitsShippedBinary(copilotPowerShell, "darwin-arm64")).toBe(false);
    expect(hookOmitsShippedBinary(rewrittenCopilotBash, "darwin-arm64")).toBe(false);
    expect(missedShippedHook([copilotBash], "darwin-arm64")).toEqual({
      check: "hook lines name prebuilt/ai-eng-darwin-arm64",
      detail: copilotBash,
    });
    expect(missedShippedHook([copilotPowerShell], "darwin-arm64")).toBeNull();
    expect(missedShippedHook([rewrittenCopilotBash], "darwin-arm64")).toBeNull();
  });

  test("the release workflow uploads the stamp, stages darwin-arm64, and keeps stamps out of the assets", () => {
    type Step = { uses?: string; with?: Record<string, unknown>; run?: string };
    type Job = { needs?: string | string[]; steps?: Step[] };
    type Workflow = { jobs?: Record<string, Job> };
    const workflow = Bun.YAML.parse(
      readFileSync(join(import.meta.dir, "..", ".github", "workflows", "release.yml"), "utf8"),
    ) as Workflow;
    const jobs = workflow.jobs ?? {};
    const stepsOf = (jobName: string): Step[] => {
      const job = jobs[jobName];
      if (!job) throw new Error(`release.yml has no \`${jobName}\` job`);
      return job.steps ?? [];
    };
    const needsOf = (jobName: string): string[] => {
      const needs = jobs[jobName]?.needs;
      if (needs === undefined) return [];
      return Array.isArray(needs) ? needs : [needs];
    };
    const commandLines = (step: Step): string[] =>
      (step.run ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));
    const uploadedPaths = (step: Step): string[] => {
      const path = step.with?.["path"];
      if (typeof path !== "string") return [];
      return path
        .split("\n")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "");
    };
    const matchesGlob = (pattern: string, name: string): boolean => new Bun.Glob(pattern).match(name);
    const withTarget = (pattern: string, target: string): string =>
      pattern.replaceAll("${{ matrix.target }}", target);

    const buildUpload = stepsOf("build").find((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(buildUpload?.with?.["name"]).toBe("ai-eng-${{ matrix.target }}");
    const buildUploadPaths = uploadedPaths(buildUpload ?? {});
    expect(buildUploadPaths.filter((path) => matchesGlob(path, "dist/ai-eng-darwin-arm64"))).toEqual(["dist/ai-eng-*"]);
    expect(buildUploadPaths.filter((path) => matchesGlob(path, "dist/BUILD-VERSION-ai-eng-darwin-arm64"))).toEqual([
      "dist/BUILD-VERSION-ai-eng-*",
    ]);

    expect(needsOf("package")).toContain("build");
    const companionDownload = stepsOf("package").find((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(companionDownload?.with?.["name"]).toBe("ai-eng-darwin-arm64");
    expect(companionDownload?.with?.["path"]).toBe(RELEASE_ARTIFACT_DIR);

    const attestation = stepsOf("build").find((step) => step.uses?.startsWith("actions/attest-build-provenance@"));
    const subjectPath = attestation?.with?.["subject-path"];
    const subjectPattern = typeof subjectPath === "string" ? subjectPath : "";
    for (const target of SHIPPED_TARGETS) {
      expect(matchesGlob(withTarget(subjectPattern, target), `dist/ai-eng-${target}`)).toBe(true);
      expect(matchesGlob(withTarget(subjectPattern, target), `dist/BUILD-VERSION-ai-eng-${target}`)).toBe(false);
    }

    const findLines = stepsOf("publish")
      .flatMap(commandLines)
      .filter((line) => /\bfind\b/.test(line));
    expect(findLines).toHaveLength(3);
    for (const line of findLines) {
      const patterns = [...line.matchAll(/(!)?\s*-(?:i?name)\s+(['"])([^'"]+)\2/g)].map((match) => ({
        excluded: match[1] === "!",
        pattern: match[3] ?? "",
      }));
      const included = patterns.filter((row) => !row.excluded).map((row) => row.pattern);
      expect(included.length).toBeGreaterThan(0);
      for (const target of SHIPPED_TARGETS) {
        expect(included.some((pattern) => matchesGlob(pattern, `ai-eng-${target}`))).toBe(true);
        expect(included.some((pattern) => matchesGlob(pattern, `BUILD-VERSION-ai-eng-${target}`))).toBe(false);
      }
    }
  });
});

describe("a companion staged from the macOS build artifact", () => {
  test.skipIf(process.platform === "win32")("an artifact upload strips the executable bit; staging puts it back", () => {
    const root = mkdtempSync(join(tmpdir(), "ai-eng-companion-"));
    try {
      const artifactDir = join(root, "release-binaries");
      const prebuiltDir = join(root, "prebuilt");
      mkdirSync(artifactDir);
      writeFileSync(join(artifactDir, "ai-eng-linux-x64"), "#!/bin/sh\necho linux\n");
      chmodSync(join(artifactDir, "ai-eng-linux-x64"), 0o644);
      writeFileSync(join(artifactDir, "BUILD-VERSION-ai-eng-linux-x64"), `${VERSION}\n`);

      stageShippedCompanions({
        artifactDir,
        prebuiltDir,
        version: VERSION,
        hostTarget: "darwin-arm64",
      });

      const staged = join(prebuiltDir, "ai-eng-linux-x64");
      expect(readFileSync(staged, "utf8")).toBe("#!/bin/sh\necho linux\n");
      expect(readFileSync(join(prebuiltDir, "BUILD-VERSION-ai-eng-linux-x64"), "utf8")).toBe(`${VERSION}\n`);
      expect(statSync(staged).mode & 0o111).not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("an empty artifact directory is a release that forgot the companion", () => {
    const root = mkdtempSync(join(tmpdir(), "ai-eng-companion-empty-"));
    try {
      const artifactDir = join(root, RELEASE_ARTIFACT_DIR);
      mkdirSync(artifactDir);
      expect(() =>
        stageShippedCompanions({
          artifactDir,
          prebuiltDir: join(root, "prebuilt"),
          version: VERSION,
          hostTarget: "darwin-arm64",
        }),
      ).toThrow(`pack-binary: ${artifactDir} has no ai-eng-linux-x64: a release stages every shipped target`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a companion stamp from another version does not ship", () => {
    const root = mkdtempSync(join(tmpdir(), "ai-eng-companion-stamp-"));
    try {
      const artifactDir = join(root, RELEASE_ARTIFACT_DIR);
      mkdirSync(artifactDir);
      writeFileSync(join(artifactDir, "ai-eng-linux-x64"), "bytes");
      writeFileSync(join(artifactDir, "BUILD-VERSION-ai-eng-linux-x64"), "0.0.0\n");
      expect(() =>
        stageShippedCompanions({
          artifactDir,
          prebuiltDir: join(root, "prebuilt"),
          version: VERSION,
          hostTarget: "darwin-arm64",
        }),
      ).toThrow("names 0.0.0, but package.json is 4.0.0");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("no artifact directory is a developer pack: nothing is added", () => {
    const root = mkdtempSync(join(tmpdir(), "ai-eng-companion-absent-"));
    try {
      const prebuiltDir = join(root, "prebuilt");
      mkdirSync(prebuiltDir);
      stageShippedCompanions({
        artifactDir: join(root, "release-binaries"),
        prebuiltDir,
        version: VERSION,
        hostTarget: "darwin-arm64",
      });
      expect(readdirSync(prebuiltDir)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the files a packed binary travels as", () => {
  test("the executable is named after the target, and its stamp after the executable", () => {
    expect(packedBinaryFiles("darwin-arm64")).toEqual({
      binary: "prebuilt/ai-eng-darwin-arm64",
      stamp: "prebuilt/BUILD-VERSION-ai-eng-darwin-arm64",
    });
    // Windows keeps the extension Bun appends; the stamp drops it, as buildStampPath does.
    expect(packedBinaryFiles("windows-x64").stamp).toBe("prebuilt/BUILD-VERSION-ai-eng-windows-x64");
  });

  test("the executable an inventory carries is read off the inventory, extension included", () => {
    expect(packedExecutable(shipped())).toBe("prebuilt/ai-eng-darwin-arm64");
    expect(
      packedExecutable({
        hostTarget: "windows-x64",
        files: ["prebuilt/ai-eng-windows-x64.exe", "prebuilt/BUILD-VERSION-ai-eng-windows-x64"],
      }),
    ).toBe("prebuilt/ai-eng-windows-x64.exe");
  });
});

describe("what the package gate refuses", () => {
  test("a tarball carrying its host's binary and that binary's stamp passes", () => {
    expect(packedBinaryFailures(shipped())).toEqual([]);
  });

  test("a tarball with no binary for the host that packed it", () => {
    const files = shipped().files.filter((path) => !path.startsWith("prebuilt/ai-eng-"));
    expect(packedBinaryFailures(shipped({ files }))).toEqual([
      "tarball ships no prebuilt/ai-eng-darwin-arm64: the package must carry the release binary of the host that packed it",
    ]);
  });

  test("a binary with no stamp: bytes nothing vouches for", () => {
    const files = shipped().files.filter((path) => !path.includes("BUILD-VERSION"));
    expect(packedBinaryFailures(shipped({ files, stamps: { "darwin-arm64": null } }))).toEqual([
      "tarball ships prebuilt/ai-eng-darwin-arm64 with no prebuilt/BUILD-VERSION-ai-eng-darwin-arm64: bytes no stamp vouches for must not travel",
    ]);
  });

  test("a stamp from another tree: the binary was built against a different manifest", () => {
    expect(packedBinaryFailures(shipped({ stamps: { "darwin-arm64": "3.2.2\n" } }))).toEqual([
      "prebuilt/BUILD-VERSION-ai-eng-darwin-arm64 names 3.2.2, but the package is 4.0.0: the binary was built from another tree",
    ]);
  });

  test("linux-x64 beside darwin-arm64: the release carries both, each with its stamp", () => {
    expect(packedBinaryFailures(bothShipped())).toEqual([]);
  });

  test("a shipped binary whose stamp names another version", () => {
    const inventory = bothShipped();
    expect(packedBinaryFailures({ ...inventory, stamps: { ...inventory.stamps, "linux-x64": "3.2.2\n" } })).toEqual([
      "prebuilt/BUILD-VERSION-ai-eng-linux-x64 names 3.2.2, but the package is 4.0.0: the binary was built from another tree",
    ]);
  });

  test("a shipped binary with no stamp", () => {
    const files = bothShipped().files.filter((path) => path !== "prebuilt/BUILD-VERSION-ai-eng-linux-x64");
    expect(packedBinaryFailures({ ...bothShipped(), files, stamps: { "darwin-arm64": `${VERSION}\n`, "linux-x64": null } })).toEqual([
      "tarball ships prebuilt/ai-eng-linux-x64 with no prebuilt/BUILD-VERSION-ai-eng-linux-x64: bytes no stamp vouches for must not travel",
    ]);
  });

  test("a target the package does not ship", () => {
    const files = [
      ...shipped().files,
      "prebuilt/ai-eng-windows-x64.exe",
      "prebuilt/BUILD-VERSION-ai-eng-windows-x64",
    ];
    expect(
      packedBinaryFailures(shipped({ files, stamps: { "darwin-arm64": `${VERSION}\n`, "windows-x64": `${VERSION}\n` } })),
    ).toEqual([
      "tarball ships prebuilt/ai-eng-windows-x64.exe: prebuilt/ carries the packing host and linux-x64 and darwin-arm64, each with its stamp",
      "tarball ships prebuilt/BUILD-VERSION-ai-eng-windows-x64: prebuilt/ carries the packing host and linux-x64 and darwin-arm64, each with its stamp",
    ]);
  });

  test("a binary with no target in its name: nothing says which machine it runs on", () => {
    const files = [...shipped().files, "prebuilt/ai-eng", "prebuilt/BUILD-VERSION-ai-eng"];
    expect(packedBinaryFailures(shipped({ files }))).toEqual([
      "tarball ships prebuilt/ai-eng: prebuilt/ carries the packing host and linux-x64 and darwin-arm64, each with its stamp",
      "tarball ships prebuilt/BUILD-VERSION-ai-eng: prebuilt/ carries the packing host and linux-x64 and darwin-arm64, each with its stamp",
    ]);
  });

  test("a dist/ entry: the 3.3.1-installs-answer-3.2.2 incident, staged", () => {
    const files = [...shipped().files, "dist/ai-eng"];
    expect(packedBinaryFailures(shipped({ files }))).toEqual([
      "tarball ships dist/ai-eng: a compiled binary must never travel beside a package.json it can outvote",
    ]);
  });

  test("a tarball over its compressed budget, and one over its unpacked budget", () => {
    expect(packedBinaryFailures(shipped({ sizeBytes: PACKED_TARBALL_BUDGET_BYTES + 1 }))).toEqual([
      `the tarball is ${megabytes(PACKED_TARBALL_BUDGET_BYTES + 1)}, over its stated ${megabytes(PACKED_TARBALL_BUDGET_BYTES)} budget`,
    ]);
    expect(packedBinaryFailures(shipped({ unpackedBytes: PACKED_UNPACKED_BUDGET_BYTES + 1 }))).toEqual([
      `the tarball unpacks to ${megabytes(PACKED_UNPACKED_BUDGET_BYTES + 1)}, over its stated ${megabytes(PACKED_UNPACKED_BUDGET_BYTES)} budget`,
    ]);
  });
});

test(
  "the package this checkout packs carries the host's binary, inside the stated budgets",
  () => {
    const inventory = dryRunInventory();
    expect(packedBinaryFailures(inventory)).toEqual([]);

    const host = hostTarget();
    if (host === null) throw new Error("this host has no release target");
    expect(inventory.files).toContain(packedExecutable({ files: inventory.files, hostTarget: host }));
    const hostStamp = inventory.stamps[host];
    expect(hostStamp?.trim()).toBe(inventory.version);
    expect(inventory.files.filter((path) => path.startsWith("prebuilt/ai-eng-"))).toEqual([
      packedExecutable({ files: inventory.files, hostTarget: host }),
    ]);
    expect(inventory.sizeBytes).toBeLessThanOrEqual(PACKED_TARBALL_BUDGET_BYTES);
    expect(inventory.unpackedBytes).toBeLessThanOrEqual(PACKED_UNPACKED_BUDGET_BYTES);
    // A package that ships no binary passes none of this: the file has to be real bytes,
    // not a name in a list.
    expect(inventory.unpackedBytes).toBeGreaterThan(PACKED_TARBALL_BUDGET_BYTES / 2);
  },
  { timeout: 180_000 },
);
