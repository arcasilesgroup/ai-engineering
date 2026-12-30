// tests/floor-gates.spec.ts — mutation-tier gates for src/floor/index.ts,
// src/floor/template.ts and src/floor/entry.ts.
//
// Same fixtures discipline as floor-hooks.spec.ts: throwaway git repos in
// mkdtemp, a sandboxed AI_ENG_HOME per file, and a gitleaks shim on PATH.
// This file's shim is ARGV-STRICT: it exits 42 unless the floor passes the
// exact argument contract the shim contract fixes (probe `version`, staged
// scan `dir --redact --no-banner --exit-code 1 <dir>`, push scan
// `git --redact -v`). A mutant that drops or reorders an argument fails the
// shim's argv check and is killed by the run that must succeed.
//
// Every conditional in scope gets a control for BOTH branches: the allow
// branch (clean run, exact empty result) and the deny branch (exact lines).
// Scratch hygiene is asserted per test: the floor's ai-eng-staged-* dir in
// tmpdir must be gone after every preCommit call that materialised blobs.
// tmpdir is this file's own: in the machine's shared one, another run's scratch
// dirs come and go between the two counts.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { commitMsg, preCommit, prePush } from "../src/floor/index.ts";
import { floor } from "../src/floor/entry.ts";
import { namedBase } from "../src/git/context.ts";
import { compileGitleaksShim, GITLEAKS_SHIM_BUILD_TIMEOUT_MS, gitleaksInstallHint, pathWithOnlyGit, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";

const SECRET = "AKIAIOSFODNN7EXAMPLE";
const roots: string[] = [];
const HOME_BEFORE = process.env.AI_ENG_HOME;
const PATH_BEFORE = process.env.PATH ?? "";
const CWD_BEFORE = process.cwd();
const GIT_CONFIG_GLOBAL_BEFORE = process.env.GIT_CONFIG_GLOBAL;
const GIT_INDEX_FILE_BEFORE = process.env["GIT_INDEX_FILE"];
// Every name os.tmpdir() reads: TMPDIR on POSIX, TEMP and TMP on Windows.
const TEMP_VARS_BEFORE = ["TMPDIR", "TEMP", "TMP"].map((name) => [name, process.env[name]] as const);

let shimDir = "";
let ownTempDir = "";

beforeAll(() => {
  ownTempDir = mkdtempSync(join(tmpdir(), "ai-eng-floor-gates-tmp-"));
  for (const [name] of TEMP_VARS_BEFORE) process.env[name] = ownTempDir;
  process.env.AI_ENG_HOME = mkdtempSync(join(tmpdir(), "ai-eng-floor-gates-home-"));
  shimDir = compileGitleaksShim();
}, { timeout: GITLEAKS_SHIM_BUILD_TIMEOUT_MS });
afterAll(() => {
  if (HOME_BEFORE === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = HOME_BEFORE;
  for (const [name, value] of TEMP_VARS_BEFORE) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (ownTempDir) rmSync(ownTempDir, { recursive: true, force: true });
});
afterEach(() => {
  process.chdir(CWD_BEFORE);
  process.env.PATH = PATH_BEFORE;
  if (GIT_CONFIG_GLOBAL_BEFORE === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = GIT_CONFIG_GLOBAL_BEFORE;
  if (GIT_INDEX_FILE_BEFORE === undefined) delete process.env["GIT_INDEX_FILE"];
  else process.env["GIT_INDEX_FILE"] = GIT_INDEX_FILE_BEFORE;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

function run(bin: string, cwd: string, args: string[]): { status: number; stdout: string; stderr: string } {
  const done = spawnSync(bin, args, { cwd, encoding: "utf8" });
  if (done.status !== 0 && bin === "git") throw new Error(`git ${args.join(" ")} failed: ${done.stderr}`);
  return { status: done.status ?? 1, stdout: done.stdout ?? "", stderr: done.stderr ?? "" };
}

function tempRepo(governed: boolean): string {
  const dir = tempDir(governed ? "ai-eng-gates-repo-" : "ai-eng-gates-foreign-");
  // Named explicitly: a fixture that later checks out `main` must not depend on the
  // machine's init.defaultBranch (master on some runners, main on others).
  run("git", dir, ["init", "-q", "-b", "main"]);
  run("git", dir, ["config", "user.email", "gates@example.com"]);
  run("git", dir, ["config", "user.name", "gates test"]);
  run("git", dir, ["config", "commit.gpgsign", "false"]);
  if (governed) {
    mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
    writeFileSync(join(dir, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  }
  return dir;
}

function pushBaseFixture(base: "develop" | "main"): { repo: string; branch: string; sha: string } {
  const repo = tempRepo(true);
  const branch = "feature/push-protection";
  run("git", repo, ["checkout", "-b", branch]);
  write(repo, "fixture.txt", "fixture\n");
  run("git", repo, ["add", "fixture.txt"]);
  run("git", repo, ["commit", "-q", "-m", "test: create push fixture"]);
  const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
  expect(sha).toMatch(/^[a-f0-9]{40}$/);

  for (const name of ["develop", "main"]) run("git", repo, ["branch", name, sha]);
  // The remote has the base too: a new ref's push is measured from it.
  run("git", repo, ["update-ref", `refs/remotes/origin/${base}`, sha]);
  write(
    repo,
    ".ai-engineering/config.toml",
    `[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "${base}"\n`,
  );

  expect(namedBase(repo)).toBe(base);
  expect(run("git", repo, ["symbolic-ref", "--quiet", "HEAD"]).stdout.trim()).toBe(`refs/heads/${branch}`);
  expect(run("git", repo, ["remote"]).stdout.trim()).toBe("");
  for (const name of ["develop", "main"]) {
    expect(run("git", repo, ["show-ref", "--verify", "--hash", `refs/heads/${name}`]).stdout.trim()).toBe(sha);
  }
  return { repo, branch, sha };
}

function write(root: string, name: string, content: string): string {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

/** Declares `[git] base` so pre-push, which denies when no base resolves, reaches the scan. */
function declareBase(root: string): void {
  write(root, ".ai-engineering/config.toml", '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "main"\n');
}

function stage(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  run("git", root, ["add", ...Object.keys(files)]);
}

const ZERO = "0".repeat(40);

/** What git hands pre-push for one pushed ref, for the duration of the returned restore. */
function pushRefs(localRef: string, sha: string, remoteRef: string, remoteSha = ZERO): () => void {
  const previousRefs = process.env.AI_ENG_PUSH_REFS;
  process.env.AI_ENG_PUSH_REFS = `${localRef} ${sha} ${remoteRef} ${remoteSha}`;
  return () => {
    if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
    else process.env.AI_ENG_PUSH_REFS = previousRefs;
  };
}

/** Path with git and no gitleaks: proves the "gitleaks missing" HARD FAIL. */
function pathWithoutGitleaks(): void {
  process.env.PATH = pathWithOnlyGit();
}

function captureStderr(): { text: () => string; restore: () => void } {
  const chunks: string[] = [];
  const orig = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  return { text: () => chunks.join(""), restore: () => (process.stderr.write = orig) };
}

/** Count the floor's scratch dirs in tmpdir before/after — the finally-block's hygiene. */
function stagedScratchCount(): number {
  return readdirSync(tmpdir()).filter((n) => n.startsWith("ai-eng-staged-")).length;
}

/** The argv-strict gitleaks shim. The floor's argument contract, executable:
 *  `version` and `dir --help` probes and the two scan shapes must arrive byte-exact or the shim
 *  exits 42 with BADECHO on stderr (so an unexpected run is visible in lines). */
function installStrictShim(opts: { scanExit: number; scanOut?: string; scanStderr?: string; version?: string; versionExit?: number }): void {
  useGitleaksShim(shimDir, { mode: "strict", ...opts }, PATH_BEFORE);
}


function stagedBlobErrorOut(): string {
  // What the catch path in stageSecrets parses: File:/RuleID:/Finding: lines.
  return [
    "Finding:     AWS access token",
    "Decoy: this line never survives the filter",
    "File:        config.env",
    "RuleID:      aws-access-token",
    "",
  ].join("\n");
}

describe("floor gates — git() plumbing and the diff --check branch", () => {
  test("a git failure outside any repository preserves stderr content across line normalization", () => {
    const nowhere = tempDir("ai-eng-gates-nowhere-");
    const result = preCommit(nowhere);
    const done = spawnSync("git", ["diff", "--cached", "--check"], { cwd: nowhere, encoding: "utf8" });
    expect(done.status).not.toBe(0);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("diff --check found whitespace problems:");
    const normalize = (text: string) => text.replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim();
    expect(normalize(result.lines[1] ?? "")).toBe(normalize(done.stderr ?? ""));
    expect(result.lines[1]!.length).toBeGreaterThan(0);
  });

  test("a clean small commit in a governed repo returns ok with exactly no lines", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });
});

describe("floor gates — a gitleaks that cannot scan is a HARD FAIL", () => {
  test("preCommit without gitleaks refuses with the install hint, prePush likewise", () => {
    const repo = tempRepo(true);
    declareBase(repo);
    stage(repo, { "clean.txt": "clean\n" });
    pathWithoutGitleaks();
    const commit = preCommit(repo);
    expect(commit.ok).toBe(false);
    expect(commit.lines[0]).toContain("gitleaks is not installed");
    expect(commit.lines[1]).toBe(`Install it: ${gitleaksInstallHint()}`);
    const push = prePush(repo);
    expect(push.ok).toBe(false);
    expect(push.lines[0]).toBe(`gitleaks is not installed — HARD FAIL: the push is not scanned for secrets, so it is refused. ${gitleaksInstallHint()}`);
  });

  // An old gitleaks answered `version`, so it passed for ready, and then every commit was
  // refused as if it held a secret. The second text is what the gitleaks 8.16.0 that Ubuntu
  // 24.04, Ubuntu 26.04 and Debian 13 package really prints.
  test.each([
    ["8.16.0", "gitleaks is too old (8.16.0): update it to 8.19.1 or newer"],
    ["8.19.0", "gitleaks is too old (8.19.0): update it to 8.19.1 or newer"],
    ["version is set by build process", "gitleaks is too old: update it to 8.19.1 or newer"],
  ])("an old gitleaks whose version reads '%s' refuses the commit and the push as too old", (version, cause) => {
    const repo = tempRepo(true);
    declareBase(repo);
    stage(repo, { "clean.txt": "clean\n" });
    useGitleaksShim(shimDir, { mode: "outdated", version }, PATH_BEFORE);
    expect(preCommit(repo)).toEqual({
      ok: false,
      lines: [`${cause} — HARD FAIL: the commit is not scanned for secrets, so it is refused.`, `Install it: ${gitleaksInstallHint()}`],
    });
    expect(prePush(repo)).toEqual({
      ok: false,
      lines: [`${cause} — HARD FAIL: the push is not scanned for secrets, so it is refused. ${gitleaksInstallHint()}`],
    });
  });

  // 8.19.1 is the version the refusal asks for, so it has to be enough. The second text is
  // also what the 8.26.0 in newer Debian and Ubuntu releases prints, and that one can scan.
  test.each(["8.19.1", "version is set by build process"])("a gitleaks that can scan passes a clean commit and push when its version reads '%s'", (version) => {
    const repo = tempRepo(true);
    declareBase(repo);
    installStrictShim({ scanExit: 0, version });
    stage(repo, { "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
    run("git", repo, ["commit", "-q", "-m", "test: scan fixture"]);
    const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    // Without a pushed ref the push check ends before its scan. This one the remote already
    // has, so the scan runs over an empty range.
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature", sha);
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
    } finally {
      restore();
    }
  });

  test("gitleaksInstallHint returns the non-admin install guidance for win32, darwin, and linux", () => {
    const win32 = gitleaksInstallHint("win32");
    expect(win32).toContain("winget install --id Gitleaks.Gitleaks -e");
    expect(win32).toContain("https://github.com/arcasilesgroup/ai-engineering/blob/main/docs/install.md");
    expect(win32).toContain("Without administrator rights");
    expect(gitleaksInstallHint("darwin")).toBe("brew install gitleaks");
    // The packaged gitleaks is too old for the floor, so apt is named only to warn it off.
    expect(gitleaksInstallHint("linux")).toBe(
      "download the binary from https://github.com/gitleaks/gitleaks/releases into ~/.local/bin and put that folder first on your PATH (not with apt: the gitleaks in Ubuntu 24.04, Ubuntu 26.04 and Debian 13 is too old)",
    );
    expect(gitleaksInstallHint()).toBe(gitleaksInstallHint(process.platform));
  });
});

describe("floor gates — the DECISIONS.md threshold and the dependency regex", () => {
  test("exactly ten files with no dependency passes clean", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    const many: Record<string, string> = {};
    for (let i = 1; i <= 10; i += 1) many[`file-${i}.txt`] = `content ${i}\n`;
    stage(repo, many);
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("eleven files trigger the DECISIONS requirement and count exactly eleven", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    const many: Record<string, string> = {};
    for (let i = 1; i <= 11; i += 1) many[`file-${i}.txt`] = `content ${i}\n`;
    stage(repo, many);
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "this commit touches 11 files and requires a DECISIONS.md block that records why — none exists. Add DECISIONS.md with a ## D-NNN block (≤6 lines) or shrink the commit.",
    );
  });

  test("the dependency names are anchored: lookalikes and suffixes are not dependencies", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "not-package.json": "x\n", "x/Cargo.toml.orig": "x\n", "ab.csproj2": "x\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("ab.csproj IS a dependency (the .* wildcard needs more than one char)", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "ab.csproj": "x\n" });
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "this commit touches 1 files (or a dependency) and requires a DECISIONS.md block that records why — none exists. Add DECISIONS.md with a ## D-NNN block (≤6 lines) or shrink the commit.",
    );
  });

  test("a wide commit with a real D-block passes and never mentions a dependency", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    const many: Record<string, string> = {};
    for (let i = 1; i <= 12; i += 1) many[`file-${i}.txt`] = `content ${i}\n`;
    many["DECISIONS.md"] = "# Decisions\n\n## D-001 wide is fine\n";
    stage(repo, many);
    const result = preCommit(repo);
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([]);
    expect(result.lines.join("\n")).not.toContain("or a dependency");
  });

  test("a DECISIONS.md whose block header is not at line start counts as no block", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, {
      "package.json": '{ "name": "fixture" }\n',
      "DECISIONS.md": "# Decisions\n\nsee ## D-001 inline for context\n",
    });
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "DECISIONS.md exists but carries no ## D-NNN block — add one (≤6 lines) or shrink the commit.",
    );
  });
});

describe("floor gates — the staged-secret scan contract", () => {
  test("the scan must arrive as `dir --redact --no-banner --exit-code 1 <dir>` and pass when it exits 0", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "clean.txt": "clean\n" });
    const before = stagedScratchCount();
    const result = preCommit(repo);
    expect(result).toEqual({ ok: true, lines: [] });
    expect(stagedScratchCount()).toBe(before);
  });

  test("a scan exit 42 (bad argv from a mutant) or exit 1 both block with the contract text", () => {
    for (const code of [42, 1]) {
      const repo = tempRepo(true);
      installStrictShim({ scanExit: code, scanOut: stagedBlobErrorOut() });
      stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
      const before = stagedScratchCount();
      const result = preCommit(repo);
      expect(result.ok).toBe(false);
      expect(result.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
      expect(stagedScratchCount()).toBe(before);
    }
  });

  test("the finding filter keeps File:/RuleID:/Finding: lines, joins with newlines, and keeps the first ten only", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 1, scanOut: stagedBlobErrorOut() });
    stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
    const result = preCommit(repo);
    expect(result.lines[1]).toContain("File:");
    expect(result.lines[1]).toContain("RuleID:");
    expect(result.lines[1]).toContain("Finding:");
    expect(result.lines[1]).toContain("aws-access-token");
    expect(result.lines[1]).not.toContain("Decoy:");
    expect(result.lines[1]).toMatch(/Finding:[^\n]*\nFile:/);
    expect(result.lines[1]).not.toContain("ai-eng-gates");
  });

  test("more than ten finding lines are truncated to ten", () => {
    const repo = tempRepo(true);
    const noise: string[] = [];
    for (let i = 0; i < 14; i += 1) noise.push(`RuleID:      rule-${i}`);
    installStrictShim({ scanExit: 1, scanOut: [...noise, "Decoy: tail"].join("\n") });
    stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
    const result = preCommit(repo);
    expect(result.lines[1]).toContain("rule-9");
    expect(result.lines[1]).not.toContain("rule-10");
    expect(result.lines[1]).not.toContain("Decoy:");
  });

  test("a path that looks like the scratch dir is named <staged>, never the real temp path", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 1, scanOut: "File: /var/should-never-appear/config.env\nRuleID: aws-access-token\n" });
    stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
    const result = preCommit(repo);
    expect(result.lines[1]).not.toContain(tmpdir());
    expect(result.lines[1]).toContain("File:");
  });

  test("an unreadable staged file still leaves no scratch behind and a clean index still passes", () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    // Empty index: no scratch is even created.
    const empty = preCommit(repo);
    expect(empty).toEqual({ ok: true, lines: [] });
    // One staged file the shim clears: scratch created and removed.
    stage(repo, { "one.txt": "one\n" });
    const before = stagedScratchCount();
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
    expect(stagedScratchCount()).toBe(before);
  });

  test("a pathspec commit's temporary index is the index the staged scan reads", () => {
    const repo = tempRepo(true);
    useGitleaksShim(shimDir, { mode: "grep" }, PATH_BEFORE);
    // `git commit -m x config.env` stages that file in an index of its own, which the hook
    // inherits as GIT_INDEX_FILE: the repo's real index never holds it.
    process.env["GIT_INDEX_FILE"] = join(tempDir("ai-eng-index-"), "index");
    write(repo, "config.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);
    run("git", repo, ["add", "config.env"]);
    const realIndexEnv = { ...process.env };
    delete realIndexEnv["GIT_INDEX_FILE"];
    // Premises: the index git is operating on lists the file; the repo's own index does not.
    expect(run("git", repo, ["diff", "--cached", "--name-only"]).stdout.trim()).toBe("config.env");
    expect(spawnSync("git", ["diff", "--cached", "--name-only"], { cwd: repo, encoding: "utf8", env: realIndexEnv }).stdout?.trim()).toBe("");

    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
    expect(result.lines[1]).toContain("File:");
  });

  test("a pre-push scan must arrive as `git --redact -v`, truncated to 2000 chars on failure", () => {
    const repo = tempRepo(true);
    declareBase(repo);
    write(repo, "app.ts", "clean\n");
    run("git", repo, ["add", "app.ts"]);
    run("git", repo, ["commit", "-q", "-m", "test: scan fixture"]);
    const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    // A ref the remote already has: the scan runs, over an empty range.
    const previousRefs = process.env.AI_ENG_PUSH_REFS;
    process.env.AI_ENG_PUSH_REFS = `refs/heads/feature ${sha} refs/heads/feature ${sha}`;
    installStrictShim({ scanExit: 0 });
    let result: ReturnType<typeof prePush>;
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
      installStrictShim({ scanExit: 1, scanOut: "x".repeat(3000) });
      result = prePush(repo);
    } finally {
      if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
      else process.env.AI_ENG_PUSH_REFS = previousRefs;
    }
    const long = "x".repeat(3000);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks in pre-push: secret in the unpushed history → BLOCKED.");
    expect(result.lines[1]!.length).toBe(2000);
    expect(result.lines[1]).toBe(long.slice(0, 2000));
  });

  // gitleaks 8.30.0 exits 1 before scanning when it cannot load the config, and its stderr
  // carries the FTL line while stdout is empty. That is not a secret in the history.
  test("a pre-push scan whose configuration cannot be read names the config, not a secret", () => {
    const repo = tempRepo(true);
    declareBase(repo);
    write(repo, ".gitleaksrc.toml", "[allowlist\npaths = [\n");
    write(repo, "app.ts", "clean\n");
    run("git", repo, ["add", ".gitleaksrc.toml", "app.ts"]);
    run("git", repo, ["commit", "-q", "-m", "test: scan fixture"]);
    const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    const restoreRefs = pushRefs("refs/heads/feature", sha, "refs/heads/feature", sha);
    installStrictShim({
      scanExit: 1,
      scanStderr: "\n\x1b[90m8:30PM\x1b[0m \x1b[31mFTL\x1b[0m \x1b[1munable to load gitleaks config, err: While parsing config: toml: expected character ]\x1b[0m\n",
    });
    let result: ReturnType<typeof prePush>;
    try {
      result = prePush(repo);
    } finally {
      restoreRefs();
    }
    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      "pre-push: cannot read .gitleaksrc.toml — fix the configuration or remove it, then push again.",
      "unable to load gitleaks config, err: While parsing config: toml: expected character ]",
    ]);
    expect(result.lines.join("\n")).not.toContain("secret in the unpushed history");
  });
});

