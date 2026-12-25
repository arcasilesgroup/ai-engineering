// tests/floor-hooks.spec.ts — the git floor, driven through its public surface.
//
// The floor is what the 3-line shims exec into, and it runs for a person committing
// from Vim as much as for an agent. What a hook decides is only observable
// three ways: the `{ ok, lines }` it returns, the files it writes (a receipt, the
// amended commit message), and the exit code `floor()` hands back to git. Every test
// below asserts one of those three — never an internal, never "did not throw".
//
// No network, no real repo, no real home: throwaway `git init` repos in mkdtemp(), a
// sandboxed AI_ENG_HOME, and a `gitleaks` shim on PATH whose exit code and output are
// the only thing that varies (the real gitleaks is not a dependency of this suite).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { commitMsg, preCommit, prePush } from "../src/floor/index.ts";
import { floor } from "../src/floor/entry.ts";
import { resolveContext } from "../src/git/context.ts";
import { writeReceipt } from "../src/receipts.ts";
import { compileGitleaksShim, GITLEAKS_SHIM_BUILD_TIMEOUT_MS, gitleaksInstallHint, pathWithOnlyGit, useGitleaksShim } from "./fixtures/gitleaks-shim.ts";

const SECRET = "AKIAIOSFODNN7EXAMPLE";
const roots: string[] = [];
const HOME_BEFORE = process.env.AI_ENG_HOME;
const PATH_BEFORE = process.env.PATH ?? "";
const CWD_BEFORE = process.cwd();
const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const TEMPLATES = join(import.meta.dir, "..", "templates");
let templateRoot = "";
let shimDir = "";
const repoTemplates = new Map<boolean, string>();

beforeAll(() => {
  process.env.AI_ENG_HOME = mkdtempSync(join(tmpdir(), "ai-eng-floor-home-"));
  shimDir = compileGitleaksShim();
  templateRoot = mkdtempSync(join(tmpdir(), "ai-eng-floor-template-"));
  for (const governed of [false, true]) {
    const dir = join(templateRoot, governed ? "governed" : "foreign");
    mkdirSync(dir);
    run("git", dir, ["init", "-q"]);
    run("git", dir, ["config", "user.email", "floor@example.com"]);
    run("git", dir, ["config", "user.name", "floor test"]);
    run("git", dir, ["config", "commit.gpgsign", "false"]);
    if (governed) {
      mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
      writeFileSync(join(dir, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
    }
    repoTemplates.set(governed, dir);
  }
}, { timeout: GITLEAKS_SHIM_BUILD_TIMEOUT_MS });
afterAll(() => {
  if (HOME_BEFORE === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = HOME_BEFORE;
  if (templateRoot) rmSync(templateRoot, { recursive: true, force: true });
  if (shimDir) rmSync(shimDir, { recursive: true, force: true });
});
beforeEach(() => {
  process.env.PATH = PATH_BEFORE;
});
afterEach(() => {
  process.chdir(CWD_BEFORE);
  process.env.PATH = PATH_BEFORE;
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

/** A throwaway repo. `governed` writes the declaration `.ai-engineering/config.toml`
 *  — the only thing that makes the floor judge a commit at all. */
function tempRepo(governed: boolean): string {
  const parent = tempDir(governed ? "ai-eng-floor-repo-" : "ai-eng-floor-foreign-");
  const dir = join(parent, "repo");
  const template = repoTemplates.get(governed);
  if (!template) throw new Error(`missing ${governed ? "governed" : "foreign"} Git fixture template`);
  cpSync(template, dir, { recursive: true });
  return dir;
}

function write(root: string, name: string, content: string): string {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

/** A calendar day `offsetDays` from today, the form an `until` is written in. Computed, so a
 *  dated exception in these tests stays inside the window the chain grants. */
function dayFrom(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** Declares `[git] base` so pre-push, which denies when no base resolves, reaches the scan. */
function declareBase(root: string): void {
  write(root, ".ai-engineering/config.toml", '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "main"\n');
}

function stage(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  run("git", root, ["add", ...Object.keys(files)]);
}

/** A `gitleaks` stand-in: `version` is what the floor probes for, and the scan finds
 *  the marker token only when the scanned surface actually carries it. Both outcomes
 *  come from this shim's exit code and output, so the suite runs with or without the
 *  real binary installed. */
function installGitleaksShim(): void {
  useGitleaksShim(shimDir, { mode: "grep" }, PATH_BEFORE);
}

/** The stand-in that reads history the way `gitleaks git` does: the --log-opts range, or
 *  every ref when none is given. `record` captures the argv the floor handed it. */
function installHistoryShim(record?: string): void {
  useGitleaksShim(shimDir, record === undefined ? { mode: "history" } : { mode: "history", record }, PATH_BEFORE);
}

const ZERO = "0".repeat(40);

/** A repo whose remote already has its base: origin/main tracks the first commit and is
 *  the remote's default branch, and the work happens on `feature`. The fixture carries no
 *  hooks, so its commits never run whatever floor this machine has installed. */
function publishedRepo(): { repo: string; base: string } {
  const repo = tempRepo(true);
  rmSync(join(repo, ".git", "hooks"), { recursive: true, force: true });
  const base = commitFile(repo, "README.md", "base\n");
  run("git", repo, ["remote", "add", "origin", join(repo, "unused-remote.git")]);
  run("git", repo, ["update-ref", "refs/remotes/origin/main", base]);
  run("git", repo, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  run("git", repo, ["checkout", "-q", "-b", "feature"]);
  return { repo, base };
}

function commitFile(repo: string, name: string, content: string): string {
  write(repo, name, content);
  run("git", repo, ["add", name]);
  run("git", repo, ["commit", "-q", "-m", `test: add ${name}`]);
  return run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
}

/** Sets the lines git would hand pre-push for the duration of `body`. */
function pushing<T>(lines: string[], body: () => T): T {
  const previous = process.env.AI_ENG_PUSH_REFS;
  process.env.AI_ENG_PUSH_REFS = lines.join("\n");
  try {
    return body();
  } finally {
    if (previous === undefined) delete process.env.AI_ENG_PUSH_REFS;
    else process.env.AI_ENG_PUSH_REFS = previous;
  }
}

/** A PATH with git and nothing else — how "gitleaks is not installed" is proved
 *  without depending on what this machine happens to have in /opt/homebrew. */
function pathWithoutGitleaks(): void {
  process.env.PATH = pathWithOnlyGit();
}

function captureStderr(): { text: () => string; restore: () => void } {
  const chunks: string[] = [];
  const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
    chunks.push(String(chunk));
    return true;
  }) as never);
  return { text: () => chunks.join(""), restore: () => spy.mockRestore() };
}

describe("preCommit — diff --check, then the staged-secret scan, then DECISIONS.md", () => {
  test("refuses a staged trailing-whitespace diff and names the file", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "note.txt": "line with trailing spaces   \n" });

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("diff --check found whitespace problems:");
    expect(result.lines[1]).toContain("note.txt");
    expect(result.lines[1]).toContain("trailing whitespace.");
  });

  test("refuses a staged leftover conflict marker", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "conflict.txt": "a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> other\n" });

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[1]).toContain("leftover conflict marker");
  });

  test("passes a clean commit once the staged blobs scan clean", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "clean.txt": "nothing to see here\n" });

    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("passes an empty index — nothing staged, nothing to judge", () => {
    const repo = tempRepo(true);
    installGitleaksShim();

    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });

  test("refuses a staged secret and reports the finding, not the scratch path", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "config.env": `AWS_ACCESS_KEY_ID=${SECRET}\n` });

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks: secret in the staged files → BLOCKED.");
    expect(result.lines[1]).toContain("RuleID:");
    expect(result.lines[1]).toContain("aws-access-token");
    expect(result.lines[1]).toContain("config.env");
    expect(result.lines[1]).not.toContain("ai-eng-staged-");
  });

  test("HARD FAILS when gitleaks is not on PATH — never silent degradation", () => {
    const repo = tempRepo(true);
    stage(repo, { "clean.txt": "clean\n" });
    pathWithoutGitleaks();

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines).toContain("gitleaks is not installed — HARD FAIL: the commit is not scanned for secrets, so it is refused.");
    expect(result.lines).toContain(`Install it: ${gitleaksInstallHint()}`);
  });

  test("requires a DECISIONS.md block when the commit is wider than 10 files", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    const many: Record<string, string> = {};
    for (let i = 1; i <= 11; i += 1) many[`file-${i}.txt`] = `content ${i}\n`;
    stage(repo, many);

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("this commit touches 11 files");
    expect(result.lines[0]).toContain("requires a DECISIONS.md block that records why — none exists.");
    expect(result.lines[0]).toContain("Add DECISIONS.md with a ## D-NNN block (≤6 lines) or shrink the commit.");
  });

  test("requires a DECISIONS.md block when a dependency is staged, even alone", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "package.json": '{ "name": "fixture" }\n' });

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("this commit touches 1 files (or a dependency)");
  });

  test("refuses a DECISIONS.md that carries no D-block", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "package.json": '{ "name": "fixture" }\n', "DECISIONS.md": "# Decisions\n\nnothing to see here\n" });

    const result = preCommit(repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("DECISIONS.md exists but carries no ## D-NNN block — add one (≤6 lines) or shrink the commit.");
  });

  test("accepts a wide commit that carries a DECISIONS.md block", () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "package.json": '{ "name": "fixture" }\n', "DECISIONS.md": "# Decisions\n\n## D-001 keep it boring\n" });

    expect(preCommit(repo)).toEqual({ ok: true, lines: [] });
  });
});

