// Shared between init and update: the install entries for one surface set. One
// definition — the payload init installs is exactly the payload update re-installs.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PlanEntry } from "../install.ts";
import type { Row } from "../ui.ts";
import { VERSION } from "../version.ts";
import { embeddedTemplate } from "../embed.ts";
import { SURFACES, surfaceCanGovern, repoCarrier, carrierFiles, type Surface } from "../surfaces/adapters.ts";
import { CI_PROVIDERS, type CiProvider } from "../env.ts";
import { FLOOR_HOOKS } from "../floor/hooks.ts";
import { isolatedGit } from "../git/run.ts";
import { archRules } from "../guards/arch-rules.ts";
import { isProjectKind, type ProjectKind } from "../shared-project-kinds.ts";

export function repoTemplateRoot(): string {
  // src/commands → repo root is three up.
  return join(import.meta.dir, "..", "..");
}

/** One line for a file we were asked to merge into and could not. The file is left
 *  exactly as it was — and the line says what that costs, because a surface whose
 *  settings file could not be merged has no hooks behind it. */
export function refuseLine(refused: { path: string; reason: string }): string {
  if (refused.reason === "identity-bound-settings-mutation-unavailable") {
    return `⚠ ${refused.path} — changed while ai-eng was writing it, or it is a hard link with a second name; left untouched, so this surface runs without guards — run ai-eng init again`;
  }
  if (refused.reason === "machine-state-identity-unverified") {
    return `⚠ ${refused.path} — machine state is linked, changed, or shared with another path; left untouched`;
  }
  if (refused.reason === "settings-changed-after-validation") {
    return `⚠ ${refused.path} — settings changed during validation; left untouched`;
  }
  if (refused.reason === "settings-unreadable") {
    return `⚠ ${refused.path} — unreadable, a dangling link, not a regular file, or changing while read; left untouched`;
  }
  if (refused.reason === "machine-state-busy") {
    return `⚠ ${refused.path} — held by another ai-eng run, one on another host, or one this run cannot prove has stopped; machine state left untouched. If no ai-eng run is using this home, delete ${refused.path} and run again`;
  }
  if (refused.reason === "machine-state-lock-stale") {
    return `⚠ ${refused.path} — left by an ai-eng run that is no longer running; the next ai-eng update reclaims it`;
  }
  if (refused.reason === "machine-state-stranded") {
    return `⚠ machine.json is missing; an interrupted ai-eng run left its previous contents at ${refused.path} — move the right copy back to machine.json by hand; machine state left untouched`;
  }
  if (refused.reason === "machine-state-copy-kept") {
    return `⚠ ${refused.path} — an earlier copy of machine.json left by an interrupted ai-eng run; kept beside the current one — compare them and delete the one you do not need`;
  }
  if (refused.reason === "machine-state-unreadable") {
    return `⚠ ${refused.path} — machine state cannot be read or is not valid JSON; left untouched`;
  }
  if (refused.reason === "machine-state-kept-aside") {
    return `⚠ machine.json changed while this run was replacing it; its previous contents are kept at ${refused.path} — move them back by hand`;
  }
  if (refused.reason === "carrier-path-unwritable") {
    return `⚠ ${refused.path} — a link, a directory, or a file this installer cannot write is there; the carrier was not written`;
  }
  if (refused.reason === "carrier-edited") {
    return `⚠ ${refused.path} — already there and not written by ai-eng; kept`;
  }
  if (refused.reason === "linked") {
    return `⚠ ${refused.path} — a link, under a linked folder, or a file with a second name (a hard link); never written through, left as it is. Move it aside to receive ai-eng's version`;
  }
  if (refused.reason === "write-refused") {
    // Covers a rewrite of a file ai-eng owns AND a first create where nothing exists yet:
    // the line may claim neither "still ai-eng's" nor "left as it is" for the second.
    return `⚠ ${refused.path} — the filesystem refused the write (a read-only, locked or busy file or folder); nothing was written there, and the next ai-eng update retries it`;
  }
  if (refused.reason === "removal-refused") {
    return `⚠ ${refused.path} — still exactly ai-eng's, but it could not be removed (changed meanwhile, or a read-only, locked or busy folder); kept. Make the folder writable, then run again`;
  }
  const why =
    refused.reason === "not-json"
      ? "not valid JSON"
      : refused.reason === "reformat"
        ? "laid out in a style this installer would have to reformat (tabs, CRLF, a compact one-liner)"
        : "not a JSON object";
  return `⚠ ${refused.path} — ${why}: left exactly as it is, so this surface runs without guards until you move it aside or reformat it`;
}

