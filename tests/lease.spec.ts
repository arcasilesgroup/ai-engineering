// tests/lease.spec.ts — which session last worked in a folder. The record stops nobody
// (approved plan for the small guard: "one writer" is removed); the session start reads it to
// leave a folder alone while another session still works there. It ends with SessionEnd or by hand.

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { runChain, sessionEnd, sessionStart } from "../src/chain/mod.ts";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gitDirOf, leaseMinutes, readLease, recordLease, releaseLease } from "../src/guards/lease.ts";
import { normalise, type Payload } from "../src/payload.ts";
import { restoreSandboxEnv, snapshotSandboxEnv } from "./fixtures/sandbox-env.ts";

const MINUTE = 60 * 1000;
const NOW = Date.UTC(2026, 10, 19, 12);
const cli = join(import.meta.dir, "..", "src", "cli.ts");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(dir: string, args: string[]): string {
  const done = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
  return done.stdout.trim();
}

/** A governed repo with one commit and no hook template. */
function repo(config = '[surfaces]\nenabled = ["claude-code"]\n'): string {
  const parent = mkdtempSync(join(tmpdir(), "ai-eng-lease-"));
  roots.push(parent);
  const dir = join(parent, "repo");
  mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
  git(dir, ["init", "-q", "--template=", "-b", "main"]);
  git(dir, ["config", "user.email", "lease@example.com"]);
  git(dir, ["config", "user.name", "lease"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  writeFileSync(join(dir, ".ai-engineering", "config.toml"), config);
  writeFileSync(join(dir, "README.md"), "base\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-q", "-m", "test: base"]);
  return dir;
}

/** A governed repository nested inside another governed repository. */
function nestedRepo(host: string): string {
  const dir = join(host, "packages", "app");
  mkdirSync(join(dir, ".ai-engineering"), { recursive: true });
  git(dir, ["init", "-q", "--template=", "-b", "main"]);
  writeFileSync(join(dir, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  return dir;
}

const edit = (dir: string, session: string | undefined): Payload =>
  normalise({ tool_name: "Edit", tool_input: { file_path: join(dir, "README.md"), old_string: "base", new_string: "next" }, cwd: dir, ...(session === undefined ? {} : { session_id: session }) }, undefined, "PreToolUse");
/** A path as a shell command spells it on every OS: `\` is an escape to the shell reader. */
const slash = (path: string): string => path.split("\\").join("/");
const bash = (dir: string, session: string, command: string): Payload =>
  normalise({ tool_name: "Bash", tool_input: { command }, cwd: dir, session_id: session }, undefined, "PreToolUse");

describe("recordLease — the last session at work in each folder", () => {
  test("the last session to work in a folder is the one recorded, with the time of the call", () => {
    const dir = repo();
    recordLease(edit(dir, "session-a"), dir, NOW);
    expect(readLease(dir)).toEqual({ session: "session-a", ts: NOW });
    recordLease(bash(dir, "session-b", "git status"), dir, NOW + 5 * MINUTE);
    expect(readLease(dir)).toEqual({ session: "session-b", ts: NOW + 5 * MINUTE });
    const powershell = normalise({ tool_name: "PowerShell", tool_input: { command: "git commit -m x" }, cwd: dir, session_id: "session-c" }, undefined, "PreToolUse");
    recordLease(powershell, dir, NOW + 6 * MINUTE);
    expect(readLease(dir)?.session).toBe("session-c");
  });

  test("work in a worktree is recorded there, from wherever the session started", () => {
    const dir = repo();
    const tree = join(dir, "..", "LANE~1");
    const nested = join(dir, ".claude", "worktrees", "inner");
    git(dir, ["worktree", "add", "-q", "-b", "feat/lane", tree]);
    git(dir, ["worktree", "add", "-q", "-b", "feat/inner", nested]);
    expect(gitDirOf(tree)).not.toBe(gitDirOf(dir));
    recordLease(edit(dir, "session-a"), dir, NOW);
    const calls: Array<readonly [call: Payload, folder: string]> = [
      [edit(tree, "session-b"), tree],
      [bash(tree, "session-c", "git commit -m x"), tree],
      [bash(dir, "session-d", `git -C ${slash(tree)} commit -m x`), tree],
      [bash(dir, "session-e", `git -C ${slash(join(dir, ".."))} -C LANE~1 commit -m x`), tree],
      [bash(dir, "session-f", `cd ${slash(tree)} && git add -A`), tree],
      [bash(nested, "session-g", "git commit -m x"), nested],
    ];
    for (const [call, folder] of calls) {
      recordLease(call, dir, NOW + MINUTE);
      expect(readLease(folder)?.session).toBe(call.session_id!);
    }
    // session-f began its line in the checkout; session-g, which came after it, never did.
    expect(readLease(dir)?.session).toBe("session-f");
  });

  test("a temp file, another repository and a session without a name leave no record", () => {
    const dir = repo();
    const other = repo();
    recordLease(edit(dir, "session-a"), dir, NOW);
    const write = (file_path: string) => normalise({ tool_name: "Write", tool_input: { file_path, content: "x" }, cwd: dir, session_id: "session-b" }, undefined, "PreToolUse");
    recordLease(write(join(tmpdir(), "notes.txt")), dir, NOW + MINUTE);
    recordLease(write(join(other, "a.ts")), dir, NOW + MINUTE);
    recordLease(edit(dir, undefined), dir, NOW + MINUTE);
    recordLease(edit(dir, "   "), dir, NOW + MINUTE);
    expect(readLease(dir)).toEqual({ session: "session-a", ts: NOW });
    expect(readLease(other)).toBeNull();
  });

  test("a lease_minutes that is not a whole positive number falls back to 15", () => {
    for (const value of ["0", "-5", "2.5", '"10"']) {
      const dir = repo(`[surfaces]\nenabled = ["claude-code"]\n[work]\nlease_minutes = ${value}\n`);
      expect(leaseMinutes(dir)).toBe(15);
    }
    expect(leaseMinutes(repo('[surfaces]\nenabled = ["claude-code"]\n[work]\nlease_minutes = 1\n'))).toBe(1);
  });

  test("a lease file that is not a lease is no lease; no git dir holds none", () => {
    const dir = repo();
    const file = join(dir, ".git", "ai-eng", "lease.json");
    mkdirSync(join(dir, ".git", "ai-eng"), { recursive: true });
    for (const text of ["not json", '{"session": 1, "ts": 2}', '{"session": "a", "ts": "2"}', '{"session": "a"}']) {
      writeFileSync(file, text);
      expect(readLease(dir)).toBeNull();
    }
    expect(releaseLease(dir)).toBe(false);
    const bare = mkdtempSync(join(tmpdir(), "ai-eng-lease-bare-"));
    roots.push(bare);
    expect(gitDirOf(bare)).toBeNull();
    expect(readLease(bare)).toBeNull();
    expect(releaseLease(bare)).toBe(false);
  });

  test("a .git file is read by its gitdir line: spacing, a trailing blank, or no such line", () => {
    const bare = mkdtempSync(join(tmpdir(), "ai-eng-lease-dotgit-"));
    roots.push(bare);
    const dotGit = join(bare, ".git");
    writeFileSync(dotGit, "gitdir:/somewhere/wt  \n");
    expect(gitDirOf(bare)).toBe(resolve(bare, "/somewhere/wt"));
    writeFileSync(dotGit, "gitdir:   rel/wt\n");
    expect(gitDirOf(bare)).toBe(join(bare, "rel", "wt"));
    writeFileSync(dotGit, "notgitdir: /x\n");
    expect(gitDirOf(bare)).toBeNull();
    writeFileSync(dotGit, "first line\ngitdir: /y\n");
    expect(gitDirOf(bare)).toBe(resolve(bare, "/y"));
  });

  test("a session releases only its own hold", () => {
    const dir = repo();
    recordLease(edit(dir, "session-a"), dir, NOW);
    expect(releaseLease(dir, "session-b")).toBe(false);
    expect(readLease(dir)?.session).toBe("session-a");
    expect(releaseLease(dir, "session-a")).toBe(true);
    expect(readLease(dir)).toBeNull();
  });
});

describe("sessionStart and sessionEnd in process", () => {
  test("SessionEnd frees only its own session's hold, and an unreadable payload is silence", () => {
    const dir = repo();
    recordLease(edit(dir, "session-a"), dir, Date.now());
    sessionEnd("not json");
    sessionEnd(JSON.stringify({ session_id: "session-b", cwd: dir }));
    expect(readLease(dir)?.session).toBe("session-a");
    sessionEnd(JSON.stringify({ session_id: "session-a", cwd: dir }));
    expect(readLease(dir)).toBeNull();
  });

  test("SessionEnd releases an ancestor checkout's lease a nested-root write took", () => {
    const host = repo();
    const nested = nestedRepo(host);
    const machine = join(host, "..", "machine");
    mkdirSync(machine, { recursive: true });
    const sandbox = snapshotSandboxEnv();
    process.env.AI_ENG_HOME = machine;
    try {
      const outcome = runChain({
        tool_name: "Edit",
        tool_input: { file_path: join(host, "README.md"), old_string: "base", new_string: "next" },
        cwd: nested,
        session_id: "session-a",
      }, "PreToolUse", { surface: "claude-code", inProcess: true });
      expect(outcome.action).toBe("allow");
      expect(readLease(host)?.session).toBe("session-a");
      expect(readLease(nested)).toBeNull();
      sessionEnd(JSON.stringify({ session_id: "session-a", cwd: nested }));
      expect(readLease(host)).toBeNull();
    } finally {
      restoreSandboxEnv(sandbox);
    }
  });

  test("SessionStart answers with additionalContext in a governed repo, and nothing elsewhere", () => {
    const dir = repo();
    // A session that names no repo resolves it from the cwd, so the cwd is pinned outside any
    // repo: otherwise this case would read the lanes of whatever checkout the suite runs in.
    const outside = mkdtempSync(join(tmpdir(), "ai-eng-lease-outside-"));
    roots.push(outside);
    const cwdBefore = process.cwd();
    writeFileSync(join(dir, "README.md"), "changed\n");
    git(dir, ["stash", "push", "-q"]);
    const chunks: string[] = [];
    const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      chunks.push(String(chunk));
      return true;
    }) as never);
    const optOut = process.env["AI_ENG_NO_UPDATE_NOTICES"];
    process.env["AI_ENG_NO_UPDATE_NOTICES"] = "1";
    try {
      sessionStart(JSON.stringify({ cwd: dir }));
      process.chdir(outside);
      sessionStart("not json");
      sessionStart(JSON.stringify({ cwd: tmpdir() }));
    } finally {
      process.chdir(cwdBefore);
      spy.mockRestore();
      if (optOut === undefined) delete process.env["AI_ENG_NO_UPDATE_NOTICES"];
      else process.env["AI_ENG_NO_UPDATE_NOTICES"] = optOut;
    }
    const answers = chunks.join("").trim().split("\n").filter((line) => line.length > 0);
    expect(answers).toHaveLength(1);
    expect(JSON.parse(answers[0]!).hookSpecificOutput.additionalContext).toContain("lanes: 1 orphan");
  });
});

