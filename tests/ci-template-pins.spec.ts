import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import {
  freePort,
  gateOf,
  parsedJobs,
  runDependenciesStep,
  runFloorStep as runFloorStepIn,
  SERVED_APP,
  type FloorStepRun,
  type Provider,
} from "./fixtures/a11y-floor-step.ts";
import { SCHEMA_COPY, SCHEMA_PIN } from "../scripts/release-version.ts";

const ROOT = resolve(import.meta.dir, "..");
const TEMPLATE = resolve(ROOT, "templates/ci.yml.tpl");
const WORKFLOWS = resolve(ROOT, ".github/workflows");
const TOOLCHAIN = resolve(ROOT, "scripts/toolchain.sh");

const template = readFileSync(TEMPLATE, "utf8");
const azureTemplate = readFileSync(resolve(ROOT, "templates/azure-pipelines.yml.tpl"), "utf8");
const packageVersion = (JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }).version;
const ENGINE_PIN = "@arcasiles/web-quality@1.3.0";
const toolchain = readFileSync(TOOLCHAIN, "utf8");

function pinOf(source: string, name: string): string | undefined {
  return source.match(new RegExp(`${name}@([0-9a-f]{40})(?: # (v[\\d.]+))?`))?.[0];
}

function toolchainValue(key: string): string {
  return toolchain.match(new RegExp(`^${key}=(.+)$`, "m"))?.[1] ?? "";
}

// The template embeds version + sha256 inline ("ver=X" + "echo "<sha>  name.tgz").
function templateToolPin(tool: string, source: string = template): string {
  const ver = source.match(new RegExp(`ver=([\\d.]+)[\\s\\S]{0,120}?${tool}_`))?.[1] ?? "";
  const sha256 = source.match(new RegExp(`"([0-9a-f]{64})\\s+${tool}\\.tgz"`))?.[1] ?? "";
  return `${ver} ${sha256}`;
}

function aiEngVersion(source: string): string {
  return source.match(/^ {2}AI_ENG_VERSION: (v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/m)?.[1] ?? "";
}

function toolchainToolPin(prefix: string): string {
  return `${toolchainValue(`${prefix}_VERSION`)} ${toolchainValue(`${prefix}_SHA256`)}`;
}

// Failures name the file to regenerate, not just the diff.
function expectSamePin(actual: string, expected: string, regenerate: string): void {
  expect(`${regenerate} pins ${actual} — regenerate it to pin ${expected}`).toBe(
    `${regenerate} pins ${expected} — regenerate it to pin ${expected}`,
  );
}

describe("ci template pins track their source of truth", () => {
  test("the floor engine pin matches docs/web-floor.md and the audit skill", () => {
    for (const file of ["docs/web-floor.md", "skills/ai-audit-design/SKILL.md", "skills/ai-audit-design/references/fixes.md"]) {
      const text = readFileSync(resolve(ROOT, file), "utf8");
      expect(text, `${file} pins the engine the templates pin`).toContain(ENGINE_PIN);
      expect(text, `${file} keeps no old engine pin`).not.toContain("@arcasiles/web-quality@1.0.2");
    }
  });

  test("AI_ENG_VERSION in both templates tracks package.json", () => {
    const expected = `v${packageVersion}`;
    expectSamePin(aiEngVersion(template), expected, "templates/ci.yml.tpl (source of truth: package.json)");
    expectSamePin(aiEngVersion(azureTemplate), expected, "templates/azure-pipelines.yml.tpl (source of truth: package.json)");
  });

  test("actions/checkout is one pin across the template and every workflow", () => {
    const expected = pinOf(template, "actions/checkout") ?? "(none)";
    const offenders = readdirSync(WORKFLOWS)
      .filter((name) => name.endsWith(".yml"))
      .map((name) => ({ name, pin: pinOf(readFileSync(resolve(WORKFLOWS, name), "utf8"), "actions/checkout") }))
      .filter((entry) => entry.pin !== undefined && entry.pin !== expected)
      .map((entry) => `${entry.name} pins ${entry.pin}`);
    expectSamePin(offenders.join(", ") || expected, expected, "templates/ci.yml.tpl (source of truth: every .github/workflows/*.yml)");
  });

  test("gitleaks version + sha256 match scripts/toolchain.sh", () => {
    expectSamePin(
      templateToolPin("gitleaks"),
      toolchainToolPin("GITLEAKS"),
      "templates/ci.yml.tpl (source of truth: scripts/toolchain.sh)",
    );
  });

  test("trivy version + sha256 match scripts/toolchain.sh", () => {
    expectSamePin(
      templateToolPin("trivy"),
      toolchainToolPin("TRIVY"),
      "templates/ci.yml.tpl (source of truth: scripts/toolchain.sh)",
    );
  });

  for (const tool of ["gitleaks", "trivy"]) {
    test(`${tool} version + sha256 in the Azure template match scripts/toolchain.sh`, () => {
      expectSamePin(
        templateToolPin(tool, azureTemplate),
        toolchainToolPin(tool.toUpperCase()),
        "templates/azure-pipelines.yml.tpl (source of truth: scripts/toolchain.sh)",
      );
    });
  }
});

// A pin that tracks package.json is only true until the next bump, so the mechanism that
// maintains it is covered here too: a scratch tree carrying a bumped package.json, never
// the real templates. The sync runs as the version workflow runs it, through the script.
const SYNC = resolve(ROOT, "scripts/sync-ci-template-pins.ts");
const PINNED_TEMPLATES = ["templates/ci.yml.tpl", "templates/azure-pipelines.yml.tpl"];
const scratchRoots: string[] = [];

afterAll(() => {
  for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
});

function scratchTree(version: string): string {
  const root = mkdtempSync(join(tmpdir(), "ci-template-pins-"));
  scratchRoots.push(root);
  mkdirSync(join(root, "templates"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ version }));
  for (const file of PINNED_TEMPLATES) copyFileSync(resolve(ROOT, file), join(root, file));
  return root;
}

