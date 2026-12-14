// What the npm tarball may carry, as rules and then as the real package.
//
// The rules decide a release: one compiled binary, named the packing host's target,
// vouched for by the stamp beside it, inside a stated size. The last case packs this
// checkout exactly as `npm publish` would and holds the answer to them.
import { describe, expect, test } from "bun:test";
import { hostTarget } from "../bin/ai-eng.js";
import { dryRunInventory } from "../scripts/package-consumer-smoke.ts";
import {
  megabytes,
  PACKED_TARBALL_BUDGET_BYTES,
  PACKED_UNPACKED_BUDGET_BYTES,
  packedBinaryFailures,
  packedBinaryFiles,
  packedExecutable,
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
    stamp: `${VERSION}\n`,
    sizeBytes: SMALL,
    unpackedBytes: SMALL,
    ...overrides,
  };
}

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
    expect(packedBinaryFailures(shipped({ files, stamp: null }))).toEqual([
      "tarball ships prebuilt/ai-eng-darwin-arm64 with no prebuilt/BUILD-VERSION-ai-eng-darwin-arm64: bytes no stamp vouches for must not travel",
    ]);
  });

  test("a stamp from another tree: the binary was built against a different manifest", () => {
    expect(packedBinaryFailures(shipped({ stamp: "3.2.2\n" }))).toEqual([
      "prebuilt/BUILD-VERSION-ai-eng-darwin-arm64 names 3.2.2, but the package is 4.0.0: the binary was built from another tree",
    ]);
  });

  test("a second host's binary: one package carries one binary", () => {
    const files = [...shipped().files, "prebuilt/ai-eng-linux-x64"];
    expect(packedBinaryFailures(shipped({ files }))).toEqual([
      "tarball ships prebuilt/ai-eng-linux-x64 beside prebuilt/ai-eng-darwin-arm64: prebuilt/ carries one binary and its stamp, for its own host",
    ]);
  });

  test("a binary with no target in its name: nothing says which machine it runs on", () => {
    const files = [...shipped().files, "prebuilt/ai-eng", "prebuilt/BUILD-VERSION-ai-eng"];
    expect(packedBinaryFailures(shipped({ files }))).toEqual([
      "tarball ships prebuilt/ai-eng beside prebuilt/ai-eng-darwin-arm64: prebuilt/ carries one binary and its stamp, for its own host",
      "tarball ships prebuilt/BUILD-VERSION-ai-eng beside prebuilt/ai-eng-darwin-arm64: prebuilt/ carries one binary and its stamp, for its own host",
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
    expect(inventory.stamp?.trim()).toBe(inventory.version);
    expect(inventory.sizeBytes).toBeLessThanOrEqual(PACKED_TARBALL_BUDGET_BYTES);
    expect(inventory.unpackedBytes).toBeLessThanOrEqual(PACKED_UNPACKED_BUDGET_BYTES);
    // A package that ships no binary passes none of this: the file has to be real bytes,
    // not a name in a list.
    expect(inventory.unpackedBytes).toBeGreaterThan(PACKED_TARBALL_BUDGET_BYTES / 2);
  },
  { timeout: 180_000 },
);