/** The refusal without its ⚠, for a row or a detail that brings its own mark. */
export function refuseText(refused: { path: string; reason: string }): string {
  return refuseLine(refused).slice("⚠ ".length);
}

/** An install line as a report row: a ⚠ line is a warning, never shown under a ✓. */
export function installLineRow(line: string, mark: "ok" | "sub" = "ok"): Row {
  if (line.startsWith("⚠ ")) return { mark: "warn", text: line.slice(2) };
  return { mark, text: line.replace(/^✓ /, "") };
}

function render(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) out = out.split(`{{${key}}}`).join(value);
  return out;
}

function objectAt(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function manifestOf(root: string): Record<string, unknown> {
  try {
    return objectAt(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
  } catch {
    return {};
  }
}

/** Site frameworks whose build writes static pages into one of the output folders the a11y job
 *  measures. */
const STATIC_SITE_GENERATORS = new Set(["@11ty/eleventy", "@angular/core", "@docusaurus/core", "astro"]);

/** Site frameworks the a11y job measures through the app's own `start` script: the ones whose
 *  presets ship one that serves the app on the `PORT` it is given. */
const SERVER_FRAMEWORKS = new Set(["@remix-run/react", "gatsby", "next"]);

/** An `index.html` at the root of the tree is the site itself. A folder a framework reads its
 *  document template from (`src`, `static`, `app`) is not: copying it measures a page whose
 *  assets and bundle never load. */
const ENTRY_PAGES = ["index.html"];

/** The folders a build leaves its pages in, in the order the a11y job looks through them. */
const BUILD_OUTPUT_FOLDERS = ["dist", "build", "out", "public", "_site"];

/** The output folders for this tree. `public` holds the static assets of an app, which its own
 *  build or start script puts there (Next's verification pages, Rails' error pages), so it is
 *  build output only for a site with no manifest at all, the way Hugo builds into it. */
function buildOutputFoldersOf(root: string): string[] {
  return existsSync(join(root, "package.json")) ? BUILD_OUTPUT_FOLDERS.filter((folder) => folder !== "public") : BUILD_OUTPUT_FOLDERS;
}

/** The packages this tree's manifest declares, in both dependency fields. */
function declaredDependencies(root: string): string[] {
  const manifest = manifestOf(root);
  return ["dependencies", "devDependencies"].flatMap((field) => Object.keys(objectAt(manifest[field])));
}

/** The site frameworks among the packages this tree declares. A UI library (react, vue, svelte,
 *  lit…) or a bundler (vite) is no evidence on its own — CLIs, component libraries and
 *  library-mode builds carry them too — so those trees are detected by the entry page or the
 *  built page they really have. */
function siteFrameworksOf(declared: readonly string[]): string[] {
  return declared.filter((name) => STATIC_SITE_GENERATORS.has(name) || SERVER_FRAMEWORKS.has(name));
}

/** Bundlers that compile a root `index.html` into build output: that entry is their source, not
 *  the page the job measures. */
const BUNDLERS = new Set(["vite"]);

/** The entry page this tree keeps, or null. */
export function entryPage(root: string = repoTemplateRoot()): string | null {
  return ENTRY_PAGES.find((path) => existsSync(join(root, path))) ?? null;
}

/** The first `.html` git tracks in one of the output folders, or null. Output a local build
 *  left behind and git ignores decides nothing, so one commit gets the same gate everywhere. */
export function builtPage(root: string = repoTemplateRoot()): string | null {
  const folders = buildOutputFoldersOf(root);
  const listed = isolatedGit(root, ["ls-files", "-z", "--", ...folders]);
  if (listed.status !== 0) return null;
  const pages = listed.stdout.split("\0").filter((path) => path.endsWith(".html"));
  for (const folder of folders) {
    const page = pages.find((path) => path.startsWith(`${folder}/`));
    if (page !== undefined) return page;
  }
  return null;
}

/** The scripts a project declares to measure its own pages, in the gate's order. */
const WEB_FLOOR_SCRIPTS = ["a11y", "web:floor", "web-floor"];

/** The hosts that name the runner itself: a server there exists only once the job starts it. */
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"];

/** The floor config the engine loads first, and the modules it imports after it. Doctor can
 *  read the JSON and cannot read a module without running it. */
const JSON_FLOOR_CONFIG = "web-floor.config.json";
const FLOOR_CONFIG_NAMES = [JSON_FLOOR_CONFIG, "web-floor.config.js", "web-floor.config.mjs", "web-floor.config.ts"];

/** The floor config module the engine loads, when the tree has no JSON config it reads first. */
function moduleFloorConfig(root: string): string | null {
  if (existsSync(join(root, JSON_FLOOR_CONFIG))) return null;
  return FLOOR_CONFIG_NAMES.slice(1).find((name) => existsSync(join(root, name))) ?? null;
}

/** A project's JSON floor config, or null. A module config is only known by running it, which
 *  doctor never does. */
function jsonFloorConfig(root: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(join(root, JSON_FLOOR_CONFIG), "utf8")) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The storage state the JSON floor config names, or null. */
export function declaredStorageState(root: string): string | null {
  const value = jsonFloorConfig(root)?.["storageState"];
  return typeof value === "string" && value !== "" ? value : null;
}

/** Whether the JSON floor config hands the engine routes on a server the runner can reach
 *  without starting one. */
function jsonDeclaresReachableBase(root: string): boolean {
  const base = jsonFloorConfig(root)?.["base"];
  if (typeof base !== "string") return false;
  try {
    return !LOCAL_HOSTS.includes(new URL(base).hostname);
  } catch {
    return false;
  }
}

/** What the generated job finds in this tree, read once: the evidence that a person can check,
 *  the script the job runs, the config doctor cannot read, whether the job has a page to open,
 *  and what it measures. `hasWebUi` writes the job from it and doctor reports from it, so the
 *  two cannot disagree about a tree. */
type WebFloorStanding = {
  /** The fact that proves this tree has a page, or null when it proves none. */
  readonly evidence: string | null;
  /** The script the project declares for the job, or null when it runs the published engine. */
  readonly floorScript: string | null;
  /** A floor config the job loads by running it, which doctor never reads, or null. */
  readonly moduleConfig: string | null;
  /** Whether the job a detected tree gets has a page it can open. */
  readonly canOpen: boolean;
  /** What the job measures, as doctor names it, or null when doctor cannot say. */
  readonly source: string | null;
  /** A `web-floor.config.json` base the runner can reach: the job measures what it names. */
  readonly configBase: boolean;
};

/** A site generator whose own `build` script writes the pages into a folder the job searches. */
function generatorBuildsPages(framework: string | undefined, scripts: readonly string[]): boolean {
  return framework !== undefined && STATIC_SITE_GENERATORS.has(framework) && scripts.includes("build");
}

/** The source the job measures, in the order the generated step decides it: a config base the
 *  runner can reach, the app the `start` script serves, the pages the build leaves where the job
 *  looks, then the root `index.html` of a plain static site. */
export function webFloorStanding(root: string = repoTemplateRoot()): WebFloorStanding {
  const declared = declaredDependencies(root);
  const framework = siteFrameworksOf(declared)[0];
  const scripts = declaredScripts(root);
  const floorScript = scripts.find((name) => WEB_FLOOR_SCRIPTS.includes(name)) ?? null;
  const moduleConfig = moduleFloorConfig(root);
  const configBase = jsonDeclaresReachableBase(root);
  const page = entryPage(root);
  const built = builtPage(root);
  const hasFramework = framework !== undefined;
  const hasStart = scripts.includes("start");
  const hasBuild = scripts.includes("build");
  const hasUi = hasFramework || page !== null || built !== null;
  const serves = hasStart && hasUi;
  const entryIsSite = page !== null && !hasFramework && !declared.some((name) => BUNDLERS.has(name));
  const buildWritesPages = generatorBuildsPages(framework, scripts) || (page !== null && hasBuild && !hasFramework);
  const evidence =
    hasFramework
      ? `${framework} in package.json`
      : built !== null
        ? built
        : page !== null
          ? page
          : floorScript !== null
            ? `${floorScript} in package.json`
            : configBase
              ? "a reachable base in web-floor.config.json"
              : moduleConfig;
  const canOpen =
    floorScript !== null || configBase || serves || (!hasStart && (built !== null || buildWritesPages || entryIsSite));
  const source =
    !canOpen || floorScript !== null
      ? null
      : configBase
        ? "the routes `web-floor.config.json` declares"
        : serves
          ? "the app its `start` script serves"
          : buildWritesPages
            ? "the pages its build writes where the job looks"
            : built !== null
              ? "the built pages git tracks"
              : "the root `index.html`";
  return { evidence, floorScript, moduleConfig, canOpen, source, configBase };
}

/** Whether the generated job is worth writing: it has a page it can open, or a floor config
 *  module the engine might read one from. */
export function hasWebUi(root: string = repoTemplateRoot()): boolean {
  const { canOpen, moduleConfig } = webFloorStanding(root);
  return canOpen || moduleConfig !== null;
}

/** The optional override: a floor config declares the base URL, the routes and the widths the
 *  floor measures, and the engine reads it on its own. It selects nothing any more — a project
 *  without one is still measured — so no repository has to write a file to be governed. */
export function hasWebFloorConfig(root: string = repoTemplateRoot()): boolean {
  try {
    return readdirSync(root).some((name) => FLOOR_CONFIG_NAMES.includes(name));
  } catch {
    return false;
  }
}

/** The script names a project declares in its manifest. */
export function declaredScripts(root: string = repoTemplateRoot()): string[] {
  return Object.keys(objectAt(manifestOf(root)["scripts"]));
}

/** How a Swift tree builds and tests, read from the file that defines it. `isXcodeGen`
 *  means the `.xcodeproj` is generated, so `xcodegen generate` runs first. */
type SwiftBuild = { isXcodeGen: boolean; build: string; test: string };

const SWIFT_LINT = "swift format lint --strict --recursive . · swiftlint --strict";

/** A word the shell reads as one argument: an Xcode name may carry a space. */
function shellWord(word: string): string {
  return /^[\w.-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/** Xcode's own build of one scheme. No warnings-as-errors switch on the command line: it
 *  would reach remote package dependencies too, which are built with `-suppress-warnings`,
 *  and the compiler rejects the pair. Each target declares the setting instead. */
function xcodeBuild(projectFile: string, scheme: string, isXcodeGen: boolean): SwiftBuild {
  const base = `xcodebuild -project ${shellWord(projectFile)} -scheme ${shellWord(scheme)}`;
  return { isXcodeGen, build: `${base} build`, test: `${base} test` };
}

/** The XcodeGen project file and the scheme to build, or undefined when `project.yml` is
 *  someone else's file (a spaCy project uses the same name): XcodeGen's own shape is a
 *  `name` and a `targets` map whose entries declare a `platform` or a `type`. The scheme is
 *  the application target, and the project name only when there is none. */
function xcodeGenBuild(root: string): SwiftBuild | undefined {
  let manifest: unknown;
  try {
    manifest = Bun.YAML.parse(readFileSync(join(root, "project.yml"), "utf8"));
  } catch {
    return undefined;
  }
  const { name, targets } = objectAt(manifest);
  if (typeof name !== "string" || name.length === 0) return undefined;
  const declared = Object.entries(objectAt(targets)).map(([key, target]) => {
    const { platform, type } = objectAt(target);
    return { key, platform, type };
  });
  if (!declared.some(({ platform, type }) => typeof platform === "string" || typeof type === "string")) return undefined;
  const app = declared.find(({ type }) => type === "application");
  return xcodeBuild(`${name}.xcodeproj`, app?.key ?? name, true);
}

/** A committed `.xcodeproj`, built through its one shared scheme, or the scheme Xcode names
 *  after the project when it shares none or several. */
function xcodeProjectBuild(root: string, projectFile: string): SwiftBuild {
  let shared: string[];
  try {
    shared = readdirSync(join(root, projectFile, "xcshareddata", "xcschemes")).filter((file) => file.endsWith(".xcscheme"));
  } catch {
    shared = [];
  }
  const [onlyShared, ...otherShared] = shared;
  const isSingleShared = onlyShared !== undefined && otherShared.length === 0;
  const scheme = isSingleShared ? onlyShared.slice(0, -".xcscheme".length) : projectFile.slice(0, -".xcodeproj".length);
  return xcodeBuild(projectFile, scheme, false);
}

/** The manifests of the stacks detected before Swift existed: any one of them keeps the
 *  tree on its own stack (a Capacitor plugin ships a `Package.swift` beside `package.json`). */
const OTHER_STACK_MANIFESTS = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml"];

/** How this tree builds with Swift, or undefined when it does not. A SwiftPM manifest wins,
 *  then an XcodeGen manifest, then a committed `.xcodeproj`. */
function swiftBuildOf(root: string = repoTemplateRoot()): SwiftBuild | undefined {
  if (OTHER_STACK_MANIFESTS.some((name) => existsSync(join(root, name)))) return undefined;
  if (existsSync(join(root, "Package.swift"))) return { isXcodeGen: false, build: "swift build", test: "swift test" };
  const xcodeGen = xcodeGenBuild(root);
  if (xcodeGen !== undefined) return xcodeGen;
  let entries: string[];
  try {
    entries = readdirSync(root).sort();
  } catch {
    return undefined;
  }
  const xcodeProject = entries.find((name) => name.endsWith(".xcodeproj"));
  return xcodeProject === undefined ? undefined : xcodeProjectBuild(root, xcodeProject);
}

/** What a Swift project's gate runs, and where a warning becomes an error: a warning that
 *  only warns never fails a build. */
function swiftCommands(swift: SwiftBuild): string {
  const generate = swift.isXcodeGen ? "generate: xcodegen generate · " : "";
  return [
    `${generate}typecheck: ${swift.build} · lint: ${SWIFT_LINT} · test: ${swift.test}`,
    "",
    "A warning is an error here, declared in each of the project's own targets: `swiftSettings: [.treatAllWarnings(as: .error)]` (SE-0480) in `Package.swift` for a Swift package, `SWIFT_TREAT_WARNINGS_AS_ERRORS = YES` in each target's build settings for an Xcode or XcodeGen project. The build command passes no switch of its own: on the command line it would reach remote package dependencies too, and those are built with warnings suppressed.",
    "",
    "Trailing commas belong to swift format: it adds one after the last element of a multi-line list and removes it from a one-element list. The `.swiftlint.yml` that init writes turns off SwiftLint's `trailing_comma` rule, which would contradict it either way, and excludes `.build`, the toolchain's own output.",
  ].join("\n");
}

/** Commands for the tree being governed. The default is this framework's own
 *  checkout, which is what the unit seam asserts. `init` passes the target cwd:
 *  a Python project must not inherit this repo's bun/oxlint line. */
export function detectCommands(root: string = repoTemplateRoot()): string {
  if (existsSync(join(root, "package.json"))) return "typecheck: tsc --noEmit · lint: oxlint · test: bun test";
  if (existsSync(join(root, "Cargo.toml"))) return "typecheck: cargo check · lint: clippy · test: cargo test";
  if (existsSync(join(root, "go.mod"))) return "typecheck: go vet · lint: golangci-lint · test: go test";
  if (existsSync(join(root, "pyproject.toml"))) return "typecheck: mypy · lint: ruff · test: pytest";
  const swift = swiftBuildOf(root);
  if (swift !== undefined) return swiftCommands(swift);
  return "typecheck: (detect your language here) · test: (your runner)";
}

/** The only core.hooksPath an older release wrote. A path that merely contains
 *  "ai-eng" is the user's directory, not this one. */
export const LEGACY_HOOKS_PATH = ".ai-engineering/git-template/hooks";

export function isLegacyHooksPath(value: string): boolean {
  const normalized = value.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized === LEGACY_HOOKS_PATH || normalized.endsWith(`/${LEGACY_HOOKS_PATH}`);
}

export function gitHookEntries(): PlanEntry[] {
  // Marker-managed shims land directly in .git/hooks/ — one copy, standard
  // location, no core.hooksPath redirect, no .ai-engineering/git duplicate. One template
  // per hook, named after it, so the list and the payload cannot drift apart.
  return FLOOR_HOOKS.map((hook) => ({ path: `.git/hooks/${hook}`, ours: embeddedTemplate(`git-${hook}.tpl`) }));
}

/** Not the root azure-pipelines.yml: an Azure DevOps project usually already has one,
 *  and install() would keep it as the project's — leaving the repo with no gate. */
export const AZURE_PIPELINE_PATH = ".azure-pipelines/ai-eng-check.yml";

/** The CI question init and config ask, and its options in CI_PROVIDERS order. */
export const CI_PICK_MESSAGE = "Where does this project's CI run?";

const CI_LABELS: Record<CiProvider, string> = {
  "github-actions": "GitHub Actions",
  "azure-pipelines": "Azure Pipelines",
  none: "None — I bring my own gate",
};

export function ciOptions(): Array<{ value: CiProvider; label: string }> {
  return CI_PROVIDERS.map((provider) => ({ value: provider, label: CI_LABELS[provider] }));
}

/** Azure DevOps keeps pipelines and PR validation outside the repository: ai-eng writes
 *  the file and names the two clicks; creating remote policy is not ours to do. */
export const AZURE_PORTAL_STEPS: Row[] = [
  { mark: "sub", text: `Pipelines → New pipeline → Existing Azure Pipelines YAML file → ${AZURE_PIPELINE_PATH}` },
  { mark: "sub", text: "Repos → Branches → default branch → Branch policies → Build validation → this pipeline, Required" },
];

/** A generated section belongs to a project only while the fact that selects it holds: the
 *  marker lines are never shipped, and the body between them goes with them when the
 *  project did not opt in. One rule, so a new optional job cannot arrive with its own. */
function generatedSection(text: string, name: string, isWanted: boolean): string {
  if (isWanted) return text.replace(new RegExp(`^# ai-eng:${name}-(?:start|end)\\n`, "gm"), "");
  return text.replace(new RegExp(`^# ai-eng:${name}-start\\n[\\s\\S]*?\\n# ai-eng:${name}-end\\n`, "m"), "");
}

const STEP_INDENT = "          ";

/** The .NET architecture test project the template runs; init swaps in the one the
 *  project's own tree declares when the rules are ArchUnitNET. */
const ARCHUNIT_TEST_PROJECT = "tests/ArchitectureTests/ArchitectureTests.csproj";

/** The template's Build and Test lines are SwiftPM's, written as plain shell so actionlint
 *  checks the template itself; an Xcode tree's own lines take their place. */
const SWIFTPM_STEP_LINE = { build: `${STEP_INDENT}swift build\n`, test: `${STEP_INDENT}swift test\n` };

/** A section the project's own facts select: the macOS Swift job only a Swift tree builds
 *  (with XcodeGen only where `project.yml` generates the project), the a11y job every tree
 *  that renders a page (`hasWebUi`). Detection decides, so a web project gets the
 *  job with no file to write; every other project's gate stays byte-for-byte what it was. */
function ciGate(templateName: string, root: string): string {
  const swift = swiftBuildOf(root);
  const rules = archRules(root);
  const optionalSections = [
    { name: "swift", isWanted: swift !== undefined },
    { name: "xcodegen", isWanted: swift?.isXcodeGen === true },
    { name: "a11y", isWanted: hasWebUi(root) },
    { name: "rust-arch", isWanted: rules?.stack === "rust" },
    { name: "dotnet-arch", isWanted: rules?.stack === "dotnet" },
  ];
  let gate = optionalSections.reduce(
    (text, section) => generatedSection(text, section.name, section.isWanted),
    embeddedTemplate(templateName),
  );
  if (swift !== undefined) {
    gate = gate
      .replace(SWIFTPM_STEP_LINE.build, () => `${STEP_INDENT}${swift.build}\n`)
      .replace(SWIFTPM_STEP_LINE.test, () => `${STEP_INDENT}${swift.test}\n`);
  }
  if (rules?.stack === "dotnet" && gate.includes(ARCHUNIT_TEST_PROJECT)) {
    gate = gate.replaceAll(ARCHUNIT_TEST_PROJECT, rules.file);
  }
  return gate;
}

/** The kind config.toml already names, so a later render is the same bytes. */
function declaredKind(root: string): ProjectKind | undefined {
  try {
    const doc = Bun.TOML.parse(readFileSync(join(root, ".ai-engineering", "config.toml"), "utf8"));
    const kind = objectAt(objectAt(doc)["delivery"])["kind"];
    return isProjectKind(kind) ? kind : undefined;
  } catch {
    return undefined;
  }
}

/** What the tree shows the project to be, or undefined when nothing shows it. An installed
 *  program wins over a page it renders, and a command over the library it also exports. */
export function detectKind(root: string): ProjectKind | undefined {
  const manifest = manifestOf(root);
  const needs = { ...objectAt(manifest["dependencies"]), ...objectAt(manifest["devDependencies"]) };
  const has = (path: string): boolean => existsSync(join(root, path));
  const swift = swiftBuildOf(root);
  const isInstalledApp =
    (swift !== undefined && !has("Package.swift")) ||
    has("src-tauri") ||
    has("android/app") ||
    ["electron", "expo", "react-native", "@capacitor/core", "@tauri-apps/api"].some((name) => name in needs);
  if (isInstalledApp) return "app";
  if (manifest["bin"] !== undefined || has("src/main.rs") || has("main.go")) return "tool";
  const isPublished = manifest["private"] !== true && ["exports", "files", "publishConfig"].some((field) => manifest[field] !== undefined);
  if (isPublished || has("src/lib.rs") || has("Package.swift")) return "package";
  if (hasWebUi(root)) return "website";
  return has("pyproject.toml") || has("go.mod") || has("Cargo.toml") ? "tool" : undefined;
}

/** The template's commented kind line stays valid TOML until something shows what the project is. */
function withKind(config: string, kind: ProjectKind | undefined): string {
  return kind === undefined ? config : config.replace(/^# kind = "tool"$/m, `kind = "${kind}"`);
}

/** The merge gate for one CI provider. It belongs to the project, not to one editor:
 *  it once hung off the claude-code case, so choosing any other surface installed
 *  guards and adapters with no workflow at all, and nothing said so. */
export function ciEntries(provider: CiProvider, root: string = repoTemplateRoot()): PlanEntry[] {
  if (provider === "github-actions") return [{ path: ".github/workflows/ai-eng-check.yml", ours: ciGate("ci.yml.tpl", root) }];
  if (provider === "azure-pipelines") return [{ path: AZURE_PIPELINE_PATH, ours: ciGate("azure-pipelines.yml.tpl", root) }];
  return [];
}

export function planEntries(surfaces: string[], ci: CiProvider, root: string = repoTemplateRoot(), requestedKind?: ProjectKind): PlanEntry[] {
  return [
    { path: ".ai-engineering/overrides.toml", ours: embeddedTemplate("overrides.toml.tpl") },
    {
      path: ".ai-engineering/config.toml",
      ours: withKind(embeddedTemplate("config.toml.tpl", {
        surfaces: surfaces.map((s) => `"${s}"`).join(", "),
        ci,
      }), requestedKind ?? declaredKind(root) ?? detectKind(root)),
    },
    // A review report quotes the vulnerable code it found, and templates/gitignore.tpl is the
    // person's file once init has written it: the folder ignores itself instead.
    { path: ".ai-engineering/reviews/.gitignore", ours: "*\n" },
    ...ciEntries(ci, root),
    ...gitHookEntries(),
    ...surfaces.flatMap(surfaceEntries),
  ];
}

/** The files ONE surface generates INSIDE the repo: only the carriers whose readers
 *  live in the checkout (Cursor cloud). The other hosts read
 *  from the user's home, and `installMachineCarriers()` writes those once per machine —
 *  a repo that still carried them would be carrying a hook file nobody reads.
 *
 *  A settings carrier is `merge: true`: it can be a file the user already owns, so ours
 *  go in by marker and the file is never written whole. */
function surfaceEntries(id: string): PlanEntry[] {
  const surface = SURFACES.find((s) => s.id === id);
  const placement = surface ? repoCarrier(surface) : null;
  const files = carrierFiles(id, "repo");
  if (!placement || !files) return [];
  const entries: PlanEntry[] = [{ path: placement.path, ours: files.main, merge: placement.kind === "settings" }];
  if (placement.chain && files.chain) entries.push({ path: placement.chain, ours: files.chain });
  return entries;
}

/** Whether this release ships a generator for the surface: the declaration in
 *  surfaces.json is the plan, the generator is the proof. A picker option needs more than
 *  that — `surfaceOptions` also requires that a hook of ours can judge the host. */
export function hasAdapter(id: string): boolean {
  return carrierFiles(id) !== null;
}

/** The question init and config ask. Options sit on the next lines, with no tier headers. */
export const SURFACE_PICK_MESSAGE = "Which agent surfaces is this project governed on?";

/** The flat picker options shared by init and config. An option nobody may choose is not an
 *  option: a surface with no generator, or one whose host runs no judge of ours, is declared
 *  in the registry and never offered here — the two commands would only refuse it later. */
export function surfaceOptions(): Surface[] {
  return SURFACES.filter((surface) => hasAdapter(surface.id) && surfaceCanGovern(surface));
}

/** One sentence for both entry points that can enable a surface: a host that runs no judge
 *  of ours cannot be declared, and the refusal says why instead of blaming the host. It names
 *  the README section, because the README is the only doc an installed package carries; the
 *  measured detail stays in the repository's matrix, which `files` in package.json leaves out. */
export function advisoryRefusal(id: string): string {
  return `"${id}" is advisory only: no hook of ours judges its calls yet, so enabling it would claim enforcement it cannot deliver — see "Where the agent still can" in the README; the measured detail per host is in the repository's docs/surface-capability-matrix.md`;
}

/** The contract files init writes ONCE (untouchable by update). The .gitignore rides
 *  with them: a project that already owns one keeps it (`install()` reports it as
 *  "yours, untouched"), and uninstall's project sweep never takes it back. */
export function contractEntries(date: string, root: string = repoTemplateRoot()): PlanEntry[] {
  const swiftLintEntries = swiftBuildOf(root) === undefined ? [] : [{ path: ".swiftlint.yml", ours: SWIFTLINT_CONFIG }];
  return [
    { path: "AGENTS.md", ours: render(embeddedTemplate("AGENTS.md.tpl"), { version: VERSION, commands: detectCommands(root) }) },
    { path: "DECISIONS.md", ours: render(embeddedTemplate("DECISIONS.md.tpl"), { date, version: VERSION }) },
    { path: ".gitignore", ours: embeddedTemplate("gitignore.tpl") },
    ...swiftLintEntries,
  ];
}

/** The Swift gate runs both linters, and at their defaults they contradict each other on a
 *  multi-line list: swift format demands a trailing comma, SwiftLint forbids it, so no such
 *  list could pass. SwiftLint gives way, because swift format is the one that rewrites code.
 *  Disabled rather than `mandatory_comma`: swift format drops the comma from a one-element
 *  list even when that element spans lines (the `products:` list `swift package init`
 *  writes), and SwiftLint would then demand it back. `.build` is
 *  excluded because SwiftLint lints it by default: on a machine that has built once (the
 *  AGENTS.md order is build, then lint), the toolchain's own generated code fails the lint. */
const SWIFTLINT_CONFIG = [
  "# swift format owns trailing commas: its default adds one after the last element of a",
  "# multi-line list, and SwiftLint's default rule forbids it, so no such list could pass both.",
  "disabled_rules:",
  "  - trailing_comma",
  "# SwiftPM's build output is the toolchain's code, not the project's.",
  "excluded:",
  "  - .build",
  "",
].join("\n");
