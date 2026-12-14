// What the packed tarball is allowed to carry, and how large it may get. One place decides
// it, so the release gate (scripts/package-consumer-smoke.ts), the CI gate (`npm pack
// --dry-run` through the same module) and the tests all judge a tarball the same way.
//
// The rule the folder exists for: the package ships exactly one compiled binary, named
// this host's target, vouched for by the stamp beside it, and never a `dist/` entry. A
// compile freezes package.json into the executable, so bytes that a stamp cannot tie to
// this manifest answer a different version than the package says — the 3.3.1-installs-
// answer-3.2.2 incident. And the size is a budget, not a wish: a package that ships a
// binary doubles its download, and a number nobody wrote down is a number nobody notices
// doubling.
import { buildStampPath } from "../bin/ai-eng.js";
import { PACKED_BINARY_DIR } from "./pack-binary.ts";

/** 64 MB of tarball: the shipped binary compresses to about 42 MB, with the source, the
 *  skills and the payload inside the same file. Raised deliberately, in a diff a reviewer
 *  sees, never by drift. */
export const PACKED_TARBALL_BUDGET_BYTES = 64 * 1024 * 1024;
/** 128 MB unpacked: the binary alone is about 94 MB. */
export const PACKED_UNPACKED_BUDGET_BYTES = 128 * 1024 * 1024;

/** The two files the package carries a binary as: the executable and its stamp. Windows
 *  artifacts keep the `.exe` Bun appends; the stamp drops it, as buildStampPath does. */
export function packedBinaryFiles(target: string): { binary: string; stamp: string } {
  const binary = `${PACKED_BINARY_DIR}/ai-eng-${target}`;
  return { binary, stamp: buildStampPath(`${binary}.exe`).split("\\").join("/") };
}

export type PackedInventory = {
  /** Every file the tarball ships, as relative POSIX paths. */
  files: string[];
  /** The target the packing host built: `resolveTarget(process.platform, process.arch)`. */
  hostTarget: string;
  /** The version in the manifest the tarball carries. */
  version: string;
  /** The stamp file's contents, or null when the tarball has no stamp. */
  stamp: string | null;
  /** The packed tarball's compressed size, as `npm pack` reports it. */
  sizeBytes: number;
  /** The same tarball unpacked on disk. */
  unpackedBytes: number;
};

/** The executable path a packed inventory actually carries, `.exe` spelling included. */
export function packedExecutable(inventory: Pick<PackedInventory, "files" | "hostTarget">): string {
  const { binary } = packedBinaryFiles(inventory.hostTarget);
  return inventory.files.includes(`${binary}.exe`) ? `${binary}.exe` : binary;
}

/** Why this tarball must not be published, one line per reason; empty when it may. */
export function packedBinaryFailures(inventory: PackedInventory): string[] {
  const failures: string[] = [];
  const files = new Set(inventory.files);
  const { binary, stamp } = packedBinaryFiles(inventory.hostTarget);
  const executable = packedExecutable(inventory);

  for (const path of inventory.files) {
    if (path.startsWith("dist/")) {
      failures.push(`tarball ships ${path}: a compiled binary must never travel beside a package.json it can outvote`);
    }
  }
  if (!files.has(executable)) {
    failures.push(`tarball ships no ${executable}: the package must carry the release binary of the host that packed it`);
  }
  for (const path of inventory.files) {
    const shipped = /^prebuilt\/(.+)$/.exec(path)?.[1];
    if (shipped === undefined || !shipped.startsWith("ai-eng-")) continue;
    if (path === executable || path === `${binary}.exe`) continue;
    failures.push(`tarball ships ${path} beside ${executable}: one package carries one binary, for its own host`);
  }
  if (!files.has(stamp)) {
    failures.push(`tarball ships ${executable} with no ${stamp}: bytes no stamp vouches for must not travel`);
  } else if (inventory.stamp?.trim() !== inventory.version) {
    failures.push(
      `${stamp} names ${inventory.stamp?.trim() || "no version"}, but the package is ${inventory.version}: ` +
        "the binary was built from another tree",
    );
  }
  if (inventory.sizeBytes > PACKED_TARBALL_BUDGET_BYTES) {
    failures.push(
      `the tarball is ${megabytes(inventory.sizeBytes)}, over its stated ${megabytes(PACKED_TARBALL_BUDGET_BYTES)} budget`,
    );
  }
  if (inventory.unpackedBytes > PACKED_UNPACKED_BUDGET_BYTES) {
    failures.push(
      `the tarball unpacks to ${megabytes(inventory.unpackedBytes)}, over its stated ${megabytes(PACKED_UNPACKED_BUDGET_BYTES)} budget`,
    );
  }
  return failures;
}

export function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