describe("floor gates — push protection follows the detected base", () => {
  test.each([
    { base: "develop", target: "develop", decision: "deny" },
    { base: "develop", target: "main", decision: "allow" },
    { base: "main", target: "main", decision: "deny" },
  ] as const)(
    "with base $base, a push to $target is $decision",
    ({ base, target, decision }) => {
      const { repo, branch, sha } = pushBaseFixture(base);
      installStrictShim({ scanExit: 0 });
      const previousRefs = process.env.AI_ENG_PUSH_REFS;
      process.env.AI_ENG_PUSH_REFS = `refs/heads/${branch} ${sha} refs/heads/${target} ${"0".repeat(40)}`;
      try {
        expect(prePush(repo).ok).toBe(decision === "allow");
      } finally {
        if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
        else process.env.AI_ENG_PUSH_REFS = previousRefs;
      }
    },
  );
});

describe("floor gates — commitMsg contract corners", () => {
  test("a conventional word inside the first line is not a conventional message", () => {
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", "this mentions feat: but is not it\n");
    const result = commitMsg(msg, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines[0]).toBe(
      'warning: the message does not follow the title format: "this mentions feat: but is not it"',
    );
    expect(readFileSync(msg, "utf8")).toBe("this mentions feat: but is not it\n\nReceipt-Id: abc12345\n");
  });

  test("a first line longer than 72 chars is reported truncated to 72", () => {
    const long = `Add ${"a".repeat(80)}`;
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", `${long}\n`);
    const result = commitMsg(msg, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines[0]).toBe(
      `warning: the message does not follow the title format: "${long.slice(0, 72)}"`,
    );
  });

  // AGENTS.md, "Commit messages: subject ≤ 50 chars". The prefix `feat(floor): ` is 13
  // characters, so the subject below is 51 and one character over the rule.
  test("a conventional subject one character over the length rule warns with the rule named", () => {
    const subject = `feat(floor): ${"y".repeat(38)}`;
    expect(subject.length).toBe(51);
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", `${subject}\n\nWhy it changed.\n`);
    const result = commitMsg(msg, "abc12345");
    expect(result.lines).toEqual([
      `warning: the message has a 51-character subject and the rule allows 50: "${subject}"`,
      "Keep the subject to 50 characters or fewer, with the detail in the body",
    ]);
    expect(result.ok).toBe(true);
    expect(readFileSync(msg, "utf8")).toBe(`${subject}\n\nWhy it changed.\n\nReceipt-Id: abc12345\n`);
  });

  test("a subject exactly at the length rule passes", () => {
    const subject = `feat(floor): ${"y".repeat(37)}`;
    expect(subject.length).toBe(50);
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", `${subject}\n\nWhy it changed.\n`);
    expect(commitMsg(msg, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(msg, "utf8")).toBe(`${subject}\n\nWhy it changed.\n\nReceipt-Id: abc12345\n`);
  });

  // git runs the hook on the editor's bytes, before its own stripspace cleanup, so an editor
  // that saves CRLF or a paste that leaves a trailing space hands the hook whitespace the
  // author never typed. The rule counts characters a person reads, so the trailing edge git
  // will strip is not part of the subject the two doors measure.
  test("a CRLF message at exactly 50 characters passes", () => {
    const subject = `feat(floor): ${"y".repeat(37)}`;
    expect(subject.length).toBe(50);
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", `${subject}\r\n\r\nWhy it changed.\r\n`);
    expect(commitMsg(msg, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(msg, "utf8").endsWith("Receipt-Id: abc12345\n")).toBe(true);
  });

  test("a CRLF message one character over the rule warns, quoting no carriage return", () => {
    const subject = `feat(floor): ${"y".repeat(38)}`;
    expect(subject.length).toBe(51);
    const before = `${subject}\r\n\r\nWhy it changed.\r\n`;
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", before);
    const result = commitMsg(msg, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      `warning: the message has a 51-character subject and the rule allows 50: "${subject}"`,
      "Keep the subject to 50 characters or fewer, with the detail in the body",
    ]);
    expect(result.lines.some((line) => line.includes("\r"))).toBe(false);
    expect(readFileSync(msg, "utf8")).toContain("Receipt-Id: abc12345");
  });

  // git's default cleanup strips trailing spaces and tabs from every line too, so the subject
  // the pre-push door reads back with `git log --format=%s` is the one without them.
  test("a 50-character subject with one trailing space or tab passes", () => {
    const subject = `feat(floor): ${"y".repeat(37)}`;
    expect(subject.length).toBe(50);
    for (const trailing of [" ", "\t"]) {
      const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", `${subject}${trailing}\n\nWhy it changed.\n`);
      expect({ trailing, result: commitMsg(msg, "abc12345") }).toEqual({ trailing, result: { ok: true, lines: [] } });
      expect({ trailing, trailer: readFileSync(msg, "utf8").endsWith("Receipt-Id: abc12345\n") }).toEqual({ trailing, trailer: true });
    }
  });

  test("a 51-character subject with a trailing space warns for its visible 51 characters", () => {
    const subject = `feat(floor): ${"y".repeat(38)}`;
    expect(subject.length).toBe(51);
    const before = `${subject} \n\nWhy it changed.\n`;
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", before);
    const result = commitMsg(msg, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      `warning: the message has a 51-character subject and the rule allows 50: "${subject}"`,
      "Keep the subject to 50 characters or fewer, with the detail in the body",
    ]);
    expect(result.lines.some((line) => /[ \t\r]$/.test(line))).toBe(false);
    expect(readFileSync(msg, "utf8")).toContain("Receipt-Id: abc12345");
  });

  test("an already-trailered message is not rewritten — prove it with a read-only file", () => {
    const before = "fix: keep the trailer\n\nReceipt-Id: deadbeef\n";
    const msg = write(tempDir("ai-eng-gates-msg-"), "COMMIT_EDITMSG", before);
    chmodSync(msg, 0o444);
    try {
      const result = commitMsg(msg, "newvalue");
      expect(result.ok).toBe(true);
      expect(result.lines).toEqual([]);
      expect(readFileSync(msg, "utf8")).toBe(before);
    } finally {
      chmodSync(msg, 0o644);
    }
  });
});