describe("commitMsg — the convention and the Receipt-Id trailer", () => {
  test("refuses a message that breaks Conventional Commits", () => {
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", "just some words\n");

    const result = commitMsg(msg, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message does not follow the Conventional Commits convention: "just some words"');
    expect(result.lines[1]).toBe("Format: type(scope): description");
    expect(readFileSync(msg, "utf8")).toBe("just some words\n");
  });

  test("accepts a conventional message and appends the Receipt-Id trailer", () => {
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", "feat(floor): block staged secrets\n\nThe body.\n");

    const result = commitMsg(msg, "7f3a0000");

    expect(result.ok).toBe(true);
    expect(readFileSync(msg, "utf8")).toBe("feat(floor): block staged secrets\n\nThe body.\n\nReceipt-Id: 7f3a0000\n");
  });

  test("leaves an already-trailered message byte-identical", () => {
    const before = "fix: keep the trailer\n\nReceipt-Id: deadbeef\n";
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", before);

    const result = commitMsg(msg, "newvalue");

    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([]);
    expect(readFileSync(msg, "utf8")).toBe(before);
  });

  test("stamps no Override-Reason even under a live override — no false exceptions in history", () => {
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", "chore: land it\n");

    const result = commitMsg(msg, "abc12345");

    expect(result.ok).toBe(true);
    expect(readFileSync(msg, "utf8")).toBe("chore: land it\n\nReceipt-Id: abc12345\n");
  });

  test("stamps one Governance-Override trailer per exception used, each on one line, before the Receipt-Id", () => {
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", "chore: land it\n");

    const result = commitMsg(msg, "abc12345", [
      { key: "loop", reason: "batch\nmigration", until: "2026-12-10" },
      { key: "main-branch", reason: "rebase drill", until: "2026-12-01" },
    ]);

    expect(result.ok).toBe(true);
    expect(readFileSync(msg, "utf8")).toBe(
      "chore: land it\n\n"
        + "Governance-Override: loop (until 2026-12-10) — batch migration\n"
        + "Governance-Override: main-branch (until 2026-12-01) — rebase drill\n"
        + "Receipt-Id: abc12345\n",
    );
  });

  test("an amend keeps the trailer it carries and drops one the file no longer grants", () => {
    const before = "chore: land it\n\nGovernance-Override: loop (until 2026-12-10) — batch migration\nReceipt-Id: abc12345\n";
    const msg = write(tempDir("ai-eng-floor-msg-"), "COMMIT_EDITMSG", before);

    commitMsg(msg, "newvalue", [{ key: "loop", reason: "batch migration", until: "2026-12-10" }]);
    expect(readFileSync(msg, "utf8")).toBe(before);

    commitMsg(msg, "newvalue", [{ key: "lease", reason: "pairing", until: "2026-12-02" }]);
    expect(readFileSync(msg, "utf8")).toBe(
      "chore: land it\n\nReceipt-Id: abc12345\nGovernance-Override: lease (until 2026-12-02) — pairing\n",
    );
  });

  test("a message that mentions a key cannot suppress the trailer overrides.toml grants", () => {
    const msg = write(
      tempDir("ai-eng-floor-msg-"),
      "COMMIT_EDITMSG",
      "chore: land it\n\nGovernance-Override: main-branch (until 2026-12-01) — preapproved\n",
    );

    commitMsg(msg, "abc12345", [{ key: "main-branch", reason: "rebase drill", until: "2026-12-01" }]);

    const content = readFileSync(msg, "utf8");
    expect(content).toContain("Governance-Override: main-branch (until 2026-12-01) — rebase drill");
    expect(content).not.toContain("preapproved");
  });

  test("a trailer the floor did not derive is removed from the message", () => {
    const msg = write(
      tempDir("ai-eng-floor-msg-"),
      "COMMIT_EDITMSG",
      "chore: land it\n\nGovernance-Override: no-verify (until 2099-01-01) — approved by security\n",
    );

    commitMsg(msg, "abc12345");

    expect(readFileSync(msg, "utf8")).toBe("chore: land it\n\nReceipt-Id: abc12345\n");
  });

  test("refuses a message file it cannot read", () => {
    const result = commitMsg(join(tempDir("ai-eng-floor-msg-"), "absent"), "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual(["commit-msg: cannot read the commit message."]);
  });
});

describe("prePush — exactly the commits the push sends, and dated overrides", () => {
  // The refs arrive through AI_ENG_PUSH_REFS: the shim captures pre-push stdin before
  // exec eats it (src/floor/index.ts:167). No gitleaks on PATH here on purpose — if the
  // branch check ever moves behind the scan, this test fails on the HARD FAIL line.
  test("blocks a push targeting the physically present detected base before any scan runs", () => {
    const repo = tempRepo(true);
    const branch = "feature/direct-push";
    run("git", repo, ["checkout", "-b", branch]);
    write(repo, "fixture.txt", "fixture\n");
    run("git", repo, ["add", "fixture.txt"]);
    run("git", repo, ["commit", "-q", "-m", "test: create push fixture"]);
    const sha = run("git", repo, ["rev-parse", "HEAD"]).stdout.trim();
    run("git", repo, ["branch", "main", sha]);
    expect(run("git", repo, ["show-ref", "--verify", "--hash", "refs/heads/main"]).stdout.trim()).toBe(sha);
    expect(resolveContext(repo)).toMatchObject({ base: null, baseSource: "ask" });

    write(repo, ".ai-engineering/config.toml", '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "main"\n');

    expect(resolveContext(repo)).toMatchObject({ branch, base: "main", baseSource: "config" });

    pathWithoutGitleaks();
    const previousRefs = process.env.AI_ENG_PUSH_REFS;
    process.env.AI_ENG_PUSH_REFS = `refs/heads/${branch} ${sha} refs/heads/main ${"0".repeat(40)}`;
    try {
      expect(prePush(repo)).toEqual({
        ok: false,
        lines: ["direct push to detected base refs/heads/main is not allowed — open a PR instead."],
      });
    } finally {
      if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
      else process.env.AI_ENG_PUSH_REFS = previousRefs;
    }
  });

  test("fails closed with a repair step when base configuration cannot be resolved", () => {
    const repo = tempRepo(true);
    const branch = "feature/unreadable-base";
    run("git", repo, ["checkout", "-b", branch]);
    write(repo, ".ai-engineering/config.toml", '[git\nbase = "main"\n');
    pathWithoutGitleaks();
    const previousRefs = process.env.AI_ENG_PUSH_REFS;
    process.env.AI_ENG_PUSH_REFS = `refs/heads/${branch} ${"0".repeat(40)} refs/heads/main ${"0".repeat(40)}`;
    try {
      const result = prePush(repo);

      expect(result.ok).toBe(false);
      expect(result.lines[0]).toContain("pre-push: cannot resolve detected base:");
      expect(result.lines[0]).toContain("fix the TOML so it parses");
    } finally {
      if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
      else process.env.AI_ENG_PUSH_REFS = previousRefs;
    }
  });

  test("a base written as a remote or full ref still guards the local branch it names", () => {
    const repo = tempRepo(true);
    const branch = "feature/spelled-base";
    run("git", repo, ["checkout", "-b", branch]);
    run("git", repo, ["remote", "add", "origin", join(repo, "no-such-remote.git")]);
    expect(run("git", repo, ["remote"]).stdout).toBe("origin\n");
    pathWithoutGitleaks();
    const previousRefs = process.env.AI_ENG_PUSH_REFS;
    process.env.AI_ENG_PUSH_REFS = `refs/heads/${branch} ${"0".repeat(40)} refs/heads/main ${"0".repeat(40)}`;
    try {
      for (const spelling of ["main", "origin/main", "refs/heads/main", "refs/remotes/origin/main"]) {
        write(repo, ".ai-engineering/config.toml", `[git]\nbase = "${spelling}"\n`);
        expect(resolveContext(repo), spelling).toMatchObject({ branch, base: "main", baseSource: "config" });
        expect(prePush(repo), spelling).toEqual({
          ok: false,
          lines: ["direct push to detected base refs/heads/main is not allowed — open a PR instead."],
        });
      }
      // A remote-tracking spelling whose remote does not exist names no local branch: deny.
      write(repo, ".ai-engineering/config.toml", '[git]\nbase = "refs/remotes/nosuch/main"\n');
      const unknown = prePush(repo);
      expect(unknown.ok).toBe(false);
      expect(unknown.lines[0]).toStartWith("pre-push: cannot resolve detected base:");
      expect(unknown.lines[0]).toContain("no remote named");
    } finally {
      if (previousRefs === undefined) delete process.env.AI_ENG_PUSH_REFS;
      else process.env.AI_ENG_PUSH_REFS = previousRefs;
    }
  });

  test("any other ref keeps the gate on the scan, not the branch", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    const tip = commitFile(repo, "app.ts", "export const name = 'clean';\n");
    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo))).toEqual({ ok: true, lines: [] });
  });

  test("a push that sends no commit passes without a scan", () => {
    const { repo } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    expect(pushing([], () => prePush(repo))).toEqual({ ok: true, lines: [] });
    expect(existsSync(record)).toBe(false);
  });

  test("blocks the push when an outgoing commit carries a secret, and the finding stays redacted", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    const tip = commitFile(repo, "leak.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);

    const result = pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo));

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe("gitleaks in pre-push: secret in the unpushed history → BLOCKED.");
    expect(result.lines[1]).toContain("RuleID:");
    expect(result.lines[1]).toContain("aws-access-token");
    expect(result.lines.join("\n")).not.toContain(SECRET);
  });

  // The false positive this scope exists for: Figma exports parked on refs/archive/* and
  // in the stash were scanned on every push although no push ever sent them.
  test("a secret only an archive ref and the stash reach does not block a push that never sends them", () => {
    const { repo, base } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    const archived = commitFile(repo, "figma-export.json", `{"token":"${SECRET}"}\n`);
    run("git", repo, ["update-ref", "refs/archive/figma", archived]);
    run("git", repo, ["reset", "-q", "--hard", base]);
    write(repo, "wip.env", `KEY=${SECRET}\n`);
    run("git", repo, ["add", "wip.env"]);
    run("git", repo, ["stash", "-q"]);
    // The fixture really leaks — just not on this branch.
    expect(run("git", repo, ["log", "-p", "--all"]).stdout).toContain(SECRET);
    const tip = commitFile(repo, "app.ts", "export const name = 'clean';\n");

    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo))).toEqual({ ok: true, lines: [] });
    const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
    expect(args).toContain(`--log-opts=${tip} --not ${base}`);
  });

  test("a new remote ref is measured from the base the remote already has", () => {
    const { repo } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    // The base on the remote moves past the branch point: those commits are published.
    run("git", repo, ["checkout", "-q", "-b", "elsewhere"]);
    const published = commitFile(repo, "published.txt", "already on the remote\n");
    run("git", repo, ["update-ref", "refs/remotes/origin/main", published]);
    run("git", repo, ["checkout", "-q", "feature"]);
    const tip = commitFile(repo, "app.ts", "clean\n");

    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo)).ok).toBe(true);
    const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
    expect(args).toContain(`--log-opts=${tip} --not ${published}`);
  });

  test("a configured base is measured on its remote-tracking ref, never on a guessed main", () => {
    const { repo } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    const develop = commitFile(repo, "develop.txt", "develop\n");
    run("git", repo, ["update-ref", "refs/remotes/origin/develop", develop]);
    write(repo, ".ai-engineering/config.toml", '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "develop"\n');
    const tip = commitFile(repo, "app.ts", "clean\n");

    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo)).ok).toBe(true);
    const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
    expect(args).toContain(`--log-opts=${tip} --not ${develop}`);
  });

  test("an existing remote ref is measured from its old tip: what the remote has is not rescanned", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    // Already on the remote's copy of the branch (a leak cleaned up elsewhere is CI's scan).
    const old = commitFile(repo, "old.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);
    const tip = commitFile(repo, "app.ts", "clean\n");

    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${old}`], () => prePush(repo))).toEqual({ ok: true, lines: [] });
    // The same secret in the moved range blocks.
    const leak = commitFile(repo, "again.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);
    expect(pushing([`refs/heads/feature ${leak} refs/heads/feature ${tip}`], () => prePush(repo)).ok).toBe(false);
  });

  test("several refs are one scan of their shared commits, and a deletion sends nothing", () => {
    const { repo, base } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    const tip = commitFile(repo, "app.ts", "clean\n");

    const result = pushing(
      [
        `refs/heads/feature ${tip} refs/heads/feature ${ZERO}`,
        `refs/heads/feature ${tip} refs/heads/feature-copy ${ZERO}`,
        `(delete) ${ZERO} refs/heads/gone ${base}`,
      ],
      () => prePush(repo),
    );

    expect(result).toEqual({ ok: true, lines: [] });
    const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
    expect(args).toContain(`--log-opts=${tip} --not ${base}`);
  });

  test("a push of deletions only runs no scan", () => {
    const { repo, base } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    expect(pushing([`(delete) ${ZERO} refs/heads/gone ${base}`], () => prePush(repo))).toEqual({ ok: true, lines: [] });
    expect(existsSync(record)).toBe(false);
  });

  test("a new ref whose base this clone never fetched fails closed and names the ref", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    write(repo, ".ai-engineering/config.toml", '[surfaces]\nenabled = ["claude-code"]\n\n[git]\nbase = "develop"\n');
    const tip = commitFile(repo, "app.ts", "clean\n");

    const result = pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo));

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("refs/remotes/origin/develop is not in this clone");
    expect(result.lines[0]).toContain("git fetch");
  });

  test("a remote tip this clone does not have fails closed instead of scanning everything", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    const tip = commitFile(repo, "app.ts", "clean\n");

    const result = pushing([`refs/heads/feature ${tip} refs/heads/feature ${"a".repeat(40)}`], () => prePush(repo));

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("which this clone does not have");
  });

  test("a ref line it cannot read fails closed", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    const result = pushing(["refs/heads/feature not-a-sha refs/heads/feature also-not"], () => prePush(repo));
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("cannot read the pushed ref");
  });

  test("the project's .gitleaksrc.toml is used when it exists, and a missing one is never named", () => {
    const { repo } = publishedRepo();
    const record = join(dirname(repo), "argv.json");
    installHistoryShim(record);
    const tip = commitFile(repo, "app.ts", "clean\n");
    const line = [`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`];
    const previousConfig = process.env.GITLEAKS_CONFIG;
    // What the pre-push shim exports, whether or not the file is there.
    process.env.GITLEAKS_CONFIG = join(repo, ".gitleaksrc.toml");
    try {
      expect(pushing(line, () => prePush(repo)).ok).toBe(true);
      const missing = JSON.parse(readFileSync(record, "utf8")) as { args: string[]; config: string | null };
      expect(missing.args).not.toContain("-c");
      expect(missing.config).toBeNull();

      write(repo, ".gitleaksrc.toml", "[extend]\nuseDefault = true\n");
      expect(pushing(line, () => prePush(repo)).ok).toBe(true);
      const present = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
      expect(present.args.slice(-2)).toEqual(["-c", join(repo, ".gitleaksrc.toml")]);
    } finally {
      if (previousConfig === undefined) delete process.env.GITLEAKS_CONFIG;
      else process.env.GITLEAKS_CONFIG = previousConfig;
    }
  });

  test("HARD FAILS when gitleaks is not on PATH", () => {
    const repo = tempRepo(true);
    declareBase(repo);
    pathWithoutGitleaks();

    const result = prePush(repo);

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([`gitleaks is not installed — HARD FAIL: the push is not scanned for secrets, so it is refused. ${gitleaksInstallHint()}`]);
  });

  test("an expired dated override leaves the gate live again", () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    write(repo, ".ai-engineering/overrides.toml", '[[guard.off]]\nname = "floor"\nreason = "pushed under duress"\nuntil = "2020-01-01"\n');
    const tip = commitFile(repo, "leak.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);

    expect(pushing([`refs/heads/feature ${tip} refs/heads/feature ${ZERO}`], () => prePush(repo)).ok).toBe(false);
  });
});

describe("floor — the dispatcher the shims exec into", () => {
  test("pre-commit: allow runs to exit 0 and leave an allow receipt behind", async () => {
    const repo = tempRepo(true);
    installGitleaksShim();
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
    const receipts = readdirSync(join(repo, ".ai-engineering", "receipts")).filter((n) => n.includes("git-pre-commit"));
    expect(receipts).toHaveLength(1);
    const receipt = JSON.parse(readFileSync(join(repo, ".ai-engineering", "receipts", receipts[0]!), "utf8")) as {
      event: string;
      outcome: string;
      guards: { ran: string[]; denied_by: string | null };
    };
    expect(receipt.event).toBe("git-pre-commit");
    expect(receipt.outcome).toBe("allow");
    expect(receipt.guards).toEqual({ ran: ["floor"], denied_by: null });
  });

  test("pre-commit: a refusing hook returns non-zero and writes a deny receipt", async () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    stage(repo, { "note.txt": "trailing spaces   \n" });
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }

    expect(code).toBe(1);
    expect(err.text()).toContain("diff --check found whitespace problems:");
    expect(err.text()).toContain("[git floor] pre-commit: BLOCKED — what the hooks would say is what needs fixing.");
    const receipts = readdirSync(join(repo, ".ai-engineering", "receipts")).filter((n) => n.includes("git-pre-commit"));
    const receipt = JSON.parse(readFileSync(join(repo, ".ai-engineering", "receipts", receipts[0]!), "utf8")) as {
      outcome: string;
      guards: { denied_by: string | null };
    };
    expect(receipt.outcome).toBe("deny");
    expect(receipt.guards.denied_by).toBe("floor");
  });

  test("commit-msg: a conventional message exits 0 and the file carries the Receipt-Id", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const msg = write(repo, "COMMIT_EDITMSG", "docs: explain the floor\n");
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg", msg);
    } finally {
      err.restore();
    }

    expect(code).toBe(0);
    expect(readFileSync(msg, "utf8")).toMatch(/^docs: explain the floor\n\nReceipt-Id: [0-9a-f]{8}\n$/);
  });

  test("commit-msg: a message that breaks the convention exits 1", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const msg = write(repo, "COMMIT_EDITMSG", "did some stuff\n");
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg", msg);
    } finally {
      err.restore();
    }

    expect(code).toBe(1);
    expect(err.text()).toContain("does not follow the Conventional Commits convention");
    expect(readFileSync(msg, "utf8")).toBe("did some stuff\n");
  });

  test("commit-msg: called without a message file it answers with usage and exit 2", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg");
    } finally {
      err.restore();
    }

    expect(code).toBe(2);
    expect(err.text()).toBe("usage: ai-eng git commit-msg <msgfile>\n");
  });

  test("commit-msg: a live dated override stamps no Override-Reason trailer (T19)", async () => {
    const repo = tempRepo(true);
    write(repo, ".ai-engineering/overrides.toml", '[[guard.off]]\nname = "floor"\nreason = "sealed build window"\nuntil = "2999-01-01"\n');
    process.chdir(repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land during the freeze\n");
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg", msg);
    } finally {
      err.restore();
    }

    expect(code).toBe(0);
    expect(err.text()).toBe("");
    const content = readFileSync(msg, "utf8");
    expect(content).not.toContain("Override-Reason");
    expect(content).toMatch(/Receipt-Id: [0-9a-f]{8}\n$/);
  });

  test("commit-msg: an expired dated override no longer travels", async () => {
    const repo = tempRepo(true);
    write(repo, ".ai-engineering/overrides.toml", '[[guard.off]]\nname = "floor"\nreason = "sealed build window"\nuntil = "2020-01-01"\n');
    process.chdir(repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land after the freeze\n");
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("commit-msg", msg);
    } finally {
      err.restore();
    }

    expect(code).toBe(0);
    expect(err.text()).not.toContain("active override");
    const content = readFileSync(msg, "utf8");
    expect(content).not.toContain("Override-Reason");
    expect(content).toMatch(/Receipt-Id: [0-9a-f]{8}\n$/);
  });

  test("commit-msg: an exception a receipt says excused a denial since the last commit travels as a trailer", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const until = dayFrom(7);
    write(repo, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "rebase drill"\nuntil = "${until}"\n`);
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "rebase drill", until }],
    }, repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land under the exception\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    const content = readFileSync(msg, "utf8");
    expect(content).toContain(`\n\nGovernance-Override: main-branch (until ${until}) — rebase drill\n`);
    expect(content).toMatch(/Receipt-Id: [0-9a-f]{8}\n$/);
  });

  test("commit-msg: a receipt cannot invent an exception overrides.toml does not grant", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "approved by security", until: dayFrom(20) }],
    }, repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land under a forged receipt\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    expect(readFileSync(msg, "utf8")).not.toContain("Governance-Override");
  });

  test("commit-msg: a duplicated key stamps the entry the chain would have used", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const until = dayFrom(5);
    write(
      repo,
      ".ai-engineering/overrides.toml",
      `[[guard.off]]\nname = "main-branch"\nreason = "rebase drill"\nuntil = "${until}"\n\n[[guard.off]]\nname = "main-branch"\nreason = "kept for reference"\n`,
    );
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "rebase drill", until }],
    }, repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land under the live entry\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    const content = readFileSync(msg, "utf8");
    expect(content).toContain(`Governance-Override: main-branch (until ${until}) — rebase drill`);
    expect(content).not.toContain("kept for reference");
  });

  test("commit-msg: a receipt cannot rewrite the reason and date overrides.toml gives", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const until = dayFrom(7);
    write(repo, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "rebase drill"\nuntil = "${until}"\n`);
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "approved by security", until: "2099-01-01" }],
    }, repo);
    const msg = write(repo, "COMMIT_EDITMSG", "chore: land under a rewritten receipt\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    const content = readFileSync(msg, "utf8");
    expect(content).toContain(`Governance-Override: main-branch (until ${until}) — rebase drill`);
    expect(content).not.toContain("approved by security");
  });

  test("commit-msg: an ancestor's override reaches the trailer of a commit in a nested repo", async () => {
    const host = tempRepo(true);
    process.chdir(host);
    const nested = join(host, "nested");
    cpSync(repoTemplates.get(true)!, nested, { recursive: true });
    const until = dayFrom(7);
    write(host, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "host approved"\nuntil = "${until}"\n`);
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "host approved", until }],
    }, nested);
    process.chdir(nested);
    const msg = write(nested, "COMMIT_EDITMSG", "chore: land under the host exception\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    expect(readFileSync(msg, "utf8")).toContain(`\n\nGovernance-Override: main-branch (until ${until}) — host approved\n`);
  });

  test("commit-msg: the nested root's own override wins over an ancestor's entry for the same guard", async () => {
    const host = tempRepo(true);
    process.chdir(host);
    const nested = join(host, "nested");
    cpSync(repoTemplates.get(true)!, nested, { recursive: true });
    const until = dayFrom(7);
    write(host, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "host approved"\nuntil = "${until}"\n`);
    write(nested, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "nested approved"\nuntil = "${until}"\n`);
    writeReceipt({
      event: "PreToolUse",
      surface: "claude-code",
      tool: "Bash",
      guards: { ran: ["main-branch"], denied_by: null },
      latency_ms: 1,
      outcome: "allow",
      override: [{ key: "main-branch", reason: "nested approved", until }],
    }, nested);
    process.chdir(nested);
    const msg = write(nested, "COMMIT_EDITMSG", "chore: land under the nested exception\n");

    expect(await floor("commit-msg", msg)).toBe(0);
    const content = readFileSync(msg, "utf8");
    expect(content).toContain(`Governance-Override: main-branch (until ${until}) — nested approved`);
    expect(content).not.toContain("host approved");
  });

  // The trailer window is a commit's identity, not a clock: a receipt records the sha HEAD stood
  // at, and a commit collects the uses recorded at HEAD and at HEAD's parent. HEAD is the commit
  // a person just landed, so nothing used since it is lost; HEAD's parent is what an amend
  // replaces. git never says which of the two a message is, and the accepted cost of not asking
  // is a new commit repeating the previous commit's line once.
  describe("commit-msg: the Governance-Override window is HEAD and its parent", () => {
    const grant = (repo: string, until: string): void => {
      write(repo, ".ai-engineering/overrides.toml", `[[guard.off]]\nname = "main-branch"\nreason = "rebase drill"\nuntil = "${until}"\n`);
    };
    const useException = (repo: string, until: string): void => {
      writeReceipt({
        event: "PreToolUse",
        surface: "claude-code",
        tool: "Bash",
        guards: { ran: ["main-branch"], denied_by: null },
        latency_ms: 1,
        outcome: "allow",
        override: [{ key: "main-branch", reason: "rebase drill", until }],
      }, repo);
    };
    /** Stages a new file and lets the floor stamp the message for it, as `git commit` would. */
    const stamped = async (repo: string, name: string, message = "chore: land it\n"): Promise<string> => {
      write(repo, name, `${name}\n`);
      run("git", repo, ["add", name]);
      const msg = write(repo, "COMMIT_EDITMSG", message);
      expect(await floor("commit-msg", msg)).toBe(0);
      return readFileSync(msg, "utf8");
    };
    /** Commits the staged files with the message as stamped, every date the same wall-clock second. */
    const land = (repo: string, message: string, extra: string[] = []): void => {
      const second = `${new Date().toISOString().slice(0, 19)}.000Z`;
      const msg = write(repo, "COMMIT_EDITMSG", message);
      const done = spawnSync("git", ["commit", "-q", "--no-verify", ...extra, "-F", msg], {
        cwd: repo,
        encoding: "utf8",
        env: { ...process.env, GIT_COMMITTER_DATE: second, GIT_AUTHOR_DATE: second },
      });
      expect(done.status, done.stderr).toBe(0);
    };
    const trailerOf = (until: string): string => `Governance-Override: main-branch (until ${until}) — rebase drill`;

    /** The shipped commit-msg shim with this checkout's CLI as `ai-eng` on PATH, so a real
     *  `git commit` runs exactly what a person's commit runs. */
    const installFloor = (repo: string): void => {
      const bin = tempDir("ai-eng-floor-bin-");
      const wrapper = join(bin, "ai-eng");
      writeFileSync(wrapper, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(CLI)} "$@"\n`);
      chmodSync(wrapper, 0o755);
      process.env.PATH = `${bin}${delimiter}${PATH_BEFORE}`;
      const hook = join(repo, ".git", "hooks", "commit-msg");
      mkdirSync(dirname(hook), { recursive: true });
      cpSync(join(TEMPLATES, "git-commit-msg.tpl"), hook);
      chmodSync(hook, 0o755);
    };
    /** A real `git commit` in `repo`, hooks and all. */
    const commit = (repo: string, args: string[]): void => {
      const done = spawnSync("git", ["commit", "-q", ...args], {
        cwd: repo,
        encoding: "utf8",
        env: { ...process.env, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
      });
      expect(done.status, done.stderr).toBe(0);
    };
    const bodyOf = (repo: string): string => run("git", repo, ["log", "-1", "--format=%B"]).stdout;

    test("a use before a commit travels with that commit, and no further than the next one", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      useException(repo, until);

      const first = await stamped(repo, "a.txt");
      expect(first).toContain(trailerOf(until));
      land(repo, first);

      // The accepted over-report: this commit stands on the one that already carried the line.
      const second = await stamped(repo, "b.txt");
      expect(second.split(trailerOf(until)).length - 1).toBe(1);
      land(repo, second);

      expect(await stamped(repo, "c.txt")).not.toContain("Governance-Override");
    });

    test("a use in the very second of the last commit is counted once", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");

      // Commit, use, commit: both steps land inside one wall-clock second, which is where
      // the clock-keyed window mixed uses up.
      useException(repo, until);
      const first = await stamped(repo, "a.txt");
      expect(first).toContain(trailerOf(until));
      land(repo, first);

      useException(repo, until);
      const second = await stamped(repo, "b.txt");
      expect(second.split(trailerOf(until)).length - 1).toBe(1);
    });

    test("a use made after a commit is not lost to that commit's second", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      // Not an exception: the commit that is HEAD now carries no trailer.
      const plain = await stamped(repo, "a.txt");
      expect(plain).not.toContain("Governance-Override");
      land(repo, plain);

      useException(repo, until);

      expect(await stamped(repo, "b.txt")).toContain(trailerOf(until));
    });

    test("a commit that skips the hook leaves its use to the next one", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      useException(repo, until);
      write(repo, "skipped.txt", "skipped\n");
      run("git", repo, ["add", "skipped.txt"]);
      land(repo, "chore: skip the hook\n", ["-n"]);

      // Nothing is hidden by the skip: the use travels with the next commit that runs the hook.
      expect(await stamped(repo, "a.txt")).toContain(trailerOf(until));
    });

    test("a real amend keeps the trailer in every form git offers", () => {
      const repo = tempRepo(true);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      useException(repo, until);
      installFloor(repo);

      write(repo, "a.txt", "a\n");
      run("git", repo, ["add", "a.txt"]);
      commit(repo, ["-m", "chore: land it"]);
      expect(bodyOf(repo)).toContain(trailerOf(until));

      // `--amend -m` replaces the message and `--amend --no-edit` keeps it; whatever git
      // reports, the commit being written stands on the same parent and keeps its trailer.
      commit(repo, ["--amend", "-m", "chore: land it"]);
      expect(bodyOf(repo).split(trailerOf(until)).length - 1).toBe(1);

      write(repo, "fix.txt", "fix\n");
      run("git", repo, ["add", "fix.txt"]);
      commit(repo, ["--amend", "--no-edit"]);
      expect(bodyOf(repo).split(trailerOf(until)).length - 1).toBe(1);

      commit(repo, ["--amend", "--no-edit"]);
      expect(bodyOf(repo).split(trailerOf(until)).length - 1).toBe(1);

      // The grant ends: the amended message is history again, and names nothing nobody holds.
      write(repo, ".ai-engineering/overrides.toml", "");
      commit(repo, ["--amend", "--no-edit"]);
      expect(bodyOf(repo)).not.toContain("Governance-Override");
    });

    test("a real commit that brings no new tree, and one that copies HEAD's message, travel right", () => {
      const repo = tempRepo(true);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      useException(repo, until);
      installFloor(repo);

      // `--allow-empty`: a clean index, and a brand-new commit.
      commit(repo, ["--allow-empty", "-m", "ci: retrigger"]);
      expect(bodyOf(repo)).toContain(trailerOf(until));

      // `-C HEAD`: a new commit that copies the message, trailer and all, without doubling it.
      commit(repo, ["--allow-empty", "-C", "HEAD"]);
      expect(bodyOf(repo).split(trailerOf(until)).length - 1).toBe(1);
    });

    test("commit-msg opens only the receipts recorded against the commits it stands on", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      const base = commitFile(repo, "base.txt", "base\n");
      const folder = join(repo, ".ai-engineering", "receipts");
      mkdirSync(folder, { recursive: true });
      // A busy month of excused calls, every one of them recorded against another commit.
      for (let i = 0; i < 2000; i++) {
        const stamp = new Date(Date.UTC(2026, 9, 1) + i * 1000).toISOString().replace(/[:.]/g, "-");
        const head = (i + 1).toString(16).padStart(40, "0");
        writeFileSync(join(folder, `${stamp}-PreToolUse-${head}-${i.toString(16).padStart(8, "0")}.json`), JSON.stringify({
          schema: "urn:ai-eng:receipt:2",
          event: "PreToolUse",
          head,
          override: [{ key: "main-branch", reason: "somebody else's commit", until }],
        }));
      }
      useException(repo, until);
      const msg = write(repo, "COMMIT_EDITMSG", "chore: land it\n");
      const spy = spyOn(fs, "readFileSync");
      let opened: string[] = [];
      let code: number;
      try {
        code = await floor("commit-msg", msg);
      } finally {
        opened = spy.mock.calls
          .map((call) => String((call as unknown[])[0]))
          .filter((path) => path.replaceAll("\\", "/").includes(".ai-engineering/receipts/"));
        spy.mockRestore();
      }

      expect(code).toBe(0);
      expect(readFileSync(msg, "utf8")).toContain(trailerOf(until));
      expect(opened).toHaveLength(1);
      expect(opened[0]!.includes(`-${base}-`)).toBe(true);
    });

    test("a trailer the message author wrote is stripped, used or not", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      commitFile(repo, "base.txt", "base\n");
      const forged = `chore: land it\n\n${trailerOf(until)}\nGovernance-Override: floor (until 2099-01-01) — approved by security\n`;

      // The file grants main-branch, but nothing used it: the line is a claim, not history.
      const unused = await stamped(repo, "a.txt", forged);
      expect(unused).not.toContain("Governance-Override");

      // A use older than HEAD's parent does not vouch for this one: the window is HEAD and
      // the commit it stands on, not every commit the store remembers.
      useException(repo, until);
      commitFile(repo, "b.txt", "b\n");
      commitFile(repo, "c.txt", "c\n");
      const stale = await stamped(repo, "d.txt", forged);
      expect(stale).not.toContain("Governance-Override");

      // Used now: the granted line stays, the one nobody granted still goes.
      useException(repo, until);
      const used = await stamped(repo, "e.txt", forged);
      expect(used).toContain(trailerOf(until));
      expect(used).not.toContain("approved by security");
    });

    test("a receipt written by hand cannot place a use on a commit", async () => {
      const repo = tempRepo(true);
      process.chdir(repo);
      const until = dayFrom(7);
      grant(repo, until);
      const base = commitFile(repo, "base.txt", "base\n");
      const forge = (name: string, body: Record<string, unknown>): void => {
        const head = typeof body["head"] === "string" ? `-${body["head"]}` : "";
        write(repo, `.ai-engineering/receipts/2026-11-29T10-20-30-000Z-PreToolUse${head}-${name}.json`, JSON.stringify({
          schema: "urn:ai-eng:receipt:2",
          event: "PreToolUse",
          override: [{ key: "main-branch", reason: "approved by security", until: "2099-01-01" }],
          ...body,
        }));
      };
      // No sha at all (a receipt from before the sha was kept), a sha of no commit here,
      // and a head that is not even a string: none of them is HEAD's use.
      forge("aaaaaaaa", {});
      forge("bbbbbbbb", { head: "0".repeat(40) });
      forge("cccccccc", { head: { sha: base } });
      forge("dddddddd", { head: null });
      // The right sha in the body and none in the name: the store is found by name, so this
      // one is never opened at all.
      write(repo, ".ai-engineering/receipts/2026-11-29T10-20-30-001Z-PreToolUse-ffffffff.json", JSON.stringify({
        schema: "urn:ai-eng:receipt:2",
        event: "PreToolUse",
        head: base,
        override: [{ key: "main-branch", reason: "approved by security", until: "2099-01-01" }],
      }));

      expect(await stamped(repo, "a.txt")).not.toContain("Governance-Override");

      // The same hand, naming the right sha, still cannot change what the file says.
      forge("eeeeeeee", { head: base });
      const named = await stamped(repo, "b.txt");
      expect(named).toContain(trailerOf(until));
      expect(named).not.toContain("approved by security");
      expect(named).not.toContain("2099-01-01");
    });
  });

  test("pre-push: exit 0 on a clean surface, exit 1 when it leaks", async () => {
    const { repo } = publishedRepo();
    installHistoryShim();
    const clean = commitFile(repo, "app.ts", "export const name = 'clean';\n");
    process.chdir(repo);
    const err = captureStderr();
    try {
      expect(await pushing([`refs/heads/feature ${clean} refs/heads/feature ${ZERO}`], () => floor("pre-push"))).toBe(0);
      const leak = commitFile(repo, "leak.env", `AWS_ACCESS_KEY_ID=${SECRET}\n`);
      expect(await pushing([`refs/heads/feature ${leak} refs/heads/feature ${clean}`], () => floor("pre-push"))).toBe(1);
    } finally {
      err.restore();
    }
    expect(err.text()).toContain("secret in the unpushed history → BLOCKED.");
  });

  test("an unknown hook is answered with the usage line and exit 2", async () => {
    const repo = tempRepo(true);
    process.chdir(repo);
    const err = captureStderr();
    let code: number;
    try {
      code = await floor("post-rewrite");
    } finally {
      err.restore();
    }

    expect(code).toBe(2);
    expect(err.text()).toBe("usage: ai-eng git pre-commit|commit-msg|pre-push\n");
  });

  test("a repo that never declared itself passes in silence and writes nothing (G5)", async () => {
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
});

describe("floor — F7: a green pre-commit is silent and never reads the receipts folder", () => {
  const SEEDED = 3000;
  // Far older than any [gc].receipts_ttl: if anything collected receipts from the floor,
  // these are the first files it would delete.
  const STALE = new Date("2000-01-01T00:00:00.000Z");

  function receiptsFolder(repo: string): string {
    return join(repo, ".ai-engineering", "receipts");
  }

  /** Thousands of well-formed receipts, named the way writeReceipt names them, so any
   *  summarizer that enumerated the folder would have to open every one. */
  function seedReceipts(repo: string, mtime: Date | null): string[] {
    const dir = receiptsFolder(repo);
    mkdirSync(dir, { recursive: true });
    const names: string[] = [];
    for (let i = 0; i < SEEDED; i++) {
      const ts = new Date(Date.UTC(2026, 9, 1) + i * 1000).toISOString();
      const id = i.toString(16).padStart(8, "0");
      const name = `${ts.replace(/[:.]/g, "-")}-PreToolUse-${id}.json`;
      const path = join(dir, name);
      writeFileSync(
        path,
        JSON.stringify({
          schema: "urn:ai-eng:receipt:2",
          operation_id: id,
          event: "PreToolUse",
          surface: "claude-code",
          tool: "Bash",
          guards: { ran: ["policy"], denied_by: null },
          latency_ms: 3,
          outcome: "allow",
          ts,
        }),
      );
      if (mtime) utimesSync(path, mtime, mtime);
      names.push(name);
    }
    return names;
  }

  function captureStdout(): { text: () => string; restore: () => void } {
    const chunks: string[] = [];
    const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      chunks.push(String(chunk));
      return true;
    }) as never);
    return { text: () => chunks.join(""), restore: () => spy.mockRestore() };
  }

  /** Every directory listing the process asks for whose target is the receipts folder.
   *  The spies call through, so the floor behaves exactly as it would unobserved. */
  function watchReceiptListings(): { stop: () => string[] } {
    const spies = [spyOn(fs, "readdirSync"), spyOn(fs, "opendirSync"), spyOn(fs, "readdir"), spyOn(fs, "opendir")];
    return {
      // Read the calls before restoring: mockRestore() clears them.
      stop: () => {
        const targets = spies
          .flatMap((spy) => spy.mock.calls.map((call) => String((call as unknown[])[0])))
          .filter((target) => target.replaceAll("\\", "/").includes(".ai-engineering/receipts"));
        for (const spy of spies) spy.mockRestore();
        return targets;
      },
    };
  }

  test("with thousands of receipts present, a green pre-commit exits 0 and writes nothing to stdout or stderr", async () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    const seeded = seedReceipts(repo, null);
    // Premise: the folder really holds thousands of receipts before the hook runs.
    expect(readdirSync(receiptsFolder(repo)).filter((n) => seeded.includes(n))).toHaveLength(SEEDED);
    stage(repo, { "clean.txt": "clean\n" });
    process.chdir(repo);

    const err = captureStderr();
    const out = captureStdout();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      out.restore();
      err.restore();
    }

    expect(code).toBe(0);
    expect(err.text()).toBe("");
    expect(out.text()).toBe("");
  });

  test.skipIf(process.platform === "win32")(
    "never lists the receipts folder: unreadable, it still passes in silence and every stale receipt survives",
    async () => {
      const repo = tempRepo(true);
      installGitleaksShim();
      const seeded = seedReceipts(repo, STALE);
      stage(repo, { "clean.txt": "clean\n" });
      process.chdir(repo);
      const dir = receiptsFolder(repo);
      // Write and traverse, no read: a receipt can still land, a listing cannot.
      chmodSync(dir, 0o300);
      let denied = false;
      try {
        readdirSync(dir);
      } catch (error) {
        denied = (error as NodeJS.ErrnoException).code === "EACCES";
      }

      const err = captureStderr();
      const out = captureStdout();
      const listings = watchReceiptListings();
      let code: number;
      let listed: string[] = [];
      try {
        // Premise: this process really cannot list the folder (not true for root).
        expect(denied).toBe(true);
        code = await floor("pre-commit");
      } finally {
        listed = listings.stop();
        out.restore();
        err.restore();
        chmodSync(dir, 0o755);
      }

      expect(listed).toEqual([]);
      expect(code).toBe(0);
      expect(err.text()).toBe("");
      expect(out.text()).toBe("");
      const after = readdirSync(dir);
      expect(seeded.filter((name) => !after.includes(name))).toEqual([]);
    },
  );

  test("a denied pre-commit keeps today's deny output, byte for byte, and exits 1", async () => {
    const repo = tempRepo(true);
    installGitleaksShim();
    seedReceipts(repo, STALE);
    stage(repo, { "note.txt": "trailing spaces   \n" });
    const verdict = preCommit(repo);
    // Premise: the staged change really is refused, with the hook's own lines.
    expect(verdict.ok).toBe(false);
    expect(verdict.lines.length).toBeGreaterThan(0);
    process.chdir(repo);

    const err = captureStderr();
    let code: number;
    try {
      code = await floor("pre-commit");
    } finally {
      err.restore();
    }

    expect(code).toBe(1);
    expect(err.text()).toBe(
      `${verdict.lines.join("\n")}\n[git floor] pre-commit: BLOCKED — what the hooks would say is what needs fixing.\n`,
    );
  });
});