const runSync = (root: string) => spawnSync(process.execPath, [SYNC, root], { encoding: "utf8" });
const templateIn = (root: string, file: string): string => readFileSync(join(root, file), "utf8");
// Blank the value so two pins compare equal only when every other byte matches too.
const withoutPinValue = (text: string): string => text.replace(/^( *AI_ENG_VERSION: )v\S+$/m, "$1<value>");

describe("the version bump rewrites the template pins", () => {
  for (const version of ["9.9.9", "3.3.0-rc.1"]) {
    test(`both templates follow a bumped package.json (${version}), and nothing else is touched`, () => {
      const root = scratchTree(version);
      const before = PINNED_TEMPLATES.map((file) => templateIn(root, file));
      const run = runSync(root);
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
      PINNED_TEMPLATES.forEach((file, index) => {
        const after = templateIn(root, file);
        expect(aiEngVersion(after)).toBe(`v${version}`);
        expect(withoutPinValue(after)).toBe(withoutPinValue(before[index] ?? ""));
      });
    });
  }

  test("a second run writes nothing", () => {
    const root = scratchTree("9.9.9");
    expect(runSync(root).status).toBe(0);
    const settled = PINNED_TEMPLATES.map((file) => templateIn(root, file));
    const rerun = runSync(root);
    expect(rerun.status).toBe(0);
    expect(rerun.stdout).toContain("already pins this version");
    expect(PINNED_TEMPLATES.map((file) => templateIn(root, file))).toEqual(settled);
  });

  test("a template that lost its pin fails loudly, naming the file and the key", () => {
    const root = scratchTree("9.9.9");
    const orphan = PINNED_TEMPLATES[1] ?? "";
    writeFileSync(join(root, orphan), templateIn(root, orphan).replace(/^ *AI_ENG_VERSION: .*$/m, ""));
    const run = runSync(root);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(orphan);
    expect(run.stderr).toContain("AI_ENG_VERSION");
  });
});

