// Puts release binaries in the npm package. `prepack` runs it, so every `npm pack` /
// `npm publish` carries a binary compiled from the tree being packed.
//
// A developer pack stages this host's binary only. A release pack also stages
// darwin-arm64 when the package job has left the macOS build artifact in
// `release-binaries/`: that binary was already compiled, signed and attested on a
// Mac, so this script copies it and does not cross-compile a second one. The two
// names that ship live in scripts/packed-binary.ts. Every other machine runs the
// source under Bun — slower, never wrong.
//
// Why the compile is `scripts/build.ts` and not a second `bun build` invocation: one
// build entry point means one place that sweeps Bun's compile scratch, one place that
// writes the stamp, and no way for the packed binary to differ from a local `bun run
// build`. That script also rebuilds the chain bundle the binary carries.
//
// Silent on success: `prepack` runs while `npm pack --json` parses stdout.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { buildStampPath, hostTarget, targetBinaryNames } from "../bin/ai-eng.js";
import { PACKED_BINARY_DIR, SHIPPED_TARGETS } from "./packed-binary.ts";

export { PACKED_BINARY_DIR };

/** Where the release job puts the macOS build artifact before `npm pack`. Absent
 *  on a developer machine, which then ships only its own binary. */
export const RELEASE_ARTIFACT_DIR = "release-binaries";

/** Copy a shipped target's already-built binary into `prebuilt/` and restore the
 *  executable bit an artifact upload strips. The host's own binary is compiled by
 *  `stageHostBinary`, so it is not copied from here. No artifact directory means a
 *  developer pack. A directory with a missing or unstamped companion is a release
 *  that cannot ship. */
export function stageShippedCompanions(input: {
  artifactDir: string;
  prebuiltDir: string;
  version: string;
  hostTarget: string;
}): void {
  if (!existsSync(input.artifactDir)) return;
  mkdirSync(input.prebuiltDir, { recursive: true });
  for (const target of SHIPPED_TARGETS) {
    if (target === input.hostTarget) continue;
    const binaryName = `ai-eng-${target}`;
    const source = join(input.artifactDir, binaryName);
    const sourceStamp = join(input.artifactDir, `BUILD-VERSION-${binaryName}`);
    if (!existsSync(source)) {
      throw new Error(
        `pack-binary: ${input.artifactDir} has no ${binaryName}: a release stages every shipped target`,
      );
    }
    const stamp = existsSync(sourceStamp) ? readFileSync(sourceStamp, "utf8").trim() : null;
    if (stamp !== input.version) {
      throw new Error(
        `pack-binary: ${sourceStamp} names ${stamp ?? "no version"}, but package.json is ${input.version}`,
      );
    }
    const destination = join(input.prebuiltDir, binaryName);
    copyFileSync(source, destination);
    // upload-artifact stores the file mode as 0644. The packed binary has to be executable.
    chmodSync(destination, 0o755);
    copyFileSync(sourceStamp, join(input.prebuiltDir, `BUILD-VERSION-${binaryName}`));
  }
}

/** Compile the packing host's release binary into `prebuilt/`, replacing whatever a
 *  previous pack left there, then copy any shipped companion the release job staged. */
export function stageHostBinary(): void {
  const target = hostTarget();
  if (target === null) {
    throw new Error("pack-binary: this host has no release target, so the package cannot ship a binary for it");
  }
  rmSync(PACKED_BINARY_DIR, { recursive: true, force: true });
  mkdirSync(PACKED_BINARY_DIR, { recursive: true });

  // The compile's progress lands on stdout, and `npm pack --json` parses stdout, so it is
  // dropped. The build's own failures keep stderr, so a broken compile still says why.
  const compiled = spawnSync(process.execPath, ["scripts/build.ts", "--target", `bun-${target}`], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (compiled.status !== 0) {
    throw new Error(`pack-binary: the release build failed (exit ${String(compiled.status)})`);
  }

  const candidates = targetBinaryNames(target);
  const artifactName = candidates.find((name) => existsSync(join("dist", name)));
  if (artifactName === undefined) {
    throw new Error(`pack-binary: the build wrote neither ${candidates.join(" nor ")} to dist/`);
  }
  const artifactPath = join("dist", artifactName);
  const sourceStamp = buildStampPath(artifactPath);
  const version = manifestVersion();
  const stamp = existsSync(sourceStamp) ? readFileSync(sourceStamp, "utf8").trim() : null;
  if (stamp !== version) {
    throw new Error(
      `pack-binary: ${sourceStamp} names ${stamp ?? "no version"}, but package.json is ${version}: ` +
        "a binary no stamp vouches for must never travel in the package",
    );
  }

  const path = join(PACKED_BINARY_DIR, artifactName);
  copyFileSync(artifactPath, path);
  copyFileSync(sourceStamp, buildStampPath(path));
  stageShippedCompanions({
    artifactDir: RELEASE_ARTIFACT_DIR,
    prebuiltDir: PACKED_BINARY_DIR,
    version,
    hostTarget: target,
  });
}

function manifestVersion(): string {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { version?: unknown };
  if (typeof manifest.version !== "string" || manifest.version === "") {
    throw new Error("pack-binary: package.json has no version, so no stamp can vouch for the binary");
  }
  return manifest.version;
}

if (import.meta.main) stageHostBinary();
