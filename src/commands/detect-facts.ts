// src/commands/detect-facts.ts — the fact reader behind `ai-eng detect`.
//
// Design 8.3: a fact is printed only when a file in the tree proves it. The detector
// reads files and nothing else: it imports no project code, runs no project command,
// spawns no package manager and resolves no network path. The only door to the tree
// is the walk below — depth-, count- and byte-bounded, and refusing symlinks — so a
// tree this process does not own can neither exhaust it nor lead it outside its root.
//
// The fact list is 8.3's table plus opt-in rule scopes. Three facts are never guessed:
// `project.has-bff` (8.3 calls it a heuristic), `project.has-customer-profile` (1.6:
// an owner name or a dependency never switches a check on) and `project.wants-iso-27001`
// (a standard opt-in no file in the tree implies). They come from `.ai-engineering/config.toml`,
// and from nothing else.

import { lstatSync, opendirSync, readFileSync, type Dir, type Dirent } from "node:fs";
import { join } from "node:path";

/** One fact with the repo-relative files (or folders) that prove it. */
export type DetectedFact = { readonly id: string; readonly evidence: readonly string[] };

/** Folders that hold copies of other trees — dependencies, build output, caches — and
 *  never this project's own markers. Lowercased: macOS and Windows spell `Target` the
 *  same folder as `target`. `.ai-engineering` is this tool's own state (receipts, cache,
 *  artifacts); its one detectable file, `config.toml`, is read directly by path. */
const SKIPPED_FOLDERS = new Set([
  ".git", ".hg", ".svn", ".ai-engineering", "node_modules", "vendor", "pods", "dist",
  "build", "out", "coverage", "target", "bin", "obj", "testresults", "deriveddata",
  ".build", ".swiftpm", ".venv", "venv", "__pycache__", ".tox", ".next", ".nuxt",
  ".svelte-kit", ".output", ".terraform", ".terragrunt-cache", ".gradle", ".cache",
  ".turbo", ".yarn", ".pnpm-store", ".idea", ".vscode",
]);

/** Lockfiles and checksum files: generated, huge, and proof of nothing. */
const SKIPPED_FILES = new Set([
  "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock",
  "bun.lockb", "cargo.lock", "poetry.lock", "uv.lock", "composer.lock", "go.sum",
  "packages.lock.json", ".terraform.lock.hcl", "pipfile.lock",
]);

const MAX_DEPTH = 10;
const MAX_FILES = 20_000;
const MAX_READ_BYTES = 256 * 1024;
const FIXED_MARKER_PATHS = new Set([".git/config", ".ai-engineering/config.toml"]);
/** Every list of evidence files is capped here: the first files in sorted order, so a
 *  repository with 300 Terraform files still prints a readable line. */
const MAX_EVIDENCE = 5;

// ---- the bounded tree ------------------------------------------------------------

type Tree = {
  readonly files: readonly string[];
  /** File text, or null when the file is absent, a link, or over the read cap. */
  text(path: string): string | null;
  json(path: string): unknown;
};

/** The repo-relative name of a path, spelled with `/` on every platform. */
function baseOf(relativePath: string): string {
  return relativePath.slice(relativePath.lastIndexOf("/") + 1);
}

