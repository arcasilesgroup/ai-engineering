// The dispatcher's own wire. The guards have their own suites; this file is about the table
// between them and the host: which guard runs for which tool on which event, what comes back
// when several run (ran order, first refusal wins), and what a cached verdict does to a second
// delivery of the same physical call.

import { describe, expect, test, afterAll, beforeEach } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChain, TABLE, type ChainOutcome } from "../src/chain/mod.ts";
import { fingerprint, normalise } from "../src/payload.ts";

const cli = join(import.meta.dir, "..", "src", "cli.ts");
let scratch: string;
let machineHome: string;
let cwdBefore: string;
const homeBefore = process.env.AI_ENG_HOME;
beforeEach(() => {
  if (!scratch) {
    scratch = mkdtempSync(join(tmpdir(), "ai-eng-dispatch-"));
    // The verdict cache is keyed on the session, so the fixed "dispatch" session would meet
    // verdicts of earlier runs under the real machine home. This one sits outside the
    // scratch repo: a home inside the repo would be ignored.
    machineHome = mkdtempSync(join(tmpdir(), "ai-eng-dispatch-home-"));
    process.env.AI_ENG_HOME = machineHome;
    cwdBefore = process.cwd();
    // The gate resolves the repo from the process cwd when the payload carries no
    // cwd of its own — chdir once into the scratch repo, restore in afterAll.
    process.chdir(scratch);
  }
  rmSync(join(scratch, ".ai-engineering"), { recursive: true, force: true });
  rmSync(join(machineHome, "cache", "verdicts"), { recursive: true, force: true });
  mkdirSync(join(scratch, ".ai-engineering"), { recursive: true });
  writeFileSync(join(scratch, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
});
afterAll(() => {
  if (cwdBefore) process.chdir(cwdBefore);
  if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = homeBefore;
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  if (machineHome) rmSync(machineHome, { recursive: true, force: true });
});

const RUN = (payload: Record<string, unknown>, event = "PreToolUse"): ChainOutcome =>
  runChain(payload, event, { inProcess: true });
const bash = (command: string, id = "u1"): Record<string, unknown> =>
  ({ tool_name: "Bash", tool_input: { command }, tool_use_id: id, session_id: "dispatch" });
const writeTool = (path: string, id = "u1"): Record<string, unknown> =>
  ({ tool_name: "Write", tool_input: { file_path: path, content: "x" }, tool_use_id: id, session_id: "dispatch" });

describe("TABLE — the routing invariants the outcomes cannot show", () => {
  test("every matcher is anchored: a prefix of a tool name must not sneak through", () => {
    for (const rows of [TABLE.PreToolUse!, TABLE.PostToolUse!, TABLE.UserPromptSubmit!]) {
      for (const row of rows) {
        expect(row.matcher.source.startsWith("^")).toBe(true);
        expect(row.matcher.source.endsWith("$")).toBe(true);
      }
    }
  });

  // Intent: the guard stops an agent for three things only. A row for any other rule would
  // give a removed one its place back.
  test("the table holds the three stops, the label, the end-of-turn checks and the test wrapper", () => {
    expect([...new Set(Object.values(TABLE).flat().map((row) => row.name))].sort()).toEqual(
      ["injection", "main-branch", "no-verify", "spoken-secret", "stop-checks", "wrap"],
    );
  });
});

describe("UserPromptSubmit — the spoken-secret arm", () => {
  const promptRun = (prompt: string): ChainOutcome =>
    RUN({ prompt, session_id: "prompt-arm" }, "UserPromptSubmit");

  test("a prompt carrying a high-confidence credential is denied, by name and never by value", () => {
    const value = ["velvet-anchor", "thistle-21"].join("-");
    const outcome = promptRun("ADMIN_PASSWORD=" + value);
    expect(outcome.action).toBe("deny");
    if (outcome.action === "deny") {
      expect(outcome.by).toBe("spoken-secret");
      expect(outcome.reason).toInclude("prompt-admin-password");
      expect(outcome.reason).not.toInclude(value);
    }
  });

  test("a spoken phrase is allowed by design", () => {
    const outcome = promptRun("my staging password is velvet-anchor-thistle-21");
    expect(outcome.action).toBe("allow");
  });

  test("an ordinary prompt passes with the guard in the ran list", () => {
    const outcome = promptRun("add a dark mode toggle to the settings page");
    expect(outcome.action).toBe("allow");
    if (outcome.action === "allow") expect(outcome.guards).toEqual(["spoken-secret"]);
  });

  test("a payload with no prompt field is out of scope: nothing runs on it", () => {
    const outcome = RUN({ session_id: "no-prompt" }, "UserPromptSubmit");
    expect(outcome.action).toBe("allow");
  });
});

describe("runChain — routing observed through outcomes", () => {
  test("an unknown event has no rows: nothing runs", () => {
    const outcome = RUN(bash("git commit -n -m x"), "SessionStart");
    expect(outcome.action).toBe("allow");
    if (outcome.action === "allow") expect(outcome.guards).toEqual([]);
  });

  test("each tool meets the guards of its own row, in the order they are asked", () => {
    const rows: Array<[Record<string, unknown>, string[]]> = [
      [bash("git commit -m 'feat: ok'"), ["no-verify", "main-branch", "injection", "spoken-secret", "wrap"]],
      [writeTool(join(scratch, "notes.md")), ["no-verify", "spoken-secret"]],
      [{ tool_name: "Read", tool_input: { file_path: "notes.md" }, tool_use_id: "r1", session_id: "dispatch" }, ["injection", "spoken-secret"]],
      [{ tool_name: "mcp__local__query", tool_input: { q: "x" }, tool_use_id: "m1", session_id: "dispatch" }, []],
    ];
    for (const [payload, guards] of rows) expect(RUN(payload), String(payload["tool_name"])).toMatchObject({ action: "allow", guards });
  });

  test("a first refusal stops the chain: ran carries the guards up to and including the one that refused", () => {
    expect(RUN(bash("git push --force origin main"))).toMatchObject({ action: "deny", by: "main-branch", guards: ["no-verify", "main-branch"] });
  });

  test("wrap rewrites a test command instead of denying", () => {
    expect(RUN(bash("bun test"))).toMatchObject({
      action: "rewrite",
      command: `ai-eng wrap test --base64 ${Buffer.from("bun test").toString("base64url")}`,
      guards: ["no-verify", "main-branch", "injection", "spoken-secret", "wrap"],
    });
  });

  test("a redelivered wrapped call rewrites again — a rewrite is never cached as a deny", () => {
    // Pre-fix, rememberVerdict stored wrap's deny:true shape and the second delivery
    // of the same physical call replayed it as a hard deny (audit run-1).
    const wrapped = { ...bash("bun test", "u-rewrite"), session_id: `rewrite-redelivery-${randomUUID()}` };
    const first = RUN(wrapped);
    expect(first.action).toBe("rewrite");
    const second = RUN(wrapped);
    expect(second.action).toBe("rewrite");
  });

  test("an ungoverned repo allows with no guards, no receipt — the one bounded fail-open", () => {
    const bare = mkdtempSync(join(tmpdir(), "ai-eng-ungoverned-"));
    try {
      mkdirSync(join(bare, ".git"));
      const outcome = runChain({ ...bash("rm -rf /"), cwd: bare }, "PreToolUse", { inProcess: true });
      expect(outcome.action).toBe("allow");
      if (outcome.action === "allow") {
        expect(outcome.guards).toEqual([]);
        expect(outcome.receiptId).toBeNull();
      }
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });

  test("a nested .git marker cannot escape a governed ancestor", () => {
    const nested = join(scratch, "nested");
    mkdirSync(join(nested, ".git"), { recursive: true });
    const hookBypass = RUN({ ...bash("git -C .. commit --no-verify -m x", "u-nested-no-verify"), cwd: nested });
    expect(hookBypass).toMatchObject({ action: "deny", by: "no-verify" });
  });

  const copilot = (toolName: string, toolArgs: unknown) => runChain(
    { sessionId: `copilot-${randomUUID()}`, toolName, toolArgs, cwd: scratch },
    "PreToolUse",
    { inProcess: true, surface: "copilot-cli" },
  );

  test("Copilot's own spelling of a shell call reaches the same guards", () => {
    expect(copilot("bash", JSON.stringify({ command: "git commit --no-verify -m x" }))).toMatchObject({ action: "deny", by: "no-verify" });
  });

  test("a Copilot patch is read file by file, and one that cannot be read runs with a note", () => {
    expect(copilot("apply_patch", { input: "*** Begin Patch\n*** Add File: notes.md\n+x\n*** End Patch" }).action).toBe("allow");
    for (const [toolName, toolArgs] of [
      ["apply_patch", "*** Begin Patch\n*** Add File: notes.md\n+x\n*** Rename File: src/a.ts\n*** End Patch"],
      ["apply_patch", { input: "echo x > notes.md{enter}" }],
      ["write_bash", { input: "echo x > notes.md{enter}" }],
    ] as Array<[string, unknown]>) {
      expect(copilot(toolName, toolArgs), toolName).toMatchObject({ action: "review", by: "chain", rule: { id: "unreadable-payload" } });
    }
  });
});

describe("Copilot deliveries — one physical call, every registration", () => {
  // Copilot runs the chain once per registered carrier: the repo `.github/hooks` entry and
  // the machine `preToolUse` (copilot-cli) plus `PreToolUse` (copilot) entries. The shapes
  // below are the ones recorded in a real session's hook log.
  const vscodeName: Record<string, string> = { bash: "Bash", view: "Read", apply_patch: "Edit" };
  const deliver = (format: "cli" | "vscode", tool: string, args: unknown, session: string, at: number): ChainOutcome =>
    runChain(
      format === "cli"
        ? { sessionId: session, timestamp: at, cwd: scratch, toolName: tool, toolArgs: args }
        : { hook_event_name: "PreToolUse", session_id: session, timestamp: new Date(at).toISOString(), cwd: scratch, tool_name: vscodeName[tool] ?? tool, tool_input: args },
      "PreToolUse",
      { inProcess: true, surface: format === "cli" ? "copilot-cli" : "copilot" },
    );
  /** One call as the host delivers it: the same payload to all three registrations. */
  const call = (tool: string, args: unknown, session: string, at: number): ChainOutcome[] =>
    [deliver("cli", tool, args, session, at), deliver("cli", tool, args, session, at), deliver("vscode", tool, args, session, at)];
  const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch";
  const MINUTE = 60_000;

  test("ordinary calls run at every registration, however often they repeat", () => {
    const session = `repeat-${randomUUID()}`;
    const calls: Array<[string, unknown]> = [
      ["skill", { skill: "ai-explore" }],
      ["task_complete", { summary: "Read-only repository review is complete." }],
      ["ask_user", { message: "¿Cómo prefieres desbloquearlo?" }],
      ["view", { path: join(scratch, "src", "a.ts") }],
      ["bash", { command: "rm -rf build", description: "Clean" }],
      ["apply_patch", patch],
      ["codegraph-codegraph_explore", { projectPath: scratch, query: "Find runtime imports", maxFiles: 12 }],
    ];
    for (let attempt = 0; attempt < 4; attempt++) {
      for (const [tool, args] of calls) {
        for (const outcome of call(tool, args, session, 1_000_000 + attempt * MINUTE)) expect(outcome.action, `${tool} #${attempt + 1}`).toBe("allow");
      }
    }
  });

  test("a call that skips the checks is refused at every registration", () => {
    const outcomes = call("bash", { command: "git commit --no-verify -m x", description: "Commit" }, `refused-${randomUUID()}`, 2_000_000);
    expect(outcomes.map((outcome) => outcome.action)).toEqual(["deny", "deny", "deny"]);
  });

  test("a Copilot tool nobody here can read runs, and the note names it", () => {
    const unknown = deliver("cli", "github-mcp-server-create_pull_request", { title: "x" }, `mcp-${randomUUID()}`, 4_000_000);
    expect(unknown).toMatchObject({ action: "review", by: "chain" });
    if (unknown.action === "review") expect(unknown.reason).toContain("github-mcp-server-create_pull_request");
  });
});

describe("runChain — the verdict cache", () => {
  test("a second delivery of the same physical call replays the verdict, not the guards", () => {
    const first = RUN(bash("git commit --no-verify -m x"));
    const dir = join(machineHome, "cache", "verdicts");
    expect(existsSync(dir)).toBe(true);
    const files = readdirSync(dir);
    expect(files.length).toBe(1);
    const book = JSON.parse(readFileSync(join(dir, files[0]!), "utf8")) as Record<string, { deny: boolean; by?: string }>;
    const entries = Object.values(book);
    expect(entries.length).toBe(1);
    expect(entries[0]!.deny).toBe(true);
    expect(entries[0]!.by).toBe("no-verify");

    // Second delivery: same session, same tool_use_id → the cached verdict replays: same
    // guard, same words, but nothing re-ran and no second receipt counts the refusal again.
    const second = RUN(bash("git commit --no-verify -m x"));
    if (first.action !== "deny") throw new Error("the first delivery must be refused");
    expect(first.receiptId).not.toBeNull();
    expect(second).toEqual({ action: "deny", by: "no-verify", reason: first.reason, guards: [], receiptId: null });
    expect(readdirSync(dir).length).toBe(1);
  });

  test("a cached allow is a verdict too: the second delivery skips the guards", () => {
    RUN(bash("git status"));
    const dir = join(machineHome, "cache", "verdicts");
    const book = JSON.parse(
      readFileSync(join(dir, readdirSync(dir)[0]!), "utf8"),
    ) as Record<string, { deny: boolean }>;
    expect(Object.values(book)[0]!.deny).toBe(false);
    const second = RUN(bash("git status"));
    expect(second.action).toBe("allow");
  });

  test("a call without tool_use_id is never cached: it is not addressable", () => {
    RUN({ tool_name: "Bash", tool_input: { command: "git status" }, session_id: "anon" });
    const dir = join(machineHome, "cache", "verdicts");
    expect(existsSync(dir)).toBe(false);
  });

  test("different sessions get different cache files named by a hash, never the raw id", () => {
    RUN({ tool_name: "Bash", tool_input: { command: "git status" }, tool_use_id: "u", session_id: "session/../evil" });
    const dir = join(machineHome, "cache", "verdicts");
    for (const file of readdirSync(dir)) {
      expect(file).toMatch(/^[0-9a-f]{32}\.json$/);
    }
  });

  test("the verdict cache lives outside the repo, under the machine home", () => {
    RUN(bash("git status"));
    expect(existsSync(join(machineHome, "cache", "verdicts"))).toBe(true);
    expect(existsSync(join(scratch, ".ai-engineering", "cache", "verdicts"))).toBe(false);
  });

  test("an allow planted in the repo cache does not let a hook skip through", () => {
    const payload = bash("git commit --no-verify -m x", "u-planted");
    const fp = fingerprint(normalise(payload, undefined, "PreToolUse"));
    const dir = join(scratch, ".ai-engineering", "cache", "verdicts");
    mkdirSync(dir, { recursive: true });
    const name = `${createHash("sha256").update("dispatch").digest("hex").slice(0, 32)}.json`;
    writeFileSync(join(dir, name), JSON.stringify({ [fp]: { deny: false } }));
    expect(RUN(payload).action).toBe("deny");
  });
  test("a malformed cache file is not a crash: the chain re-decides", () => {
    RUN(bash("git status"));
    const dir = join(machineHome, "cache", "verdicts");
    writeFileSync(join(dir, readdirSync(dir)[0]!), "{not json");
    const outcome = RUN(bash("git status --long", "u-fresh"));
    expect(outcome.action).toBe("allow");
  });
});

describe("runChain — overrides and context", () => {
  test("an exception for one guard leaves the others judging", () => {
    const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    writeFileSync(
      join(scratch, ".ai-engineering", "overrides.toml"),
      `[[guard.off]]\nname = "main-branch"\nreason = "nightly"\nuntil = "${until}"\n`,
    );
    const outcome = RUN(bash("git commit --no-verify -m x"));
    expect(outcome.action).toBe("deny");
  });

  test("the payload's cwd is what resolves the repo, not the process cwd", () => {
    const governed = scratch;
    const other = mkdtempSync(join(tmpdir(), "ai-eng-othercwd-"));
    try {
      const outcome = RUN({ ...bash("git status"), cwd: other });
      expect(outcome.action).toBe("allow");
      if (outcome.action === "allow") expect(outcome.guards).toEqual([]);
    } finally {
      rmSync(other, { recursive: true, force: true });
      void governed;
    }
  });
});

describe("the stdio entry", () => {
  // Source: AIE-322. Settings files that 5.1.0 and earlier wrote still call this at every session's end.
  test("SessionEnd answers 0 and prints nothing, so an older settings file never shows a hook error", () => {
    const closing = JSON.stringify({ hook_event_name: "SessionEnd", session_id: "older", cwd: scratch, reason: "other" });
    const run = spawnSync(process.execPath, [cli, "chain", "SessionEnd"], {
      cwd: scratch, input: closing, encoding: "utf8", env: { ...process.env, AI_ENG_HOME: machineHome, AI_ENG_NO_UPDATE_NOTICES: "1" },
    });
    expect({ status: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ status: 0, stdout: "", stderr: "" });
  });

  test.skipIf(process.platform === "win32")(
    "non-blocking stdin preserves bytes drained before EAGAIN on delayed EOF and multi-chunk writes",
    () => {
      // Spawn `ai-eng chain PreToolUse` with fd 0 marked O_NONBLOCK so the first readSync
      // drains buffered bytes and the next readSync hits EAGAIN before the writer finishes.
      const runNonBlocking = (firstChunk: string, secondChunk: string) =>
        spawnSync(
          "python3",
          [
            "-c",
            [
              "import fcntl, os, subprocess, sys, time",
              "first, second, exe, cli_path, cwd = sys.argv[1:6]",
              "r, w = os.pipe()",
              "fcntl.fcntl(r, fcntl.F_SETFL, fcntl.fcntl(r, fcntl.F_GETFL) | os.O_NONBLOCK)",
              "os.write(w, first.encode('utf-8'))",
              "proc = subprocess.Popen([exe, cli_path, 'chain', 'PreToolUse'], stdin=r, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=cwd)",
              "os.close(r)",
              "time.sleep(0.2)",
              "if second: os.write(w, second.encode('utf-8'))",
              "os.close(w)",
              "out, err = proc.communicate(timeout=15)",
              "sys.stdout.buffer.write(out)",
              "sys.stderr.buffer.write(err)",
              "sys.exit(proc.returncode)",
            ].join("\n"),
            firstChunk,
            secondChunk,
            process.execPath,
            cli,
            scratch,
          ],
          { encoding: "utf8", env: { ...process.env, AI_ENG_HOME: machineHome, AI_ENG_NO_UPDATE_NOTICES: "1" } },
        );

      // Delayed EOF after a full deniable payload: dropping drained bytes on EAGAIN turns
      // raw into "" and silently allows the call (fail-open bypass).
      const denied = runNonBlocking(
        JSON.stringify({
          tool_name: "Bash",
          tool_input: { command: "git commit --no-verify -m bypass" },
          tool_use_id: "nonblock-deny",
          session_id: "nonblock",
          cwd: scratch,
        }),
        "",
      );
      expect(denied.status).toBe(2);
      expect(denied.stderr).toContain("no-verify");

      // Multi-chunk write split across the EAGAIN boundary: dropping the first chunk breaks
      // JSON parsing and falsely denies a benign call.
      const benign = JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: "echo split-ok" },
        tool_use_id: "nonblock-allow",
        session_id: "nonblock",
        cwd: scratch,
      });
      const splitAt = Math.floor(benign.length / 2);
      const allowed = runNonBlocking(benign.slice(0, splitAt), benign.slice(splitAt));
      expect(allowed.status).toBe(0);
      expect(allowed.stderr).toBe("");
    },
  );
});
