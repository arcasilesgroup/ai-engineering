import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hostTarget } from "../bin/ai-eng.js";
import { PRODUCT_NAME } from "../src/version.ts";
import { missingShippedTargets, packedBinaryFailures, packedBinaryFiles, type PackedInventory } from "./packed-binary.ts";

type CommandResult = {
  status: number | null;
  stdout: string;
  stderr: string;
  errorCode: string | null;
};

type PackageConsumerResult = {
  version: string;
  hostTarget: string;
  packedFiles: string[];
  tarballBytes: number;
  unpackedBytes: number;
  stamps: Record<string, string | null>;
  npmInstalledFiles: string[];
  bunInstalledFiles: string[];
  npmInstall: CommandResult;
  bunInstall: CommandResult;
  npmCommand: CommandResult;
  bunOnlyCommand: CommandResult;
  staleDistCommand: CommandResult;
  nodeProbe: CommandResult;
  runtimeDependencies: string[];
  tarballHashBefore: string;
  tarballHashAfter: string;
};

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REQUIRED_PACKED_FILES = [
  "package.json",
  "bin/ai-eng.js",
  "src/cli.ts",
  "src/version.ts",
  "skills/ai-verify/SKILL.md",
];
const FORBIDDEN_PACKED_FILES = ["scripts/build.ts"];

type RuntimeManifest = { dependencies?: Record<string, string> };

/** The runtime dependency specs (`name@version`) a manifest declares, sorted by name. */
function runtimeDependencySpecs(manifest: RuntimeManifest): string[] {
  return Object.entries(manifest.dependencies ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, version]) => `${name}@${version}`);
}

/** The runtime dependency specs the packed tarball itself declares: the manifest that
 *  travels with the build is the one whose dependencies npm and Bun install. */
export function tarballDependencySpecs(tarballPath: string): string[] {
  const extracted = runCommand(
    "tar",
    ["-x", "-z", "-O", "-f", "-", "package/package.json"],
    PACKAGE_ROOT,
    process.env,
    readFileSync(tarballPath),
  );
  requireCommandSuccess("tar manifest read", extracted);
  return runtimeDependencySpecs(JSON.parse(extracted.stdout) as RuntimeManifest);
}

type DependencyCache = { directory: string; manifest: string };

/** Where ordinary registry packages stay between runs. The build being installed is
 *  never written here: it goes in a per-run cache thrown away with the run's scratch
 *  folder. Without this shared copy, every run would download its dependencies again. */
function sharedDependencyCache(folder: "npm-dependencies" | "bun-dependencies"): DependencyCache {
  const cacheHome = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
  const directory = join(cacheHome, "ai-engineering", folder);
  return { directory, manifest: `${directory}.specs` };
}

/** True when the shared cache was filled for this exact dependency set. */
function hasSharedDependencies(cache: DependencyCache, dependencySpecs: readonly string[]): boolean {
  return (
    existsSync(cache.directory) &&
    existsSync(cache.manifest) &&
    readFileSync(cache.manifest, "utf8") === dependencySpecs.join("\n")
  );
}

/** Fill the shared npm cache with the ordinary packages a dependency-only install
 *  resolves. Nothing from the packed build enters it. */
function warmNpmDependencyCache(dependencySpecs: readonly string[], scratchRoot: string): string {
  const cache = sharedDependencyCache("npm-dependencies");
  if (hasSharedDependencies(cache, dependencySpecs)) return cache.directory;
  const installerRoot = join(scratchRoot, "npm-dependency-install");
  mkdirSync(installerRoot, { recursive: true });
  writeFileSync(join(installerRoot, "package.json"), '{"name":"ai-engineering-dependency-cache","private":true}\n');
  const install = runCommand(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", "--cache", cache.directory, ...dependencySpecs],
    installerRoot,
  );
  requireCommandSuccess("npm dependency cache install", install);
  mkdirSync(dirname(cache.manifest), { recursive: true });
  writeFileSync(cache.manifest, dependencySpecs.join("\n"));
  return cache.directory;
}

/** An npm cache for one install run. Ordinary packages are seeded from the shared
 *  cache; the packed build lands only here, inside the run's scratch folder, so it is
 *  deleted with that folder on success and on failure alike. */
