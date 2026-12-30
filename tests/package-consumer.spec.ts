import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  packageConsumerFailures,
  runPackageConsumerSmoke,
  tarballDigestRefusal,
} from "../scripts/package-consumer-smoke.ts";

const SMOKE_SCRIPT = join(import.meta.dir, "..", "scripts", "package-consumer-smoke.ts");
const LAUNCHER = join(import.meta.dir, "..", "bin", "ai-eng.js");
const DIGEST = "0123456789abcdef".repeat(4);
const OTHER_DIGEST = "f".repeat(64);

/** A small installable tarball of this package's launcher and runtime dependencies,
 *  named as a fake release so cache tests can install it quickly. `manifest` overrides
 *  fields to shape failure cases. */
function smallPackageTarball(root: string, manifest: Record<string, unknown> = {}): string {
  const packageRoot = join(root, "package");
  const checkout = JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  const shipped: Record<string, string> = {
    "package.json": `${JSON.stringify(
      {
        name: "ai-engineering",
        version: "9.9.9",
        type: "module",
        bin: { "ai-eng": "bin/ai-eng.js" },
        dependencies: checkout.dependencies,
        ...manifest,
      },
      null,
      2,
    )}\n`,
    "src/cli.ts": 'console.log("Arcasiles AI Engineering 9.9.9");\n',
  };
  for (const [path, contents] of Object.entries(shipped)) {
    mkdirSync(dirname(join(packageRoot, path)), { recursive: true });
    writeFileSync(join(packageRoot, path), contents);
  }
  mkdirSync(join(packageRoot, "bin"), { recursive: true });
  cpSync(LAUNCHER, join(packageRoot, "bin", "ai-eng.js"));
  chmodSync(join(packageRoot, "bin", "ai-eng.js"), 0o755);
  const packed = spawnSync("tar", ["-czf", "ai-engineering-9.9.9.tgz", "package"], { cwd: root, encoding: "utf8" });
  if (packed.status !== 0) throw new Error(`tar could not pack the small package: ${packed.stderr}`);
  return join(root, "ai-engineering-9.9.9.tgz");
}

function filePathsIn(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filePathsIn(path);
    return entry.isFile() ? [path] : [];
  });
}

function bytesIn(directory: string): number {
  return filePathsIn(directory).reduce((total, path) => total + statSync(path).size, 0);
}

function cacheHolds(directory: string, content: Buffer): boolean {
  return filePathsIn(directory).some((path) => readFileSync(path).equals(content));
}

/** Runs the consumer smoke in a fresh Bun process whose home folder is `home`, so the
 *  npm and Bun caches it would write can be read without touching the person's own. */
const SMOKE_IN_HOME_RUNNER = `import { runNpmPack, runPackageConsumerSmoke } from ${JSON.stringify(pathToFileURL(SMOKE_SCRIPT).href)};
const result = await runPackageConsumerSmoke({ tarball: process.env.SMOKE_TARBALL });
const pack = runNpmPack(["--dry-run", "--json"], process.env.SMOKE_PACKAGE_ROOT);
const failedPack = runNpmPack(["--json"], process.env.SMOKE_BROKEN_PACKAGE_ROOT);
process.stdout.write(JSON.stringify({
  version: result.version,
  npmInstall: result.npmInstall,
  bunInstall: result.bunInstall,
  npmCommand: result.npmCommand,
  packStatus: pack.status,
  failedPackStatus: failedPack.status,
}));
`;

type SmokeInHomeResult = {
  version: string;
  npmInstall: { status: number | null };
  bunInstall: { status: number | null };
  npmCommand: { status: number | null; stdout: string };
  packStatus: number | null;
  failedPackStatus: number | null;
};

function isolatedHomeEnv(home: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    // Bun's runtime transpiler cache belongs to the process, not the package
    // cache; on Linux and Windows it lands in the fake home's .bun/install/cache,
    // where this test reads package caches.
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    ...extra,
  };
  // Ambient cache settings would move the caches this test reads, hiding a real leak.
  delete env.XDG_CACHE_HOME;
  delete env.NPM_CONFIG_CACHE;
  delete env.npm_config_cache;
  delete env.BUN_INSTALL_CACHE_DIR;
  return env;
}

function smokeInHome(
  home: string,
  tarball: string,
  packageRoot: string,
  brokenPackageRoot: string,
): { status: number | null; stderr: string; result?: SmokeInHomeResult } {
  const runner = join(dirname(home), "run-smoke.ts");
  writeFileSync(runner, SMOKE_IN_HOME_RUNNER);
  const run = spawnSync(process.execPath, [runner], {
    env: isolatedHomeEnv(home, {
      SMOKE_TARBALL: tarball,
      SMOKE_PACKAGE_ROOT: packageRoot,
      SMOKE_BROKEN_PACKAGE_ROOT: brokenPackageRoot,
    }),
    encoding: "utf8",
    timeout: 180_000,
  });
  return { status: run.status, stderr: run.stderr, ...(run.status === 0 ? { result: JSON.parse(run.stdout) as SmokeInHomeResult } : {}) };
}

