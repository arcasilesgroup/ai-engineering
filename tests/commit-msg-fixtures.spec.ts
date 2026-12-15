// tests/commit-msg-fixtures.spec.ts — design 24.2 S11 (Conventional Commits 1.0.0)
// and 7.2 stage 3 / 11.2 `agents.provenance`: the commit-msg hook's fixture matrix over
// valid and invalid subjects, and the `Assisted-by: <harness>/<model>` trailer.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitMsg } from "../src/floor/index.ts";

const scratchRoots: string[] = [];

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function messageFile(content: string): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-commit-msg-matrix-"));
  scratchRoots.push(root);
  const path = join(root, "COMMIT_EDITMSG");
  writeFileSync(path, content);
  return path;
}

function repoWithCommentConfig(key: string, value: string): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-commit-msg-repo-"));
  scratchRoots.push(root);
  const init = spawnSync("git", ["init", "-q"], { cwd: root, encoding: "utf8" });
  if (init.status !== 0) throw new Error(`git init failed: ${init.stderr}`);
  const config = spawnSync("git", ["config", key, value], { cwd: root, encoding: "utf8" });
  if (config.status !== 0) throw new Error(`git config failed: ${config.stderr}`);
  return root;
}

const VALID_SUBJECTS = [
  "feat: add a check",
  "fix: correct a check",
  "docs: explain a check",
  "style: format a check",
  "refactor: split a check",
  "perf: speed up a check",
  "test: cover a check",
  "build: build a check",
  "ci: wire a check",
  "chore: update a check",
  "revert: revert a check",
  "feat(floor): validate trailers",
  "fix(a/b_c.d-e): allow the scope grammar",
  "feat(api)!: break the contract",
  "revert!: drop the old shape",
] as const;

const INVALID_SUBJECTS = [
  { label: "subject without a type", subject: "add a feature" },
  { label: "unknown type", subject: "feature: add a feature" },
  { label: "uppercase type", subject: "Feat: uppercase type" },
  { label: "missing colon", subject: "feat add a feature" },
  { label: "missing space after colon", subject: "feat:no space" },
  { label: "empty scope", subject: "feat(): empty scope" },
  { label: "uppercase scope", subject: "feat(Scope): uppercase scope" },
  { label: "space before the breaking mark", subject: "feat !: space before bang" },
  { label: "space before the colon", subject: "feat : space before colon" },
  { label: "empty description", subject: "feat:" },
  { label: "no type before the colon", subject: ": no type" },
] as const;

