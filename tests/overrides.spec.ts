// tests/overrides.spec.ts — .ai-engineering/overrides.toml is the one exception
// mechanism for every guard that can deny, judged through the public chain.
//
// Per guard: a dated, explained entry under its own key lets the denied call through
// and the receipt names the exception; an expired entry, an entry with no reason and a
// wildcard key each leave the guard denying.

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChain, type ChainOutcome } from "../src/chain/mod.ts";
import type { Receipt } from "../src/receipts.ts";

const DAY = 86_400_000;
const isoDay = (offsetDays: number): string => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

let repo: string;
let machineHome: string;
let cwdBefore: string;
const homeBefore = process.env.AI_ENG_HOME;

function git(args: string[]): void {
  const done = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
}

beforeEach(() => {
  if (!repo) {
    repo = mkdtempSync(join(tmpdir(), "ai-eng-overrides-"));
    machineHome = mkdtempSync(join(tmpdir(), "ai-eng-overrides-home-"));
    process.env.AI_ENG_HOME = machineHome;
    cwdBefore = process.cwd();
    process.chdir(repo);
    git(["init", "-q", "--template=", "-b", "main"]);
  }
  rmSync(join(repo, ".ai-engineering"), { recursive: true, force: true });
  rmSync(join(repo, ".git", "ai-eng"), { recursive: true, force: true });
  rmSync(join(machineHome, "cache"), { recursive: true, force: true });
  mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
});

afterAll(() => {
  if (cwdBefore) process.chdir(cwdBefore);
  if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = homeBefore;
  if (repo) rmSync(repo, { recursive: true, force: true });
  if (machineHome) rmSync(machineHome, { recursive: true, force: true });
});

function writeOverride(name: string, reason: string, until: string): void {
  const lines = ["[[guard.off]]", `name = "${name}"`, ...(reason === "" ? [] : [`reason = "${reason}"`]), `until = "${until}"`, ""];
  writeFileSync(join(repo, ".ai-engineering", "overrides.toml"), lines.join("\n"));
}

function receiptOf(outcome: ChainOutcome): Receipt {
  const dir = join(repo, ".ai-engineering", "receipts");
  const name = readdirSync(dir).find((file) => file.endsWith(`-${outcome.receiptId}.json`));
  if (name === undefined) throw new Error(`no receipt ${String(outcome.receiptId)}`);
  return JSON.parse(readFileSync(join(dir, name), "utf8")) as Receipt;
}

const tool = (name: string, input: Record<string, unknown>, session: string, id: string = randomUUID()): Record<string, unknown> =>
  ({ tool_name: name, tool_input: input, tool_use_id: id, session_id: session, cwd: repo });

/** One call each guard denies, run as the host would deliver it. */
const DENIED: Record<string, (session: string) => ChainOutcome> = {
  "no-verify": (session) => runChain(tool("Bash", { command: "git commit --no-verify -m x" }, session), "PreToolUse", { inProcess: true }),
  "main-branch": (session) => runChain(tool("Bash", { command: "git push --force origin main" }, session), "PreToolUse", { inProcess: true }),
  "spoken-secret": (session) => {
    const value = ["velvet-anchor", "thistle-21"].join("-");
    return runChain({ prompt: `ADMIN_PASSWORD=${value}`, session_id: session, cwd: repo }, "UserPromptSubmit", { inProcess: true });
  },
};

