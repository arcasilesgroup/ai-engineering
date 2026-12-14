import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { ciEntries } from "../src/commands/init-shared.ts";

const ROOT = resolve(import.meta.dir, "..");
const TEMPLATE = resolve(ROOT, "templates/ci.yml.tpl");
const WORKFLOWS = resolve(ROOT, ".github/workflows");
const TOOLCHAIN = resolve(ROOT, "scripts/toolchain.sh");

const template = readFileSync(TEMPLATE, "utf8");
const azureTemplate = readFileSync(resolve(ROOT, "templates/azure-pipelines.yml.tpl"), "utf8");
const packageVersion = (JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }).version;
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
type Provider = "github-actions" | "azure-pipelines";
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

/** A project that opted in with a floor config and nothing else. */
function withFloorConfig(root: string, name = "web-floor.config.json"): string {
  writeFileSync(join(root, name), JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"] }));
  return root;
}

/** A project detection sees as a web UI, whatever else it declares: the job is there to run. */
function webProject(manifest: Record<string, unknown> = {}, files: Record<string, string> = {}): string {
  return project({ dependencies: { next: "16.4.2" }, ...manifest }, files);
}

function gateOf(provider: Provider, root: string): string {
  return ciEntries(provider, root)[0]?.ours ?? "";
}

type GateStep = { name?: string; displayName?: string; uses?: string; run?: string; bash?: string };
type GateJob = { steps?: GateStep[] };

function parsedJobs(provider: Provider, gate: string): GateJob[] {
  const parsed = Bun.YAML.parse(gate) as { jobs?: Record<string, GateJob> | GateJob[] };
  const jobs = parsed.jobs ?? {};
  return Array.isArray(jobs) ? jobs : Object.values(jobs);
}

/** The jobs a YAML gate declares, through a parser rather than a search of its text. */
function jobsOf(provider: Provider, gate: string): string[] {
  const parsed = Bun.YAML.parse(gate) as { jobs?: Record<string, unknown> | Array<{ job: string }> };
  const jobs = parsed.jobs ?? {};
  return Array.isArray(jobs) ? jobs.map((job) => job.job) : Object.keys(jobs);
}

/** Every `uses:` the gate really declares, read from its parsed steps. */
function actionRefs(provider: Provider, gate: string): string[] {
  return parsedJobs(provider, gate).flatMap((job) => (job.steps ?? []).flatMap((step) => (step.uses === undefined ? [] : [step.uses])));
}

describe("the a11y job switches on by detection, with no config file", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    const base = readFileSync(BASE_GATES[provider], "utf8");
    const withoutJob = jobsOf(provider, base);

    test(`${provider}: a site framework adds one job, pinned like the rest`, () => {
      const gate = gateOf(provider, project({ dependencies: { next: "16.4.2" } }));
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

    test(`${provider}: a UI library whose build emitted a page is a web UI`, () => {
      const app = project({ dependencies: { react: "19.0.0", "react-dom": "19.0.0" } }, { "dist/assets/index.html": "<!doctype html>" });
      expect(jobsOf(provider, gateOf(provider, app))).toContain("a11y");
    });

    test(`${provider}: an index.html at a web root is a page, without a manifest`, () => {
      expect(jobsOf(provider, gateOf(provider, project(null, { "index.html": "<!doctype html>" })))).toContain("a11y");
      expect(jobsOf(provider, gateOf(provider, project(null, { "src/index.html": "<!doctype html>" })))).toContain("a11y");
    });

    test(`${provider}: a project that renders no page keeps the bytes already installed`, () => {
      expect(withoutPinValue(gateOf(provider, project(null)))).toBe(withoutPinValue(base));
      expect(
        withoutPinValue(gateOf(provider, project({ dependencies: { express: "4.21.2" }, scripts: { test: "node test.js" } }))),
      ).toBe(withoutPinValue(base));
    });
  }

  test("a floor config on its own selects nothing: detection decides, the config overrides", () => {
    for (const provider of ["github-actions", "azure-pipelines"] as const) {
      const withoutJob = jobsOf(provider, readFileSync(BASE_GATES[provider], "utf8"));
      expect(jobsOf(provider, gateOf(provider, withFloorConfig(project(null))))).toEqual(withoutJob);
      // …and it cannot take the job away from a project that does render.
      const webProject = withFloorConfig(project({ dependencies: { next: "16.4.2" } }));
      expect(jobsOf(provider, gateOf(provider, webProject))).toContain("a11y");
    }
  });
});

/** The planted page packages/web-floor/tests/floor.browser.ts measures in a real browser. */
const WEB_UI_FIXTURE = resolve(ROOT, "packages/web-floor/tests/fixtures/web-ui/planted");

/** The floor step a generated gate runs, exactly as the gate declares it. */
function floorCommand(provider: Provider, gate: string): string {
  const steps = parsedJobs(provider, gate).flatMap((job) => job.steps ?? []);
  const step = steps.find((candidate) => `${candidate.name ?? ""}${candidate.displayName ?? ""}`.includes("web floor"));
  if (step === undefined) throw new Error("the gate declares no floor step");
  return step.run ?? step.bash ?? "";
}

/** Run the gate's own floor step with a stand-in for `bunx`, so a registry fetch would show.
 *  `bunx` is the arguments it received, with a copied folder outside the project written as
 *  `<copy>`; `pages` is every `.html` the engine would have found under its `--dir`. */
function runFloorStep(
  provider: Provider,
  root: string,
): { status: number | null; stdout: string; stderr: string; bunx: string; pages: string[] } {
  const stub = mkdtempSync(join(tmpdir(), "a11y-bunx-"));
  scratchRoots.push(stub);
  const log = join(stub, "bunx.log");
  const pagesLog = join(stub, "pages.log");
  writeFileSync(
    join(stub, "bunx"),
    [
      "#!/bin/sh",
      `printf '%s\\n' "$*" >> "${log}"`,
      "while [ $# -gt 0 ]; do",
      `  if [ "$1" = "--dir" ]; then (cd "$2" && find . -name '*.html' | sort) >> "${pagesLog}"; fi`,
      "  shift",
      "done",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(stub, "bunx"), 0o755);
  const staging = join(stub, "staging");
  mkdirSync(staging);
  const result = spawnSync("bash", ["-c", floorCommand(provider, gateOf(provider, root))], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      TMPDIR: staging,
      PATH: `${stub}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
    },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    bunx: existsSync(log) ? readFileSync(log, "utf8").replace(/--dir \/\S+/g, "--dir <copy>") : "",
    pages: existsSync(pagesLog) ? readFileSync(pagesLog, "utf8").split("\n").filter(Boolean) : [],
  };
}

describe("the generated floor step runs something, or fails naming the gap", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    test(`${provider}: the project's own script runs the floor and nothing is fetched`, () => {
      const run = runFloorStep(provider, webProject({ scripts: { "web:floor": "echo ran-the-floor" } }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ran-the-floor");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: no script, no config and no built page fails loudly, naming what is missing`, () => {
      const run = runFloorStep(provider, webProject({ name: "site" }));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("nothing to measure");
      expect(run.stderr).toContain("dist build out public _site");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: a built page is measured by the published engine, config-free`, () => {
      const run = runFloorStep(provider, webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toContain("@arcasiles/web-quality@1.0.0");
      expect(run.bunx).toContain("--dir dist");
    });

    test(`${provider}: a plain static site is measured from a copy of the folder of its index.html`, () => {
      const run = runFloorStep(provider, project(null, { "index.html": "<!doctype html>", "about/index.html": "<!doctype html>" }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir <copy>\n");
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
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir <copy>\n");
      expect(run.pages).toEqual(["./index.html"]);
    });

    test(`${provider}: a tokens.json that declares no DTCG colour is not passed as the palette`, () => {
      const legacy = { color: { ink: { value: "#111111", type: "color" } } };
      const run = runFloorStep(provider, project(null, { "index.html": "<!doctype html>", "tokens.json": JSON.stringify(legacy) }));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir <copy>\n");
    });

    test(`${provider}: a config that declares a base URL hands the engine its own routes`, () => {
      const run = runFloorStep(provider, withFloorConfig(webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" })));
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0\n");
    });

    test(`${provider}: a config without a base URL still measures the built pages`, () => {
      const root = webProject({ name: "site" }, { "dist/index.html": "<!doctype html>" });
      writeFileSync(join(root, "web-floor.config.json"), JSON.stringify({ storageState: ".auth/state.json" }));
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir dist\n");
    });

    test(`${provider}: a .ts config is read, and a name the engine cannot load is not`, () => {
      const config = 'export default { base: "http://127.0.0.1:4399/" };\n';
      const readable = webProject({ name: "site" }, { "dist/index.html": "<!doctype html>", "web-floor.config.ts": config });
      expect(runFloorStep(provider, readable).bunx).toBe("--bun @arcasiles/web-quality@1.0.0\n");
      const unloadable = webProject({ name: "site" }, { "dist/index.html": "<!doctype html>", "web-floor.config.mts": config });
      expect(runFloorStep(provider, unloadable).bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir dist\n");
    });

    test(`${provider}: the committed web UI fixture is measured with its tokens file`, () => {
      const root = mkdtempSync(join(tmpdir(), "a11y-fixture-"));
      scratchRoots.push(root);
      cpSync(WEB_UI_FIXTURE, root, { recursive: true });
      const run = runFloorStep(provider, root);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toBe("--bun @arcasiles/web-quality@1.0.0 --dir <copy> --tokens tokens.json\n");
      expect(run.pages).toEqual(["./index.html"]);
    });
  }
});

// The fix is only a fix if the release runs it. The command comes from the changesets/action
// step's `version-script` input (the input name is the action's published contract) and runs
// for real in a scratch tree: one pending patch changeset, so semver says the bump lands on
// 9.9.9 (or 9.9.9-rc.0 in `rc` pre mode), and both pins must name it afterwards.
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
  for (const file of [...PINNED_TEMPLATES, "scripts/sync-ci-template-pins.ts", "scripts/release-flags.ts"]) {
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
    });
  }
});