describe("commit-msg fixture matrix — Conventional Commits 1.0.0", () => {
  for (const subject of VALID_SUBJECTS) {
    test(`accepts a valid subject: ${subject}`, () => {
      const path = messageFile(`${subject}\n\nWhy it changed.\n`);

      expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
      expect(readFileSync(path, "utf8")).toBe(`${subject}\n\nWhy it changed.\n\nReceipt-Id: abc12345\n`);
    });
  }

  for (const { label, subject } of INVALID_SUBJECTS) {
    test(`refuses an invalid subject (${label}): ${subject}`, () => {
      const before = `${subject}\n\nWhy it changed.\n`;
      const path = messageFile(before);

      const result = commitMsg(path, "abc12345");

      expect(result.ok).toBe(false);
      expect(result.lines[0]).toBe(
        `the message does not follow the Conventional Commits convention: "${subject.slice(0, 72)}"`,
      );
      expect(result.lines[1]).toBe("Format: type(scope): description");
      expect(readFileSync(path, "utf8")).toBe(before);
    });
  }

  test("a subject without a type fails even when the body carries a valid Breaking Change footer", () => {
    const before = "add a feature\n\nBREAKING CHANGE: the contract moved.\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message does not follow the Conventional Commits convention: "add a feature"');
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("a Conventional Commit with a BREAKING CHANGE footer passes", () => {
    const before = "feat(api): replace the response shape\n\nBREAKING CHANGE: clients read the new field.\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toContain("BREAKING CHANGE: clients read the new field.");
  });

  test("a 50-character subject passes and a 51-character one fails", () => {
    const atLimit = `feat(floor): ${"y".repeat(37)}`;
    const overLimit = `feat(floor): ${"y".repeat(38)}`;
    expect(atLimit.length).toBe(50);
    expect(overLimit.length).toBe(51);

    const passing = messageFile(`${atLimit}\n`);
    expect(commitMsg(passing, "abc12345")).toEqual({ ok: true, lines: [] });

    const refusing = messageFile(`${overLimit}\n`);
    const result = commitMsg(refusing, "abc12345");
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      `the message has a 51-character subject and the rule allows 50: "${overLimit}"`,
    );
  });
});

describe("commit-msg fixture matrix — the Assisted-by trailer", () => {
  test("a valid Assisted-by: <harness>/<model> trailer is preserved while Receipt-Id is appended", () => {
    const path = messageFile("feat(floor): record who assisted\n\nAssisted-by: claude-code/claude-opus-5-5\n");

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(true);
    expect(readFileSync(path, "utf8")).toBe(
      "feat(floor): record who assisted\n\nAssisted-by: claude-code/claude-opus-5-5\n\nReceipt-Id: abc12345\n",
    );
  });

  test("a message already carrying Assisted-by and Receipt-Id stays byte-identical", () => {
    const before =
      "fix: keep the provenance trailers\n\nAssisted-by: pi/deepseek-v4-flash\nReceipt-Id: deadbeef\n";
    const path = messageFile(before);

    const result = commitMsg(path, "newvalue");

    expect(result).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("one Assisted-by trailer per assisting harness is kept, and the last model is not dropped", () => {
    const before =
      "feat(floor): record two assisting harnesses\n\n"
      + "Assisted-by: claude-code/claude-opus-5-5\n"
      + "Assisted-by: pi/deepseek-v4-flash\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toBe(`${before}\nReceipt-Id: abc12345\n`);
  });

  test("a body line quoting the Assisted-by token is prose, not a trailer, and passes", () => {
    const before =
      "docs(floor): document the trailer\n\n"
      + "Write the trailer at column 0, like this:\n\n"
      + "Assisted-by: <harness>/<model>\n\n"
      + "It goes at the end of the message.\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toBe(`${before.trimEnd()}\n\nReceipt-Id: abc12345\n`);
  });

  test("a wrapped body line starting with the token does not fail the floor", () => {
    const before =
      "feat(floor): explain who assisted\n\n"
      + "The body wraps so a line reads\n"
      + "Assisted-by: claude-code/claude opus trailer\n"
      + "and the sentence continues.\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("a trailer in a different casing or spacing is still judged", () => {
    for (const trailer of ["assisted-by: claude-code/claude opus", "ASSISTED-BY: claude-code", "Assisted-by : no-slash"]) {
      const before = `fix: keep the casing honest\n\n${trailer}\n`;
      const path = messageFile(before);
      const result = commitMsg(path, "abc12345");
      expect({ trailer, ok: result.ok }).toEqual({ trailer, ok: false });
      expect(result.lines[0]).toBe(`the message has a malformed Assisted-by trailer: "${trailer}"`);
    }
  });

  test("a valid trailer keeps its shape whatever the token casing", () => {
    const before = "fix: record provenance\n\nassisted-by: claude-code/claude-opus-5-5\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toBe(`${before}\nReceipt-Id: abc12345\n`);
  });

  test("a malformed trailer above git's trailing comment lines is still refused", () => {
    const before =
      "feat(floor): keep provenance honest\n\n"
      + "Assisted-by: claude-code\n\n"
      + "# Please enter the commit message for your changes. Lines starting\n"
      + "# with '#' will be ignored, and an empty message aborts the commit.\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      'the message has a malformed Assisted-by trailer: "Assisted-by: claude-code"',
      "Format: Assisted-by: <harness>/<model>",
    ]);
  });

  test("a malformed trailer above a BREAKING CHANGE footer is still refused", () => {
    const before =
      "feat(floor): keep provenance honest\n\n"
      + "Assisted-by: claude-code\n"
      + "BREAKING CHANGE: the contract moved.\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message has a malformed Assisted-by trailer: "Assisted-by: claude-code"');
  });

  test("a malformed trailer without the post-colon space is still refused", () => {
    const before = "feat(floor): keep provenance honest\n\nAssisted-by:no-slash\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message has a malformed Assisted-by trailer: "Assisted-by:no-slash"');
  });

  test("a malformed trailer above git's scissors and verbose diff region is still refused", () => {
    const before =
      "feat(floor): keep provenance honest\n\n"
      + "Assisted-by: claude-code\n\n"
      + "# Please enter the commit message for your changes.\n"
      + "# ------------------------ >8 ------------------------\n"
      + "# Do not modify or remove the line above.\n"
      + "# Everything below it will be ignored.\n"
      + "diff --git a/one.txt b/one.txt\n"
      + "index 1234567..89abcde 100644\n"
      + "--- a/one.txt\n"
      + "+++ b/one.txt\n"
      + "@@ -0,0 +1 @@\n"
      + "+one\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message has a malformed Assisted-by trailer: "Assisted-by: claude-code"');
  });

  test("a malformed trailer above comment lines under a configured comment char is still refused", () => {
    const repo = repoWithCommentConfig("core.commentChar", ";");
    const before =
      "feat(floor): keep provenance honest\n\n"
      + "Assisted-by: claude-code\n\n"
      + "; Please enter the commit message for your changes.\n"
      + "; Lines starting with ';' will be ignored.\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345", [], repo);

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe('the message has a malformed Assisted-by trailer: "Assisted-by: claude-code"');
  });

  test("a valid trailer beside comment lines under a configured comment string passes", () => {
    const repo = repoWithCommentConfig("core.commentString", "//");
    const before =
      "feat(floor): record who assisted\n\n"
      + "Assisted-by: claude-code/claude-opus-5-5\n\n"
      + "// Please enter the commit message for your changes.\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345", [], repo)).toEqual({ ok: true, lines: [] });
  });

  const MALFORMED = [
    { label: "missing model", trailer: "Assisted-by: claude-code" },
    { label: "missing harness", trailer: "Assisted-by: /claude-opus-5-5" },
    { label: "trailing slash", trailer: "Assisted-by: claude-code/" },
    { label: "empty value", trailer: "Assisted-by:" },
    { label: "whitespace inside the pair", trailer: "Assisted-by: claude code/opus" },
    { label: "extra words", trailer: "Assisted-by: claude-code/claude-opus-5-5 extra" },
  ] as const;

  for (const { label, trailer } of MALFORMED) {
    test(`refuses a malformed Assisted-by trailer (${label}): ${trailer}`, () => {
      const before = `feat(floor): keep provenance honest\n\n${trailer}\n`;
      const path = messageFile(before);

      const result = commitMsg(path, "abc12345");

      expect(result.ok).toBe(false);
      expect(result.lines).toEqual([
        `the message has a malformed Assisted-by trailer: "${trailer}"`,
        "Format: Assisted-by: <harness>/<model>",
      ]);
      expect(readFileSync(path, "utf8")).toBe(before);
    });
  }

  test("the trailer grammar accepts digits, dots, colons and nested model names", () => {
    for (const value of [
      "claude-code/claude-opus-5-5",
      "codex/gpt-5.2-codex",
      "pi/deepseek-v4-flash",
      "local:runner/model:v1",
      "vendor/family/model",
    ]) {
      const before = `fix: accept ${value}\n\nAssisted-by: ${value}\n`;
      const path = messageFile(before);
      expect({ value, result: commitMsg(path, "abc12345") }).toEqual({ value, result: { ok: true, lines: [] } });
    }
  });
});