const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("--digest: the smoke test only vouches for the tarball its digest names", () => {
  const refusalFor = (digestText: string) =>
    tarballDigestRefusal({
      tarballPath: join("packed", "ai-engineering.tgz"),
      tarballSha256: DIGEST,
      digestPath: "ai-engineering.tgz.sha256",
      digestText,
    });

  test("a sha256sum line naming this tarball with its digest is accepted, in text or binary mode", () => {
    expect(refusalFor(`${DIGEST}  ai-engineering.tgz\n`)).toBeUndefined();
    expect(refusalFor(`${DIGEST.toUpperCase()} *ai-engineering.tgz\r\n`)).toBeUndefined();
  });

  test("another digest, another file, or anything but one sha256sum line refuses", () => {
    expect(refusalFor(`${OTHER_DIGEST}  ai-engineering.tgz\n`)).toBe(
      `ai-engineering.tgz has sha256 ${DIGEST}, but ai-engineering.tgz.sha256 records ${OTHER_DIGEST}: this is not the tarball whose digest was recorded.`,
    );
    expect(refusalFor(`${DIGEST}  other.tgz\n`)).toBe(
      "ai-engineering.tgz.sha256 records the digest of other.tgz, not ai-engineering.tgz: smoke-test the tarball the digest names.",
    );
    const malformed =
      "ai-engineering.tgz.sha256 is not one sha256sum line for ai-engineering.tgz: record it with sha256sum ai-engineering.tgz > ai-engineering.tgz.sha256.";
    for (const text of ["", `${DIGEST}\n`, `${DIGEST.slice(1)}  ai-engineering.tgz\n`, `${DIGEST}  ai-engineering.tgz\n${DIGEST}  ai-engineering.tgz\n`]) {
      expect(refusalFor(text)).toBe(malformed);
    }
  });

  test("the CLI prints the tarball's sha256 and refuses a mismatched digest before installing anything", () => {
    const root = mkdtempSync(join(tmpdir(), "package-consumer-digest-"));
    scratchRoots.push(root);
    const tarball = join(root, "ai-engineering.tgz");
    writeFileSync(tarball, "not the tarball the digest names");
    const sha256 = createHash("sha256").update("not the tarball the digest names").digest("hex");
    writeFileSync(join(root, "ai-engineering.tgz.sha256"), `${OTHER_DIGEST}  ai-engineering.tgz\n`);

    const result = spawnSync(
      process.execPath,
      [SMOKE_SCRIPT, "--tarball", "ai-engineering.tgz", "--digest", "ai-engineering.tgz.sha256"],
      { cwd: root, encoding: "utf8" },
    );

    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
      status: 1,
      stdout: `sha256=${sha256}\n`,
      stderr: `✗ ai-engineering.tgz has sha256 ${sha256}, but ai-engineering.tgz.sha256 records ${OTHER_DIGEST}: this is not the tarball whose digest was recorded.\n`,
    });
  });
});

test(
  "the packed tarball installs and runs from isolated npm and Bun consumers",
  async () => {
    const result = await runPackageConsumerSmoke();
    const failures = packageConsumerFailures(result);

    expect(result.npmInstall.status).toBe(0);
    expect(result.bunInstall.status).toBe(0);
    expect(result.packedFiles).toContain("bin/ai-eng.js");
    expect(result.packedFiles).toContain("src/cli.ts");
    expect(result.packedFiles).toContain("src/version.ts");
    expect(result.packedFiles).not.toContain("scripts/build.ts");
    expect(result.npmInstalledFiles).toEqual(result.packedFiles);
    expect(result.bunInstalledFiles).toEqual(result.packedFiles);
    expect(result.npmCommand).toEqual({
      status: 0,
      stdout: `Arcasiles AI Engineering ${result.version}\n`,
      stderr: "",
      errorCode: null,
    });
    expect(result.nodeProbe.status).not.toBe(0);
    expect(result.bunOnlyCommand).toEqual({
      status: 0,
      stdout: `Arcasiles AI Engineering ${result.version}\n`,
      stderr: "",
      errorCode: null,
    });
    expect(result.runtimeDependencies).not.toContain("smol-toml");
    expect(result.tarballHashAfter).toBe(result.tarballHashBefore);
    expect(failures).toEqual([]);
  },
  { timeout: 180_000 },
);

/** A package built on purpose to be stale: its manifest says 9.9.9, the source it
 *  ships answers 9.9.9, and the compiled binary beside them still answers 3.2.2
 *  while its stamp claims 9.9.9 — the shape of an install whose binary outvoted
 *  its manifest. The tarball carries its binaries in prebuilt/, never in dist/, so
 *  the inventory gate must refuse it. Never a real release; the release gate has
 *  to refuse it all the same, which is what makes the gate worth trusting. */
