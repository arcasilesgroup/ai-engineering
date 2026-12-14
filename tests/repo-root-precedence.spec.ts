// tests/repo-root-precedence.spec.ts — which folder a governed call belongs to.
//
// Three answers, in this order:
//   1. the nearest folder that DECLARES itself (`.ai-engineering/config.toml` naming its
//      surfaces) is the root — so a governed repository nested inside another resolves its
//      own root instead of its host's;
//   2. a folder that declares nothing is NOT a way out: the nearest governed ancestor still
//      judges it, which is what keeps a vendored checkout under its host's policy;
//   3. with no governance anywhere above it, the nearest repository boundary, as before.
//
// Every fixture is a throwaway tree in mkdtemp(): no real home, no real checkout, no
// network. A folder "declares itself" by holding the two things the gate reads — a `.git`
// that makes it a repository, and the config.toml that names its surfaces.

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { declaration, governanceGap, receiptsDir, repoRoot } from "../src/env.ts";
import { floor } from "../src/floor/entry.ts";
import { compileGitleaksShim, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

const ROOT = resolve(import.meta.dir, "..");
const WORKFLOW = readFileSync(join(ROOT, ".github", "workflows", "platforms.yml"), "utf8");
const CWD_BEFORE = process.cwd();
const SANDBOX_BEFORE = snapshotSandboxEnv();
const PATH_BEFORE = process.env.PATH ?? "";
const temps: string[] = [];
let shimDir = "";

beforeAll(() => {
  shimDir = compileGitleaksShim();
});

afterAll(() => {
  if (shimDir) rmSync(shimDir, { recursive: true, force: true });
});

afterEach(() => {
  process.chdir(CWD_BEFORE);
  restoreSandboxEnv(SANDBOX_BEFORE);
  process.env.PATH = PATH_BEFORE;
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempTree(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** A folder that declares itself: a repository whose config.toml names its surfaces. */
function governedRepo(parent: string, name: string, surfaces: string[] = ["claude-code"]): string {
  const dir = join(parent, name);
  mkdirSync(join(dir, ".git"), { recursive: true });
  mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
  writeFileSync(join(dir, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ${JSON.stringify(surfaces)}\n`);
  return dir;
}

/** A folder git knows and governance does not: the vendored checkout. */
function plainRepo(parent: string, name: string): string {
  const dir = join(parent, name);
  mkdirSync(join(dir, ".git"), { recursive: true });
  return dir;
}

/** A folder that is not a repository at all: `base`, then `names` below it. */
function plainFolder(base: string, ...names: string[]): string {
  const dir = join(base, ...names);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The `.git` marker above is all `repoRoot` reads; a gate that runs git needs the real
 *  thing. No template, so no machine hook a fixture's commit would run by accident. */
function gitInit(dir: string): void {
  const done = spawnSync("git", ["init", "-q", "--template=", "-b", "main"], { cwd: dir, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`git init in ${dir} failed: ${done.stderr}`);
}

describe("repoRoot — a governed repository nested inside another is its own root", () => {
  test("governed inside governed: the inner declaration wins, wherever the call starts", () => {
    const tree = tempTree("ai-eng-root-nested-");
    const outer = governedRepo(tree, "host", ["cursor"]);
    const inner = governedRepo(join(outer, "packages"), "app", ["claude-code"]);
    const deep = plainFolder(inner, "src", "guards");

    expect(repoRoot(deep)).toBe(inner);
    expect(repoRoot(inner)).toBe(inner);
    // The declaration, and so the policy, is the inner one — not the host's.
    expect(declaration(repoRoot(deep))).toEqual({ surfaces: ["claude-code"] });
    // Receipts are written beside the declaration that decided: the inner repo's own.
    expect(receiptsDir(repoRoot(deep))).toBe(join(inner, ".ai-engineering", "receipts"));
    // The host still answers for itself.
    expect(repoRoot(outer)).toBe(outer);
    expect(declaration(repoRoot(outer))).toEqual({ surfaces: ["cursor"] });
  });

  test("a repository that declares nothing is still judged by the nearest governed ancestor", () => {
    // The governance hole this precedence exists to close: a vendored checkout with its own
    // .git must not become an ungoverned island inside its host.
    const tree = tempTree("ai-eng-root-vendored-");
    const host = governedRepo(tree, "host", ["cursor"]);
    const vendored = plainRepo(join(host, "vendor"), "lib");
    const deep = plainFolder(vendored, "src");

    expect(repoRoot(deep)).toBe(host);
    expect(governanceGap(repoRoot(deep))).toBeNull();
    expect(declaration(repoRoot(deep))).toEqual({ surfaces: ["cursor"] });
  });

  test("three levels deep, the nearest governed repository wins — not the outermost", () => {
    const tree = tempTree("ai-eng-root-three-");
    const outermost = governedRepo(tree, "monorepo", ["cursor"]);
    const middle = governedRepo(outermost, "services", ["claude-code"]);
    const undeclared = plainRepo(middle, "vendored");
    expect(repoRoot(plainFolder(undeclared, "src"))).toBe(middle);
  });

  test("with nothing governed above it, a repository keeps its nearest boundary", () => {
    const tree = tempTree("ai-eng-root-bare-");
    const bare = plainRepo(tree, "bare");
    expect(repoRoot(plainFolder(bare, "src", "lib"))).toBe(bare);
    expect(governanceGap(repoRoot(bare))).toBe("no-config");
    // No repository and no declaration anywhere above: there is no root to name.
    expect(repoRoot(plainFolder(tree, "loose", "folder"))).toBeNull();
    expect(governanceGap(null)).toBe("no-repo");
  });
});

describe("`ai-eng doctor` names the repository it judges", () => {
  /** doctorMain writes through clack to stdout: capture both streams and read the words,
   *  not the paint. */
  async function doctorTitle(cwd: string): Promise<string> {
    const chunks: string[] = [];
    const stdout = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      chunks.push(String(chunk));
      return true;
    }) as never);
    const log = spyOn(console, "log").mockImplementation(((...args: unknown[]) => {
      chunks.push(`${args.map(String).join(" ")}\n`);
    }) as never);
    try {
      await doctorMain({ cwd });
    } finally {
      stdout.mockRestore();
      log.mockRestore();
    }
    const title = stripVTControlCharacters(chunks.join("")).split("\n").find((line) => line.includes("doctor ·"));
    if (title === undefined) throw new Error(`doctor printed no frame title:\n${chunks.join("")}`);
    return title;
  }

  test("in a governed repo nested inside another, the inner one is the subject", async () => {
    const tree = tempTree("ai-eng-root-doctor-");
    const host = governedRepo(tree, "host-checkout", ["cursor"]);
    const inner = governedRepo(join(host, "packages"), "inner-app", ["claude-code"]);
    process.env.AI_ENG_HOME = join(tree, "machine");

    const title = await doctorTitle(plainFolder(inner, "src"));
    expect(title).toContain(`doctor · ${basename(inner)} ·`);
    expect(title).not.toContain(basename(host));
  });
});

describe("a commit is judged by the repository it happens in", () => {
  test("the floor writes its receipt beside the inner declaration and nothing in the host", async () => {
    const tree = tempTree("ai-eng-root-commit-");
    const host = governedRepo(tree, "host-checkout", ["cursor"]);
    const inner = governedRepo(join(host, "packages"), "inner-app", ["claude-code"]);
    process.env.AI_ENG_HOME = join(tree, "machine");
    // The floor probes `gitleaks version` before it looks at the index, so the stand-in is
    // needed even for a commit with nothing staged — the case here, which keeps the test to
    // the one fact it is about: where the receipt of a commit lands.
    useGitleaksShim(shimDir, { mode: "strict", scanExit: 0 }, PATH_BEFORE);
    gitInit(inner);

    process.chdir(inner);
    expect(await floor("pre-commit")).toBe(0);

    const receipts = readdirSync(join(inner, ".ai-engineering", "receipts"));
    expect(receipts.some((name) => name.includes("git-pre-commit"))).toBe(true);
    // The host's hooks would have judged the host's commit: nothing landed there.
    expect(existsSync(join(host, ".ai-engineering", "receipts"))).toBe(false);
  });
});

describe("the platforms workflow's §18 H2 demo", () => {
  /** The demo step's shell, read the way GitHub reads the workflow: a job's steps and each
   *  step's `run`. A raw substring of the file would also match a commented-out line. */
  function demoScript(): string {
    const workflow = Bun.YAML.parse(WORKFLOW) as { jobs: Record<string, { steps?: Array<{ name?: string; run?: string }> }> };
    const steps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
    const demo = steps.find((step) => (step.name ?? "").includes("§18 H2"));
    if (demo?.run === undefined) throw new Error("platforms.yml no longer carries the §18 H2 demo step");
    return demo.run;
  }

  /** The word a step hands to `verb`, unquoted: `mkdir "$RUNNER_TEMP/demo"` → `$RUNNER_TEMP/demo`. */
  function argumentOf(script: string, verb: string): string {
    const words = script.split("\n").flatMap((line) => line.trim().split(/\s+/));
    const beyondVerb = words.indexOf(verb) + 1;
    const argument = beyondVerb === 0 ? undefined : words[beyondVerb];
    if (argument === undefined) throw new Error(`the demo step never runs ${verb}:\n${script}`);
    return argument.replace(/^["']|["']$/g, "");
  }

  test("the demo is created outside the checkout, and the step runs inside the folder it created", () => {
    // §18 H2 is `init` on a folder nothing governs: the demo must be made where no policy
    // sits above it, which is outside the checkout this workflow builds in.
    const script = demoScript();
    const created = argumentOf(script, "mkdir");
    expect(created.startsWith("$RUNNER_TEMP/")).toBe(true);
    expect(argumentOf(script, "cd")).toBe(created);
  });

  test("inside the checkout the demo would already be governed; outside it declares itself after init", () => {
    const tree = tempTree("ai-eng-root-demo-");
    const checkout = governedRepo(tree, "checkout", ["claude-code"]);

    // This is why the demo stays outside: a plain folder in the checkout already inherits
    // the checkout's policy, before init writes anything of its own.
    const demoInside = plainFolder(checkout, "demo");
    expect(repoRoot(demoInside)).toBe(checkout);
    expect(governanceGap(repoRoot(demoInside))).toBeNull();

    // Outside it, nothing governs the demo yet — the bare folder the acceptance is about.
    const demoOutside = plainFolder(tempTree("ai-eng-root-demo-outside-"), "demo");
    expect(repoRoot(demoOutside)).toBeNull();

    // `init` writes the declaration; from then on the demo is its own root and every later
    // step (`doctor`, `uninstall`) judges the demo, not the checkout.
    mkdirSync(join(demoOutside, ".ai-engineering"), { recursive: true });
    writeFileSync(join(demoOutside, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    expect(repoRoot(demoOutside)).toBe(demoOutside);
    expect(declaration(repoRoot(demoOutside))).toEqual({ surfaces: ["claude-code"] });
  });
});
