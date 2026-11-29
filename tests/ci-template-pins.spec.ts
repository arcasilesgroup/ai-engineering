import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

// The a11y job is opt-in through the project's own floor config. The bytes in
// tests/fixtures/ci are the gate ai-eng has already installed in every repository that did
// not opt in: update must never move them, so they are the contract here.
type Provider = "github-actions" | "azure-pipelines";
const BASE_GATES: Readonly<Record<Provider, string>> = {
  "github-actions": resolve(ROOT, "tests/fixtures/ci/non-frontend-ci.yml"),
  "azure-pipelines": resolve(ROOT, "tests/fixtures/ci/non-frontend-azure-pipelines.yml"),
};

function project(manifest: Record<string, unknown> | null): string {
  const root = mkdtempSync(join(tmpdir(), "a11y-gate-"));
  scratchRoots.push(root);
  if (manifest !== null) writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  return root;
}

function optedIn(manifest: Record<string, unknown> | null = null, name = "web-floor.config.json"): string {
  const root = project(manifest);
  writeFileSync(join(root, name), JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"] }));
  return root;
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

describe("the a11y job is generated only for a project that opted in", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    const base = readFileSync(BASE_GATES[provider], "utf8");
    const withoutJob = jobsOf(provider, base);

    test(`${provider}: web-floor.config.* adds one job, pinned like the rest`, () => {
      const gate = gateOf(provider, optedIn({ dependencies: { react: "19.0.0" } }));
      expect(jobsOf(provider, gate)).toEqual([...withoutJob, "a11y"]);
      const refs = actionRefs(provider, gate);
      // Azure uses no `uses:` at all: its steps are bash and a checkout shorthand.
      if (provider === "github-actions") expect(refs.length).toBeGreaterThan(0);
      expect(refs.filter((ref) => !/@[0-9a-f]{40}/.test(ref))).toEqual([]);
    });

    test(`${provider}: a project that did not opt in keeps the bytes already installed`, () => {
      expect(withoutPinValue(gateOf(provider, project(null)))).toBe(withoutPinValue(base));
    });

    test(`${provider}: a rendering stack alone does not select the job`, () => {
      const gate = gateOf(provider, project({ dependencies: { "@docusaurus/core": "3.7.0" } }));
      expect(jobsOf(provider, gate)).toEqual(withoutJob);
    });
  }

  test("a .ts config opts in too", () => {
    const root = optedIn(null, "web-floor.config.ts");
    expect(jobsOf("github-actions", gateOf("github-actions", root))).toContain("a11y");
  });

  test("only the names the engine can load opt in", () => {
    for (const name of ["web-floor.config.json.example", "web-floor.config.mts", "web-floor.config.cjs"]) {
      const root = project({ dependencies: { react: "19.0.0" } });
      writeFileSync(join(root, name), "{}");
      expect(jobsOf("github-actions", gateOf("github-actions", root)), name).not.toContain("a11y");
    }
  });
});

/** The floor step a generated gate runs, exactly as the gate declares it. */
function floorCommand(provider: Provider, gate: string): string {
  const steps = parsedJobs(provider, gate).flatMap((job) => job.steps ?? []);
  const step = steps.find((candidate) => `${candidate.name ?? ""}${candidate.displayName ?? ""}`.includes("web floor"));
  if (step === undefined) throw new Error("the gate declares no floor step");
  return step.run ?? step.bash ?? "";
}

/** Run the gate's own floor step with a stand-in for `bunx`, so its outcome is observable. */
function runFloorStep(
  provider: Provider,
  root: string,
  bunxStatus: number,
): { status: number | null; stdout: string; stderr: string; bunx: string } {
  const stub = mkdtempSync(join(tmpdir(), "a11y-bunx-"));
  scratchRoots.push(stub);
  const log = join(stub, "bunx.log");
  writeFileSync(join(stub, "bunx"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit ${bunxStatus}\n`);
  chmodSync(join(stub, "bunx"), 0o755);
  const result = spawnSync("bash", ["-c", floorCommand(provider, gateOf(provider, root))], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${stub}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
    },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    bunx: existsSync(log) ? readFileSync(log, "utf8") : "",
  };
}

describe("the generated floor step runs something, or fails naming the gap", () => {
  for (const provider of ["github-actions", "azure-pipelines"] as const) {
    test(`${provider}: the project's own script runs the floor`, () => {
      const run = runFloorStep(provider, optedIn({ scripts: { "web:floor": "echo ran-the-floor" } }), 0);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ran-the-floor");
      expect(run.bunx).toBe("");
    });

    test(`${provider}: the engine runs from the config when no script is declared`, () => {
      const run = runFloorStep(provider, optedIn({ name: "site" }), 0);
      expect(run.status, run.stderr).toBe(0);
      expect(run.bunx).toContain("@arcasiles/web-floor");
    });

    test(`${provider}: nothing to run fails, naming what is missing`, () => {
      const run = runFloorStep(provider, optedIn(null), 1);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("no a11y, web:floor or web-floor script is declared");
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