describe("floor gates — the entry dispatcher", () => {
  test("outside any repository floor exits 0 in silence — no stderr, no receipt dir", async () => {
    const nowhere = tempDir("ai-eng-gates-nowhere-");
    process.chdir(nowhere);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }
    expect(code).toBe(0);
    expect(err.text()).toBe("");
    expect(existsSync(join(nowhere, ".ai-engineering"))).toBe(false);
  });

  test("a governed pre-commit allow receipt carries surface git, tool pre-commit, sane latency", async () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "clean.txt": "clean\n" });
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }
    expect(code).toBe(0);
    const receipts = readdirSync(join(repo, ".ai-engineering", "receipts")).filter((n) =>
      n.includes("git-pre-commit"),
    );
    expect(receipts).toHaveLength(1);
    const receipt = JSON.parse(readFileSync(join(repo, ".ai-engineering", "receipts", receipts[0]!), "utf8")) as {
      surface: string;
      tool: string;
      latency_ms: number;
    };
    expect(receipt.surface).toBe("git");
    expect(receipt.tool).toBe("pre-commit");
    expect(receipt.latency_ms).toBeGreaterThanOrEqual(0);
    expect(receipt.latency_ms).toBeLessThan(10_000);
    // F7: a green pre-commit is silent — the receipt is the record, not a stderr line.
    expect(err.text()).toBe("");
  });

  test("a foreign repo (root but not governed) also passes in silence", async () => {
    const repo = tempRepo(false);
    stage(repo, { "note.txt": "trailing spaces   \n" });
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }
    expect(code).toBe(0);
    expect(err.text()).toBe("");
    expect(existsSync(join(repo, ".ai-engineering"))).toBe(false);
  });

  test("a clean pre-commit whose receipt cannot be written still exits 0 and prints no ✓", async () => {
    const repo = tempRepo(true);
    installStrictShim({ scanExit: 0 });
    stage(repo, { "clean.txt": "clean\n" });
    // A receipts PATH that is a file: mkdirSync throws, writeReceipt returns
    // null, and the allow branch must skip the ✓ line — receiptless is not an
    // invitation to celebrate.
    mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
    writeFileSync(join(repo, ".ai-engineering", "receipts"), "not a directory\n");
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }
    expect(code).toBe(0);
    expect(err.text()).toBe("");
  });

  test("the commit-msg Receipt-Id is a hash of the timestamp, not of the empty string", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: id check\n");
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg", msg);
    } finally {
      err.restore();
    }
    expect(code).toBe(0);
    const id = readFileSync(msg, "utf8").match(/Receipt-Id: ([0-9a-f]{8})\n/)?.[1];
    expect(id).toBeDefined();
    expect(id).not.toBe("e3b0c442"); // sha256("") first 8 hex — the killed mutant's constant
  });
});