/** Code-unit order: deterministic on every host and locale, unlike a default or locale sort. */
function byCodeUnit(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function onDisk(root: string, relativePath: string): string {
  return join(root, ...relativePath.split("/"));
}

function pathCrossesLink(root: string, relativePath: string): boolean {
  let current = root;
  for (const component of relativePath.split("/")) {
    if (component === "") continue;
    current = join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function scanTree(root: string): Tree {
  const files: string[] = [];
  const texts = new Map<string, string | null>();
  let budget = 32 * 1024 * 1024;
  let visited = 0;

  // Breadth first: the shallow files — the manifests and marker files detection is
  // about — are read before a deep subtree can spend the file cap on its own noise.
  const queue: { dir: string; depth: number }[] = [{ dir: "", depth: 0 }];
  for (let next = 0; next < queue.length && visited < MAX_FILES; next += 1) {
    const { dir, depth } = queue[next] ?? { dir: "", depth: 0 };
    let entries: Dirent[] = [];
    let handle: Dir | null = null;
    try {
      handle = opendirSync(dir === "" ? root : onDisk(root, dir));
      while (entries.length < MAX_FILES - visited) {
        const entry = handle.readSync();
        if (entry === null) break;
        entries.push(entry);
      }
    } catch {
      entries = [];
    } finally {
      try {
        handle?.closeSync();
      } catch {
        entries = [];
      }
    }
    entries.sort((left, right) => byCodeUnit(left.name, right.name));
    for (const entry of entries) {
      if (visited >= MAX_FILES) break;
      visited += 1;
      const relativePath = dir === "" ? entry.name : `${dir}/${entry.name}`;
      // A link is never followed: it can name a file outside the tree this process owns.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SKIPPED_FOLDERS.has(entry.name.toLowerCase())) continue;
        if (depth + 1 <= MAX_DEPTH) queue.push({ dir: relativePath, depth: depth + 1 });
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  }
  files.sort(byCodeUnit);

  const text = (relativePath: string): string | null => {
    const known = texts.get(relativePath);
    if (known !== undefined) return known;
    let value: string | null = null;
    try {
      const fullPath = onDisk(root, relativePath);
      const isFixedMarker = FIXED_MARKER_PATHS.has(relativePath);
      const stat = pathCrossesLink(root, relativePath) ? null : lstatSync(fullPath);
      if (stat !== null && stat.isFile() && stat.size <= MAX_READ_BYTES && (isFixedMarker || stat.size <= budget)) {
        value = readFileSync(fullPath, "utf8");
        if (!isFixedMarker) budget -= stat.size;
      }
    } catch {
      value = null;
    }
    texts.set(relativePath, value);
    return value;
  };

  const json = (relativePath: string): unknown => {
    const body = text(relativePath);
    if (body === null) return null;
    try {
      return JSON.parse(body) as unknown;
    } catch {
      return null;
    }
  };

  return { files, text, json };
}

// ---- the fact list -----------------------------------------------------------------

type FactList = {
  readonly add: (id: string, paths: readonly string[]) => void;
  readonly sorted: () => DetectedFact[];
};

/** Evidence reads shallowest first: the root manifest or `README.md` is the file that
 *  proves it, a nested fixture copy is only another witness. */
function byDepthThenPath(left: string, right: string): number {
  const depth = left.split("/").length - right.split("/").length;
  return depth !== 0 ? depth : byCodeUnit(left, right);
}

function factList(): FactList {
  const evidence = new Map<string, Set<string>>();
  return {
    add(id, paths) {
      // A fact without a file behind it is never printed: that refusal IS the detector.
      const usable = paths.filter((path) => path !== "");
      if (usable.length === 0) return;
      const set = evidence.get(id) ?? new Set<string>();
      for (const path of usable) set.add(path);
      evidence.set(id, set);
    },
    sorted: () =>
      [...evidence.keys()].sort(byCodeUnit).map((id) => ({
        id,
        evidence: [...(evidence.get(id) ?? [])].sort(byDepthThenPath).slice(0, MAX_EVIDENCE),
      })),
  };
}

/** The repository-relative paths among `tree.files` whose basename or whole path matches. */
function filesWhere(tree: Tree, predicate: (relativePath: string, base: string) => boolean): string[] {
  return tree.files.filter((relativePath) => predicate(relativePath, baseOf(relativePath)));
}

// ---- dependencies, read from the manifests that declare them -----------------------

type Ecosystem = "npm" | "python" | "rust" | "go";
type Dependency = { readonly file: string; readonly ecosystem: Ecosystem; readonly name: string };

/** `openai>=1.2` -> `openai`; `psycopg2[binary]` -> `psycopg2`; `@scope/pkg@1` -> `@scope/pkg`. */
function dependencyName(spec: string): string {
  const trimmed = spec.trim().replace(/^["']|["']$/g, "").trim();
  if (trimmed === "") return "";
  const versionPin = /[[<>=!~;\s@]/;
  if (!trimmed.startsWith("@")) return trimmed.slice(0, endOfName(trimmed, versionPin)).trim();
  const scope = trimmed.indexOf("/");
  if (scope < 0) return trimmed;
  const rest = endOfName(trimmed.slice(scope + 1), versionPin);
  return rest < 0 ? trimmed : trimmed.slice(0, scope + 1 + rest).trim();
}

/** The index where a package name ends, or -1 when the spec carries no version. */
function endOfName(text: string, versionPin: RegExp): number {
  const at = text.search(versionPin);
  return at < 0 ? text.length : at;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseToml(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  try {
    return asRecord(Bun.TOML.parse(text));
  } catch {
    return {};
  }
}

function npmDependencies(file: string, manifest: Record<string, unknown>): Dependency[] {
  return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((field) =>
    Object.keys(asRecord(manifest[field])).map((name) => ({ file, ecosystem: "npm" as const, name: name.toLowerCase() })),
  );
}

function pythonDependencies(file: string, document: Record<string, unknown>): Dependency[] {
  const project = asRecord(document["project"]);
  const listed = [
    ...(Array.isArray(project["dependencies"]) ? project["dependencies"] : []),
    ...Object.values(asRecord(project["optional-dependencies"])).flatMap((group) => (Array.isArray(group) ? group : [])),
  ].filter((item): item is string => typeof item === "string");
  const poetry = asRecord(asRecord(document["tool"])["poetry"]);
  const names = [...listed.map(dependencyName), ...Object.keys(asRecord(poetry["dependencies"]))];
  return names
    .map((name) => name.toLowerCase().replace(/_/g, "-"))
    .filter((name) => name !== "" && name !== "python")
    .map((name) => ({ file, ecosystem: "python" as const, name }));
}

function requirementsDependencies(file: string, text: string | null): Dependency[] {
  if (text === null) return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((line) => line !== "" && !line.startsWith("-"))
    .map(dependencyName)
    .map((name) => name.toLowerCase().replace(/_/g, "-"))
    .filter((name) => name !== "")
    .map((name) => ({ file, ecosystem: "python" as const, name }));
}

function cargoDependencies(file: string, document: Record<string, unknown>): Dependency[] {
  const tables = [
    asRecord(document["dependencies"]),
    asRecord(document["dev-dependencies"]),
    asRecord(document["build-dependencies"]),
    asRecord(asRecord(document["workspace"])["dependencies"]),
  ];
  return tables.flatMap((table) =>
    Object.keys(table).map((name) => ({ file, ecosystem: "rust" as const, name: name.toLowerCase().replace(/_/g, "-") })),
  );
}

function goDependencies(file: string, text: string | null): Dependency[] {
  if (text === null) return [];
  const names: string[] = [];
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (line === "") continue;
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ")") {
      inBlock = false;
      continue;
    }
    const block = inBlock ? line.split(/\s+/)[0] : /^require\s+(\S+)\s+\S+/.exec(line)?.[1];
    if (block !== undefined) names.push(block.toLowerCase());
  }
  return names.map((name) => ({ file, ecosystem: "go" as const, name }));
}

function declaredDependencies(tree: Tree): Dependency[] {
  return tree.files.flatMap((file) => {
    const base = baseOf(file);
    if (base === "package.json") return npmDependencies(file, asRecord(tree.json(file)));
    if (base === "pyproject.toml") return pythonDependencies(file, parseToml(tree.text(file)));
    if (/^requirements(?:[-.].*)?\.txt$/.test(base)) return requirementsDependencies(file, tree.text(file));
    if (base === "Cargo.toml") return cargoDependencies(file, parseToml(tree.text(file)));
    if (base === "go.mod") return goDependencies(file, tree.text(file));
    return [];
  });
}

/** Prefix entries end in `/`: `@primer/` names every Primer package. */
function namesMatch(declared: ReadonlySet<string>, wanted: readonly string[]): boolean {
  for (const want of wanted) {
    const needle = want.toLowerCase().replace(/_/g, "-");
    if (needle.endsWith("/")) {
      if ([...declared].some((name) => name.startsWith(needle))) return true;
    } else if (declared.has(needle)) return true;
  }
  return false;
}

/** The files of one ecosystem that declare any of the wanted packages. */
function filesDeclaring(deps: readonly Dependency[], ecosystem: Ecosystem, wanted: readonly string[]): string[] {
  const byFile = new Map<string, Set<string>>();
  for (const dep of deps) {
    if (dep.ecosystem !== ecosystem) continue;
    const names = byFile.get(dep.file) ?? new Set<string>();
    names.add(dep.name);
    byFile.set(dep.file, names);
  }
  return [...byFile.entries()]
    .filter(([, names]) => namesMatch(names, wanted))
    .map(([file]) => file)
    .sort(byCodeUnit);
}

// ---- package lists, straight from design 8.3 and 13.4 ------------------------------

const NPM_WEB_UI = [
  "next", "astro", "vite", "svelte", "@sveltejs/kit", "nuxt", "remix",
  "@remix-run/react", "@remix-run/dev", "@remix-run/node", "@angular/core", "react-dom",
];
const NPM_SERVER = [
  "express", "fastify", "hono", "koa", "@nestjs/core", "@hapi/hapi", "restify", "polka",
  "micro", "elysia", "@adonisjs/core", "@trpc/server", "@apollo/server", "apollo-server",
  "graphql-yoga",
];
const PYTHON_SERVER = [
  "fastapi", "flask", "django", "starlette", "tornado", "aiohttp", "sanic", "pyramid",
  "bottle", "litestar", "uvicorn", "gunicorn",
];
const RUST_SERVER = ["axum", "actix-web", "warp", "rocket", "tower-http", "poem", "salvo", "tide"];
const GO_SERVER = [
  "github.com/gin-gonic/gin", "github.com/labstack/echo", "github.com/labstack/echo/v4",
  "github.com/gofiber/fiber", "github.com/gofiber/fiber/v2", "github.com/gorilla/mux",
  "github.com/go-chi/chi", "github.com/go-chi/chi/v5",
];

const NPM_AI = [
  "@anthropic-ai/sdk", "anthropic", "openai", "@google/genai", "@google/generative-ai",
  "ai", "@ai-sdk/", "langchain", "@langchain/", "llamaindex", "@mistralai/mistralai",
  "cohere-ai", "ollama", "@aws-sdk/client-bedrock-runtime", "@azure/openai",
  "@huggingface/inference", "groq-sdk", "@xenova/transformers",
];
const PYTHON_AI = [
  "anthropic", "openai", "google-genai", "google-generativeai", "langchain",
  "langchain-core", "llama-index", "mistralai", "cohere", "ollama", "litellm",
];
const RUST_AI = ["async-openai", "anthropic", "async-anthropic"];
const GO_AI = ["github.com/sashabaranov/go-openai", "github.com/anthropics/anthropic-sdk-go"];

const NPM_DESIGN_SYSTEM = [
  "@primer/", "@shopify/polaris", "@carbon/", "carbon-components", "carbon-components-react",
  "@fluentui/", "@mui/", "@material-ui/", "@atlaskit/", "@chakra-ui/react",
];

const NPM_DATABASE = [
  "pg", "mysql", "mysql2", "mongodb", "mongoose", "redis", "ioredis", "better-sqlite3",
  "sqlite3", "prisma", "@prisma/client", "typeorm", "sequelize", "drizzle-orm", "knex",
  "@mikro-orm/core", "kysely", "tedious", "mssql", "oracledb",
];
const PYTHON_DATABASE = [
  "psycopg2", "psycopg2-binary", "psycopg", "asyncpg", "pymysql", "mysqlclient", "motor",
  "pymongo", "redis", "sqlalchemy", "alembic", "peewee", "tortoise-orm",
];
const RUST_DATABASE = ["sqlx", "diesel", "sea-orm", "tokio-postgres", "mongodb", "rusqlite", "redis"];
const GO_DATABASE = [
  "gorm.io/gorm", "github.com/jackc/pgx", "github.com/jackc/pgx/v5", "github.com/lib/pq",
  "go.mongodb.org/mongo-driver", "github.com/redis/go-redis", "github.com/jmoiron/sqlx",
];

/** Design 13.4: DTCG token files, the Tailwind theme, and the known design-system
 *  packages (Primer, Polaris, Carbon, Fluent, Material, Atlassian). */
const DTCG_TOKEN_NAMES = new Set(["tokens.json", "design-tokens.json"]);
const TAILWIND_CONFIG = /^tailwind\.config\.[cm]?[jt]s$/;
const TAILWIND_THEME_AT_RULE = /@theme\b|@import\s+["']tailwindcss["']/;
const DOCS_GENERATOR = /^(?:docusaurus\.config\.[cm]?[jt]s|mkdocs\.ya?ml|book\.toml|typedoc\.json|antora\.yml|_config\.yml)$/;
/** `index.html` is a web entry page at the root or in a folder a site is served from. */
const WEB_ENTRY_PAGE = /^(?:index\.html|(?:.+\/)?(?:public|src|app|web|client|site|static|www)\/index\.html)$/;
const DOCKERFILE = /^(?:dockerfile(?:\..+)?|.+\.dockerfile)$/i;
const COMPOSE_FILE = /^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/i;

// ---- language facts ----------------------------------------------------------------

const KOTLIN_GRADLE_PLUGIN_ID = /^(?:org\.jetbrains\.kotlin(?:[.-][\w.-]+)?|kotlin(?:[.-][\w.-]+)?|com\.android\.(?:application|library))$/;
const GRADLE_FILE = /^(?:build|settings)\.gradle(?:\.kts)?$/;
const GRADLE_BUILD_FILE = /^build\.gradle(?:\.kts)?$/;
const KOTLIN_SHORTHAND_PLUGIN = /^(?:jvm|android|multiplatform|js|native|wasm|plugin\.[\w.-]+)$/;

function normalizeCatalogName(name: string): string {
  return name.replace(/[-_.]/g, "").toLowerCase();
}

function gradlePluginCatalog(tree: Tree): ReadonlyMap<string, string> {
  const catalog = new Map<string, string>();
  for (const file of filesWhere(tree, (_path, base) => base.endsWith(".versions.toml"))) {
    const plugins = asRecord(parseToml(tree.text(file))["plugins"]);
    for (const [alias, entry] of Object.entries(plugins)) {
      const id = typeof entry === "string" ? entry : asRecord(entry)["id"];
      if (typeof id === "string") catalog.set(normalizeCatalogName(alias), id);
    }
  }
  return catalog;
}

function conventionalPluginId(alias: string): string {
  const name = normalizeCatalogName(alias);
  const kotlin = /^kotlin(jvm|android|multiplatform|js|native|wasm)$/.exec(name);
  if (kotlin !== null) return `org.jetbrains.kotlin.${kotlin[1] ?? ""}`;
  const android = /^android(application|library)$/.exec(name);
  return android === null ? "" : `com.android.${android[1] ?? ""}`;
}

function withoutGradleComments(text: string): string {
  let result = "";
  let quote = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    const next = text[index + 1] ?? "";
    if (quote !== "") {
      result += char;
      if (char === "\\") {
        result += next;
        index += 1;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "'" || char === "\"") {
      quote = char;
      result += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
      result += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1;
      index += 1;
      result += " ";
      continue;
    }
    result += char;
  }
  return result;
}

function appliedGradlePlugins(text: string, catalog: ReadonlyMap<string, string>): string[] {
  const source = withoutGradleComments(text);
  const ids: string[] = [];
  const declared = /(?:\bid\s*\(?\s*|\bapply\s+plugin\s*:\s*|\bapply\s*\(\s*plugin\s*=\s*)["']([^"']+)["']/g;
  for (const match of source.matchAll(declared)) ids.push(match[1] ?? "");
  const shorthand = /\bkotlin\s*\(\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(shorthand)) {
    const name = match[1] ?? "";
    if (KOTLIN_SHORTHAND_PLUGIN.test(name)) ids.push(`kotlin.${name}`);
  }
  const aliases = /\balias\s*\(\s*libs\.plugins\.([A-Za-z0-9_.]+)\s*\)/g;
  for (const match of source.matchAll(aliases)) {
    const alias = match[1] ?? "";
    const id = catalog.get(normalizeCatalogName(alias)) ?? conventionalPluginId(alias);
    if (id !== "") ids.push(id);
  }
  return ids;
}

function readLanguages(tree: Tree, facts: FactList): void {
  const tsconfigs = filesWhere(tree, (_path, base) => base === "tsconfig.json");
  const manifests = filesWhere(tree, (_path, base) => base === "package.json");
  // The manifest alone is JavaScript; the tsconfig is what makes the tree TypeScript.
  if (tsconfigs.length > 0) facts.add("language.typescript", [...tsconfigs, ...manifests]);
  else facts.add("language.javascript", manifests);

  facts.add("language.rust", filesWhere(tree, (_path, base) => base === "Cargo.toml"));
  facts.add("language.go", filesWhere(tree, (_path, base) => base === "go.mod"));
  facts.add("language.python", filesWhere(tree, (_path, base) => base === "pyproject.toml"));
  facts.add("language.dotnet", filesWhere(tree, (path) => /\.(?:csproj|sln)$/i.test(path)));

  // Java and Kotlin share the Gradle files: the Kotlin plugin in one of them is what
  // makes that file Kotlin's evidence instead of Java's.
  const gradle = filesWhere(tree, (_path, base) => GRADLE_FILE.test(base));
  const catalog = gradlePluginCatalog(tree);
  const kotlinGradle = gradle.filter((file) =>
    appliedGradlePlugins(tree.text(file) ?? "", catalog).some((id) => KOTLIN_GRADLE_PLUGIN_ID.test(id)),
  );
  facts.add("language.kotlin", [
    ...kotlinGradle,
    ...filesWhere(tree, (path) => path.endsWith(".kt")),
    ...filesWhere(tree, (_path, base) => base === "AndroidManifest.xml"),
  ]);
  facts.add("language.java", [
    ...filesWhere(tree, (_path, base) => base === "pom.xml"),
    ...gradle.filter((file) => GRADLE_BUILD_FILE.test(baseOf(file)) && !kotlinGradle.includes(file)),
  ]);

  facts.add("language.swift", [
    ...filesWhere(tree, (path, base) => base === "Package.swift" || path.endsWith(".swift")),
    ...filesWhere(tree, (path) => /\.(?:xcodeproj|xcworkspace)\//.test(path)),
  ]);
}

// ---- project facts -----------------------------------------------------------------

/** A JSON token file is DTCG only when it carries the format's own keys: a file called
 *  `tokens.json` that holds an OAuth token is not a design system. */
function isDtcgTokenFile(tree: Tree, path: string, base: string): boolean {
  if (!base.endsWith(".tokens.json") && !DTCG_TOKEN_NAMES.has(base)) return false;
  return hasDtcgKeys(tree.json(path), 0);
}

function hasDtcgKeys(value: unknown, depth: number): boolean {
  if (depth > 8) return false;
  if (Array.isArray(value)) return value.some((item) => hasDtcgKeys(item, depth + 1));
  const record = asRecord(value);
  if ("$value" in record || "$type" in record) return true;
  return Object.values(record).some((item) => typeof item === "object" && item !== null && hasDtcgKeys(item, depth + 1));
}

function readProjectFacts(tree: Tree, facts: FactList, deps: readonly Dependency[]): void {
  facts.add("project.has-web-ui", [
    ...filesDeclaring(deps, "npm", NPM_WEB_UI),
    ...filesWhere(tree, (path) => WEB_ENTRY_PAGE.test(path)),
  ]);

  facts.add("project.has-design-system", [
    ...filesWhere(tree, (path, base) => isDtcgTokenFile(tree, path, base)),
    ...filesWhere(tree, (_path, base) => TAILWIND_CONFIG.test(base)),
    ...filesWhere(tree, (path) => path.endsWith(".css") && TAILWIND_THEME_AT_RULE.test(tree.text(path) ?? "")),
    ...filesDeclaring(deps, "npm", NPM_DESIGN_SYSTEM),
  ]);

  facts.add("project.has-ai-features", [
    ...filesDeclaring(deps, "npm", NPM_AI),
    ...filesDeclaring(deps, "python", PYTHON_AI),
    ...filesDeclaring(deps, "rust", RUST_AI),
    ...filesDeclaring(deps, "go", GO_AI),
  ]);

  const dotnetWeb = filesWhere(tree, (path) => path.endsWith(".csproj") && /Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore\.App/.test(tree.text(path) ?? ""));
  const javaServer = filesWhere(
    tree,
    (path, base) =>
      (base === "pom.xml" || GRADLE_FILE.test(base)) &&
      /spring-boot|quarkus|micronaut|ktor-server/.test(tree.text(path) ?? ""),
  );
  facts.add("project.has-server", [
    ...filesDeclaring(deps, "npm", NPM_SERVER),
    ...filesDeclaring(deps, "python", PYTHON_SERVER),
    ...filesDeclaring(deps, "rust", RUST_SERVER),
    ...filesDeclaring(deps, "go", GO_SERVER),
    ...dotnetWeb,
    ...javaServer,
    ...filesWhere(tree, (_path, base) => DOCKERFILE.test(base)),
  ]);

  facts.add("project.has-api", filesWhere(tree, (_path, base) => /^(?:openapi|swagger)\.(?:ya?ml|json)$/i.test(base)));

  const migrationFiles = filesWhere(
    tree,
    (path, base) =>
      path.endsWith(".sql") ||
      /(?:^|\/)migrations?\//i.test(path) ||
      base === "schema.prisma" ||
      base === "alembic.ini" ||
      base === "knexfile.js",
  );
  facts.add("project.has-database", [
    ...migrationFiles,
    ...filesDeclaring(deps, "npm", NPM_DATABASE),
    ...filesDeclaring(deps, "python", PYTHON_DATABASE),
    ...filesDeclaring(deps, "rust", RUST_DATABASE),
    ...filesDeclaring(deps, "go", GO_DATABASE),
    ...filesWhere(tree, (path) => path.endsWith(".csproj") && /EntityFrameworkCore/.test(tree.text(path) ?? "")),
  ]);

  facts.add("project.has-docs", [
    ...filesWhere(tree, (path) => /(?:^|\/)docs\//.test(path)),
    ...filesWhere(tree, (path) => /\.(?:md|mdx)$/i.test(path)),
    ...filesWhere(tree, (_path, base) => DOCS_GENERATOR.test(base)),
  ]);

  const catalog = gradlePluginCatalog(tree);
  facts.add("project.has-mobile-app", [
    ...filesWhere(tree, (_path, base) => base === "AndroidManifest.xml"),
    ...filesWhere(tree, (_path, base) => base === "Info.plist"),
    ...filesWhere(
      tree,
      (path, base) =>
        base === "project.pbxproj" &&
        /productType\s*=\s*"com\.apple\.product-type\.application"/.test(tree.text(path) ?? ""),
    ),
    ...filesWhere(
      tree,
      (path, base) =>
        GRADLE_FILE.test(base) &&
        appliedGradlePlugins(tree.text(path) ?? "", catalog).some((id) => id === "com.android.application"),
    ),
  ]);

  readDeclarations(tree, facts);
}

const DECLARED_BOOLEAN_FACTS = ["project.has-bff", "project.wants-iso-27001"] as const;

/** `.ai-engineering/config.toml` is read for a closed list of declarations (design 8.3, 8.6):
 *  any other `[facts]` key is ignored, so a typo cannot print a fact no rule knows.
 *  A missing file is not a gap: only what the tree cannot show needs declaring. */
function readDeclarations(tree: Tree, facts: FactList): void {
  const path = ".ai-engineering/config.toml";
  const document = parseToml(tree.text(path));
  if (typeof document["customer"] === "string" && document["customer"].trim() !== "") {
    facts.add("project.has-customer-profile", [path]);
  }
  const declaredFacts = asRecord(document["facts"]);
  for (const id of DECLARED_BOOLEAN_FACTS) {
    if (declaredFacts[id] === true) facts.add(id, [path]);
  }
}

// ---- infrastructure and cloud facts ------------------------------------------------

type TextDocument = { readonly path: string; readonly text: string };

type Markers = {
  readonly tree: Tree;
  readonly deps: readonly Dependency[];
  readonly dockerfiles: readonly string[];
  readonly kubernetes: readonly string[];
  readonly arm: readonly string[];
  readonly templates: readonly TextDocument[];
  /** Every document a resource type or provider block can live in. */
  readonly iacDocuments: readonly TextDocument[];
};

const ARM_SCHEMA = /deploymenttemplate\.json/i;

function isArmTemplate(tree: Tree, path: string, base: string): boolean {
  if (!/\.json$/i.test(base)) return false;
  const schema = asRecord(tree.json(path))["$schema"];
  return typeof schema === "string" && ARM_SCHEMA.test(schema);
}
const CLOUDFORMATION_MARKER = /AWSTemplateFormatVersion|AWS::CloudFormation::/;
const SAM_MARKER = /AWS::Serverless::/;
const KUBERNETES_MARKER = /^apiVersion:\s*\S/m;
const KUBERNETES_KIND = /^kind:\s*\S/m;

function textDocuments(tree: Tree, paths: readonly string[]): TextDocument[] {
  return paths.flatMap((path) => {
    const body = tree.text(path);
    return body === null ? [] : [{ path, text: body }];
  });
}

/** The documents a cloud marker can be read from: Terraform, Bicep, ARM and
 *  CloudFormation templates, and the JSON/YAML/TOML a resource block can hide in. */
function iacDocumentsOf(tree: Tree): TextDocument[] {
  const candidates = filesWhere(tree, (path, base) => {
    if (SKIPPED_FILES.has(base.toLowerCase())) return false;
    return /\.(?:tf|bicep|bicepparam|json|ya?ml|toml)$/i.test(path);
  });
  return textDocuments(tree, candidates);
}

function readMarkers(tree: Tree, deps: readonly Dependency[]): Markers {
  const dockerfiles = filesWhere(tree, (_path, base) => DOCKERFILE.test(base));
  const templates = textDocuments(
    tree,
    filesWhere(tree, (_path, base) => /^template\.(?:ya?ml|json)$/i.test(base)),
  );
  const arm = filesWhere(tree, (path, base) => isArmTemplate(tree, path, base));
  const kubernetes = filesWhere(
    tree,
    (path) =>
      /\.ya?ml$/i.test(path) &&
      KUBERNETES_MARKER.test(tree.text(path) ?? "") &&
      KUBERNETES_KIND.test(tree.text(path) ?? ""),
  );
  return { tree, deps, dockerfiles, kubernetes, arm, templates, iacDocuments: iacDocumentsOf(tree) };
}

/** Letting one document match on two halves — `Microsoft.Web/sites` that is not a
 *  function app is App Service, and the same string with `functionapp` is not. */
type TextMatch = (text: string) => boolean;

function anyOf(...patterns: readonly RegExp[]): TextMatch {
  return (text) => patterns.some((pattern) => pattern.test(text));
}

type CloudProvider = {
  readonly id: string;
  readonly matches: readonly TextMatch[];
  readonly files: readonly RegExp[];
  readonly dependencies?: readonly string[];
};

const CLOUD_PROVIDERS: readonly CloudProvider[] = [
  {
    id: "cloud.azure",
    matches: [
      anyOf(/Microsoft\.[A-Za-z][A-Za-z0-9]*\/[A-Za-z0-9]/, /provider\s+"(?:azurerm|azapi)"/, /resource\s+"(?:azurerm|azapi)_[a-z0-9_]+"/),
    ],
    files: [/^bicepconfig\.json$/, /^staticwebapp\.config\.json$/],
  },
  {
    id: "cloud.aws",
    matches: [anyOf(/AWS::[A-Za-z0-9]+::/, /provider\s+"aws"/, /resource\s+"aws_[a-z0-9_]+"/, /data\s+"aws_[a-z0-9_]+"/)],
    files: [/^samconfig\.toml$/, /^cdk\.json$/],
  },
  {
    id: "cloud.gcp",
    matches: [anyOf(/provider\s+"google(?:-beta)?"/, /resource\s+"google_[a-z0-9_]+"/, /data\s+"google_[a-z0-9_]+"/)],
    files: [/^app\.ya?ml$/],
    dependencies: ["@google-cloud/functions-framework", "functions-framework"],
  },
];

type CloudTarget = {
  readonly id: string;
  readonly matches?: readonly TextMatch[];
  readonly files?: readonly RegExp[];
  /** A second proof that must exist too: a container target needs its Dockerfile. */
  readonly needsDockerfile?: true;
};

const AZURE_SITE_TYPE = /^Microsoft\.Web\/sites$/i;

function jsonHasAppServiceSite(value: unknown, depth: number): boolean {
  if (depth > 8) return false;
  if (Array.isArray(value)) return value.some((item) => jsonHasAppServiceSite(item, depth + 1));
  const record = asRecord(value);
  if (
    typeof record["type"] === "string" &&
    AZURE_SITE_TYPE.test(record["type"]) &&
    !/functionapp/i.test(typeof record["kind"] === "string" ? record["kind"] : "")
  ) {
    return true;
  }
  return Object.values(record).some((item) =>
    typeof item === "object" && item !== null && jsonHasAppServiceSite(item, depth + 1),
  );
}

function hasAppServiceSite(text: string): boolean {
  const sites = [...text.matchAll(/Microsoft\.Web\/sites(?![\w/])/gi)];
  if (sites.length === 0) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    for (let index = 0; index < sites.length; index += 1) {
      const match = sites[index];
      if (match === undefined) continue;
      const next = sites[index + 1]?.index;
      const entry = text.slice((match.index ?? 0) + match[0].length, next ?? text.length);
      const kind = /["']?kind["']?\s*[:=]\s*["']?([A-Za-z0-9,_-]+)/i.exec(entry)?.[1] ?? "";
      if (!/functionapp/i.test(kind)) return true;
    }
    return false;
  }
  return jsonHasAppServiceSite(parsed, 0);
}

const CLOUD_TARGETS: readonly CloudTarget[] = [
  // Azure (design 9.7.3)
  { id: "cloud.target.logic-apps", files: [/^workflow\.json$/] },
  {
    id: "cloud.target.container-apps",
    matches: [anyOf(/Microsoft\.App\/[A-Za-z]/, /resource\s+"azurerm_container_app"/)],
    needsDockerfile: true,
  },
  { id: "cloud.target.aks", matches: [anyOf(/Microsoft\.ContainerService\/managedClusters/, /resource\s+"azurerm_kubernetes_cluster"/)] },
  {
    id: "cloud.target.app-service",
    matches: [
      (text) =>
        hasAppServiceSite(text) ||
        /resource\s+"(?:azure(?:rm)?_(?:linux_|windows_)?web_app|azurerm_app_service)"/.test(text),
    ],
  },
  { id: "cloud.target.api-management", matches: [anyOf(/Microsoft\.ApiManagement\/service/, /resource\s+"azurerm_api_management"/)] },
  { id: "cloud.target.static-web-apps", files: [/^staticwebapp\.config\.json$/] },
  // AWS (design 9.7.4)
  {
    id: "cloud.target.lambda",
    matches: [anyOf(/AWS::Serverless::Function/, /AWS::Lambda::Function/, /resource\s+"aws_lambda_function"/)],
  },
  {
    id: "cloud.target.step-functions",
    matches: [anyOf(/AWS::Serverless::StateMachine/, /AWS::StepFunctions::StateMachine/, /resource\s+"aws_sfn_state_machine"/)],
  },
  {
    id: "cloud.target.ecs",
    matches: [anyOf(/AWS::ECS::TaskDefinition/, /resource\s+"aws_ecs_task_definition"/)],
    needsDockerfile: true,
  },
  { id: "cloud.target.eks", matches: [anyOf(/AWS::EKS::Cluster/, /resource\s+"aws_eks_cluster"/)] },
  { id: "cloud.target.app-runner", matches: [anyOf(/AWS::AppRunner::Service/, /resource\s+"aws_apprunner_service"/)] },
  {
    id: "cloud.target.api-gateway",
    matches: [
      anyOf(
        /AWS::ApiGatewayV?2?::/,
        /resource\s+"aws_(?:api_gateway_[a-z0-9_]+|apigatewayv?2?_(?:rest_)?api)"/,
        /resource\s+"google_api_gateway_[a-z0-9_]+"/,
        /resource\s+"google_apigee_[a-z0-9_]+"/,
      ),
    ],
  },
  // Google Cloud (design 9.7.5)
  {
    id: "cloud.target.cloud-run",
    matches: [anyOf(/resource\s+"google_cloud_run_(?:v2_)?(?:service|job)"/)],
    needsDockerfile: true,
  },
  { id: "cloud.target.gke", matches: [anyOf(/resource\s+"google_container_cluster"/)] },
  { id: "cloud.target.app-engine", files: [/^app\.ya?ml$/] },
];

/** Azure Functions is `host.json` plus function code (design 9.7.3): either a
 *  function.json, a C# `[FunctionName]`, a v4 JS `app.http(`, or a Python trigger. */
function azureFunctionsEvidence(tree: Tree): string[] {
  const hosts = filesWhere(tree, (_path, base) => base === "host.json");
  if (hosts.length === 0) return [];
  const code = [
    ...filesWhere(tree, (_path, base) => base === "function.json"),
    ...filesWhere(tree, (path) => path.endsWith(".cs") && /\[FunctionName\b/.test(tree.text(path) ?? "")),
    ...filesWhere(tree, (path) => /\.(?:js|ts|mjs|cjs)$/.test(path) && /app\.http\(/.test(tree.text(path) ?? "")),
    ...filesWhere(tree, (path) => path.endsWith(".py") && /@app\.(?:route|function_name|blob_trigger|queue_trigger|timer_trigger|assistant)/.test(tree.text(path) ?? "")),
  ];
  return code.length === 0 ? [] : [...hosts, ...code];
}

function readInfrastructure(markers: Markers, facts: FactList): void {
  const { tree } = markers;
  const iacEvidence: string[] = [];
  const addIac = (id: string, paths: readonly string[]): void => {
    if (paths.length === 0) return;
    facts.add(id, paths);
    iacEvidence.push(...paths);
  };

  addIac("iac.terraform", filesWhere(tree, (path) => path.endsWith(".tf")));
  addIac("iac.bicep", filesWhere(tree, (path, base) => /\.(?:bicep|bicepparam)$/i.test(path) || base === "bicepconfig.json"));
  addIac("iac.arm", markers.arm);
  addIac(
    "iac.cloudformation",
    markers.templates.filter((template) => CLOUDFORMATION_MARKER.test(template.text)).map((template) => template.path),
  );
  const samTemplates = markers.templates.filter((template) => SAM_MARKER.test(template.text)).map((template) => template.path);
  addIac("iac.sam", [...filesWhere(tree, (_path, base) => base === "samconfig.toml"), ...samTemplates]);
  addIac("iac.cdk", filesWhere(tree, (_path, base) => base === "cdk.json"));
  addIac("iac.pulumi", filesWhere(tree, (_path, base) => base === "Pulumi.yaml"));
  addIac("iac.helm", filesWhere(tree, (_path, base) => base === "Chart.yaml"));
  addIac("iac.kustomize", filesWhere(tree, (_path, base) => /^kustomization\.ya?ml$/.test(base)));
  addIac("iac.kubernetes", markers.kubernetes);
  addIac("iac.dockerfile", markers.dockerfiles);
  facts.add("project.has-infrastructure", iacEvidence);

  facts.add("project.has-containers", [
    ...markers.dockerfiles,
    ...filesWhere(tree, (_path, base) => COMPOSE_FILE.test(base)),
    ...filesWhere(tree, (_path, base) => base === "Chart.yaml" || /^kustomization\.ya?ml$/.test(base)),
    ...markers.kubernetes,
  ]);

  readCloud(markers, facts);
}

function readCloud(markers: Markers, facts: FactList): void {
  const { tree, deps, iacDocuments } = markers;

  for (const provider of CLOUD_PROVIDERS) {
    const matched = iacDocuments.filter((document) => provider.matches.some((match) => match(document.text))).map((document) => document.path);
    const markerFiles = filesWhere(tree, (_path, base) => provider.files.some((pattern) => pattern.test(base)));
    const dependencyFiles = (provider.dependencies ?? []).flatMap((name) => [
      ...filesDeclaring(deps, "npm", [name]),
      ...filesDeclaring(deps, "python", [name]),
    ]);
    facts.add(provider.id, [...matched, ...markerFiles, ...dependencyFiles]);
  }

  for (const target of CLOUD_TARGETS) {
    if (target.needsDockerfile === true && markers.dockerfiles.length === 0) continue;
    const matched = iacDocuments
      .filter((document) => (target.matches ?? []).some((match) => match(document.text)))
      .map((document) => document.path);
    const markerFiles = filesWhere(tree, (_path, base) => (target.files ?? []).some((pattern) => pattern.test(base)));
    facts.add(target.id, [...matched, ...markerFiles]);
  }

  facts.add("cloud.target.azure-functions", azureFunctionsEvidence(tree));
  facts.add("cloud.target.cloud-run-functions", [
    ...filesDeclaring(deps, "npm", ["@google-cloud/functions-framework"]),
    ...filesDeclaring(deps, "python", ["functions-framework"]),
  ]);
}

// ---- forge and CI facts -------------------------------------------------------------

/** The host of the `origin` remote's URL, or null when there is none. The URL never
 *  leaves this function: a remote can embed a credential and no output prints it. */
function originHost(config: string): string | null {
  let inOrigin = false;
  let url: string | null = null;
  for (const line of config.split(/\r?\n/)) {
    const section = /^\s*\[(.+?)\]\s*$/.exec(line);
    if (section !== null) {
      inOrigin = /^remote\s+"origin"$/.test(section[1] ?? "");
      continue;
    }
    if (!inOrigin) continue;
    const match = /^\s*url\s*=\s*(.+?)\s*$/.exec(line);
    if (match !== null) {
      url = match[1] ?? null;
      break;
    }
  }
  if (url === null) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    try {
      return new URL(url).hostname.toLowerCase() || null;
    } catch {
      return null;
    }
  }
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):/.exec(url);
  return scp === null ? null : (scp[1] ?? "").toLowerCase() || null;
}

function readForgeAndCi(tree: Tree, facts: FactList): void {
  // A linked worktree keeps its .git/config outside the tree, so a clone is the only
  // tree whose origin file is inside it — and that file is the evidence named.
  const host = originHost(tree.text(".git/config") ?? "");
  if (host === "github.com") facts.add("forge.github", [".git/config"]);
  if (host !== null && (host === "dev.azure.com" || host.endsWith(".dev.azure.com") || host.endsWith(".visualstudio.com"))) {
    facts.add("forge.azure-devops", [".git/config"]);
  }

  facts.add("ci.github-actions", filesWhere(tree, (path) => /^\.github\/workflows\/.+\.ya?ml$/.test(path)));
  facts.add(
    "ci.azure-pipelines",
    filesWhere(tree, (_path, base) => base === "azure-pipelines.yml" || base === "azure-pipelines.yaml"),
  );
}

// ---- the entry point ----------------------------------------------------------------

/** Every fact the tree at `root` proves, sorted by id, each with the files that prove
 *  it. An empty list means the tree proves nothing this detector knows: never a guess. */
export function detectFacts(root: string): DetectedFact[] {
  const tree = scanTree(root);
  const deps = declaredDependencies(tree);
  const facts = factList();
  readLanguages(tree, facts);
  readProjectFacts(tree, facts, deps);
  readInfrastructure(readMarkers(tree, deps), facts);
  readForgeAndCi(tree, facts);
  return facts.sorted();
}
