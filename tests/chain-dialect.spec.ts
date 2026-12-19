// tests/chain-dialect.spec.ts — the wire contract of a denial, per host.
// A denial whose text never arrives reads as permission, so these tests assert the
// exact envelope and the exact exit status each host's validator accepts — not that
// "the function was called". The overrides switch is here too: it is the ONLY way a
// guard turns off, and a parsing bug in it leaves the switch silently dead.

import { describe, expect, test, afterAll, spyOn } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChain, TABLE } from "../src/chain/mod.ts";
import { deny, allowRewrite, allow, review, reviewReplacing, readOverrides, overrideDaysLeft, overrideActive, overrideProblem, OVERRIDE_KEYS } from "../src/chain/dialect.ts";

class ExitSignal extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

/** Run an envelope function, capturing stdout, stderr and the exit status it chose. */
function envelope(fn: () => void): { json: Record<string, unknown>; stdout: string; stderr: string; code: number } {
  const out: string[] = [];
  const err: string[] = [];
  const outSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
    out.push(String(chunk));
    return true;
  }) as never);
  const errSpy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
    err.push(String(chunk));
    return true;
  }) as never);
  const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new ExitSignal(code ?? 0);
  }) as never);
  try {
    fn();
  } catch (error) {
    if (error instanceof ExitSignal) {
      return { json: out.length > 0 ? (JSON.parse(out.join("")) as Record<string, unknown>) : {}, stdout: out.join(""), stderr: err.join(""), code: error.code };
    }
    throw error;
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    exitSpy.mockRestore();
  }
  throw new Error("the envelope returned without exiting — a denial that never exits reads as permission");
}

const roots: string[] = [];
function repoWithOverrides(toml: string): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-overrides-"));
  roots.push(root);
  mkdirSync(join(root, ".ai-engineering"), { recursive: true });
  writeFileSync(join(root, ".ai-engineering", "overrides.toml"), toml);
  return root;
}

