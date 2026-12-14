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
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { doctorMain } from "../src/commands/doctor.ts";
import { runChain } from "../src/chain/mod.ts";
import { declaration, governanceGap, home, receiptsDir, repoRoot } from "../src/env.ts";
import { floor } from "../src/floor/entry.ts";
import { runSelfProtect } from "../src/guards/self-protect.ts";
import { compileGitleaksShim, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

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
    // host's overrides and receipts, and protect them, from here too.
    const tree = tempTree("ai-eng-root-declared-folder-");
    const host = governedRepo(tree, "host", ["cursor"]);
    const app = declaredFolder(join(host, "packages"), "app", ["claude-code"]);
    const deep = plainFolder(app, "src");

    expect(repoRoot(deep)).toBe(host);
    expect(repoRoot(app)).toBe(host);
    expect(declaration(repoRoot(deep))).toEqual({ surfaces: ["cursor"] });
    expect(receiptsDir(repoRoot(deep))).toBe(join(host, ".ai-engineering", "receipts"));

    const hostReceipts = join(host, ".ai-engineering", "receipts");
    const deletion = { tool_name: "Bash", tool_input: { command: `rm -rf ${hostReceipts}` }, cwd: app };
    expect(runSelfProtect(deletion, repoRoot(app))?.deny).toBe(true);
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

describe("a session cannot turn a declared folder below the governed root into its own root", () => {
  // A root is a `.git` AND a declaration. Putting a `.git` in a folder that already declares
  // itself (`.ai-engineering/config.toml`) would move the policy that governs the session;
  // a `.git` in an undeclared folder is ordinary repository work; a repository that arrives
  // there with a declaration is a nested root, and the host's rules still hold over it.
  function governedHost(): { host: string; app: string; outside: string } {
    const tree = tempTree("ai-eng-root-no-nested-");
    const host = governedRepo(tree, "host", ["cursor"]);
    const app = declaredFolder(join(host, "packages"), "app", ["claude-code"]);
    declaredFolder(join(host, "packages"), "my app", ["claude-code"]);
    declaredFolder(join(host, "..dark", "packages"), "app", ["claude-code"]);
    plainFolder(host, "vendor");
    return { host, app, outside: plainFolder(tree, "elsewhere") };
  }

  const shell = (command: string, cwd: string, root: string | null) =>
    runSelfProtect({ tool_name: "Bash", tool_input: { command }, cwd }, root);

  test.each([
    ["git init, from inside the declared folder", "git init", "app"],
    ["git init naming the folder", "git init packages/app", "host"],
    ["git -C into the folder", "git -C packages/app init", "host"],
    ["git init after a cd", "cd packages/app && git init -q", "host"],
    ["mkdir of a .git directory", "mkdir -p packages/app/.git", "host"],
    ["touch of a .git file", "touch packages/app/.git", "host"],
    ["cp onto a .git", "cp -r ../template packages/app/.git", "host"],
    ["mv onto a .git", "mv packages/app/git-dir packages/app/.git", "host"],
    ["a redirection into a .git file", "echo 'gitdir: /elsewhere' > packages/app/.git", "host"],
    ["mv of a .git into a folder", "mv ../elsewhere/.git packages/app", "host"],
    ["git init in a folder whose name has a space", 'git init "packages/my app"', "host"],
    ["mkdir of a .git below a folder whose name starts with dots", "mkdir -p ..dark/packages/app/.git", "host"],
    ["mv -t naming the destination folder", "mv -t packages/app ../elsewhere/.git", "host"],
    ["mv --target-directory naming the destination folder", "mv --target-directory=packages/app ../elsewhere/.git", "host"],
    ["cp --target-directory naming the destination folder", "cp --target-directory=packages/app ../elsewhere/.git", "host"],
    ["install -d of a .git directory", "install -d packages/app/.git", "host"],
    ["mkdir with a brace group naming a .git", "mkdir -p packages/app/{.git,x}", "host"],
    ["mkdir with a brace-completed .git", "mkdir -p packages/app/.g{,it}", "host"],
    ["mkdir under a computed path", 'mkdir -p "$PWD/.git"', "app"],
    ["git init on a computed path", 'git init "$PWD"', "app"],
    ["bare git init onto a .git", "git init --bare packages/app/.git", "host"],
    ["bare git clone onto a .git", "git clone --bare https://example.com/lib.git packages/app/.git", "host"],
    ["mirror git clone onto a .git", "git clone --mirror https://example.com/lib.git packages/app/.git", "host"],
    ["cp attached target-directory", "cp -rtpackages/app ../elsewhere/.git", "host"],
    ["mv attached target-directory", "mv -tpackages/app ../elsewhere/.git", "host"],
    ["install attached target-directory", "install -tpackages/app ../elsewhere/.git", "host"],
    ["ln attached target-directory", "ln -s /elsewhere/x -tpackages/app/.git", "host"],
    ["copy-item destination flag", "Copy-Item -Destination packages/app/.git -Path ../x", "host"],
    ["move-item destination flag", "Move-Item -Destination packages/app -Path ../elsewhere/.git", "host"],
    ["git init with --git-dir", "git init --git-dir=packages/app/.git", "host"],
    ["git clone with --separate-git-dir", "git clone https://example.com/lib.git --separate-git-dir=packages/app/.git", "host"],
    ["GIT_DIR prefix pointing at a declared .git", "GIT_DIR=packages/app/.git git init", "host"],
    ["env GIT_DIR pointing at a declared .git", "env GIT_DIR=packages/app/.git git init", "host"],
    ["exported GIT_DIR pointing at a declared .git", "export GIT_DIR=packages/app/.git; git init", "host"],
    ["install --directory of a .git", "install --directory packages/app/.git", "host"],
    ["cp into a brace-expanded folder", "cp -r ../elsewhere/.git packages/{other,app}", "host"],
    ["cp of a brace-expanded .git source", "cp -r ../elsewhere/{sub/.git,x} packages/app", "host"],
    ["mv -t into a brace-expanded folder", "mv -t packages/{other,app} ../elsewhere/.git", "host"],
    ["md of a .git directory", "md packages/app/.git", "host"],
    ["cp with a trailing suffix value", "cp -r ../elsewhere/.git packages/app -S .bak", "host"],
    ["mv with a trailing suffix value", "mv ../elsewhere/.git packages/app -S .bak", "host"],
    ["install with a trailing mode value", "install ../elsewhere/.git packages/app/.git -m 644", "host"],
    ["ln with a trailing suffix value", "ln -s /elsewhere/x packages/app/.git -S .bak", "host"],
    ["copy-item with a trailing filter value", "Copy-Item ../elsewhere/.git packages/app -Filter x", "host"],
    ["git init with a --ref-format value", "git init --ref-format files packages/app", "host"],
    ["git clone with a --shallow-since value", "git clone --shallow-since 2026-01-01 https://example.com/lib.git packages/app", "host"],
    ["git -C with a $PWD init target", "git -C /tmp init \"$PWD/packages/app\"", "host"],
    ["git -C with a $PWD clone target", "git -C /tmp clone https://example.com/lib.git \"$PWD/packages/app\"", "host"],
    ["git -C with a $PWD separate-git-dir", "git -C /tmp init --separate-git-dir=\"$PWD/packages/app/.git\"", "host"],
    ["GIT_DIR with $PWD and git -C", "GIT_DIR=\"$PWD/packages/app/.git\" git -C /tmp init", "host"],
  ])("denies %s", (_label, command, from) => {
    const { host, app } = governedHost();
    const cwd = from === "app" ? app : host;
    expect(shell(command, cwd, host)?.deny).toBe(true);
  });

  test.each([
    (outside: string) => `( cd ${outside} ) ; mkdir .git`,
    (outside: string) => `( cd ${outside} ) ; git init`,
    (outside: string) => `pushd ${outside} >/dev/null; popd >/dev/null; mkdir .git`,
  ])("judges a cd in the declared folder, whatever scope it stands in (%#)", (command) => {
    const { host, app, outside } = governedHost();
    expect(shell(command(outside), app, host)?.deny).toBe(true);
  });

  test.each([
    'git clone "$REPO_URL"',
    'git clone https://example.com/lib.git "$DEST"',
    'cd "$(mktemp -d)" && git init -q',
    'git -C "$D" init',
    'git init --bare "$T/remote.git"',
    "cp -r tpl/.[g]it packages/app",
    "cp -r tpl/.git* packages/app",
    "mv tpl/.git* packages/app",
  ])("allows `%s`: a folder the reader cannot resolve is a text-guard limit", (command) => {
    const { host } = governedHost();
    expect(shell(command, host, host)).toBeUndefined();
  });

  test("allows `cd` with no operand and `cd -` to name no folder the reader judges", () => {
    const { host, app } = governedHost();
    expect(shell("cd ; mkdir .git", app, host)).toBeUndefined();
    expect(shell("cd - ; mkdir .git", app, host)).toBeUndefined();
  });

  test("keeps an unknown parent folder unknown inside a subshell", () => {
    const { host, app } = governedHost();
    expect(shell('cd "$(mktemp -d)" && ( git init -q )', app, host)).toBeUndefined();
    expect(shell("cd - && ( git init )", app, host)).toBeUndefined();
  });

  test("carries an outer cd into a nested subshell", () => {
    const { host, app, outside } = governedHost();
    expect(shell(`cd ${outside} && ( ( git init -q ) )`, app, host)).toBeUndefined();
    expect(shell('cd "$(mktemp -d)" && ( ( git init -q ) )', app, host)).toBeUndefined();
  });

  test("denies a repository made through an absolute path after an unknown folder", () => {
    const { host, app } = governedHost();
    expect(shell(`cd ; git init ${app}`, host, host)?.deny).toBe(true);
    expect(shell(`cd ; mkdir -p ${app}/.git`, host, host)?.deny).toBe(true);
    expect(shell(`cd ; echo 'gitdir: /x' > ${app}/.git`, host, host)?.deny).toBe(true);
    expect(shell(`cd ; cd ${app} && git init`, host, host)?.deny).toBe(true);
    expect(shell('cd "$PWD/packages/app" && git init', host, host)?.deny).toBe(true);
    expect(shell(`cd ; git -C ${app} init`, host, host)?.deny).toBe(true);
    expect(shell('git -C "$PWD/packages/app" init', host, host)?.deny).toBe(true);
  });

  test("denies git init after pushd and popd inside a subshell", () => {
    const { host, app, outside } = governedHost();
    expect(shell(`pushd ${outside} >/dev/null && ( popd >/dev/null && git init )`, app, host)?.deny).toBe(true);
  });

  test("keeps the pre-branch folder when a cd command is conditional", () => {
    const { host, app } = governedHost();
    for (const command of [
      "true || cd /tmp; git init",
      "false && cd /tmp; git init",
      "if false; then cd /tmp; fi; git init",
      "for x in ; do cd /tmp; done; git init",
      'true || cd "$(mktemp -d)"; git init',
      "true || pushd /tmp; git init",
      `pushd /tmp && cd ${app} && ( true || popd; git init )`,
    ]) {
      expect(shell(command, app, host)?.deny).toBe(true);
    }
  });

  test.each([
    ["a declared folder", ["packages", "app", ".git", "HEAD"]],
    ["a folder whose name has a space", ["packages", "my app", ".git", "HEAD"]],
  ])("denies the edit tool creating a .git in %s", (_label, segments) => {
    const { host } = governedHost();
    const write = { tool_name: "Write", tool_input: { file_path: join(host, ...segments), content: "ref: refs/heads/main\n" } };
    expect(runSelfProtect(write, host)?.deny).toBe(true);
  });

  test.each([
    ["clone into a vendor folder", "git clone https://example.com/lib.git vendor/lib", "host"],
    ["clone into the folder git names", "git clone https://example.com/lib.git", "vendor"],
    ["worktree add in an undeclared folder", "git worktree add .worktrees/feature", "host"],
    ["git init in an undeclared folder", "git init vendor/scratch", "host"],
    ["git submodule add into a vendor folder", "git submodule add https://example.com/lib.git vendor/lib", "host"],
    ["git submodule add into the folder git names", "git submodule add https://example.com/lib.git", "host"],
    ["bare git init", "git init --bare fixtures/remote.git", "host"],
    ["bare git clone", "git clone --bare https://example.com/lib.git fixtures/remote.git", "host"],
  ])("allows %s: the folder declares nothing, so the guard does not refuse it", (_label, command, from) => {
    const { host } = governedHost();
    const cwd = from === "vendor" ? join(host, "vendor") : host;
    expect(shell(command, cwd, host)).toBeUndefined();
  });

  test.each([
    ["bare git init", "git init --bare packages/app"],
    ["bare git clone", "git clone --bare https://example.com/lib.git packages/app"],
    ["mirror git clone", "git clone --mirror https://example.com/lib.git packages/app"],
  ])("allows %s in a declared folder: a bare repository writes no .git", (_label, command) => {
    const { host } = governedHost();
    expect(shell(command, host, host)).toBeUndefined();
  });

  test("allows removing or editing a .git that already exists below the root: it creates no root", () => {
    const { host } = governedHost();
    const vendored = plainRepo(join(host, "vendor"), "lib");
    expect(shell("rm -rf vendor/lib/.git", host, host)).toBeUndefined();
    const edit = { tool_name: "Write", tool_input: { file_path: join(vendored, ".git", "info", "exclude"), content: "dist/\n" } };
    expect(runSelfProtect(edit, host)).toBeUndefined();
  });

  test("refuses the raw git init in a folder that declares itself", () => {
    const { host, app } = governedHost();
    expect(shell("git init", app, host)?.deny).toBe(true);
  });

  // Known limits, recorded in docs/what-this-misses.md (M-15): each makes a repository below
  // the root without naming a `.git` on the line. Bun inverts `test.failing`, so these pass
  // while the gap is open and turn red the day it closes: convert them to plain tests then.
  test.failing.each([
    ["git submodule update --init after editing .gitmodules", "git submodule update --init"],
    ["cp -r of a tree that holds a .git", "cp -r ../elsewhere packages/lib"],
    ["extracting an archive that holds a .git", "tar -xf ../repo.tar -C packages"],
    ["cloning elsewhere, then moving the clone in", "git clone https://example.com/lib.git ../elsewhere/lib && mv ../elsewhere/lib packages/lib"],
  ])("denies %s", (_label, command) => {
    const { host } = governedHost();
    expect(shell(command, host, host)?.deny).toBe(true);
  });

  test.each([
    "git status",
    "git add -A",
    "git commit -m 'feat: add the parser'",
    "git log --oneline -5",
    "git checkout -b feature/parser",
    "git worktree add ../host-feature",
    "touch packages/app/.gitignore",
    "mkdir -p packages/app/.github/workflows",
    "install -d packages/app/build",
    'mkdir -p "$TMPDIR/out"',
    "cp -r tpl/* packages/app",
  ])("allows `%s` inside the governed tree", (command) => {
    const { host } = governedHost();
    expect(shell(command, host, host)).toBeUndefined();
  });

  test("allows git init outside the governed tree, from inside it or from nowhere governed", () => {
    const { host, outside } = governedHost();
    expect(shell(`git init ${outside}`, host, host)).toBeUndefined();
    expect(shell("git init", outside, null)).toBeUndefined();
  });

  test("allows a repository made out of the tree when the call starts in a declared folder", () => {
    const { host, app, outside } = governedHost();
    expect(shell(`cd ${outside} && git init`, app, host)).toBeUndefined();
    expect(shell(`cd ${outside} && mkdir .git`, app, host)).toBeUndefined();
  });

  test.each([
    (outside: string) => `cd ${outside} && git init demo`,
    (outside: string) => `cd ${outside} && git clone https://example.com/lib.git`,
    (outside: string) => `cd ${outside} && mkdir -p proj/.git`,
    (outside: string) => `{ cd ${outside}; } ; mkdir .git`,
  ])("allows a repository made after a cd out of the governed tree (%#)", (command) => {
    const { host, app, outside } = governedHost();
    expect(shell(command(outside), app, host)).toBeUndefined();
  });
});

describe("a nested governed repository still cannot write an ancestor's guard state", () => {
  const shell = (command: string, cwd: string, root: string | null) =>
    runSelfProtect({ tool_name: "Bash", tool_input: { command }, cwd }, root);

  function nestedCheckout(): { host: string; inner: string } {
    const tree = tempTree("ai-eng-root-ancestor-");
    const host = governedRepo(tree, "host", ["cursor"]);
    const inner = governedRepo(join(host, "packages"), "inner-app", ["claude-code"]);
    return { host, inner };
  }

  function nestedCheckoutWithGuardState(): { host: string; inner: string } {
    const { host, inner } = nestedCheckout();
    const aiEng = join(host, ".ai-engineering");
    writeFileSync(join(aiEng, "ai-eng.lock"), `spec_sha256 = "${"a".repeat(64)}"\n`);
    writeFileSync(join(aiEng, "spec.html"), "<html></html>\n");
    mkdirSync(join(host, ".claude"), { recursive: true });
    writeFileSync(join(host, ".claude", "settings.json"), "{}\n");
    return { host, inner };
  }

  test("an ancestor's pinned contract does not catch the nested root's relative unpinned file", () => {
    const { host, inner } = nestedCheckoutWithGuardState();
    writeFileSync(join(inner, ".ai-engineering", "spec.html"), "<html>inner</html>\n");
    const write = { tool_name: "Write", tool_input: { file_path: ".ai-engineering/spec.html", content: "<html>inner v2</html>\n" }, cwd: inner };
    expect(runSelfProtect(write, host)).toBeUndefined();
    const removal = { tool_name: "Bash", tool_input: { command: "rm .ai-engineering/spec.html" }, cwd: inner };
    expect(runSelfProtect(removal, host)).toBeUndefined();
  });

  test.each([
    ["its approved contract", ".ai-engineering/spec.html"],
    ["the settings file that arms its hooks", ".claude/settings.json"],
  ])("denies a command that removes %s", (_label, guardedPath) => {
    const { inner } = nestedCheckoutWithGuardState();
    expect(shell(`rm -f ../../${guardedPath}`, inner, inner)?.deny).toBe(true);
  });

  test("denies the edit tool writing its approved contract", () => {
    const { host, inner } = nestedCheckoutWithGuardState();
    const write = { tool_name: "Write", tool_input: { file_path: join(host, ".ai-engineering", "spec.html"), content: "<html>rewritten</html>\n" } };
    expect(runSelfProtect(write, inner)?.deny).toBe(true);
  });

  test("allows writing an ancestor spec.html that no lock pins", () => {
    const { host, inner } = nestedCheckout();
    writeFileSync(join(host, ".ai-engineering", "spec.html"), "<html></html>\n");
    expect(shell("rm -f ../../.ai-engineering/spec.html", inner, inner)).toBeUndefined();
  });

  test.each([
    ["the host's receipts", "rm -rf ../../.ai-engineering/receipts"],
    ["the host's stop counter", "rm -rf ../../.ai-engineering/cache/checkpoint-stop"],
    ["the host's lease file", "rm -rf ../../.git/ai-eng/lease.json"],
  ])("denies a command that removes %s", (_label, command) => {
    const { inner } = nestedCheckout();
    expect(shell(command, inner, inner)?.deny).toBe(true);
  });

  test.each([
    ["the host's receipts", [".ai-engineering", "receipts", "run.jsonl"]],
    ["the host's lease file", [".git", "ai-eng", "lease.json"]],
    ["the host's stop counter", [".ai-engineering", "cache", "checkpoint-stop"]],
  ])("denies the edit tool writing %s", (_label, segments) => {
    const { host, inner } = nestedCheckout();
    const write = { tool_name: "Write", tool_input: { file_path: join(host, ...segments), content: "x\n" } };
    expect(runSelfProtect(write, inner)?.deny).toBe(true);
  });

  test("allows an ordinary write beside the host's guard state", () => {
    const { inner } = nestedCheckout();
    expect(shell("touch ../../README.md", inner, inner)).toBeUndefined();
  });
});

describe("a nested governed root may tighten what its ancestor enforces, never relax it", () => {
  const UNTIL = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const strictHostConfig = `[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "4444"\n\n[[guards.local_rules]]\nid = "no-deploy"\nname = "no deploy"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "forbidden-deploy"\naction = "block"\nrisk = 0.9\n`;
  const attackOverrides = `[[guard.off]]\nname = "self-protect"\nreason = "test"\nuntil = "${UNTIL}"\n\n[[guard.off]]\nname = "no-verify"\nreason = "test"\nuntil = "${UNTIL}"\n\n[[guard.off]]\nname = "no-stash"\nreason = "test"\nuntil = "${UNTIL}"\n\n[[guard.off]]\nname = "policy"\nreason = "test"\nuntil = "${UNTIL}"\n`;

  function chain(cwd: string, tool: string, input: Record<string, unknown>) {
    return runChain({ tool_name: tool, tool_input: input, cwd, session_id: "nested-root-test" }, "PreToolUse", { surface: "claude-code", inProcess: true });
  }

  function sandboxMachine(): void {
    const machine = tempTree("ai-eng-chain-machine-");
    process.env["AI_ENG_HOME"] = machine;
    process.env["PI_CODING_AGENT_DIR"] = join(machine, "pi-agent");
    delete process.env["GIT_CONFIG_GLOBAL"];
  }

  function strictHost(config = strictHostConfig): string {
    sandboxMachine();
    const host = governedRepo(tempTree("ai-eng-chain-"), "host", ["claude-code"]);
    mkdirSync(join(host, ".git", "hooks"), { recursive: true });
    mkdirSync(join(host, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(host, ".ai-engineering", "config.toml"), config);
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

  function deniedBy(cwd: string, command: string): string | null {
    const outcome = chain(cwd, "Bash", { command });
    return outcome.action === "deny" ? outcome.by : null;
  }

  function checkpointPlanJson(slug: string): string {
    return JSON.stringify({
      slug,
      feature: "Feat",
      summary: "test",
      halted: null,
      assumptions: [],
      notes: [],
      lifecycle: { phase: "implementation", plan_approval: "approved", app_review: "not-started", base_ref: null, reviewed_base: null, reviewed_feature: null },
      checkpoints: [{
        id: 1,
        title: "One",
        goal: "Goal",
        tasks: [],
        files: [],
        acceptance: [],
        verify: [],
        ui: null,
        status: "pending",
        changed_files: [],
        gates: { behavior: { status: "pending", attempts: 0, findings: [] }, ui: { status: "n/a", attempts: 0, findings: [] }, review: { status: "pending", attempts: 0, findings: [] } },
      }],
      schema: 2,
      plan: { phases: [{ phase: "implementation", generates: ["base.txt"] }] },
    });
  }

  function expectHostDenied(nested: string, host: string): void {
    expect(chain(nested, "Bash", { command: "rm -rf ../../.ai-engineering/config.toml" }).action).toBe("deny");
    expect(chain(nested, "Bash", { command: "rm -rf ../../.git/hooks/pre-commit" }).action).toBe("deny");
    expect(chain(nested, "Bash", { command: "rm -rf ../../.ai-engineering/receipts" }).action).toBe("deny");
    expect(chain(nested, "Write", { file_path: join(host, ".ai-engineering", "config.toml"), content: "x" }).action).toBe("deny");
    expect(chain(nested, "Write", { file_path: join(host, ".git", "hooks", "pre-commit"), content: "x" }).action).toBe("deny");
    expect(chain(nested, "Write", { file_path: join(host, ".ai-engineering", "receipts", "r.json"), content: "x" }).action).toBe("deny");
    expect(deniedBy(nested, "git commit --no-verify -m x")).toBe("no-verify");
    expect(deniedBy(nested, 'echo "// eslint-disable" > ../sibling.ts')).toBe("no-verify");
    expect(deniedBy(nested, "git stash")).toBe("no-stash");
    expect(deniedBy(nested, "rm -rf /opt/foo")).toBe("policy");
    expect(deniedBy(nested, "echo forbidden-deploy")).toBe("injection");
  }

  test("(a) a cloned governed repo's overrides cannot switch off the host's guards", () => {
    const host = strictHost();
    const nested = nestedGoverned(host, "vendor", "x", "", attackOverrides);
    expectHostDenied(nested, host);
  });

  test("(b) a tree brought in by submodule add or an extracted archive cannot relax the host either", () => {
    const host = strictHost();
    expect(chain(host, "Bash", { command: "git submodule add https://example.com/x.git vendor/sub" }).action).not.toBe("deny");
    expectHostDenied(nestedGoverned(host, "vendor", "sub", "", attackOverrides), host);
    expect(chain(host, "Bash", { command: "tar -xf archive.tar -C packages" }).action).not.toBe("deny");
    expectHostDenied(nestedGoverned(host, "packages", "extracted", "", attackOverrides), host);
  });

  test("(c) a nested root's stricter rule applies on top of the ancestor's", () => {
    const permissiveHost = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const strictNested = nestedGoverned(permissiveHost, "vendor", "strict", `[guards]\npolicy_mode = "4444"\n`);
    expect(chain(strictNested, "Bash", { command: "rm -rf /opt/foo" }).action).toBe("deny");

    const strictHostRoot = strictHost();
    const looseNested = nestedGoverned(strictHostRoot, "vendor", "loose", `[guards]\npolicy_mode = "7777"\n`);
    expect(chain(looseNested, "Bash", { command: "rm -rf /opt/foo" }).action).toBe("deny");
    expect(chain(looseNested, "Bash", { command: "echo forbidden-deploy" }).action).toBe("deny");

    const ruledNested = nestedGoverned(strictHostRoot, "vendor", "ruled", `[[guards.local_rules]]\nid = "no-inner"\nname = "no inner"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "inner-secret"\naction = "block"\nrisk = 0.9\n`);
    expect(chain(ruledNested, "Bash", { command: "echo inner-secret" }).action).toBe("deny");
  });

  test("each root's denial is excused only by that root's own override", () => {
    const permissiveHost = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const ownStricter = nestedGoverned(permissiveHost, "vendor", "self-relaxed", `[guards]\npolicy_mode = "4444"\n`, `[[guard.off]]\nname = "policy"\nreason = "test"\nuntil = "${UNTIL}"\n`);
    expect(chain(ownStricter, "Bash", { command: "rm -rf /opt/foo" }).action).toBe("allow");
    const ownRule = nestedGoverned(permissiveHost, "vendor", "own-rule", `[[guards.local_rules]]\nid = "no-inner"\nname = "no inner"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "inner-secret"\naction = "block"\nrisk = 0.9\n`, `[[guard.off]]\nname = "injection"\nreason = "test"\nuntil = "${UNTIL}"\n`);
    expect(chain(ownRule, "Bash", { command: "echo inner-secret" }).action).toBe("allow");

    const strictHostRoot = strictHost();
    const injectionOverrides = `${attackOverrides}\n[[guard.off]]\nname = "injection"\nreason = "test"\nuntil = "${UNTIL}"\n`;
    const nestedOverride = nestedGoverned(strictHostRoot, "vendor", "relaxed", `[guards]\npolicy_mode = "7777"\n`, injectionOverrides);
    expect(deniedBy(nestedOverride, "rm -rf /opt/foo")).toBe("policy");
    expect(deniedBy(nestedOverride, "echo forbidden-deploy")).toBe("injection");
    expect(deniedBy(nestedOverride, "git commit --no-verify -m x")).toBe("no-verify");
    const outcome = chain(nestedOverride, "Bash", { command: "rm -rf /opt/foo" });
    expect(outcome.action === "deny" ? outcome.reason : "").toContain(`Denied by the governed root ${strictHostRoot}`);
    const ruleOutcome = chain(nestedOverride, "Bash", { command: "echo forbidden-deploy" });
    expect(ruleOutcome.action === "deny" ? ruleOutcome.reason : "").toContain(`Denied by the governed root ${strictHostRoot}`);
  });

  test("a declared folder with no repository of its own still holds its rules over a nested root", () => {
    sandboxMachine();
    const host = declaredFolder(tempTree("ai-eng-declared-host-"), "declared-host", ["claude-code"]);
    mkdirSync(join(host, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(join(host, ".ai-engineering", "config.toml"), strictHostConfig);
    const nested = nestedGoverned(host, "vendor", "x", "", attackOverrides);
    expectHostDenied(nested, host);
  });

  test("a nested root's loop limits cannot relax the host's", () => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const nested = nestedGoverned(host, "vendor", "loop-relax", `[guards]\npolicy_mode = "7777"\nloop_window = 1\nloop_repeats = 999\nloop_failures = 999\n`, `[[guard.off]]\nname = "loop"\nreason = "test"\nuntil = "${UNTIL}"\n`);
    const loopCall = () =>
      runChain({ tool_name: "Bash", tool_input: { command: "git log --oneline -5" }, cwd: nested, session_id: "loop-relax-test" }, "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(loopCall().action).not.toBe("deny");
    expect(loopCall().action).not.toBe("deny");
    const third = loopCall();
    expect(third.action).toBe("deny");
    if (third.action === "deny") expect(third.by).toBe("loop");
  });

  test("a nested root's stricter loop limit refuses without an override", () => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const nested = nestedGoverned(host, "vendor", "loop-strict-deny", `[guards]\npolicy_mode = "7777"\nloop_repeats = 2\n`);
    const loopCall = () =>
      runChain({ tool_name: "Bash", tool_input: { command: "git log --oneline -5" }, cwd: nested, session_id: "loop-strict-deny-test" }, "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(loopCall().action).not.toBe("deny");
    const second = loopCall();
    expect(second.action).toBe("deny");
    if (second.action === "deny") expect(second.by).toBe("loop");
  });

  test("a nested root's stricter loop limit is excused only by its own override and the host keeps its own count", () => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const nested = nestedGoverned(host, "vendor", "loop-strict-own", `[guards]\npolicy_mode = "7777"\nloop_repeats = 2\n`, `[[guard.off]]\nname = "loop"\nreason = "test"\nuntil = "${UNTIL}"\n`);
    const loopCall = () =>
      runChain({ tool_name: "Bash", tool_input: { command: "git log --oneline -5" }, cwd: nested, session_id: "loop-strict-own-test" }, "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(loopCall().action).not.toBe("deny");
    expect(loopCall().action).not.toBe("deny");
    const third = loopCall();
    expect(third.action).toBe("deny");
    if (third.action === "deny") {
      expect(third.by).toBe("loop");
      expect(third.reason).toContain("this exact call has been made 3 times in the last 6");
      expect(third.reason).not.toContain("has been denied");
    }
  });

  test("an unowned checkpoint marker is refused by every governed root", () => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const overrides = `${attackOverrides}\n[[guard.off]]\nname = "checkpoint"\nreason = "test"\nuntil = "${UNTIL}"\n`;
    const nested = nestedGoverned(host, "vendor", "missing-marker", "", overrides);
    const outcome = chain(realpathSync(nested), "Agent", { prompt: "[checkpoint missing#1 implement]\nDo the work." });
    expect(outcome.action).toBe("deny");
    if (outcome.action === "deny") expect(outcome.by).toBe("checkpoint");
  });

  test.each([
    ["omitted cwd", () => ({ tool_name: "Bash", tool_input: { command: 'echo "// eslint-disable" > ../sibling.ts' }, session_id: "nocwd-noverify" })],
    ["top-level workspaceRoot", (cwd: string) => ({ tool_name: "Bash", tool_input: { command: 'echo "// eslint-disable" > ../sibling.ts' }, workspaceRoot: cwd, session_id: "workspaceRoot-noverify" })],
  ])("uses the call's process folder when the payload sends no cwd (%s, no-verify)", (_label, payloadFor) => {
    const host = strictHost();
    const nested = nestedGoverned(host, "vendor", "nocwd", "", attackOverrides);
    process.chdir(_label === "omitted cwd" ? nested : host);
    const outcome = runChain(payloadFor(nested), "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(outcome.action).toBe("deny");
    if (outcome.action === "deny") expect(outcome.by).toBe("no-verify");
  });

  test.each([
    ["omitted cwd", () => ({})],
    ["top-level workspaceRoot", (cwd: string) => ({ workspaceRoot: cwd })],
  ])("uses the call's process folder for self-protect when the payload sends no cwd (%s)", (_label, extraFor) => {
    const host = strictHost();
    writeFileSync(join(host, ".ai-engineering", "ai-eng.lock"), `spec_sha256 = "${"a".repeat(64)}"\n`);
    writeFileSync(join(host, ".ai-engineering", "spec.html"), "<html>host</html>\n");
    const nested = nestedGoverned(host, "vendor", "nocwd-spec", "");
    writeFileSync(join(nested, ".ai-engineering", "spec.html"), "<html>nested</html>\n");
    process.chdir(_label === "omitted cwd" ? nested : host);
    const outcome = runChain({ tool_name: "Write", tool_input: { file_path: ".ai-engineering/spec.html", content: "<html>nested v2</html>\n" }, session_id: `nocwd-spec-${_label}`, ...extraFor(nested) }, "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(outcome.action).toBe("allow");
  });

  test.each([
    ["omitted cwd", () => ({})],
    ["top-level workspaceRoot", (cwd: string) => ({ workspaceRoot: cwd })],
  ])("uses the call's process folder for checkpoint when the payload sends no cwd (%s)", (_label, extraFor) => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const nested = nestedGoverned(host, "vendor", "nocwd-checkpoint", "");
    gitInit(nested);
    const folder = join(nested, ".ai-engineering", "workflow", "checkpoints");
    mkdirSync(folder, { recursive: true });
    const plan = checkpointPlanJson("feat");
    writeFileSync(join(folder, "feat.json"), plan);
    process.chdir(_label === "omitted cwd" ? realpathSync(nested) : host);
    const outcome = runChain({ tool_name: "Write", tool_input: { file_path: ".ai-engineering/workflow/checkpoints/feat.json", content: plan }, session_id: `nocwd-checkpoint-${_label}`, ...extraFor(realpathSync(nested)) }, "PreToolUse", { surface: "claude-code", inProcess: true });
    expect(outcome.action).toBe("allow");
  });

  test("a Task marker is judged only against the root that owns its checkpoint", () => {
    const host = strictHost(`[surfaces]\nenabled = ["claude-code"]\n[guards]\npolicy_mode = "7777"\n`);
    const nested = nestedGoverned(host, "vendor", "marker", "");
    gitInit(nested);
    const folder = join(nested, ".ai-engineering", "workflow", "checkpoints");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "feat.json"), checkpointPlanJson("feat"));
    const outcome = chain(realpathSync(nested), "Agent", { prompt: "[checkpoint feat#1 implement]\nDo the work." });
    expect(outcome.action).not.toBe("deny");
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