export function isolatedNpmCache(dependencySpecs: readonly string[], scratchRoot: string): string {
  const runCache = join(scratchRoot, "npm-cache");
  mkdirSync(runCache, { recursive: true });
  if (dependencySpecs.length === 0) return runCache;
  const sharedContent = join(warmNpmDependencyCache(dependencySpecs, scratchRoot), "_cacache");
  if (existsSync(sharedContent)) cpSync(sharedContent, join(runCache, "_cacache"), { recursive: true });
  return runCache;
}

/** Bun's cache for one install run, isolated the same way: the shared cache holds the
 *  ordinary packages and the run's copy takes the packed build with it when it goes. */
function isolatedBunCache(dependencySpecs: readonly string[], scratchRoot: string): string {
  const runCache = join(scratchRoot, "bun-cache");
  if (dependencySpecs.length === 0) {
    mkdirSync(runCache, { recursive: true });
    return runCache;
  }
  const cache = sharedDependencyCache("bun-dependencies");
  if (!hasSharedDependencies(cache, dependencySpecs)) {
    const installerRoot = join(scratchRoot, "bun-dependency-install");
    mkdirSync(installerRoot, { recursive: true });
    writeFileSync(join(installerRoot, "package.json"), '{"name":"ai-engineering-dependency-cache","private":true}\n');
    const install = runCommand(
      process.execPath,
      ["add", "--cache-dir", cache.directory, "--ignore-scripts", ...dependencySpecs],
      installerRoot,
    );
    requireCommandSuccess("Bun dependency cache install", install);
    mkdirSync(dirname(cache.manifest), { recursive: true });
    writeFileSync(cache.manifest, dependencySpecs.join("\n"));
  }
  if (existsSync(cache.directory)) cpSync(cache.directory, runCache, { recursive: true });
  else mkdirSync(runCache, { recursive: true });
  return runCache;
}

/** Run `npm pack` with a cache that never touches the user's shared npm cache: npm
 *  writes to its cache even for a dry run that only reports what would ship.
 *  The throwaway cache goes when the command returns, on failure too. */