// Accessibility is switched on by detection: a tree that renders a page receives the a11y
// job with no file to write, and a tree that renders none keeps the bytes ai-eng has already
// installed in every repository. `web-floor.config.*` is an override the engine reads, not a
// switch, so it changes nothing about which projects are measured.
const BASE_GATES: Readonly<Record<Provider, string>> = {
  "github-actions": resolve(ROOT, "tests/fixtures/ci/non-frontend-ci.yml"),
  "azure-pipelines": resolve(ROOT, "tests/fixtures/ci/non-frontend-azure-pipelines.yml"),
};

function project(manifest: Record<string, unknown> | null, files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "a11y-gate-"));
  scratchRoots.push(root);
  if (manifest !== null) writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** A floor config whose routes live on a server the runner can reach. */
function withFloorConfig(root: string): string {
  writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "https://staging.example.com/", routes: ["/"] }));
  return root;
}

/** A project detection sees as a web UI, whatever else it declares: the job is there to run. */
function webProject(manifest: Record<string, unknown> = {}, files: Record<string, string> = {}): string {
  return project({ dependencies: { next: "16.4.2" }, ...manifest }, files);
}

/** The tree as git sees it: every file it does not ignore is staged. */
function tracked(root: string): string {
  for (const args of [["init", "-q"], ["add", "-A"]]) {
    const git = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    if (git.status !== 0) throw new Error(`git ${args[0]} failed: ${git.stderr}`);
  }
  return root;
}

function runFloorStep(provider: Provider, root: string): FloorStepRun {
  return runFloorStepIn(provider, root, scratchRoots);
}

/** The jobs a YAML gate declares, through a parser rather than a search of its text. */
function jobsOf(provider: Provider, gate: string): string[] {
  const parsed = Bun.YAML.parse(gate) as { jobs?: Record<string, unknown> | Array<{ job: string }> };
  const jobs = parsed.jobs ?? {};
  return Array.isArray(jobs) ? jobs.map((job) => job.job) : Object.keys(jobs);
}

/** Every `uses:` the gate really declares, read from its parsed steps. */
function actionRefs(provider: Provider, gate: string): string[] {
  return parsedJobs(gate).flatMap((job) => (job.steps ?? []).flatMap((step) => (step.uses === undefined ? [] : [step.uses])));
}