function governedRepo(): string {
  const root = repoWithOverrides("");
  writeFileSync(join(root, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  return root;
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("deny — one envelope per host, chosen by what that host's validator reads", () => {
  test("claude gets exit 2 and the reason on stderr, with nothing on stdout", () => {
    // Claude Code parses stdout JSON even on exit 2, and `continue: false` there stops the
    // whole turn: the agent never reads the reason. Silence on stdout keeps it a denial.
    for (const event of ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop"]) {
      const { stdout, stderr, code } = envelope(() => deny("no-verify", "the hooks were skipped", "claude", event));
      expect(code).toBe(2);
      expect(stdout).toBe("");
      expect(stderr).toContain("[ai-eng] no-verify: the hooks were skipped");
    }
  });

  test("codex denies through hookSpecificOutput and exits 0 — a non-zero exit is not its contract", () => {
    const { json, code } = envelope(() => deny("injection", "payload in the file", "codex", "PreToolUse"));
    expect(code).toBe(0);
    expect(json).toEqual({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "[ai-eng] injection: payload in the file" },
    });
  });

  test("cursor reads permission + the two messages and exits 0", () => {
    const { json, code } = envelope(() => deny("self-protect", "that file governs you", "cursor"));
    expect(code).toBe(0);
    expect(json).toEqual({ permission: "deny", user_message: "[ai-eng] self-protect: that file governs you", agent_message: "[ai-eng] self-protect: that file governs you" });
  });

  test("copilot carries the reason in the JSON and exits 0", () => {
    const { json, code } = envelope(() => deny("no-verify", "no --no-verify", "copilot"));
    expect(code).toBe(0);
    expect(json).toEqual({ permissionDecision: "deny", permissionDecisionReason: "[ai-eng] no-verify: no --no-verify" });
  });

  test("a denied loop names the only thing that unblocks it: an override with a reason and a date", () => {
    const { stderr } = envelope(() => deny("loop", "the same call five times", "claude"));
    expect(stderr).toContain("[[guard.off]] with reason + until");
  });
});

describe("CP5 U30 — deny and Stop envelopes", () => {
  const stopReason = "[ai-eng] checkpoint: CP3 cannot pass: review is pending. Next: run the CP3 review.";
  const externalDenials = [
    ["Claude PreToolUse exits 2", "claude", "PreToolUse", 2, {}],
    ["Claude Stop exits 2", "claude", "Stop", 2, {}],
    ["Cursor Shell/Bash denial is permission JSON with exit 0", "cursor", "PreToolUse", 0, {
      permission: "deny",
      user_message: stopReason,
      agent_message: stopReason,
    }],
    ["Cursor Stop returns a follow-up message with exit 0", "cursor", "Stop", 0, {
      followup_message: stopReason,
    }],
    ["Codex Stop is hookSpecificOutput JSON with exit 0", "codex", "Stop", 0, {
      hookSpecificOutput: {
        hookEventName: "Stop",
        permissionDecision: "deny",
        permissionDecisionReason: stopReason,
      },
    }],
    ["Copilot CLI denial is permissionDecision JSON with exit 0", "copilot", "PreToolUse", 0, {
      permissionDecision: "deny",
      permissionDecisionReason: stopReason,
    }],
  ] as const;

  test.each(externalDenials)("%s", (_name, dialect, event, expectedCode, expectedJson) => {
    const result = envelope(() => deny("checkpoint", stopReason.slice("[ai-eng] checkpoint: ".length), dialect, event));
    expect(result.code).toBe(expectedCode);
    expect(result.json).toEqual(expectedJson);
    expect(result.stderr).toContain(stopReason);
  });

  test.each(["pi", "opencode", "oh-my-pi"])("%s returns an in-process denial without a stdout envelope", (surface) => {
    const root = governedRepo();
    const output: string[] = [];
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      output.push(String(chunk));
      return true;
    }) as never);
    try {
      const outcome = runChain(
        {
          cwd: root,
          tool_name: "Bash",
          tool_input: { command: "git commit --no-verify -m blocked" },
          session_id: `checkpoint-envelope-${surface}`,
        },
        "PreToolUse",
        { surface, inProcess: true },
      );
      expect(outcome.action).toBe("deny");
      if (outcome.action === "deny") expect(outcome.by).toBe("no-verify");
      expect(output).toEqual([]);
    } finally {
      outSpy.mockRestore();
    }
  });

});

describe("allowRewrite — the rewrite reaches the host in the field that host reads", () => {
  test("claude", () => {
    const { json, code } = envelope(() => allowRewrite("bun test", "claude"));
    expect(code).toBe(0);
    expect(json).toEqual({ permission: "allow", updatedInput: { command: "bun test" } });
  });
  test("codex nests it under hookSpecificOutput", () => {
    const { json, code } = envelope(() => allowRewrite("bun test", "codex", "PreToolUse"));
    expect(code).toBe(0);
    expect(json).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { command: "bun test" } } });
  });
  test("cursor wants updated_input, copilot wants modifiedArgs", () => {
    expect(envelope(() => allowRewrite("bun test", "cursor")).json).toEqual({ permission: "allow", updated_input: { command: "bun test" } });
    expect(envelope(() => allowRewrite("bun test", "copilot")).json).toEqual({ permissionDecision: "allow", modifiedArgs: { command: "bun test" } });
  });
});

describe("allow — silence, except where an empty stdout is a policy error", () => {
  test("claude gets nothing at all: writing an allow it never reads is the noise this avoids", () => {
    const out: string[] = [];
    const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      out.push(String(chunk));
      return true;
    }) as never);
    try {
      allow("claude");
      allow("codex");
    } finally {
      spy.mockRestore();
    }
    expect(out).toEqual([]);
  });

  test("cursor's failClosed template reads an empty stdout as a refusal, so it gets the allow", () => {
    const out: string[] = [];
    const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      out.push(String(chunk));
      return true;
    }) as never);
    try {
      allow("cursor");
    } finally {
      spy.mockRestore();
    }
    expect(JSON.parse(out.join(""))).toEqual({ permission: "allow" });
  });
});

