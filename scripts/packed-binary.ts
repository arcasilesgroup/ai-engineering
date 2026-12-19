// What the packed tarball is allowed to carry, and how large it may get. One place decides
// it, so the release gate (scripts/package-consumer-smoke.ts), the CI gate (`npm pack
// --dry-run` through the same module) and the tests all judge a tarball the same way.
//
// The release tarball carries two binaries, linux-x64 and darwin-arm64, each with the
// stamp that ties those bytes to this package.json. A developer `npm pack` still carries
// only the host's binary. Nothing else belongs in prebuilt/, and a dist/ entry never
// ships: a compile freezes package.json into the executable, so bytes a stamp cannot tie
// to this manifest answer a different version than the package says — the 3.3.1-installs-
// answer-3.2.2 incident. The size is a budget, not a wish: a number nobody wrote down is
// a number nobody notices doubling.
import { buildStampPath } from "../bin/ai-eng.js";

export const PACKED_BINARY_DIR = "prebuilt";

/** The targets a release tarball carries. A developer pack stages only the host;
 *  the release job is what demands both. Not the other six: every other machine
 *  runs the source, as it does today. */
export const SHIPPED_TARGETS = ["linux-x64", "darwin-arm64"] as const;

/** 128 MB of tarball. Measured 2026-12-19: darwin-arm64 is 96,177,666 bytes,
 *  linux-x64 compiled beside it is 116,172,976 bytes, and the tarball of both
 *  plus the source is 99,237,192 bytes. Raised from the one-binary budget of 64 MB. */
export const PACKED_TARBALL_BUDGET_BYTES = 128 * 1024 * 1024;
/** 256 MB unpacked. The same pack unpacks to 215,821,143 bytes. Raised from the
 *  one-binary budget of 128 MB. */
export const PACKED_UNPACKED_BUDGET_BYTES = 256 * 1024 * 1024;

const EXTRA =
  `${PACKED_BINARY_DIR}/ carries the packing host and ${SHIPPED_TARGETS.join(" and ")}, each with its stamp`;

/** The executable and the stamp one target's binary travels as. Windows artifacts
 *  keep the `.exe` Bun appends; the stamp drops it, as buildStampPath does. */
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
  /** Stamp text keyed by target. A missing key, or null, is a binary nothing vouches for. */
  stamps: Readonly<Record<string, string | null>>;
  /** The packed tarball's compressed size, as `npm pack` reports it. */
  sizeBytes: number;
  /** The same tarball unpacked on disk. */
  unpackedBytes: number;
};

/** The executable path a packed inventory actually carries for its host, `.exe` included. */
export function packedExecutable(inventory: Pick<PackedInventory, "files" | "hostTarget">): string {
  const { binary } = packedBinaryFiles(inventory.hostTarget);
  return inventory.files.includes(`${binary}.exe`) ? `${binary}.exe` : binary;
}

/** True when this target ships a binary and the hook line init wrote does not
 *  name it. Every other target runs the source, so a line that calls `ai-eng` is
 *  the line it should write; a line that resolves the command at runtime
 *  (`command -v` / `Get-Command`) has no packaged path to write. */
export function hookOmitsShippedBinary(line: string, target: string): boolean {
  if (!SHIPPED_TARGETS.some((shipped) => shipped === target)) return false;
  if (/\b(?:command\s+-v|Get-Command)\b/.test(line)) return false;
  return !line.includes(`prebuilt/ai-eng-${target}`);
}

/** The refusal the first-install probe records when a hook line on a shipped
 *  target does not name that target's packed binary. Null when every line names
 *  it, when there are no lines, or when this target does not ship. */
export function missedShippedHook(lines: readonly string[], target: string | null): { check: string; detail: string } | null {
  if (target === null) return null;
  const omitted = lines.find((line) => hookOmitsShippedBinary(line, target));
  if (omitted === undefined) return null;
  return { check: `hook lines name prebuilt/ai-eng-${target}`, detail: omitted.slice(0, 160) };
}

function binaryTarget(name: string): string | null {
  const executable = /^ai-eng-(.+)\.exe$/.exec(name);
  if (executable) return executable[1] ?? null;
  const plain = /^ai-eng-(.+)$/.exec(name);
  return plain?.[1] ?? null;
}

function stampTarget(name: string): string | null {
  return /^BUILD-VERSION-ai-eng-(.+)$/.exec(name)?.[1] ?? null;
}

function allowedTargets(hostTarget: string): Set<string> {
  return new Set([hostTarget, ...SHIPPED_TARGETS]);
}

/** Why this tarball must not be published, one line per reason; empty when it may.
 *  A developer pack (the host binary alone) passes. A release pack (both shipped
 *  targets) passes. A binary for any other target does not. */
export function packedBinaryFailures(inventory: PackedInventory): string[] {
  const failures: string[] = [];
  const files = new Set(inventory.files);
  const allowed = allowedTargets(inventory.hostTarget);
  const executable = packedExecutable(inventory);
  const present = new Map<string, string>();

  for (const path of inventory.files) {
    if (path.startsWith("dist/")) {
      failures.push(`tarball ships ${path}: a compiled binary must never travel beside a package.json it can outvote`);
    }
  }
  if (!files.has(executable)) {
    failures.push(
      `tarball ships no ${executable}: the package must carry the release binary of the host that packed it`,
    );
  }
  for (const path of inventory.files) {
    if (!path.startsWith(`${PACKED_BINARY_DIR}/`)) continue;
    const name = path.slice(PACKED_BINARY_DIR.length + 1);
    const asStamp = stampTarget(name);
    const asBinary = asStamp === null ? binaryTarget(name) : null;
    const target = asStamp ?? asBinary;
    if (target !== null && allowed.has(target) && asBinary !== null) {
      present.set(target, path);
      continue;
    }
    if (target !== null && allowed.has(target)) continue;
    failures.push(`tarball ships ${path}: ${EXTRA}`);
  }
  for (const [target, binaryPath] of present) {
    const { stamp } = packedBinaryFiles(target);
    if (!files.has(stamp)) {
      failures.push(
        `tarball ships ${binaryPath} with no ${stamp}: bytes no stamp vouches for must not travel`,
      );
      continue;
    }
    const named = inventory.stamps[target]?.trim() || "no version";
    if (named !== inventory.version) {
      failures.push(
        `${stamp} names ${named}, but the package is ${inventory.version}: the binary was built from another tree`,
      );
    }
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

/** The shipped targets a release tarball still lacks. A developer pack is allowed
 *  to lack them; the release smoke is what asks. */
export function missingShippedTargets(files: readonly string[]): string[] {
  const present = new Set(files);
  const failures: string[] = [];
  for (const target of SHIPPED_TARGETS) {
    const { binary } = packedBinaryFiles(target);
    if (present.has(binary) || present.has(`${binary}.exe`)) continue;
    failures.push(`tarball ships no ${binary}: a release carries ${SHIPPED_TARGETS.join(" and ")}`);
  }
  return failures;
}

export function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
