// tests/repo-root-precedence.spec.ts — which folder a governed call belongs to.
//
// Three answers, in this order:
//   1. the nearest REPOSITORY that declares itself is the root — so a governed repository
//      nested inside another resolves its own root instead of its host's, and the rules of
//      every governed root above it still hold: it may tighten them, never relax them;
//   2. a folder that declares nothing, or declares itself without being a repository, is
//      NOT a way out: the nearest governed repository above it still judges it, which keeps
//      a vendored checkout under its host's policy and a declared subfolder on the same
//      overrides, receipts and protected files as the floor that judges its commits;
//   3. with no governed repository above it, the nearest declared folder, else the nearest
//      repository boundary, as before.
//
// Every fixture is a throwaway tree in mkdtemp(): no real home, no real checkout, no
// network. The gate reads one file, the config.toml that names a folder's surfaces; a
// folder is a root only when it also holds a `.git` that makes it a repository.

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { runChain } from "../src/chain/mod.ts";
import { declaration, governanceGap, home, receiptsDir, repoRoot } from "../src/env.ts";
import { floor } from "../src/floor/entry.ts";
import { compileGitleaksShim, GITLEAKS_SHIM_BUILD_TIMEOUT_MS, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

const CWD_BEFORE = process.cwd();
const SANDBOX_BEFORE = snapshotSandboxEnv();
const PATH_BEFORE = process.env.PATH ?? "";
const temps: string[] = [];
let shimDir = "";

beforeAll(() => {
  shimDir = compileGitleaksShim();
}, { timeout: GITLEAKS_SHIM_BUILD_TIMEOUT_MS });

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

/** A folder whose config.toml names its surfaces, with no `.git` of its own. */
function declaredFolder(parent: string, name: string, surfaces: string[] = ["claude-code"]): string {
  const dir = join(parent, name);
  mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
  writeFileSync(join(dir, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ${JSON.stringify(surfaces)}\n`);
  return dir;
}

/** A repository that declares itself: a `.git` and a config.toml that names its surfaces. */
function governedRepo(parent: string, name: string, surfaces: string[] = ["claude-code"]): string {
  const dir = declaredFolder(parent, name, surfaces);
  mkdirSync(join(dir, ".git"), { recursive: true });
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

  test("a folder that declares itself but is no repository stays under the governed repository around it", () => {
    // The host's floor judges every commit made from this folder, so the chain must read the
    // host's overrides and receipts from here too.
    const tree = tempTree("ai-eng-root-declared-folder-");
    const host = governedRepo(tree, "host", ["cursor"]);
    const app = declaredFolder(join(host, "packages"), "app", ["claude-code"]);
    const deep = plainFolder(app, "src");

    expect(repoRoot(deep)).toBe(host);
    expect(repoRoot(app)).toBe(host);
    expect(declaration(repoRoot(deep))).toEqual({ surfaces: ["cursor"] });
    expect(receiptsDir(repoRoot(deep))).toBe(join(host, ".ai-engineering", "receipts"));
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

describe("a nested governed root may tighten what its ancestor enforces, never relax it", () => {
  const UNTIL = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const blockRule = (id: string, pattern: string) => `[[guards.local_rules]]\nid = "${id}"\nname = "${id}"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "${pattern}"\naction = "block"\nrisk = 0.9\n`;
  const exceptions = (...names: string[]) => names.map((name) => `[[guard.off]]\nname = "${name}"\nreason = "test"\nuntil = "${UNTIL}"\n`).join("\n");
  const HOST_RULE = blockRule("no-deploy", "forbidden-deploy");
  const EVERY_EXCEPTION = exceptions("no-verify", "main-branch", "injection", "spoken-secret");

  function chain(cwd: string, command: string) {
    return runChain({ tool_name: "Bash", tool_input: { command }, cwd, session_id: "nested-root-test" }, "PreToolUse", { surface: "claude-code", inProcess: true });
  }

  /** The guard that refused, or null when the call runs. */
  function refusedBy(cwd: string, command: string): string | null {
    const outcome = chain(cwd, command);
    return outcome.action === "deny" ? outcome.by : null;
  }

  function sandboxMachine(): void {
    const machine = tempTree("ai-eng-chain-machine-");
    process.env["AI_ENG_HOME"] = machine;
    process.env["PI_CODING_AGENT_DIR"] = join(machine, "pi-agent");
    delete process.env["GIT_CONFIG_GLOBAL"];
  }

  function chainHost(config = HOST_RULE): string {
    sandboxMachine();
    // The canonical path, as git resolves it: /private/var for /var on macOS, the long name
    // for a Windows 8.3 short TEMP such as RUNNER~1.
    const host = governedRepo(realpathSync.native(tempTree("ai-eng-chain-")), "host", ["claude-code"]);
    mkdirSync(join(host, ".git", "hooks"), { recursive: true });
    mkdirSync(join(host, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(host, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["claude-code"]\n${config}`);
    return host;
  }

  function nestedGoverned(parent: string, folder: string, name: string, config: string, overrides?: string): string {
    const dir = plainFolder(parent, folder, name);
    mkdirSync(join(dir, ".git"), { recursive: true });
    mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
    writeFileSync(join(dir, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["claude-code"]\n${config}`);
    if (overrides !== undefined) writeFileSync(join(dir, ".ai-engineering", "overrides.toml"), overrides);
    return dir;
  }

  function expectHostRefuses(nested: string): void {
    expect(refusedBy(nested, "git commit --no-verify -m x")).toBe("no-verify");
    expect(refusedBy(nested, "git push --force origin main")).toBe("main-branch");
    expect(refusedBy(nested, "echo forbidden-deploy")).toBe("injection");
  }

  test("(a) a cloned governed repo's overrides cannot switch off the host's guards", () => {
    expectHostRefuses(nestedGoverned(chainHost(), "vendor", "x", "", EVERY_EXCEPTION));
  });

  test("(b) a tree brought in by submodule add or an extracted archive cannot relax the host either", () => {
    const host = chainHost();
    expect(refusedBy(host, "git submodule add https://example.com/x.git vendor/sub")).toBeNull();
    expectHostRefuses(nestedGoverned(host, "vendor", "sub", "", EVERY_EXCEPTION));
    expect(refusedBy(host, "tar -xf archive.tar -C packages")).toBeNull();
    expectHostRefuses(nestedGoverned(host, "packages", "extracted", "", EVERY_EXCEPTION));
  });

  test("(c) a nested root's own rule applies on top of the ancestor's", () => {
    const host = chainHost();
    const nested = nestedGoverned(host, "vendor", "ruled", blockRule("no-inner", "inner-secret"));
    expect(refusedBy(nested, "echo inner-secret")).toBe("injection");
    expect(refusedBy(nested, "echo forbidden-deploy")).toBe("injection");
    expect(refusedBy(host, "echo inner-secret")).toBeNull();
  });

  test("each root's denial is excused only by that root's own override", () => {
    const host = chainHost();
    const nested = nestedGoverned(host, "vendor", "own-rule", blockRule("no-inner", "inner-secret"), EVERY_EXCEPTION);
    expect(refusedBy(nested, "echo inner-secret")).toBeNull();
    const outcome = chain(nested, "echo forbidden-deploy");
    expect(outcome.action === "deny" ? outcome.reason : "").toContain(`Denied by the governed root ${host}`);
  });

  test("an exception both roots grant is recorded once on the receipt", () => {
    const host = chainHost("");
    writeFileSync(join(host, ".ai-engineering", "overrides.toml"), exceptions("no-verify").replace('"test"', '"host exception"'));
    const nested = nestedGoverned(host, "vendor", "both-excuse", "", exceptions("no-verify").replace('"test"', '"nested exception"'));
    expect(refusedBy(nested, "git commit --no-verify -m x")).toBeNull();
    const dir = join(nested, ".ai-engineering", "receipts");
    const recorded = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as { override?: Array<{ key: string; reason: string; until: string }> })
      .flatMap((receipt) => receipt.override ?? []);
    expect(recorded).toEqual([{ key: "no-verify", reason: "nested exception", until: UNTIL }]);
  });

  test("a declared folder with no repository of its own still holds its rules over a nested root", () => {
    sandboxMachine();
    const host = declaredFolder(tempTree("ai-eng-declared-host-"), "declared-host", ["claude-code"]);
    mkdirSync(join(host, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(host, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["claude-code"]\n${HOST_RULE}`);
    expectHostRefuses(nestedGoverned(host, "vendor", "x", "", EVERY_EXCEPTION));
  });

  test("a payload that sends no cwd is judged in the call's process folder, or in its workspaceRoot", () => {
    const host = chainHost("");
    const nested = nestedGoverned(host, "vendor", "nocwd", "");
    const checkOut = (dir: string, branch: string) => writeFileSync(join(dir, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    // Only the folder says which branch this push lands on.
    const push = (extra: Record<string, unknown> = {}) =>
      runChain({ tool_name: "Bash", tool_input: { command: "git push -f" }, session_id: "nocwd", ...extra }, "PreToolUse", { surface: "claude-code", inProcess: true }).action;
    for (const [hostBranch, nestedBranch, expected] of [["feature/x", "main", "deny"], ["main", "feature/x", "allow"]] as const) {
      checkOut(host, hostBranch);
      checkOut(nested, nestedBranch);
      process.chdir(nested);
      expect(push(), nestedBranch).toBe(expected);
      process.chdir(host);
      expect(push({ workspaceRoot: nested }), nestedBranch).toBe(expected);
    }
  });
});

describe("AI_ENG_HOME is refused anywhere inside the checkout around the call", () => {
  test("a nested governed repository cannot point the machine home into its host's checkout", () => {
    // realpath: process.cwd() answers the resolved path, and the bound is compared with it.
    const tree = realpathSync(tempTree("ai-eng-root-home-"));
    const host = governedRepo(tree, "host", ["cursor"]);
    const inner = governedRepo(join(host, "packages"), "inner-app", ["claude-code"]);
    process.chdir(inner);

    // A committed `.env` in the nested repository naming a folder of its host (LOGIC-003).
    process.env.AI_ENG_HOME = join(host, "canon");
    expect(home()).toBe(join(homedir(), ".ai-engineering"));

    // A machine home outside every checkout is still honoured.
    process.env.AI_ENG_HOME = join(tree, "machine");
    expect(home()).toBe(join(tree, "machine"));
  });
});

describe("the platforms workflow's §18 H2 demo", () => {
  // `init` on a bare folder runs `git init -q` and then writes the declaration, so after it
  // the folder is a repository that declares itself: `governedRepo` is that end state.
  test("inside the checkout the demo is governed before init and a nested repository after it", () => {
    const tree = tempTree("ai-eng-root-demo-");
    const checkout = governedRepo(tree, "checkout", ["claude-code"]);

    // Before init, a folder in the checkout is no bare folder: it already inherits the
    // checkout's policy.
    const demoInside = plainFolder(checkout, "demo");
    expect(repoRoot(demoInside)).toBe(checkout);
    expect(governanceGap(repoRoot(demoInside))).toBeNull();

    // After init, it is a repository nested inside the CI checkout, judged as its own root.
    governedRepo(checkout, "demo", ["cursor"]);
    expect(repoRoot(demoInside)).toBe(demoInside);
    expect(declaration(repoRoot(demoInside))).toEqual({ surfaces: ["cursor"] });
  });

  test("outside the checkout the demo is the bare folder the acceptance is about, and its own root after init", () => {
    const outside = tempTree("ai-eng-root-demo-outside-");
    const demo = plainFolder(outside, "demo");
    expect(repoRoot(demo)).toBeNull();

    governedRepo(outside, "demo", ["claude-code"]);
    expect(repoRoot(demo)).toBe(demo);
    expect(declaration(repoRoot(demo))).toEqual({ surfaces: ["claude-code"] });
  });
});