export function runNpmPack(args: string[], cwd: string): CommandResult {
  const throwawayCache = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-npm-pack-cache-"));
  try {
    return runCommand("npm", ["pack", ...args, "--cache", throwawayCache], cwd);
  } finally {
    rmSync(throwawayCache, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

/** npm and npm's `.cmd` shims are batch files on Windows, which only run
 *  through cmd.exe. With `shell`, the command line is joined unquoted, so every
 *  path is quoted here: a temp path with a space must stay one argument. A bare
 *  name stays unquoted: cmd.exe expands `%~dp0` of a quoted bare `"npm"` to the
 *  working directory, and npm.cmd then looks for `node_modules/npm` there. */
function needsWindowsShell(command: string): boolean {
  return process.platform === "win32" && (command === "npm" || command.endsWith(".cmd"));
}

export function runCommand(
  command: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
  input?: Buffer,
): CommandResult {
  const isShell = needsWindowsShell(command);
  const quote = (part: string) => (isShell ? `"${part}"` : part);
  const isBareName = !/[\\/]/.test(command);
  const result = spawnSync(isBareName ? command : quote(command), args.map(quote), {
    cwd,
    env,
    input,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
    shell: isShell,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    errorCode: errorCodeOf(result.error),
  };
}

/** spawnSync's error carries the failure's `code` (ENOENT, ETIMEDOUT); a bare Error does not. */
function errorCodeOf(error: Error | undefined): string | null {
  if (error === undefined) return null;
  return "code" in error && typeof error.code === "string" ? error.code : null;
}

function requireCommandSuccess(label: string, result: CommandResult): void {
  if (result.status === 0) return;
  throw new Error(
    `${label} failed (status ${result.status ?? result.errorCode ?? "unknown"}).\n` +
      `${result.stderr || result.stdout}`,
  );
}

// Bun (>= 1.4.4) stamps an installed package with its own cache marker; it is the
// installer's metadata, not a file the tarball shipped.
const INSTALLER_METADATA = new Set([".bun-tag"]);

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(path).map((child) => join(entry.name, child));
    return [entry.name];
  }).map((path) => path.split(sep).join("/")).sort();
}

function listInstalledFiles(packageRoot: string): string[] {
  return listFiles(packageRoot).filter((path) => !INSTALLER_METADATA.has(path));
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** The bytes an installed package occupies, which is what a consumer downloads and unpacks. */
function installedBytes(packageRoot: string): number {
  return listFiles(packageRoot).reduce((total, path) => total + statSync(join(packageRoot, path)).size, 0);
}

/** Stamp text for every prebuilt binary the file list names. A missing stamp file is
 *  null: unknown provenance, the reason packedBinaryFailures refuses it. */
function stampsFrom(packageRoot: string, files: readonly string[]): Record<string, string | null> {
  const stamps: Record<string, string | null> = {};
  for (const file of files) {
    if (!file.startsWith("prebuilt/ai-eng-")) continue;
    const target = file.slice("prebuilt/ai-eng-".length).replace(/\.exe$/, "");
    if (target === "") continue;
    try {
      stamps[target] = readFileSync(join(packageRoot, packedBinaryFiles(target).stamp), "utf8");
    } catch {
      stamps[target] = null;
    }
  }
  return stamps;
}

function createBunOnlyPath(directory: string): string {
  const binDirectory = join(directory, "bin");
  mkdirSync(binDirectory);
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  const bunPath = join(binDirectory, bunName);
  if (process.platform === "win32") copyFileSync(process.execPath, bunPath);
  else symlinkSync(process.execPath, bunPath);
  return binDirectory;
}

function packSummary(output: string): { filename: string; files: string[] } {
  const summaries = JSON.parse(output) as Array<{
    filename?: string;
    files?: Array<{ path?: string }>;
  }>;
  const summary = summaries[0];
  if (!summary?.filename || !summary.files) {
    throw new Error("npm pack did not return a tarball filename and file inventory.");
  }
  const files = summary.files.map((file) => file.path);
  if (files.some((path) => !path)) throw new Error("npm pack returned a file without a path.");
  return { filename: summary.filename, files: (files as string[]).sort() };
}

function packTarball(packDirectory: string): { tarballPath: string; files: string[] } {
  const pack = runNpmPack(["--json", "--pack-destination", packDirectory], PACKAGE_ROOT);
  requireCommandSuccess("npm pack", pack);
  const packed = packSummary(pack.stdout);
  return { tarballPath: join(packDirectory, packed.filename), files: packed.files };
}

/** An already-packed tarball's file inventory, in the `npm pack --json` shape:
 *  npm roots every entry under `package/`, and directories are not files. The
 *  archive goes in on stdin: GNU tar reads `C:\...` as a remote host, while
 *  every tar reads `-` the same way. */
function tarballFiles(tarballPath: string): string[] {
  const listing = runCommand("tar", ["-tzf", "-"], PACKAGE_ROOT, process.env, readFileSync(tarballPath));
  requireCommandSuccess("tar listing", listing);
  return listing.stdout
    .split(/\r?\n/)
    .filter((entry) => entry !== "" && !entry.endsWith("/"))
    .map((entry) => entry.replace(/^package\//, ""))
    .sort();
}

/** The incident, replayed on an installation that really exists: a dist/ from
 *  another build left inside the installed package — what an upgrade that keeps
 *  files, a copied artifact or a stray compile leaves behind. `bin/ai-eng.js`
 *  must ignore it: a binary beside a package.json cannot be allowed to outvote
 *  the manifest, or every command answers an older version while installs claim
 *  the newer one. The stamp names the installed version, so the drill proves the
 *  launcher ignores dist/ by layout rather than because the numbers happen to
 *  disagree. Returns what the installed command answers with it planted. */
function plantStaleDistAndAskAgain(
  consumerRoot: string,
  packageRoot: string,
  installedVersion: string,
): CommandResult {
  const dist = join(packageRoot, "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "BUILD-VERSION-ai-eng"), `${installedVersion}\n`);
  writeFileSync(join(dist, "ai-eng"), "#!/bin/sh\necho ai-eng 0.0.0\n");
  // Windows has no mode bits and no shebang: the file is planted, never run.
  if (process.platform !== "win32") chmodSync(join(dist, "ai-eng"), 0o755);
  return runCommand(installedCommandPath(consumerRoot, "npm"), ["--version"], consumerRoot);
}

function installPath(consumerRoot: string): string {
  return join(consumerRoot, "node_modules", "ai-engineering");
}

/** The command each package manager links. On Windows npm's cmd-shim writes
 *  `ai-eng.cmd` and Bun writes an `ai-eng.exe` shim; both read the launcher's
 *  `#!/usr/bin/env bun` and start it with the bun on PATH. */
function installedCommandPath(consumerRoot: string, manager: "npm" | "bun"): string {
  const windowsName = manager === "npm" ? "ai-eng.cmd" : "ai-eng.exe";
  return join(consumerRoot, "node_modules", ".bin", process.platform === "win32" ? windowsName : "ai-eng");
}

/** Without a tarball, packs this checkout; with one, smoke-tests that exact
 *  file so a release can verify what it is about to publish. */
export async function runPackageConsumerSmoke(
  options: { tarball?: string } = {},
): Promise<PackageConsumerResult> {
  // Outside the checkout, so module resolution in a consumer can never walk up
  // into the repo's node_modules, and an aborted run leaves nothing in the tree.
  // realpath: macOS hands out /var/... for what is really /private/var/....
  const smokeRoot = mkdtempSync(join(realpathSync(tmpdir()), "ai-eng-package-consumer-"));
  const packDirectory = join(smokeRoot, "packed");
  const npmConsumer = join(smokeRoot, "npm-consumer");
  const bunConsumer = join(smokeRoot, "bun-consumer");
  mkdirSync(packDirectory, { recursive: true });
  mkdirSync(npmConsumer);
  mkdirSync(bunConsumer);

  try {
    const packed = options.tarball
      ? { tarballPath: resolve(options.tarball), files: tarballFiles(resolve(options.tarball)) }
      : packTarball(packDirectory);
    const { tarballPath } = packed;
    const tarballHashBefore = sha256File(tarballPath);
    const dependencySpecs = options.tarball
      ? tarballDependencySpecs(tarballPath)
      : runtimeDependencySpecs(JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as RuntimeManifest);
    const npmCache = isolatedNpmCache(dependencySpecs, smokeRoot);
    const bunCache = isolatedBunCache(dependencySpecs, smokeRoot);

    writeFileSync(join(npmConsumer, "package.json"), '{"name":"npm-consumer","private":true}\n');
    writeFileSync(join(bunConsumer, "package.json"), '{"name":"bun-consumer","private":true}\n');
    const npmInstall = runCommand(
      "npm",
      ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--cache", npmCache, "--prefer-offline", tarballPath],
      npmConsumer,
    );
    requireCommandSuccess("npm consumer install", npmInstall);

    const bunInstall = runCommand(process.execPath, ["add", "--cache-dir", bunCache, tarballPath], bunConsumer);
    requireCommandSuccess("Bun consumer install", bunInstall);

    const npmPackageRoot = installPath(npmConsumer);
    const bunPackageRoot = installPath(bunConsumer);
    const npmManifest = JSON.parse(readFileSync(join(npmPackageRoot, "package.json"), "utf8")) as {
      version: string;
      dependencies?: Record<string, string>;
    };
    const bunManifest = JSON.parse(readFileSync(join(bunPackageRoot, "package.json"), "utf8")) as {
      version: string;
    };
    const npmCommand = runCommand(
      installedCommandPath(npmConsumer, "npm"),
      ["--version"],
      npmConsumer,
    );

    const bunOnlyDirectory = createBunOnlyPath(smokeRoot);
    const bunOnlyEnvironment = { ...process.env, PATH: bunOnlyDirectory };
    const nodeProbe = runCommand("node", ["--version"], bunConsumer, bunOnlyEnvironment);
    const bunOnlyCommand = runCommand(
      installedCommandPath(bunConsumer, "bun"),
      ["--version"],
      bunConsumer,
      bunOnlyEnvironment,
    );
    // Inventories before the drill below plants a dist/ in the installed package.
    const npmInstalledFiles = listInstalledFiles(npmPackageRoot);
    const bunInstalledFiles = listInstalledFiles(bunPackageRoot);
    const staleDistCommand = plantStaleDistAndAskAgain(npmConsumer, npmPackageRoot, npmManifest.version);
    const tarballHashAfter = sha256File(tarballPath);

    if (bunManifest.version !== npmManifest.version) {
      throw new Error("npm and Bun consumers installed different package versions.");
    }
    const host = hostTarget();
    if (host === null) {
      throw new Error("this host has no release target, so the package could not carry a binary for it");
    }

    return {
      version: npmManifest.version,
      hostTarget: host,
      packedFiles: packed.files,
      tarballBytes: statSync(tarballPath).size,
      unpackedBytes: installedBytes(npmPackageRoot),
      stamps: stampsFrom(npmPackageRoot, packed.files),
      npmInstalledFiles,
      bunInstalledFiles,
      npmInstall,
      bunInstall,
      npmCommand,
      bunOnlyCommand,
      staleDistCommand,
      nodeProbe,
      runtimeDependencies: Object.keys(npmManifest.dependencies ?? {}).sort(),
      tarballHashBefore,
      tarballHashAfter,
    };
  } finally {
    // Windows can hold a just-exited installer's handle for a moment (EBUSY).
    rmSync(smokeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

/** The tarball's binary rules, in the shape packed-binary.ts judges. */
function inventoryOf(result: PackageConsumerResult): PackedInventory {
  return {
    files: result.packedFiles,
    hostTarget: result.hostTarget,
    version: result.version,
    stamps: result.stamps,
    sizeBytes: result.tarballBytes,
    unpackedBytes: result.unpackedBytes,
  };
}

/** `npm pack --dry-run --json` reports the inventory and the size npm would ship, running
 *  `prepack` first — the whole package gate without writing or installing a tarball. */
export function dryRunInventory(): PackedInventory {
  const host = hostTarget();
  if (host === null) throw new Error("this host has no release target, so no binary can be packed for it");
  const pack = runNpmPack(["--dry-run", "--json"], PACKAGE_ROOT);
  requireCommandSuccess("npm pack --dry-run", pack);
  const [summary] = JSON.parse(pack.stdout) as Array<{
    size?: number;
    unpackedSize?: number;
    files?: Array<{ path?: string }>;
  }>;
  if (summary?.size === undefined || summary.unpackedSize === undefined || summary.files === undefined) {
    throw new Error("npm pack --dry-run did not report a size and a file inventory");
  }
  const { version } = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as { version: string };
  const files = summary.files.flatMap((file) => (file.path === undefined ? [] : [file.path])).sort();
  return {
    files,
    hostTarget: host,
    version,
    stamps: stampsFrom(PACKAGE_ROOT, files),
    sizeBytes: summary.size,
    unpackedBytes: summary.unpackedSize,
  };
}

export function packageConsumerFailures(result: PackageConsumerResult): string[] {
  const failures: string[] = [];
  const expectedOutput = `${PRODUCT_NAME} ${result.version}\n`;
  const packedFiles = new Set(result.packedFiles);

  for (const requiredFile of REQUIRED_PACKED_FILES) {
    if (!packedFiles.has(requiredFile)) failures.push(`tarball is missing ${requiredFile}`);
  }
  for (const forbiddenFile of FORBIDDEN_PACKED_FILES) {
    if (packedFiles.has(forbiddenFile)) failures.push(`tarball unexpectedly contains ${forbiddenFile}`);
  }
  // A compile freezes the package.json it read into the executable, so a dist/
  // in the tarball is a version claim that can disagree with the manifest beside
  // it — the 3.3.1-installs-answer-3.2.2 incident. packed-binary.ts decides which
  // binaries prebuilt/ may name: the host's, or the host's and the other shipped
  // target, each with its stamp.
  failures.push(...packedBinaryFailures(inventoryOf(result)));
  if (JSON.stringify(result.npmInstalledFiles) !== JSON.stringify(result.packedFiles)) {
    failures.push("npm consumer files do not exactly match the packed tarball inventory");
  }
  if (JSON.stringify(result.bunInstalledFiles) !== JSON.stringify(result.packedFiles)) {
    failures.push("Bun consumer files do not exactly match the packed tarball inventory");
  }
  if (result.npmCommand.status !== 0 || result.npmCommand.stdout !== expectedOutput || result.npmCommand.stderr !== "") {
    failures.push("npm consumer command did not return the exact version output and status");
  }
  if (
    result.bunOnlyCommand.status !== 0 ||
    result.bunOnlyCommand.stdout !== expectedOutput ||
    result.bunOnlyCommand.stderr !== ""
  ) {
    failures.push("Bun-only consumer command did not return the exact version output and status");
  }
  if (
    result.staleDistCommand.status !== 0 ||
    result.staleDistCommand.stdout !== expectedOutput ||
    result.staleDistCommand.stderr !== ""
  ) {
    failures.push("a dist/ planted in the installed package changed the version the command answers");
  }
  if (result.nodeProbe.status === 0) failures.push("Node was available on the Bun-only PATH");
  if (result.runtimeDependencies.includes("smol-toml")) {
    failures.push("the packed package declares smol-toml as a runtime dependency");
  }
  if (result.tarballHashBefore !== result.tarballHashAfter) {
    failures.push("the packed tarball changed during consumer installation");
  }
  return failures;
}

/** Why `digestText` (one `sha256sum` line) does not vouch for the tarball, or undefined
 *  when it names this tarball with exactly this digest. */
export function tarballDigestRefusal(options: {
  tarballPath: string;
  tarballSha256: string;
  digestPath: string;
  digestText: string;
}): string | undefined {
  const { tarballPath, tarballSha256, digestPath, digestText } = options;
  const name = basename(tarballPath);
  const lines = digestText.split(/\r?\n/).filter((line) => line.trim() !== "");
  const match = lines.length === 1 ? /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(lines[0] ?? "") : null;
  const [, recorded, listed] = match ?? [];
  if (recorded === undefined || listed === undefined) {
    return `${digestPath} is not one sha256sum line for ${name}: record it with sha256sum ${name} > ${digestPath}.`;
  }
  if (listed !== name) return `${digestPath} records the digest of ${listed}, not ${name}: smoke-test the tarball the digest names.`;
  if (recorded.toLowerCase() !== tarballSha256) {
    return `${name} has sha256 ${tarballSha256}, but ${digestPath} records ${recorded.toLowerCase()}: this is not the tarball whose digest was recorded.`;
  }
  return undefined;
}

async function main(): Promise<void> {
  const fail = (message: string) => {
    process.stderr.write(`✗ ${message}\n`);
    process.exitCode = 1;
  };
  try {
    const { values } = parseArgs({ options: { tarball: { type: "string" }, digest: { type: "string" } } });
    const { tarball, digest } = values;
    if (digest !== undefined && tarball === undefined) {
      fail("--digest checks a tarball: usage: bun scripts/package-consumer-smoke.ts [--tarball <file.tgz> [--digest <file.sha256>]]");
      return;
    }
    const tarballSha256 = tarball === undefined ? undefined : sha256File(resolve(tarball));
    if (tarball !== undefined && tarballSha256 !== undefined) {
      process.stdout.write(`sha256=${tarballSha256}\n`);
      if (digest !== undefined) {
        let digestText: string;
        try {
          digestText = readFileSync(digest, "utf8");
        } catch {
          fail(`${digest} could not be read: record the tarball's digest with sha256sum before smoke-testing it.`);
          return;
        }
        const refusal = tarballDigestRefusal({ tarballPath: tarball, tarballSha256, digestPath: digest, digestText });
        if (refusal !== undefined) {
          fail(refusal);
          return;
        }
      }
    }
    const result = await runPackageConsumerSmoke(tarball === undefined ? {} : { tarball });
    const failures = packageConsumerFailures(result);
    // The release job smoke-tests a tarball it was given. That tarball has to
    // carry both shipped targets; a developer pack of this checkout does not.
    if (tarball !== undefined) failures.push(...missingShippedTargets(result.packedFiles));
    if (tarballSha256 !== undefined && result.tarballHashBefore !== tarballSha256) {
      failures.push("the tarball changed between its digest check and the consumer installation");
    }
    if (failures.length > 0) {
      for (const failure of failures) fail(failure);
      return;
    }
    process.stdout.write(`Package consumer smoke passed for ai-engineering ${result.version}.\n`);
  } catch (error: unknown) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  void main();
}
