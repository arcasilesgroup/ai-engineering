// The npm contract for a package that ships linux-x64 and darwin-arm64, and the source beside them.
// The eight `ai-engineering-<target>` optionalDependencies that shipped through 2.5.0
// never existed on the registry: OIDC trusted publishing cannot create a package (npm:
// "Package must exist"), so their publish always died with ENEEDAUTH, every release failed
// at `release.yml:245`, and every install warned 404. So the binary travels inside this
// package (prebuilt/, linux-x64 and darwin-arm64) and engines.bun stays the requirement a
// machine of another target needs to run the source — the v0.13.0 requires-python contract,
// in npm terms.
import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { runCommand } from "../scripts/package-consumer-smoke.ts";

const root = join(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  bin?: Record<string, string>;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  engines?: { bun?: string };
  files?: string[];
  scripts?: Record<string, string>;
};

/** The files npm would pack below a folder. `.DS_Store` is on npm's always-ignored list, so
 *  one Finder left in a macOS checkout is never shipped and must not be expected. */
function filesBelow(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.name === ".DS_Store") return [];
    return entry.isDirectory() ? filesBelow(path) : [path];
  });
}

let packedFilesCache: string[] | undefined;

function packedFiles(): string[] {
  if (packedFilesCache) return packedFilesCache;

  // runCommand runs npm through cmd.exe on Windows, where npm is npm.cmd.
  const result = runCommand("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], root);
  if (result.status !== 0) {
    throw new Error(`npm pack dry run failed (${result.status ?? result.errorCode}): ${result.stderr}`);
  }

  const packResults = JSON.parse(result.stdout) as Array<{ files: Array<{ path: string }> }>;
  if (packResults.length !== 1) throw new Error(`Expected one npm pack result, got ${packResults.length}`);
  packedFilesCache = packResults[0]!.files.map(({ path }) => path).sort();
  return packedFilesCache;
}

function repositoryPaths(paths: string[]): string[] {
  return paths.map((path) => relative(root, path).split(sep).join("/")).sort();
}

test("the manifest declares the Bun executable and exact runtime contract", () => {
  expect(pkg.bin).toEqual({ "ai-eng": "bin/ai-eng.js" });
  expect(pkg.engines).toEqual({ bun: ">=1.4.4" });
  expect(pkg.dependencies).toEqual({
    "@arcasiles/engineering-rules": "1.0.0",
    "@clack/prompts": "1.7.0",
    "fast-wrap-ansi": "0.2.2",
  });
  expect(pkg.files).toEqual([
    "bin",
    "src",
    "prebuilt",
    "skills",
    "agents",
    "generated",
    "templates",
    "NOTICE.md",
    "THIRD-PARTY-NOTICES.md",
    "CHANGELOG.md",
  ]);
});

// The web floor is a separate package on purpose: `ai-eng` carries three runtime
// dependencies and a p95 of a few milliseconds, and a browser engine inside it would
// charge every Go, Rust and Python repository for a check about the web. Two oracles hold
// that: the import graph the bundler resolves from every src file, and the artifact the
// bundler emits. The first names the file that reached for the engine; the second proves
// nothing reached for it, including through a module outside src.
test("the governor's import graph holds no browser engine: every src file is scanned", () => {
  const scanner = new Bun.Transpiler({ loader: "ts" });
  const offenders = filesBelow(join(root, "src"))
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) =>
      scanner
        // The bundler accepts a shebang in a module it is pointed at; the scanner wants
        // source, so the line is commented out rather than dropped from the walk.
        .scanImports(readFileSync(file, "utf8").replace(/^#!/, "//"))
        .map((record) => record.path)
        .filter((path) => /^(?:playwright-core|axe-core|@arcasiles\/web-quality)(?:\/|$)/.test(path))
        .map((path) => `${relative(root, file).split(sep).join("/")} imports ${path}`),
    );
  expect(offenders).toEqual([]);
});

// The engine is a dev dependency, so it would resolve and bundle silently if a src file
// imported it; these strings are what it would bring into the shipped artifact.
test("the governor ships no browser engine: the bundle it builds carries none of the floor's code", () => {
  const out = mkdtempSync(join(tmpdir(), "ai-eng-bundle-"));
  try {
    const built = spawnSync(
      process.execPath,
      ["build", join(root, "src", "cli.ts"), "--target=bun", "--format=esm", `--outdir=${out}`],
      { encoding: "utf8" },
    );
    expect(built.status).toBe(0);
    const bundle = readdirSync(out)
      .map((name) => readFileSync(join(out, name), "utf8"))
      .join("\n");
    // The control: the bundle really is the governor, so the absence below means something.
    expect(bundle).toContain("ai-eng");
    expect(bundle).not.toContain("chromium");
    expect(bundle).not.toContain("axe.min.js");
    expect(bundle).not.toContain("__webFloorVitals");
    expect(bundle).not.toContain("Google Chrome was not found");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the package declares no optional platform dependencies", () => {
  expect(pkg.optionalDependencies).toBeUndefined();
});

test("the platform-package scripts are gone with the scheme", () => {
  expect(existsSync(join(root, "scripts", "build-platform-package.ts"))).toBe(false);
  expect(existsSync(join(root, "scripts", "set-platform-deps.ts"))).toBe(false);
});

test("npm's packed runtime includes every launcher, source, and embedded asset file", () => {
  const files = packedFiles();
  const expectedRuntimeFiles = repositoryPaths(
    ["bin", "src", "generated"].flatMap((directory) => filesBelow(join(root, directory))),
  );
  const actualRuntimeFiles = files
    .filter((path) => path.startsWith("bin/") || path.startsWith("src/") || path.startsWith("generated/"))
    .sort();

  // The chain bundle is ignored by git and still packed: `files` names it, and the
  // prepack script rebuilds it before every real pack, inside the compile that also
  // stages the binary (scripts/pack-binary.ts runs scripts/build.ts).
  expect(files).toContain("generated/chain/ai-eng-chain.ts");
  expect(pkg.scripts?.["prepack"]).toBe("bun scripts/pack-binary.ts");

  expect(actualRuntimeFiles).toEqual(expectedRuntimeFiles);
  expect(files.filter((path) => path === "package.json")).toEqual(["package.json"]);
  expect(files.filter((path) => path.startsWith("dist/"))).toEqual([]);
  expect(files.filter((path) => path === "scripts/build.ts")).toEqual([]);
}, 60_000);

test("skills ship in npm and packs do not", () => {
  expect(packedFiles().filter((path) => path.startsWith("skills/"))).toEqual(
    repositoryPaths(filesBelow(join(root, "skills"))),
  );
  expect(packedFiles().filter((path) => path.startsWith("packs/"))).toEqual([]);
}, 60_000);

test("test-only eval fixtures are absent from the npm package", () => {
  expect(
    packedFiles().filter(
      (path) =>
        /(?:^|\/)verify-tiers\/evals\//.test(path) ||
        path.startsWith("tests/fixtures/verify-tiers/evals/"),
    ),
  ).toEqual([]);
}, 60_000);

test("ai-code-review's review and debt workflows live in ai-verify", () => {
  expect(existsSync(join(root, "skills", "ai-code-review"))).toBe(false);

  const aiVerify = readFileSync(join(root, "skills", "ai-verify", "SKILL.md"), "utf8");
  expect(aiVerify).toMatch(/over-engineering findings/i);
  expect(aiVerify).toMatch(/debt collection/i);
  expect(aiVerify).toMatch(/AGENTS\.md code style rules/i);
});
