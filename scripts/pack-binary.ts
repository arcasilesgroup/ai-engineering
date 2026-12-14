// Puts the release binary in the npm package: `prebuilt/ai-eng-<target>` plus the build
// stamp that ties those bytes to this package.json. `prepack` runs it, so every
// `npm pack` / `npm publish` carries a binary compiled from the tree being packed.
//
// Why the packing host's target, and not all eight: the tarball would carry eight 90 MB
// executables for eight machines, and the launcher needs a name it can trust. A binary
// named `<target>` can only be run on that target, so a machine whose target is not the
// packed one runs the TypeScript source under Bun exactly as it does today — slower,
// never wrong. The eight release assets stay the tier-1 install route (design 16.3);
// this is what makes the npm package's hook fast where it can be.
//
// Why the compile is `scripts/build.ts` and not a second `bun build` invocation: one
// build entry point means one place that sweeps Bun's compile scratch, one place that
// writes the stamp, and no way for the packed binary to differ from a local `bun run
// build`. That script also rebuilds the chain bundle the binary carries.
//
// Silent on success: `prepack` runs while `npm pack --json` parses stdout.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { buildStampPath, hostTarget, targetBinaryNames } from "../bin/ai-eng.js";

export const PACKED_BINARY_DIR = "prebuilt";

const IS_VERBOSE = process.env["AI_ENG_PACK_VERBOSE"] === "1";

export type StagedBinary = { path: string; stampPath: string; bytes: number; target: string };

/** Compile the packing host's release binary into `prebuilt/`, replacing whatever a
 *  previous pack left there: one binary ships, and a second file in the folder would be
 *  a binary for another machine travelling inside this package. */
export function stageHostBinary(): StagedBinary {
  const target = hostTarget();
  if (target === null) {
    throw new Error("pack-binary: this host has no release target, so the package cannot ship a binary for it");
  }
  note(`target=${target}`);
  rmSync(PACKED_BINARY_DIR, { recursive: true, force: true });
  mkdirSync(PACKED_BINARY_DIR, { recursive: true });

  // The compile's progress lands on stdout, and `npm pack --json` parses stdout: it is
  // forwarded only when someone asked to watch, and never mixed into the pack's answer.
  // The build's own failures keep stderr, so a broken compile still says why.
  const compiled = spawnSync(process.execPath, ["scripts/build.ts", "--target", `bun-${target}`], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (IS_VERBOSE && compiled.stdout !== null) process.stderr.write(compiled.stdout.toString());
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
  const stampPath = buildStampPath(path);
  copyFileSync(artifactPath, path);
  copyFileSync(sourceStamp, stampPath);
  return { path, stampPath, bytes: statSync(path).size, target };
}

function manifestVersion(): string {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { version?: unknown };
  if (typeof manifest.version !== "string" || manifest.version === "") {
    throw new Error("pack-binary: package.json has no version, so no stamp can vouch for the binary");
  }
  return manifest.version;
}

/** One line per decision when someone is watching; nothing under `npm pack`. */
function note(line: string): void {
  if (IS_VERBOSE) process.stderr.write(`pack-binary: ${line}\n`);
}

if (import.meta.main) {
  const staged = stageHostBinary();
  note(`${staged.path} (${(staged.bytes / 1024 / 1024).toFixed(1)} MB) vouched by ${staged.stampPath}`);
}