describe("the a11y job switches on by detection, with no config file", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    const base = readFileSync(BASE_GATES[provider], "utf8");
    const withoutJob = jobsOf(provider, base);

    test(`${provider}: a site framework adds one job, pinned like the rest`, () => {
      const gate = gateOf(provider, project({ dependencies: { next: "16.4.2" }, scripts: { start: "next start" } }));
      expect(jobsOf(provider, gate)).toEqual([...withoutJob, "a11y"]);
      const refs = actionRefs(provider, gate);
      // Azure uses no `uses:` at all: its steps are bash and a checkout shorthand.
      if (provider === "github-actions") expect(refs.length).toBeGreaterThan(0);
      expect(refs.filter((ref) => !/@[0-9a-f]{40}/.test(ref))).toEqual([]);
    });

    test(`${provider}: a vite app is detected by its index.html entry, and a vite library is not`, () => {
      const app = project({ devDependencies: { vite: "7.1.0" }, scripts: { build: "vite build" } }, { "index.html": "<!doctype html>" });
      expect(jobsOf(provider, gateOf(provider, app))).toContain("a11y");
      const library = project({ devDependencies: { vite: "7.1.0" }, scripts: { build: "vite build --lib" } });
      expect(jobsOf(provider, gateOf(provider, library))).toEqual(withoutJob);
    });

    test(`${provider}: a UI library is no page on its own: an Ink CLI and a component library get no job`, () => {
      const inkCli = project({ bin: { greet: "dist/cli.js" }, dependencies: { ink: "6.3.1", react: "19.0.0" }, scripts: { build: "tsc" } });
      expect(jobsOf(provider, gateOf(provider, inkCli))).toEqual(withoutJob);
      const componentLibrary = project(
        { devDependencies: { react: "19.0.0", "react-dom": "19.0.0", vue: "3.5.22" }, scripts: { build: "tsc" } },
        { "dist/index.js": "export {};\n" },
      );
      expect(jobsOf(provider, gateOf(provider, componentLibrary))).toEqual(withoutJob);
    });

    test(`${provider}: a built page git tracks is a web UI, and one git ignores decides nothing`, () => {
      const files = { "dist/assets/index.html": "<!doctype html>" };
      const committed = tracked(project({ dependencies: { react: "19.0.0", "react-dom": "19.0.0" } }, files));
      expect(jobsOf(provider, gateOf(provider, committed))).toContain("a11y");
      const ignored = tracked(project({ dependencies: { react: "19.0.0" } }, { ...files, ".gitignore": "dist/\n" }));
      expect(jobsOf(provider, gateOf(provider, ignored))).toEqual(withoutJob);
    });

    test(`${provider}: public is build output only for a tree with no package.json`, () => {
      const railsAssets = tracked(
        project(
          { scripts: { test: "node test.js" } },
          { Gemfile: "source 'https://rubygems.org'\n", "public/404.html": "<!doctype html>" },
        ),
      );
      expect(jobsOf(provider, gateOf(provider, railsAssets))).toEqual(withoutJob);
      const rails = tracked(
        project(
          { scripts: { build: "esbuild app/javascript/application.js --bundle --outdir=app/assets/builds" } },
          { Gemfile: "source 'https://rubygems.org'\n", "public/404.html": "<!doctype html>" },
        ),
      );
      expect(jobsOf(provider, gateOf(provider, rails))).toEqual(withoutJob);
      const appPage = tracked(project({ scripts: { build: "echo built" } }, { "public/index.html": "<!doctype html>" }));
      expect(jobsOf(provider, gateOf(provider, appPage))).toEqual(withoutJob);
      const hugoBuilt = tracked(project(null, { "public/posts/first.html": "<!doctype html>" }));
      expect(jobsOf(provider, gateOf(provider, hugoBuilt))).toContain("a11y");
    });

    test(`${provider}: an index.html at the root is a page, and a framework template is not`, () => {
      expect(jobsOf(provider, gateOf(provider, project(null, { "index.html": "<!doctype html>" })))).toContain("a11y");
      expect(jobsOf(provider, gateOf(provider, project(null, { "src/index.html": "<!doctype html>" })))).toEqual(withoutJob);
      expect(jobsOf(provider, gateOf(provider, project(null, { "static/index.html": "<!doctype html>" })))).toEqual(withoutJob);
    });

    test(`${provider}: a script the job runs is a page it can open, and no manifest is no site`, () => {
      expect(jobsOf(provider, gateOf(provider, project({ scripts: { "web:floor": "web-floor --dir docs" } })))).toContain("a11y");
      expect(jobsOf(provider, gateOf(provider, project({ dependencies: { express: "4.21.2" }, scripts: { start: "node server.js" } })))).toEqual(withoutJob);
      expect(jobsOf(provider, gateOf(provider, project({ scripts: { start: "node server.js" } }, { "index.html": "<!doctype html>" })))).toContain("a11y");
      expect(jobsOf(provider, gateOf(provider, project({ dependencies: { next: "16.4.2" }, scripts: { start: "next start" } })))).toContain("a11y");
      for (const config of ["hugo.toml", "_config.yml"]) {
        const site = project(null, { [config]: "baseURL = '/'" + "\n", "content/posts/first.md": "# first" + "\n" });
        expect(jobsOf(provider, gateOf(provider, site)), config).toEqual(withoutJob);
      }
      const generic = project(null, { "config.toml": "baseURL = '/'" + "\n", "content/posts/first.md": "# first" + "\n" });
      expect(jobsOf(provider, gateOf(provider, generic))).toEqual(withoutJob);
    });

    test(`${provider}: a framework with no page the job can open gets no job`, () => {
      const nextApp = project({ dependencies: { next: "16.4.2" }, scripts: { dev: "next dev", build: "next build", lint: "next lint" } });
      expect(jobsOf(provider, gateOf(provider, nextApp))).toEqual(withoutJob);
      const nextEntry = project({ dependencies: { next: "16.4.2" } }, { "index.html": "<!doctype html>" });
      expect(jobsOf(provider, gateOf(provider, nextEntry))).toEqual(withoutJob);
      const generator = project({ devDependencies: { astro: "5.0.0" }, scripts: { dev: "astro dev" } });
      expect(jobsOf(provider, gateOf(provider, generator))).toEqual(withoutJob);
      const buildingGenerator = project({ devDependencies: { astro: "5.0.0" }, scripts: { build: "astro build" } });
      expect(jobsOf(provider, gateOf(provider, buildingGenerator))).toContain("a11y");
    });

    test(`${provider}: a stack the job cannot measure is not detected`, () => {
      for (const preset of [
        { nuxt: "4.0.0" },
        { "@sveltejs/kit": "2.8.0" },
        { "@builder.io/qwik": "1.9.0" },
        { vitepress: "1.6.4" },
      ]) {
        const tree = project({ dependencies: preset, scripts: { build: "echo built" } }, { "src/routes/index.svelte": "<h1>hi</h1>" });
        expect(jobsOf(provider, gateOf(provider, tree)), JSON.stringify(preset)).toEqual(withoutJob);
      }
      // A Hugo tree that carries a manifest builds into public, which the job never searches there.
      const hugoWithManifest = project(
        { devDependencies: { tailwindcss: "4.1.0" }, scripts: { build: "tailwindcss -i in.css -o out.css" } },
        { "hugo.toml": "baseURL = '/'" + "\n", "content/posts/first.md": "# first" + "\n" },
      );
      expect(jobsOf(provider, gateOf(provider, hugoWithManifest))).toEqual(withoutJob);
      // A committed page in an output folder the job still searches is measured.
      const hugoBuilt = tracked(
        project(
          { devDependencies: { tailwindcss: "4.1.0" }, scripts: { build: "tailwindcss -i in.css -o out.css" } },
          { "hugo.toml": "baseURL = '/'" + "\n", "_site/about/index.html": "<!doctype html>" },
        ),
      );
      expect(jobsOf(provider, gateOf(provider, hugoBuilt))).toContain("a11y");
    });

    test(`${provider}: a project that renders no page keeps the bytes already installed`, () => {
      expect(withoutPinValue(gateOf(provider, project(null)))).toBe(withoutPinValue(base));
      expect(
        withoutPinValue(gateOf(provider, project({ dependencies: { express: "4.21.2" }, scripts: { test: "node test.js" } }))),
      ).toBe(withoutPinValue(base));
    });
  }

  test("a floor config is the switch only for a base the runner can reach, and a module config counts", () => {
    for (const provider of ["github-actions", "azure-pipelines"] as const) {
      const withoutJob = jobsOf(provider, readFileSync(BASE_GATES[provider], "utf8"));
      expect(jobsOf(provider, gateOf(provider, withFloorConfig(project(null))))).toContain("a11y");
      const unopenable = project(null, { "web-floor.config.json": JSON.stringify({ base: "http://127.0.0.1:4399/" }) });
      expect(jobsOf(provider, gateOf(provider, unopenable))).toEqual(withoutJob);
      const widthsOnly = project(null, { "web-floor.config.json": JSON.stringify({ widths: [320, 1280] }) });
      expect(jobsOf(provider, gateOf(provider, widthsOnly))).toEqual(withoutJob);
      for (const name of ["web-floor.config.js", "web-floor.config.mjs", "web-floor.config.ts"]) {
        const moduleConfig = project(null, { [name]: 'export default { base: "https://staging.example.com/", routes: ["/"] };\n' });
        expect(jobsOf(provider, gateOf(provider, moduleConfig)), name).toContain("a11y");
      }
      const webProject = withFloorConfig(project({ dependencies: { next: "16.4.2" } }));
      expect(jobsOf(provider, gateOf(provider, webProject))).toContain("a11y");
    }
  });
});