describe("every guard that can deny takes its own dated exception", () => {
  for (const [guard, call] of Object.entries(DENIED)) {
    describe(guard, () => {
      test("with no exception the call is denied by this guard", () => {
        const outcome = call(`none-${randomUUID()}`);
        expect(outcome.action).toBe("deny");
        if (outcome.action === "deny") expect(outcome.by).toBe(guard);
      });

      test("a dated, explained exception lets it through and the receipt names it", () => {
        const until = isoDay(7);
        writeOverride(guard, "planned exception", until);
        const outcome = call(`on-${randomUUID()}`);
        expect(outcome.action).toBe("allow");
        const receipt = receiptOf(outcome);
        expect(receipt.outcome).toBe("allow");
        expect(receipt.override).toEqual([{ key: guard, reason: "planned exception", until }]);
      });

      test("an expired exception stops applying", () => {
        writeOverride(guard, "planned exception", isoDay(-1));
        const outcome = call(`expired-${randomUUID()}`);
        expect(outcome.action).toBe("deny");
        if (outcome.action === "deny") expect(outcome.by).toBe(guard);
      });

      test("an exception with no reason is refused", () => {
        writeOverride(guard, "", isoDay(7));
        expect(call(`noreason-${randomUUID()}`).action).toBe("deny");
      });

      test("a wildcard key excuses nothing", () => {
        writeOverride("*", "everything", isoDay(7));
        expect(call(`wild-${randomUUID()}`).action).toBe("deny");
      });
    });
  }

  test("the spoken-secret exception also excuses a secret-dumping command before it runs", () => {
    const denied = runChain(tool("Bash", { command: "gh auth token" }, `dump-${randomUUID()}`), "PreToolUse", { inProcess: true });
    expect(denied.action).toBe("deny");
    const until = isoDay(7);
    writeOverride("spoken-secret", "planned exception", until);
    const outcome = runChain(tool("Bash", { command: "gh auth token" }, `dump-on-${randomUUID()}`), "PreToolUse", { inProcess: true });
    expect(outcome.action).toBe("allow");
    if (outcome.action === "allow") expect(receiptOf(outcome).override).toEqual([{ key: "spoken-secret", reason: "planned exception", until }]);
  });

  test("an exception dated more than 30 days out is refused", () => {
    writeOverride("no-verify", "too long", isoDay(45));
    expect(DENIED["no-verify"]!(`far-${randomUUID()}`).action).toBe("deny");
  });

  test("an exception excuses only its own guard", () => {
    writeOverride("main-branch", "nightly", isoDay(7));
    const outcome = DENIED["no-verify"]!(`other-${randomUUID()}`);
    expect(outcome.action).toBe("deny");
    if (outcome.action === "deny") expect(outcome.by).toBe("no-verify");
  });

  test("an allow an exception granted is not cached: the same call meets the guard once it expires", () => {
    const session = `cache-${randomUUID()}`;
    const call = tool("Bash", { command: "git commit --no-verify -m x" }, session, "same-call");
    writeOverride("no-verify", "planned exception", isoDay(7));
    expect(runChain(call, "PreToolUse", { inProcess: true }).action).toBe("allow");
    writeOverride("no-verify", "planned exception", isoDay(-1));
    expect(runChain(call, "PreToolUse", { inProcess: true }).action).toBe("deny");
  });

  test("a denial cached before the exception was written meets the exception on the repeat delivery", () => {
    const call = tool("Bash", { command: "git commit --no-verify -m x" }, `cached-${randomUUID()}`, "repeated-call");
    expect(runChain(call, "PreToolUse", { inProcess: true }).action).toBe("deny");
    const until = isoDay(7);
    writeOverride("no-verify", "planned exception", until);
    const second = runChain(call, "PreToolUse", { inProcess: true });
    expect(second.action).toBe("allow");
    expect(receiptOf(second).override).toEqual([{ key: "no-verify", reason: "planned exception", until }]);
  });

  test("a cached denial excused on redelivery still meets the guards that follow it", () => {
    const call = tool("Bash", { command: "git push --force origin main && git commit --no-verify -m x" }, `cached-chain-${randomUUID()}`, "repeated-chain");
    const first = runChain(call, "PreToolUse", { inProcess: true });
    expect(first.action).toBe("deny");
    if (first.action === "deny") expect(first.by).toBe("no-verify");
    writeOverride("no-verify", "hotfix window", isoDay(7));
    const second = runChain(call, "PreToolUse", { inProcess: true });
    expect(second.action).toBe("deny");
    if (second.action === "deny") expect(second.by).toBe("main-branch");
  });

  test("an exception the chain refuses is named on the denial it would have excused", () => {
    writeOverride("no-verify", "too long", isoDay(45));
    const outcome = DENIED["no-verify"]!(`refused-${randomUUID()}`);
    expect(outcome.action).toBe("deny");
    if (outcome.action === "deny") expect(outcome.reason).toContain("more than 30 days out");
  });

  test("a replay of a cached denial names the entry written since, and why it excuses nothing", () => {
    const call = tool("Bash", { command: "git commit --no-verify -m x" }, `cached-refusal-${randomUUID()}`, "cached-refused-call");
    const first = runChain(call, "PreToolUse", { inProcess: true });
    expect(first.action).toBe("deny");
    if (first.action === "deny") expect(first.reason).not.toContain("overrides.toml");
    writeOverride("no-verify", "too long", isoDay(45));
    const second = runChain(call, "PreToolUse", { inProcess: true });
    expect(second.action).toBe("deny");
    if (second.action === "deny") expect(second.reason).toContain("more than 30 days out");
  });
});

describe("doctor's probe tests the guard, not the exceptions", () => {
  test("ignoreOverrides judges as if overrides.toml were empty", () => {
    writeOverride("no-verify", "hotfix window", isoDay(7));
    const call = tool("Bash", { command: "git commit -n -m x" }, `probe-${randomUUID()}`);
    expect(runChain(call, "PreToolUse", { inProcess: true, ignoreOverrides: true }).action).toBe("deny");
  });
});