describe("floor gates — the staged scan's exception is HEAD's allowlist paths, nothing else", () => {
  /** A gitleaks shim that records the GITLEAKS_CONFIG it was handed (and copies the
   *  config's bytes out before the floor's scratch is cleaned), then passes the scan. */
  const installEnvShim = (record: string): void => {
    useGitleaksShim(shimDir, { mode: "record-env", record }, PATH_BEFORE);
  };

  const committedAllowlist = (repo: string, paths: string[]): void => {
    writeFileSync(join(repo, ".gitleaksrc.toml"), `[allowlist]\npaths = ${JSON.stringify(paths)}\n`);
    run("git", repo, ["add", ".gitleaksrc.toml"]);
    run("git", repo, ["commit", "-q", "-m", "chore: pin the fixture allowlist"]);
  };

  test("the scan carries the committed allowlist as GITLEAKS_CONFIG", () => {
    const repo = tempRepo(true);
    committedAllowlist(repo, ["tests/spoken-secret.spec.ts"]);
    const record = join(tempDir("ai-eng-gates-rec-"), "env");
    installEnvShim(record);
    stage(repo, { "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
    expect(readFileSync(record, "utf8")).not.toBe("unset");
    const trusted = readFileSync(`${record}.copy`, "utf8");
    expect(trusted).toContain("[allowlist]\npaths = ");
    expect(trusted).toContain("tests/spoken-secret.spec.ts");
  });

  test("an allowlist widened in this very commit earns no exemption at all", () => {
    // The old contract handed HEAD's paths and relied on them being narrow; now the
    // commit that edits the dials is scanned by the default rules entirely — no
    // GITLEAKS_CONFIG travels, so the widening commit cannot carry its own secret.
    const repo = tempRepo(true);
    committedAllowlist(repo, ["tests/only-head.ts"]);
    const record = join(tempDir("ai-eng-gates-rec-"), "env");
    installEnvShim(record);
    stage(repo, { ".gitleaksrc.toml": `[allowlist]\npaths = ["*"]\n`, "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
    expect(readFileSync(record, "utf8")).toBe("unset");
    expect(existsSync(`${record}.copy`)).toBe(false);
  });

  test("no committed config means no exception: the default rules decide", () => {
    const repo = tempRepo(true);
    const record = join(tempDir("ai-eng-gates-rec-"), "env");
    installEnvShim(record);
    stage(repo, { "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
    expect(readFileSync(record, "utf8")).toBe("unset");
  });

  test("invalid committed TOML falls back to the default gitleaks rules", () => {
    const repo = tempRepo(true);
    write(repo, ".gitleaksrc.toml", "[allowlist\npaths = [\n");
    run("git", repo, ["add", ".gitleaksrc.toml"]);
    run("git", repo, ["commit", "-q", "-m", "chore: add invalid fixture config"]);
    const record = join(tempDir("ai-eng-gates-rec-"), "env");
    installEnvShim(record);
    stage(repo, { "clean.txt": "clean\n" });

    const previousConfig = process.env.GITLEAKS_CONFIG;
    delete process.env.GITLEAKS_CONFIG;
    try {
      expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
      expect(readFileSync(record, "utf8")).toBe("unset");
    } finally {
      if (previousConfig === undefined) delete process.env.GITLEAKS_CONFIG;
      else process.env.GITLEAKS_CONFIG = previousConfig;
    }
  });

  const installLeakyShim = (): void => {
    // The stand-in that honours exemptions like the real binary: the handed
    // GITLEAKS_CONFIG allowlist paths and a .gitleaksignore in the scan root
    // suppress the finding; the default rules find it otherwise.
    useGitleaksShim(shimDir, { mode: "leaky" }, PATH_BEFORE);
  };

  test("a commit that touches .gitleaksignore scans with no exemption: its secret is found", () => {
    // HEAD's allowlist covers everything, and the commit brings its own fingerprint —
    // the old flow would pass; the editor of the dials is scanned by default rules.
    const repo = tempRepo(true);
    committedAllowlist(repo, ["*"]);
    installLeakyShim();
    stage(repo, { ".gitleaksignore": "0b4827d003e5d1ae:config.env:generic-api-key:1\n", "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
  });

  test("a commit that touches .gitleaksrc.toml scans with no exemption: its secret is found", () => {
    // The widening commit itself can never be the one that exploits the widening:
    // HEAD allows only *.md, the commit widens to * and carries the secret.
    const repo = tempRepo(true);
    committedAllowlist(repo, ["*.md"]);
    installLeakyShim();
    stage(repo, { ".gitleaksrc.toml": `[allowlist]\npaths = ["*"]\n`, "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });
    const result = preCommit(repo);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
  });

  test("untouched allowlist files keep the exemption: a covered path still passes", () => {
    const repo = tempRepo(true);
    committedAllowlist(repo, ["config\\.env"]);
    installLeakyShim();
    stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n`, "clean.txt": "clean\n" });
    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });
});

describe("floor gates — pre-push fails closed on the base (checkpoint 24)", () => {
  /** A governed repo checked out on `branch` with one commit; `base` is written as [git] base when given. */
  function pushRepo(branch: string, base: string | null): { repo: string; sha: string } {
    const repo = tempRepo(true);
    run("git", repo, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
    write(repo, "fixture.txt", "fixture\n");
    run("git", repo, ["add", "fixture.txt"]);
    run("git", repo, ["commit", "-q", "-m", "test: create push fixture"]);
    const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    expect(sha).toMatch(/^[a-f0-9]{40}$/);
    const declared = base === null ? "" : `\n[git]\nbase = "${base}"\n`;
    write(repo, ".ai-engineering/config.toml", `[surfaces]\nenabled = ["claude-code"]\n${declared}`);
    expect(run("git", repo, ["symbolic-ref", "--quiet", "HEAD"]).stdout.trim()).toBe(`refs/heads/${branch}`);
    expect(run("git", repo, ["remote"]).stdout.trim()).toBe("");
    return { repo, sha };
  }

  test("a direct push to the base is denied when the base is the current branch", () => {
    const { repo, sha } = pushRepo("main", "main");
    expect(readFileSync(join(repo, ".ai-engineering", "config.toml"), "utf8")).toContain('[git]\nbase = "main"\n');
    expect(run("git", repo, ["show-ref", "--verify", "--hash", "refs/heads/main"]).stdout.trim()).toBe(sha);
    // The scan would pass: only the base rule can stop this push.
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/main", sha, "refs/heads/main");
    try {
      expect(prePush(repo)).toEqual({
        ok: false,
        lines: ["direct push to detected base refs/heads/main is not allowed — open a PR instead."],
      });
    } finally {
      restore();
    }
  });

  test("a push of main into a practice folder is not a push of the governed base", () => {
    const { repo, sha } = pushRepo("main", "main");
    run("git", repo, ["update-ref", "refs/remotes/origin/main", sha]);
    installStrictShim({ scanExit: 0 });
    const previous = process.env.AI_ENG_PUSH_REMOTE;
    process.env.AI_ENG_PUSH_REMOTE = "/tmp/practice-repo.git";
    const restore = pushRefs("refs/heads/main", sha, "refs/heads/main");
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
    } finally {
      restore();
      if (previous === undefined) delete process.env.AI_ENG_PUSH_REMOTE;
      else process.env.AI_ENG_PUSH_REMOTE = previous;
    }
  });

  test("a push is denied with the next step named when no base can be resolved", () => {
    const { repo, sha } = pushRepo("feature/no-base", null);
    expect(namedBase(repo)).toBeNull();
    expect(run("git", repo, ["for-each-ref", "--format=%(refname)", "refs/remotes"]).stdout.trim()).toBe("");
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/feature/no-base", sha, "refs/heads/feature/no-base");
    try {
      const result = prePush(repo);
      expect(result.ok).toBe(false);
      expect(result.lines.join("\n")).toContain("[git] base");
    } finally {
      restore();
    }
  });

  test("a feature branch pushed to its own upstream stays allowed", () => {
    const branch = "feature/own-upstream";
    const { repo, sha } = pushRepo(branch, null);
    run("git", repo, ["branch", "main", sha]);
    run("git", repo, ["remote", "add", "origin", join(repo, "unused-remote.git")]);
    run("git", repo, ["update-ref", "refs/remotes/origin/main", sha]);
    run("git", repo, ["update-ref", `refs/remotes/origin/${branch}`, sha]);
    run("git", repo, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    run("git", repo, ["config", `branch.${branch}.remote`, "origin"]);
    run("git", repo, ["config", `branch.${branch}.merge`, `refs/heads/${branch}`]);
    expect(run("git", repo, ["rev-parse", "--abbrev-ref", "@{upstream}"]).stdout.trim()).toBe(`origin/${branch}`);
    expect(namedBase(repo)).toBe("main");
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs(`refs/heads/${branch}`, sha, `refs/heads/${branch}`);
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
    } finally {
      restore();
    }
  });
});

describe("floor gates — the commit rule follows every route to the push (checkpoint 26)", () => {
  /** A governed repo on `feature` whose `main` is already published: one commit the push
   *  sends, and nothing else in the range. The subject is the only variable. */
  function branchOverPublishedMain(subject: string): { repo: string; sha: string } {
    const repo = tempRepo(true);
    declareBase(repo);
    write(repo, "app.ts", "clean\n");
    run("git", repo, ["add", "app.ts"]);
    run("git", repo, ["commit", "-q", "-m", "test: publish the base"]);
    run("git", repo, ["update-ref", "refs/remotes/origin/main", run("git", repo, ["rev-parse", "HEAD"]).stdout.trim()]);
    run("git", repo, ["checkout", "-q", "-b", "feature"]);
    write(repo, "pipeline.ts", "pipeline\n");
    run("git", repo, ["add", "pipeline.ts"]);
    // --no-verify is the door every route the commit-msg hook never sees walks through:
    // the pipeline writes its own commits and can assign the subject after the fact.
    run("git", repo, ["commit", "-q", "--no-verify", "-m", subject]);
    return { repo, sha: run("git", repo, ["rev-parse", "HEAD"]).stdout.trim() };
  }

  test("a subject the commit-msg hook would warn on is warned at the push, and the push proceeds", () => {
    const subject = "no-mistakes(review): count the findings";
    const { repo, sha } = branchOverPublishedMain(subject);
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature");
    try {
      expect(prePush(repo)).toEqual({
        ok: true,
        lines: [
          `warning: pre-push: ${sha.slice(0, 12)} does not follow the title format: "${subject}"`,
          "Format: <area>: <summary> or type(scope): description — rewrite that commit's subject before pushing.",
        ],
      });
    } finally {
      restore();
    }
  });

  test("the same push is allowed once the subject keeps the convention", () => {
    const { repo, sha } = branchOverPublishedMain("chore(review): count the findings");
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature");
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
    } finally {
      restore();
    }
  });

  test("a conventional subject over the length rule warns at the push and still proceeds", () => {
    // The pipeline writes its own commits, so a subject too long for AGENTS.md reaches this
    // door with no commit-msg hook in its way: `chore(review): ` is 15 characters.
    const subject = `chore(review): ${"y".repeat(36)}`;
    expect(subject.length).toBe(51);
    const { repo, sha } = branchOverPublishedMain(subject);
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature");
    try {
      expect(prePush(repo)).toEqual({
        ok: true,
        lines: [
          `warning: pre-push: ${sha.slice(0, 12)} has a 51-character subject and the rule allows 50: "${subject}"`,
          "Keep the subject to 50 characters or fewer, with the detail in the body — rewrite that commit's subject before pushing.",
        ],
      });
    } finally {
      restore();
    }
  });

  test("when the outgoing commits cannot be read the push is refused, never waved through", () => {
    const { repo } = branchOverPublishedMain("chore(review): count the findings");
    installStrictShim({ scanExit: 0 });
    // A hook line naming a commit this clone does not have: nothing can be judged, so nothing passes.
    const restore = pushRefs("refs/heads/feature", "1".repeat(40), "refs/heads/feature");
    try {
      const result = prePush(repo);
      expect(result.ok).toBe(false);
      expect(result.lines[0]?.startsWith("pre-push: cannot read the commits this push sends:")).toBe(true);
    } finally {
      restore();
    }
  });

  /** A governed repo whose `feature` is already published, whose `main` then moves ahead with
   *  the history `main` really carries (`Version Packages`, which no feature branch can
   *  rewrite), and whose `feature` merges that base back in — the workflow this repository uses.
   *  The push sends the merge commit, and the pusher's own commit when `ownSubject` is given. */
  function branchMergingAdvancedBase(ownSubject: string | null): { repo: string; sha: string; published: string } {
    const repo = tempRepo(true);
    declareBase(repo);
    write(repo, "app.ts", "clean\n");
    run("git", repo, ["add", "app.ts"]);
    run("git", repo, ["commit", "-q", "-m", "test: publish the base"]);
    run("git", repo, ["update-ref", "refs/remotes/origin/main", run("git", repo, ["rev-parse", "HEAD"]).stdout.trim()]);
    run("git", repo, ["checkout", "-q", "-b", "feature"]);
    write(repo, "pipeline.ts", "pipeline\n");
    run("git", repo, ["add", "pipeline.ts"]);
    run("git", repo, ["commit", "-q", "-m", "chore(review): publish the feature"]);
    const published = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    run("git", repo, ["update-ref", "refs/remotes/origin/feature", published]);
    run("git", repo, ["checkout", "-q", "main"]);
    write(repo, "release.txt", "release\n");
    run("git", repo, ["add", "release.txt"]);
    run("git", repo, ["commit", "-q", "--no-verify", "-m", "Version Packages"]);
    run("git", repo, ["update-ref", "refs/remotes/origin/main", run("git", repo, ["rev-parse", "HEAD"]).stdout.trim()]);
    run("git", repo, ["checkout", "-q", "feature"]);
    // --no-verify on both: the base's history was written where this clone's hook never ran,
    // and the merge gets git's own default subject, which is not a conventional one.
    run("git", repo, ["merge", "-q", "--no-verify", "main"]);
    if (ownSubject !== null) {
      write(repo, "own.ts", "own\n");
      run("git", repo, ["add", "own.ts"]);
      run("git", repo, ["commit", "-q", "--no-verify", "-m", ownSubject]);
    }
    return { repo, sha: run("git", repo, ["rev-parse", "HEAD"]).stdout.trim(), published };
  }

  test("merging an advanced base whose own commits break the convention does not block the push", () => {
    const { repo, sha, published } = branchMergingAdvancedBase(null);
    const record = join(dirname(repo), "argv.json");
    useGitleaksShim(shimDir, { mode: "history", record }, PATH_BEFORE);
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature", published);
    try {
      expect(prePush(repo)).toEqual({ ok: true, lines: [] });
      // The scan still covers everything the push sends, the merge and the base's commits
      // included: it is the subject gate, not the scan, that leaves them out.
      const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
      expect(args).toContain(`--log-opts=${sha} --not ${published}`);
    } finally {
      restore();
    }
  });

  test("a bad subject in the pusher's own commit is still warned after that merge, and the push proceeds", () => {
    const subject = "no-mistakes(review): count the findings";
    const { repo, sha, published } = branchMergingAdvancedBase(subject);
    installStrictShim({ scanExit: 0 });
    const restore = pushRefs("refs/heads/feature", sha, "refs/heads/feature", published);
    try {
      expect(prePush(repo)).toEqual({
        ok: true,
        lines: [
          `warning: pre-push: ${sha.slice(0, 12)} does not follow the title format: "${subject}"`,
          "Format: <area>: <summary> or type(scope): description — rewrite that commit's subject before pushing.",
        ],
      });
    } finally {
      restore();
    }
  });
});