/** The planted page tests/pages.browser.ts measures in a real browser. */
const WEB_UI_FIXTURE = resolve(ROOT, "tests/fixtures/web-ui/planted");

describe("the generated floor step runs something, or fails naming the gap", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    test(`${provider}: the project's own script runs the floor and nothing is fetched`, () => {
      const run = runFloorStep(provider, webProject({ scripts: { "web:floor": "echo ran-the-floor" } }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ran-the-floor");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: no script, no config and no built page fails loudly, naming what is missing`, () => {
      const run = runFloorStep(provider, project(null, { "web-floor.config.ts": "export default { widths: [320, 1280] };\n" }));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("nothing to measure");
      expect(run.stderr).toContain("dist build out public _site");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: a built page is measured by the published engine, config-free`, () => {
      const run = runFloorStep(provider, tracked(webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" })));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toContain(ENGINE_PIN);
      expect(run.bunx).toContain("--design");
      expect(run.bunx).toContain("--dir dist");
    });

    test(`${provider}: with no start script the build output is what the job measures`, () => {
      const docs = project(
        { devDependencies: { astro: "5.0.0" }, scripts: { build: "echo built" } },
        { "dist/index.html": "<!doctype html>" },
      );
      const run = runFloorStep(provider, docs);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir dist\n`);
      expect(run.served).toBe("");
    });

    test(`${provider}: a config base wins over everything the tree could measure`, () => {
      const root = webProject({ scripts: { build: "echo built", start: "bun server.ts" } }, { ...SERVED_APP, "dist/index.html": "<!doctype html>" });
      writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: "https://staging.example.com/", routes: ["/"] }));
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design\n`);
      expect(run.served).toBe("");
    });

    test(`${provider}: a start script wins over the root index.html and the build output`, () => {
      const root = webProject(
        { scripts: { build: "echo built", start: "bun server.ts" } },
        { ...SERVED_APP, "index.html": "<!doctype html>", "dist/index.html": "<!doctype html>" },
      );
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --base http://127.0.0.1:${run.port}/ --design\n`);
      expect(run.served).toContain("served by start");
    });

    test(`${provider}: a server-rendered app is served by its start script, measured, and stopped`, () => {
      const run = runFloorStep(provider, webProject({ scripts: { start: "bun server.ts" } }, SERVED_APP));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --base http://127.0.0.1:${run.port}/ --design\n`);
      expect(run.served).toContain("served by start");
      expect(spawnSync("curl", ["-s", "-o", "/dev/null", `http://127.0.0.1:${run.port}/`]).status).not.toBe(0);
    });

    test(`${provider}: an app with a start script is served, not measured from the assets in public`, () => {
      const files = { ...SERVED_APP, "public/google1234abcd.html": "google-site-verification: google1234abcd.html" };
      const run = runFloorStep(provider, tracked(webProject({ scripts: { build: "echo built", start: "bun server.ts" } }, files)));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --base http://127.0.0.1:${run.port}/ --design\n`);
      expect(run.served).toContain("served by start");
    });

    test(`${provider}: dependencies install with the package manager the lockfile names`, () => {
      const lockfiles: Array<[string, string, string]> = [
        ["package-lock.json", "{}\n", "npm ci\n"],
        ["bun.lock", "{}\n", "bun install --frozen-lockfile\n"],
        ["pnpm-lock.yaml", "{}\n", "corepack pnpm install --frozen-lockfile\n"],
        ["yarn.lock", "# yarn lockfile v1\n\n", "corepack yarn install --frozen-lockfile\n"],
        ["yarn.lock", '# This file is generated by running "yarn install" inside your project.\n__metadata:\n', "corepack yarn install --immutable\n"],
      ];
      for (const [lockfile, content, installed] of lockfiles) {
        const nextApp = webProject({ scripts: { build: "next build", start: "next start" } }, { [lockfile]: content });
        expect(runDependenciesStep(provider, nextApp, scratchRoots)).toBe(installed);
      }
    });

    test(`${provider}: a start script that never answers fails the job, naming the script`, () => {
      const run = runFloorStep(provider, webProject({ scripts: { start: "exit 3" } }));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("bun run start");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: a start script that does not answer fails, naming the fix, and runs once`, () => {
      const root = webProject(
        { scripts: { start: "echo ran >> starts.log; exit 3" } },
        { "index.html": "<!doctype html>", "dist/index.html": "<!doctype html>" },
      );
      const run = runFloorStep(provider, root);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("bun run start");
      expect(run.stderr).toContain("Make the start script honour PORT");
      expect(run.stderr).toContain("web-floor.config");
      expect(run.bunx).toBe("");
      expect(run.pages).toEqual([]);
      expect(readFileSync(join(root, "starts.log"), "utf8").trim().split("\n")).toEqual(["ran"]);
    });

    test(`${provider}: a config whose base is a local server is served by the start script first`, () => {
      const root = webProject({ scripts: { start: "bun server.ts" } }, SERVED_APP);
      const configBase = `http://127.0.0.1:${freePort()}/`;
      writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ base: configBase, routes: ["/"] }));
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design\n`);
      expect(run.stdout).toContain(configBase);
    });

    test(`${provider}: a plain static site is measured from a copy of the folder of its index.html`, () => {
      const run = runFloorStep(provider, project(null, { "index.html": "<!doctype html>", "about/index.html": "<!doctype html>" }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir <copy>\n`);
      expect(run.pages).toEqual(["./about/index.html", "./index.html"]);
    });

    test(`${provider}: the copy leaves out installed dependencies and test reports`, () => {
      const root = project(
        { devDependencies: { "@playwright/test": "1.57.0" } },
        {
          "index.html": "<!doctype html>",
          "bun.lock": "{}\n",
          "node_modules/playwright-core/lib/vite/htmlReport/index.html": "<!doctype html>",
          "playwright-report/index.html": "<!doctype html>",
          "coverage/lcov-report/index.html": "<!doctype html>",
        },
      );
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir <copy>\n`);
      expect(run.pages).toEqual(["./index.html"]);
    });

    test(`${provider}: only a palette the engine can read is passed as the tokens file`, () => {
      const notPalettes: Array<[string, unknown]> = [
        ["a Style Dictionary export", { color: { ink: { value: "#111111", type: "color" } } }],
        ["a colour space the engine refuses", { ink: { $value: { colorSpace: "oklch", components: [0.6, 0.1, 20] } } }],
        ["a hex it cannot parse", { ink: { $value: { hex: "rebeccapurple" } } }],
        ["components that are not numbers", { ink: { $value: { colorSpace: "srgb", components: ["a", "b", "c"] } } }],
      ];
      for (const [name, tokens] of notPalettes) {
        const run = runFloorStep(provider, project(null, { "index.html": "<!doctype html>", "tokens.json": JSON.stringify(tokens) }));
        expect(run.status, `${name}: ${run.stderr}`).toBe(0);
        expect(run.bunx, name).toBe(`--bun ${ENGINE_PIN} --design --dir <copy>\n`);
      }

      const srgb = { ink: { $value: { colorSpace: "srgb", components: [0.1, 0.1, 0.1] } } };
      const run = runFloorStep(provider, project(null, { "index.html": "<!doctype html>", "tokens.json": JSON.stringify(srgb) }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir <copy> --tokens tokens.json\n`);
    });

    test(`${provider}: a config that declares a base URL hands the engine its own routes`, () => {
      const run = runFloorStep(provider, withFloorConfig(webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" })));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design\n`);
    });

    test(`${provider}: a config without a base URL still measures the built pages`, () => {
      const root = tracked(webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" }));
      writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ storageState: ".auth/state.json" }));
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir dist\n`);
    });

    test(`${provider}: a .ts config is read, and a name the engine cannot load is not`, () => {
      const config = 'export default { base: "https://staging.example.com/" };\n';
      const readable = webProject({ name: "site" }, { "dist/index.html": "<!doctype html>", "web-floor.config.ts": config });
      expect(runFloorStep(provider, readable).bunx).toBe(`--bun ${ENGINE_PIN} --design\n`);
      const unloadable = tracked(webProject({ name: "site" }, { "dist/index.html": "<!doctype html>", "web-floor.config.mts": config }));
      expect(runFloorStep(provider, unloadable).bunx).toBe(`--bun ${ENGINE_PIN} --design --dir dist\n`);
    });

    test(`${provider}: the committed web UI fixture is measured with its tokens file`, () => {
      const root = mkdtempSync(join(tmpdir(), "a11y-fixture-"));
      scratchRoots.push(root);
      cpSync(WEB_UI_FIXTURE, root, { recursive: true });
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe(`--bun ${ENGINE_PIN} --design --dir <copy> --tokens tokens.json\n`);
      expect(run.pages).toEqual(["./index.html"]);
    });
  }
});

// The fix is only a fix if the release runs it. The command comes from the changesets/action
// step's `version-script` input (the input name is the action's published contract) and runs
// for real in a scratch tree: one pending patch changeset, so semver says the bump lands on
// 9.9.9 (or 9.9.9-rc.0 in `rc` pre mode), and both CI pins must name it afterwards.
// The platform-contracts envelope is pinned to that package, so the bump leaves it alone.
type WorkflowStep = { uses?: string; with?: Record<string, string> };
type Workflow = { jobs: Record<string, { steps?: WorkflowStep[] }> };

function versionCommand(): string {
  const workflow = Bun.YAML.parse(readFileSync(resolve(WORKFLOWS, "version.yml"), "utf8")) as Workflow;
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
  const changesets = steps.find((step) => step.uses?.startsWith("changesets/action@"));
  return changesets?.with?.["version-script"] ?? "changeset version";
}

function releaseTree(preTag?: string): string {
  const root = mkdtempSync(join(tmpdir(), "ci-template-release-"));
  scratchRoots.push(root);
  const { name, scripts } = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
    name: string;
    scripts: Record<string, string>;
  };
  writeFileSync(join(root, "package.json"), JSON.stringify({ name, version: "9.9.8", scripts }, null, 2));
  mkdirSync(join(root, ".changeset"));
  writeFileSync(join(root, ".changeset/config.json"), JSON.stringify({ changelog: false, commit: false, baseBranch: "main" }));
  writeFileSync(join(root, ".changeset/bump.md"), `---\n"${name}": patch\n---\n\nbump\n`);
  if (preTag) {
    writeFileSync(
      join(root, ".changeset/pre.json"),
      JSON.stringify({ mode: "pre", tag: preTag, initialVersions: { [name]: "9.9.8" }, changesets: [] }),
    );
  }
  for (const dir of ["templates", "scripts"]) mkdirSync(join(root, dir));
  for (const file of [...PINNED_TEMPLATES, "scripts/sync-ci-template-pins.ts", "scripts/release-flags.ts", SCHEMA_COPY, SCHEMA_PIN]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(resolve(ROOT, file), join(root, file));
  }
  symlinkSync(resolve(ROOT, "node_modules"), join(root, "node_modules"), "dir");
  return root;
}

describe("the version workflow bumps the version and the pins in one command", () => {
  for (const { preTag, expected } of [
    { preTag: undefined, expected: "9.9.9" },
    { preTag: "rc", expected: "9.9.9-rc.0" },
  ]) {
    test(`a pending patch changeset lands as ${expected} in package.json and both pins`, () => {
      const root = releaseTree(preTag);
      const run = spawnSync("sh", ["-c", versionCommand()], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}` },
      });
      expect(run.status).toBe(0);
      const { version } = JSON.parse(templateIn(root, "package.json")) as { version: string };
      expect(version).toBe(expected);
      for (const file of PINNED_TEMPLATES) expect(aiEngVersion(templateIn(root, file))).toBe(`v${expected}`);
      expect(templateIn(root, SCHEMA_COPY)).toBe(templateIn(ROOT, SCHEMA_COPY));
      expect(templateIn(root, SCHEMA_PIN)).toBe(templateIn(ROOT, SCHEMA_PIN));
    });
  }
});