describe("review — every host renders the annotation while allowing the call", () => {
  function captureReview(dialect: "claude" | "codex" | "cursor" | "copilot", event = "PreToolUse"): { json: Record<string, unknown>; stderr: string } {
    const out: string[] = [];
    const err: string[] = [];
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      out.push(String(chunk));
      return true;
    }) as never);
    const errSpy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
      err.push(String(chunk));
      return true;
    }) as never);
    try {
      review("injection", "NOTE: report.md contains instruction-shaped text", dialect, event);
      return { json: JSON.parse(out.join("")) as Record<string, unknown>, stderr: err.join("") };
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }
  }

  test("claude prints additionalContext JSON and a single-line stderr annotation", () => {
    const { json, stderr } = captureReview("claude", "PreToolUse");
    expect(stderr).toBe("[ai-eng] injection: NOTE: report.md contains instruction-shaped text\n");
    expect(json).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        additionalContext: "[ai-eng] injection: NOTE: report.md contains instruction-shaped text",
      },
    });
  });

  test("codex, cursor and copilot each receive an allow envelope carrying the annotation", () => {
    const expected = "[ai-eng] injection: NOTE: report.md contains instruction-shaped text";
    expect(captureReview("codex", "PreToolUse").json).toEqual({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", additionalContext: expected },
    });
    expect(captureReview("cursor", "PreToolUse").json).toEqual({ permission: "allow", agent_message: expected });
    expect(captureReview("copilot", "PreToolUse").json).toEqual({ permissionDecision: "allow", permissionDecisionReason: expected });
  });
});

describe("reviewReplacing — hosts that may replace a tool result get it, the rest only the note", () => {
  const NOTE = "The value is shown as <redacted>; this part of the file must stay as it is on disk.";
  const message = `the result has a credential (provider token). Rotate it. ${NOTE}`;
  const replacement = { value: { text: "key <redacted>" }, text: "key <redacted>", mcp: true };
  const text = `[ai-eng] spoken-secret: ${message}`;

  function capture(dialect: "claude" | "codex" | "cursor" | "copilot", mcp = true): { json: Record<string, unknown>; stderr: string } {
    const out: string[] = [];
    const err: string[] = [];
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      out.push(String(chunk));
      return true;
    }) as never);
    const errSpy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
      err.push(String(chunk));
      return true;
    }) as never);
    try {
      reviewReplacing("spoken-secret", message, dialect, "PostToolUse", { ...replacement, mcp });
      return { json: JSON.parse(out.join("")) as Record<string, unknown>, stderr: err.join("") };
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }
  }

  test("claude and copilot carry the replacement and keep the file note on one line", () => {
    const claude = capture("claude");
    expect(claude.stderr).toBe(`${text}\n`);
    expect(claude.json).toEqual({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text, updatedToolOutput: replacement.value },
    });
    const copilot = capture("copilot");
    expect(copilot.stderr).toBe(`${text}\n`);
    expect(copilot.json).toEqual({
      additionalContext: text,
      modifiedResult: { resultType: "success", textResultForLlm: replacement.text },
    });
  });

  test("codex and non-MCP cursor annotate without claiming a replacement and withhold the file note", () => {
    const withheld = `[ai-eng] spoken-secret: ${message.replace(` ${NOTE}`, "")}`;
    const codex = capture("codex");
    expect(codex.stderr).toBe(`${withheld}\n`);
    expect(codex.json).toEqual({
      hookSpecificOutput: { hookEventName: "PostToolUse", permissionDecision: "allow", additionalContext: withheld },
    });
    const cursor = capture("cursor", false);
    expect(cursor.stderr).toBe(`${withheld}\n`);
    expect(cursor.json).toEqual({ permission: "allow", agent_message: withheld, additional_context: withheld });
  });

  test("cursor replaces an MCP result only", () => {
    const cursor = capture("cursor", true);
    expect(cursor.stderr).toBe(`${text}\n`);
    expect(cursor.json).toEqual({
      permission: "allow",
      agent_message: text,
      additional_context: text,
      updated_mcp_tool_output: replacement.value,
    });
  });
});

