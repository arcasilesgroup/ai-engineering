// The 11 wrong stops and 7 wrong refusals from the 29 December 2026 choice to make
// the guard lighter. Values here are invented. A printed npm settings file still stops.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitMsg, subjectProblem } from "../src/floor/index.ts";
import { checkBash } from "../src/guards/no-verify.ts";
import { runSpokenSecret } from "../src/guards/spoken-secret.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-lighter-"));
  roots.push(root);
  return root;
}

function verdict(command: string, cwd: string): { deny: boolean; reason: string } {
  const result = runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd });
  if (result === undefined || !("deny" in result) || result.deny !== true) return { deny: false, reason: "" };
  return { deny: true, reason: result.reason };
}

describe("secret stop ignores masks, test values and a file that is only named", () => {
  test("an export of a key this line generated in a temporary home is allowed", () => {
    const command = "export GNUPGHOME=/tmp/ai-eng-gpg-fixture; gpg --batch --passphrase '' --quick-generate-key 'Fake <fake@example.invalid>' && gpg --export-secret-keys --armor";
    expect(verdict(command, scratch()).deny).toBe(false);
  });

  test("a pathspec that leaves .env out, and source that only names it, are allowed", () => {
    const root = scratch();
    const heredoc = ["python3 - <<'E'", "print(':(exclude,glob)**/.env*')", "print(':!.env')", "E"].join("\n");
    expect(verdict(heredoc, root).deny).toBe(false);
    // Quoted, so the parser keeps the exclusion path as one word. Unquoted, the colon splits it.
    expect(verdict("grep -n x -- ':(exclude,glob)**/.env*'", root).deny).toBe(false);
    expect(verdict("cat ':!.env'", root).deny).toBe(false);
  });

  test("a fixture environment file with an alphabet key and a short token is allowed", () => {
    const root = scratch();
    writeFileSync(join(root, ".env"), [
      "PORT=3000",
      "SIGNING_KEY=\"-----BEGIN PRIVATE KEY-----",
      "MIIabcdefghijklmnopqrstuvwxyz",
      "-----END PRIVATE KEY-----\"",
      "SHOP_API_TOKEN=Wd8Kr3Nz6Bq1Vf5T", // gitleaks:allow invented fixture, not a stored key
      "",
    ].join("\n"));
    const wrote = "printf '%s\\n' 'PORT=3000' 'SHOP_API_TOKEN=Wd8Kr3Nz6Bq1Vf5T' > .env; grep KEY .env"; // gitleaks:allow invented fixture
    expect(verdict(wrote, root).deny).toBe(false);
    expect(verdict("grep KEY .env", root).deny).toBe(false);
    expect(verdict("infinitary-task-axi progress --text 'old environment values stay hidden in .env'", root).deny).toBe(false);
  });

  test("a local placeholder file, a masked read and one harmless setting are allowed", () => {
    const root = scratch();
    writeFileSync(join(root, ".env.local"), [
      "DATABASE_URI=postgres://localhost/app",
      "PAYLOAD_SECRET=changeme-placeholder-value",
      "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
      "PAYLOAD_DISABLE_AUTORUN=1",
      "INFO_EMAIL=person@example.com",
      "",
    ].join("\n"));
    expect(verdict("cat .env.local", root).deny).toBe(false);
    expect(verdict("grep -n DATABASE .env.local | sed 's/=.*/=<redacted>/'", root).deny).toBe(false);
    expect(verdict("grep PAYLOAD_DISABLE_AUTORUN .env.local", root).deny).toBe(false);
  });

  test("naming the npm settings file, or printing it with values stripped, is allowed", () => {
    const root = scratch();
    expect(verdict("sed 's/=.*//' ~/.npmrc", root).deny).toBe(false);
    expect(verdict("grep -c compliance ~/.npmrc", root).deny).toBe(false);
    expect(verdict("find \"$HOME\" -name .npmrc -maxdepth 2", root).deny).toBe(false);
  });

  test("printing the npm settings file still stops", () => {
    const result = verdict("cat ~/.npmrc", scratch());
    expect(result.deny).toBe(true);
    expect(result.reason).toContain("npmrc");
  });

  test("a secret-shaped environment value still stops", () => {
    const root = scratch();
    writeFileSync(join(root, ".env"), "DB_PASSWORD=k3Jp9xQ2vB7mN4tR8wZ1\n"); // gitleaks:allow invented fixture
    expect(verdict("cat .env", root).deny).toBe(true);
  });
});

describe("a scratch repository does not skip this repository's hooks", () => {
  test("hooksPath on a repository this line creates is allowed", () => {
    const root = scratch();
    const literal = "( cd /tmp/ai-eng-scratch-demo/repo; git init -q; git -c user.name=t -c user.email=t@example.com -c core.hooksPath=/dev/null commit -qm base )";
    const named = "D=/tmp/ai-eng-scratch-demo; mkdir -p \"$D/repo\"; ( cd \"$D/repo\"; git init -q; git -c core.hooksPath=/dev/null commit -qm base )";
    expect(checkBash(literal, root)).toBeUndefined();
    expect(checkBash(named, root)).toBeUndefined();
  });

  test("hooksPath on this repository still stops", () => {
    const result = checkBash("git -c core.hooksPath=/dev/null commit -qm base", scratch());
    expect(result?.deny).toBe(true);
  });
});

describe("wrong commit wording warns, and the title format is accepted", () => {
  test("the six wording subjects are not refused", () => {
    const accepted = [
      "skills: judge the screen",
      "wip: tests",
      "backup: fix the step",
      "eval: apply example-node-web (6 defects)",
    ];
    for (const subject of accepted) {
      expect(subjectProblem(subject), subject).toBeNull();
      const path = join(scratch(), "COMMIT_EDITMSG");
      writeFileSync(path, `${subject}\n`);
      expect(commitMsg(path, "abc12345").ok, subject).toBe(true);
      expect(commitMsg(path, "abc12345").lines, subject).toEqual([]);
    }
    const longArea = `skills: ${"y".repeat(46)}`;
    expect(longArea.length).toBe(54);
    expect(subjectProblem(longArea)?.cause).toContain("54-character");
    const longConventional = "docs(readme): write how to publish, go back, repair and who is told";
    expect(Array.from(longConventional).length).toBe(67);
    expect(subjectProblem(longConventional)?.cause).toContain("67-character");
    const path = join(scratch(), "MSG");
    writeFileSync(path, `${longConventional}\n`);
    const result = commitMsg(path, "abc12345");
    expect(result.ok).toBe(true);
    expect(result.lines[0]).toContain("warning:");
  });

  test("the guard warns on a bad subject and stays quiet on the title format", () => {
    const root = scratch();
    const warned = checkBash("git commit -m 'just some words'", root);
    expect(warned?.deny).toBe(false);
    expect(warned && "reason" in warned ? warned.reason : "").toContain("warning:");
    expect(checkBash("git commit -m 'skills: judge the screen'", root)).toBeUndefined();
  });
});