describe("the lease through the CLI — the chain, SessionEnd and work release", () => {
  function chain(dir: string, event: string, body: Record<string, unknown>): { status: number | null; out: string } {
    const run = spawnSync(process.execPath, [cli, "chain", event], { cwd: dir, input: JSON.stringify(body), encoding: "utf8", env: { ...process.env, AI_ENG_NO_UPDATE_NOTICES: "1" } });
    return { status: run.status, out: `${run.stdout}${run.stderr}` };
  }
  const editBody = (dir: string, session: string) => ({ tool_name: "Edit", tool_input: { file_path: join(dir, "README.md"), old_string: "base", new_string: "next" }, cwd: dir, session_id: session, tool_use_id: `${session}-${Math.random()}` });

  test("a second session's edit runs, and only its own end removes its record", () => {
    const dir = repo();
    for (const session of ["session-a", "session-b"]) {
      expect(chain(dir, "PreToolUse", editBody(dir, session))).toEqual({ status: 0, out: "" });
      expect(readLease(dir)?.session).toBe(session);
    }
    expect(chain(dir, "SessionEnd", { session_id: "session-a", cwd: dir }).status).toBe(0);
    expect(readLease(dir)?.session).toBe("session-b");
    expect(chain(dir, "SessionEnd", { session_id: "session-b", cwd: dir }).status).toBe(0);
    expect(readLease(dir)).toBeNull();
  });

  test("ai-eng work release frees the folder by hand, and the lease never lands in the tree", () => {
    const dir = repo();
    chain(dir, "PreToolUse", editBody(dir, "session-a"));
    const released = spawnSync(process.execPath, [cli, "work", "release"], { cwd: dir, encoding: "utf8", env: { ...process.env, AI_ENG_NO_UPDATE_NOTICES: "1" } });
    expect(released.status).toBe(0);
    expect(released.stdout).toContain("released");
    expect(readLease(dir)).toBeNull();
    // The hold lives in the git directory: nothing in the tree, so nothing to commit by mistake.
    expect(existsSync(join(dir, ".git", "ai-eng"))).toBe(true);
    expect(git(dir, ["status", "--porcelain", "--untracked-files=all"])).not.toContain("lease");
  });
});