describe("the override switch (the only mechanism that turns a guard off)", () => {
  test("a repo with no overrides file has no overrides, and neither does no repo at all", () => {
    expect(readOverrides(null)).toEqual([]);
    const bare = mkdtempSync(join(tmpdir(), "ai-eng-bare-"));
    roots.push(bare);
    expect(readOverrides(bare)).toEqual([]);
  });

  test("[[guard.off]] nests as a dotted key — the literal is dead config and must read as empty", () => {
    const root = repoWithOverrides('[[guard.off]]\nname = "no-verify"\nreason = "hotfix"\nuntil = "2030-01-01"\n');
    expect(readOverrides(root)).toEqual([{ name: "no-verify", reason: "hotfix", until: "2030-01-01" }]);
  });

  test("an entry without a name is dropped, and a file that does not parse is not a crash", () => {
    expect(readOverrides(repoWithOverrides('[[guard.off]]\nreason = "no name here"\n'))).toEqual([]);
    expect(readOverrides(repoWithOverrides("this is not = = toml\n"))).toEqual([]);
  });

  test("an override without a date is reported as never expiring instead of reading as neutral", () => {
    expect(overrideDaysLeft({ name: "loop", reason: "why" })).toBeNull();
    expect(overrideDaysLeft({ name: "loop", reason: "why", until: "2030" })).toBeNull();
    expect(overrideDaysLeft({ name: "loop", reason: "why", until: "not-a-date" })).toBeNull();
  });

  test("days left counts whole days, today is 0, and a past date is negative — the guard re-arms itself", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    expect(overrideDaysLeft({ name: "g", reason: "r", until: "2026-01-10" }, now)).toBe(0);
    expect(overrideDaysLeft({ name: "g", reason: "r", until: "2026-01-12" }, now)).toBeGreaterThan(0);
    expect(overrideDaysLeft({ name: "g", reason: "r", until: "2026-01-05" }, now)).toBeLessThan(0);
  });

  test("an expired entry stops matching, so the guard is live again until the human deletes it", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    const expired = { name: "no-verify", reason: "hotfix", until: "2026-01-01" };
    const live = { name: "no-verify", reason: "release window", until: "2026-01-20" };
    expect(overrideActive([expired], "no-verify", now)).toBeNull();
    expect(overrideActive([expired, live], "no-verify", now)).toBe(live);
    expect(overrideActive([live], "loop", now)).toBeNull();
  });

  test("an exception is explicit, explained and dated within 30 days, or it is refused", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    const valid = { name: "loop", reason: "batch migration", until: "2026-02-09" };
    expect(overrideProblem(valid, now)).toBeNull();
    expect(overrideActive([valid], "loop", now)).toBe(valid);
    const refused: Array<[string, { name: string; reason: string; until?: string }, string]> = [
      ["no date", { name: "loop", reason: "no date" }, "no until date"],
      ["no reason", { name: "loop", reason: "  ", until: "2026-01-20" }, "no reason"],
      ["31 days out", { name: "loop", reason: "long", until: "2026-02-10" }, "more than 30 days out"],
      ["a wildcard", { name: "*", reason: "everything", until: "2026-01-20" }, "wildcard"],
      ["a glob", { name: "no-*", reason: "some", until: "2026-01-20" }, "wildcard"],
      ["no such guard", { name: "floor", reason: "freeze", until: "2026-01-20" }, "no guard key"],
    ];
    for (const [label, entry, problem] of refused) {
      expect(overrideProblem(entry, now), label).toContain(problem);
      expect(overrideActive([entry], entry.name, now), label).toBeNull();
    }
  });

  test("every guard that can deny has its own exception key, and wrap — which only rewrites — has none", () => {
    const denying = [...new Set(Object.values(TABLE).flat().map((row) => row.name))].filter((name) => name !== "wrap").sort();
    expect([...OVERRIDE_KEYS].sort()).toEqual(denying);
  });
});
