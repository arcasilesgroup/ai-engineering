// tests/commit-msg-fixtures.spec.ts — design 24.2 S11 (Conventional Commits 1.0.0)
// and 7.2 stage 3 / 11.2 `agents.provenance`: the commit-msg hook's fixture matrix over
// valid and invalid subjects, and the `Assisted-by: <harness>/<model>` trailer.

import { afterEach, describe, expect, test } from "bun:test";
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
  "feature: add a feature",
  "skills: judge the screen",
] as const;

const INVALID_SUBJECTS = [
  { label: "subject without a type", subject: "add a feature" },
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
    test(`warns on an invalid subject (${label}): ${subject}`, () => {
      const before = `${subject}\n\nWhy it changed.\n`;
      const path = messageFile(before);

      const result = commitMsg(path, "abc12345");

      expect(result.ok).toBe(true);
      expect(result.lines[0]).toBe(
        `warning: the message does not follow the title format: "${subject.slice(0, 72)}"`,
      );
      expect(result.lines[1]).toBe("Format: <area>: <summary> or type(scope): description");
      expect(readFileSync(path, "utf8")).toBe(`${before}\nReceipt-Id: abc12345\n`);
    });
  }

  test("a subject without a type warns even when the body carries a valid Breaking Change footer", () => {
    const before = "add a feature\n\nBREAKING CHANGE: the contract moved.\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(true);
    expect(result.lines[0]).toBe('warning: the message does not follow the title format: "add a feature"');
    expect(readFileSync(path, "utf8")).toContain("Receipt-Id: abc12345");
  });

  test("a Conventional Commit with a BREAKING CHANGE footer passes", () => {
    const before = "feat(api): replace the response shape\n\nBREAKING CHANGE: clients read the new field.\n";
    const path = messageFile(before);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toContain("BREAKING CHANGE: clients read the new field.");
  });

  test("a 50-character subject passes and a 51-character one warns", () => {
    const atLimit = `feat(floor): ${"y".repeat(37)}`;
    const overLimit = `feat(floor): ${"y".repeat(38)}`;
    expect(atLimit.length).toBe(50);
    expect(overLimit.length).toBe(51);

    const passing = messageFile(`${atLimit}\n`);
    expect(commitMsg(passing, "abc12345")).toEqual({ ok: true, lines: [] });

    const warning = messageFile(`${overLimit}\n`);
    const result = commitMsg(warning, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines[0]).toBe(
      `warning: the message has a 51-character subject and the rule allows 50: "${overLimit}"`,
    );
    expect(readFileSync(warning, "utf8")).toContain("Receipt-Id: abc12345");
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

  test("the Assisted-by key is case-insensitive and a final line needs no space after the colon", () => {
    const trailers = [
      "assisted-by: claude-code/claude-opus-5-5",
      "ASSISTED-BY: claude-code/claude-opus-5-5",
      "Assisted-by:claude-code/claude-opus-5-5",
      "assisted-by:codex/gpt-5",
    ];
    for (const trailer of trailers) {
      const path = messageFile(`feat(floor): record who assisted\n\n${trailer}\n`);
      expect({ trailer, result: commitMsg(path, "abc12345") }).toEqual({
        trailer,
        result: { ok: true, lines: [] },
      });
    }
  });

  const MALFORMED_TRAILERS = [
    { label: "no model", trailer: "Assisted-by: claude-code" },
    { label: "space in the model", trailer: "Assisted-by: claude-code/claude opus-5-5" },
    { label: "space in the harness", trailer: "Assisted-by: claude code/claude-opus-5-5" },
    { label: "empty harness", trailer: "Assisted-by: /claude-opus-5-5" },
    { label: "empty model", trailer: "Assisted-by: claude-code/" },
    { label: "empty trailer", trailer: "Assisted-by:" },
  ] as const;

  for (const { label, trailer } of MALFORMED_TRAILERS) {
    test(`refuses a malformed Assisted-by footer (${label}): ${trailer}`, () => {
      const before = `feat(floor): record who assisted\n\n${trailer}\n`;
      const path = messageFile(before);

      const result = commitMsg(path, "abc12345");

      expect(result.ok).toBe(false);
      expect(result.lines[0]).toContain("malformed Assisted-by trailer");
      expect(result.lines[1]).toBe("Format: Assisted-by: <harness>/<model> (no spaces in the value)");
      expect(readFileSync(path, "utf8")).toBe(before);
    });
  }

  test("a quote or prose mention of Assisted-by in the body passes", () => {
    const content = [
      "feat(floor): document the trailer",
      "",
      'The grammar reads "Assisted-by: not a real trailer" in prose.',
      "",
      "> Assisted-by: still a quote with spaces",
      "",
    ].join("\n");
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("a malformed Assisted-by line in a body paragraph that is not the footer block passes", () => {
    const content = [
      "feat(floor): document the trailer",
      "",
      "Assisted-by: not a footer with spaces",
      "",
      "More prose after the example.",
      "",
    ].join("\n");
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("git comment lines are ignored, including a malformed Assisted-by inside one", () => {
    const content = [
      "# Please enter the commit message for your changes.",
      "feat(floor): ignore comments",
      "",
      "Assisted-by: claude-code/claude-opus-5-5",
      "# Assisted-by: not a trailer, this is a comment",
      "",
    ].join("\n");
    const path = messageFile(content);

    const result = commitMsg(path, "abc12345");

    expect(result).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toContain("Assisted-by: claude-code/claude-opus-5-5");
    expect(readFileSync(path, "utf8").endsWith("Receipt-Id: abc12345\n")).toBe(true);
  });

  test("the scissors line and the diff below it are ignored", () => {
    const content = [
      "feat(floor): ignore the diff after the scissors",
      "",
      "# ------------------------ >8 ------------------------",
      "Assisted-by: not a trailer with spaces",
      "# Do not modify or remove the line above.",
      "diff --git a/file b/file",
      "--- a/file",
      "+++ b/file",
      "@@ -0,0 +1 @@",
      "+Assisted-by: not a trailer with spaces",
      "",
    ].join("\n");
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("a BREAKING CHANGE footer keeps the block, so a valid Assisted-by beside it passes", () => {
    const content = [
      "feat(api): replace the response shape",
      "",
      "BREAKING CHANGE: clients read the new field.",
      "Assisted-by: claude-code/claude-opus-5-5",
      "",
    ].join("\n");
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("a malformed Assisted-by after a BREAKING CHANGE footer is refused", () => {
    const before =
      "feat(api): replace the response shape\n\nBREAKING CHANGE: clients read the new field.\nAssisted-by: not a valid value\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("malformed Assisted-by trailer");
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("a token #value footer keeps the block, so a valid Assisted-by beside it passes", () => {
    const content = [
      "feat(floor): close the issue",
      "",
      "Closes #123",
      "Assisted-by: claude-code/claude-opus-5-5",
      "",
    ].join("\n");
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
  });

  test("a malformed Assisted-by after a token #value footer is refused", () => {
    const before = "feat(floor): close the issue\n\nCloses #123\nAssisted-by: not a valid value\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("malformed Assisted-by trailer");
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("a malformed Assisted-by in its own paragraph above Receipt-Id is refused", () => {
    const before =
      "feat(floor): record who assisted\n\nAssisted-by: claude-code/claude opus-5-5\n\nReceipt-Id: abc12345\n";
    const path = messageFile(before);

    const result = commitMsg(path, "abc12345");

    expect(result.ok).toBe(false);
    expect(result.lines[0]).toContain("malformed Assisted-by trailer");
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("a valid Assisted-by in its own paragraph above Receipt-Id passes", () => {
    const content =
      "feat(floor): record who assisted\n\nAssisted-by: claude-code/claude-opus-5-5\n\nReceipt-Id: abc12345\n";
    const path = messageFile(content);

    expect(commitMsg(path, "abc12345")).toEqual({ ok: true, lines: [] });
    expect(readFileSync(path, "utf8")).toBe(content);
  });
});