function stalePackageTarball(root: string): string {
  const packageRoot = join(root, "package");
  const shipped: Record<string, string> = {
    "package.json": `${JSON.stringify(
      { name: "ai-engineering", version: "9.9.9", type: "module", bin: { "ai-eng": "bin/ai-eng.js" } },
      null,
      2,
    )}\n`,
    "src/cli.ts": 'console.log("Arcasiles AI Engineering 9.9.9");\n',
    "dist/BUILD-VERSION-ai-eng": "9.9.9\n",
    "dist/ai-eng": "#!/bin/sh\necho ai-eng 3.2.2\n",
  };
  for (const [path, contents] of Object.entries(shipped)) {
    mkdirSync(dirname(join(packageRoot, path)), { recursive: true });
    writeFileSync(join(packageRoot, path), contents);
  }
  mkdirSync(join(packageRoot, "bin"), { recursive: true });
  cpSync(LAUNCHER, join(packageRoot, "bin", "ai-eng.js"));
  for (const executable of ["bin/ai-eng.js", "dist/ai-eng"]) chmodSync(join(packageRoot, executable), 0o755);

  const tarball = join(root, "ai-engineering-9.9.9.tgz");
  const packed = spawnSync("tar", ["-czf", tarball, "-C", root, "package"], { encoding: "utf8" });
  if (packed.status !== 0) throw new Error(`tar could not pack the stale package: ${packed.stderr}`);
  return tarball;
}

test(
  "installs leave no packed build in the shared npm or Bun cache, and discard their own cache on success and failure",
  () => {
    const root = mkdtempSync(join(tmpdir(), "package-consumer-cache-"));
    scratchRoots.push(root);
    const home = join(root, "home");
    mkdirSync(home);
    const validRoot = join(root, "valid");
    const tarball = smallPackageTarball(validRoot);
    const tarballBytes = readFileSync(tarball);
    const brokenRoot = join(root, "broken");
    mkdirSync(brokenRoot, { recursive: true });
    writeFileSync(join(brokenRoot, "package.json"), "{");
    const scratchBefore = readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-package-consumer-"));
    const packCachesBefore = readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-npm-pack-cache-"));

    const valid = smokeInHome(home, tarball, join(validRoot, "package"), brokenRoot);
    expect({ status: valid.status, stderr: valid.stderr }).toEqual({ status: 0, stderr: "" });
    expect(valid.result).toMatchObject({
      version: "9.9.9",
      npmInstall: { status: 0 },
      bunInstall: { status: 0 },
      npmCommand: { status: 0, stdout: "Arcasiles AI Engineering 9.9.9\n" },
      packStatus: 0,
    });
    expect(valid.result?.failedPackStatus).not.toBe(0);

    expect(bytesIn(join(home, ".npm", "_cacache"))).toBe(0);
    expect(bytesIn(join(home, ".bun", "install", "cache"))).toBe(0);
    const sharedCaches = join(home, ".cache", "ai-engineering");
    expect(bytesIn(join(sharedCaches, "npm-dependencies", "_cacache"))).toBeGreaterThan(0);
    expect(bytesIn(join(sharedCaches, "bun-dependencies"))).toBeGreaterThan(0);
    expect(cacheHolds(sharedCaches, tarballBytes)).toBe(false);
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-package-consumer-"))).toEqual(scratchBefore);
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-npm-pack-cache-"))).toEqual(packCachesBefore);

    const failingRoot = join(root, "failing");
    const failingTarball = smallPackageTarball(failingRoot, { name: "Bad Name" });
    const failed = smokeInHome(home, failingTarball, join(failingRoot, "package"), brokenRoot);
    expect(failed.status).not.toBe(0);
    expect(bytesIn(join(home, ".npm", "_cacache"))).toBe(0);
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-package-consumer-"))).toEqual(scratchBefore);
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ai-eng-npm-pack-cache-"))).toEqual(packCachesBefore);
  },
  { timeout: 180_000 },
);

// A shell-script binary only executes on a POSIX kernel; the Windows shim path is
// covered by the fresh-install case, which the same version assertion guards.
test.skipIf(process.platform === "win32")(
  "the release gate refuses a tarball that carries a compiled binary beside its manifest",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "package-consumer-stale-"));
    scratchRoots.push(root);

    const result = await runPackageConsumerSmoke({ tarball: stalePackageTarball(root) });
    const failures = packageConsumerFailures(result);

    expect(result.version).toBe("9.9.9");
    // The shipped source answers the manifest version: what ran is the code the
    // tarball declares, not the binary planted beside it.
    expect(result.npmCommand.stdout).toBe("Arcasiles AI Engineering 9.9.9\n");
    const shippedBinaryRefusal = (path: string) =>
      `tarball ships ${path}: a compiled binary must never travel beside a package.json it can outvote`;
    expect(failures.filter((failure) => failure.startsWith("tarball ships dist/"))).toEqual([
      shippedBinaryRefusal("dist/BUILD-VERSION-ai-eng"),
      shippedBinaryRefusal("dist/ai-eng"),
    ]);
    expect(failures).not.toContain("npm consumer command did not return the exact version output and status");
  },
  { timeout: 120_000 },
);
