// The defect-pack script in a governed project. Intent: the commit it makes passes the real
// commit-msg hook, so the answer key the scorer needs gets written.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const EVALS = join(import.meta.dir, "fixtures", "verify-tiers", "evals");
const APPLY_PACK = join(EVALS, "scripts", "apply-pack.ts");
const EXAMPLE_PACK = join(EVALS, "packs", "example-node-web", "answer-key.json");
const DEFECT_COUNT = 6;

const scratch = mkdtempSync(join(tmpdir(), "ai-eng-apply-pack-"));
const bin = join(scratch, "bin");
const machine = join(scratch, "home");
const env = {
  ...process.env,
  PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
  AI_ENG_HOME: machine,
  AI_ENG_NO_UPDATE_NOTICES: "1",
  GIT_CONFIG_GLOBAL: join(machine, "gitconfig"),
};

function run(command: string, args: string[], cwd: string): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", env });
  expect(done.status, done.stderr).toBe(0);
  return done.stdout.trim();
}

const applyPack = (repo: string, args: string[]): string => run(process.execPath, [APPLY_PACK, "--repo", repo, ...args], scratch);

/** The sample project, committed, with the shipped commit-msg hook judging what comes next. */
function governedProject(name: string): string {
  const repo = join(scratch, name);
  cpSync(join(EVALS, "fixtures", "node-web"), repo, { recursive: true });
  mkdirSync(join(repo, ".ai-engineering"));
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  writeFileSync(join(repo, ".gitignore"), ".ai-engineering/receipts/\n");
  run("git", ["init", "-q", "--template=", "-b", "main"], repo);
  run("git", ["add", "-A"], repo);
  run("git", ["commit", "-qm", "chore: start the sample project"], repo);
  const hooks = join(repo, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  cpSync(join(ROOT, "templates", "git-commit-msg.tpl"), join(hooks, "commit-msg"));
  chmodSync(join(hooks, "commit-msg"), 0o755);
  return repo;
}

/** A copy of the example pack under another name; `undefined` leaves the name out. */
function examplePackNamed(packName: string | undefined): string {
  const path = join(scratch, `${packName ?? "nameless"}.json`);
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(EXAMPLE_PACK, "utf8")), pack: packName }));
  return path;
}

beforeAll(() => {
  mkdirSync(bin);
  mkdirSync(machine);
  writeFileSync(env.GIT_CONFIG_GLOBAL, "[user]\n\tname = Sample\n\temail = sample@example.com\n");
  const cli = join(bin, "ai-eng");
  writeFileSync(cli, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(ROOT, "src", "cli.ts"))} "$@"\n`);
  chmodSync(cli, 0o755);
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("apply-pack.ts in a governed project", () => {
  test("commits the defects, writes the answer key outside the project, and cleans up", () => {
    const repo = governedProject("example");
    const keyFolder = join(scratch, "example-key");

    applyPack(repo, ["--pack", EXAMPLE_PACK, "--out", keyFolder]);

    const key = JSON.parse(readFileSync(join(keyFolder, "manifest.json"), "utf8"));
    expect(key.head_commit).toBe(run("git", ["rev-parse", "HEAD"], repo));
    expect(key.bugs).toHaveLength(DEFECT_COUNT);
    expect(run("git", ["status", "--porcelain"], repo)).toBe("");
    // Only the hook writes this trailer: without it the commit was never judged.
    expect(run("git", ["log", "-1", "--format=%B"], repo)).toContain("Receipt-Id: ");

    applyPack(repo, ["--cleanup"]);

    expect(run("git", ["branch", "--format=%(refname:short)"], repo)).toBe("main");
  });

  test("commits a pack whose name is longer than a subject may be", () => {
    const repo = governedProject("long-name");
    const keyFolder = join(scratch, "long-name-key");
    const packName = "payments-service-authorization-and-session-regressions-v1";

    applyPack(repo, ["--pack", examplePackNamed(packName), "--out", keyFolder]);

    expect(existsSync(join(keyFolder, "manifest.json"))).toBe(true);
    expect(run("git", ["log", "-1", "--format=%b"], repo)).toContain(packName);
  });

  test("gives a pack without a name the same default in the commit as in the branch", () => {
    const repo = governedProject("nameless");

    applyPack(repo, ["--pack", examplePackNamed(undefined), "--out", join(scratch, "nameless-key")]);

    expect(run("git", ["branch", "--show-current"], repo)).toStartWith("eval/pack-");
    expect(run("git", ["log", "-1", "--format=%b"], repo)).toStartWith("pack\n");
  });

  test("does not tell a reviewer who reads the commit how many defects there are", () => {
    const repo = governedProject("count");

    applyPack(repo, ["--pack", EXAMPLE_PACK, "--out", join(scratch, "count-key")]);

    const message = run("git", ["log", "-1", "--format=%B"], repo).replace(/^Receipt-Id: .*$/m, "");
    expect(message).not.toContain(String(DEFECT_COUNT));
  });
});
