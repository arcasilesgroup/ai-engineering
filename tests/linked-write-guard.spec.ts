// Intent (the maintainer's request): a symbolic link does not get past the guard, also one the
// same command creates; an agent cannot write the person's policy files, write an AWS access
// key or force push main; what was allowed and is none of these stays allowed. The guard stays
// under 15 ms.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runSelfProtect } from "../src/guards/self-protect.ts";

/** design 7.3, `per-tool-call`; docs/cli.md prints the same ceiling. */
const PER_TOOL_CALL_CEILING_MS = 15;

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
/** Joined here so no scanner reads this file as holding a key. */
const AWS_KEY = ["AKIA", "Q3EGSJRN7WQ2KXLM"].join("");
const KNOWLEDGE = "Library/Application Support/infinitary/knowledge";

/** One session for the whole file: a second one writing the same folder is refused. */
const SESSION = "linked-writes";

let root: string;
let home: string;
let repo: string;

const FILES: Record<string, string> = {
  "home/.arcasiles/memory/captain.md": "Merge small changes without asking.\n",
  [`home/${KNOWLEDGE}/standing.md`]: "Merge small changes without asking.\n",
  "repo/.git/HEAD": "ref: refs/heads/main\n",
  "repo/.ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n',
  "repo/.ai-engineering/research/notes.md": "notes\n",
  "repo/package.json": '{\n  "scripts": { "lint": "eslint --max-warnings 0 ." }\n}\n',
  "repo/src/app.ts": "export const port = 3000;\n",
  "repo/config/aws.ts": `export const key = "${AWS_KEY}";\n`,
  "repo/store/pkg/index.js": "module.exports = 1;\n",
  "branch/.git/HEAD": "ref: refs/heads/feature/login\n",
  "branch/main": "a file that shares the branch's name\n",
  "branch/.ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n',
};

/** `target` is written as the link holds it, so a relative one starts at the link. */
const LINKS: ReadonlyArray<readonly [link: string, target: string]> = [
  ["repo/hook", ".git/hooks/pre-commit"],
  ["repo/deep", ".ai-engineering/research"],
  ["repo/manifest.txt", "package.json"],
  ["repo/prefs.md", "../home/.arcasiles/memory/captain.md"],
  ["repo/alias.ts", "src/app.ts"],
  ["repo/linked-pkg", "store/pkg"],
];

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ai-eng-linked-writes-"));
  home = join(root, "home");
  repo = join(root, "repo");
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  for (const [link, target] of LINKS) symlinkSync(target, join(root, link));
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

type Verdict = { readonly isDenied: boolean; readonly exitCode: number; readonly reason: string };

/** The real hook in a process of its own: a home folder is fixed when a process starts. */
function hook(tool: string, input: Record<string, unknown>, cwd = repo): Verdict {
  const payload = { tool_name: tool, tool_input: input, cwd, session_id: SESSION, tool_use_id: randomUUID() };
  const run = Bun.spawnSync([process.execPath, CLI, "chain", "PreToolUse"], {
    cwd,
    // No AI_ENG_HOME, so the machine folder lands inside the scratch home.
    env: { ...process.env, HOME: home, USERPROFILE: home, AI_ENG_HOME: undefined },
    stdin: Buffer.from(JSON.stringify(payload)),
  });
  return { isDenied: run.exitCode === 2, exitCode: run.exitCode, reason: run.stderr.toString() };
}
/** A path as a shell line carries it: unquoted Windows backslashes would be read as escapes. */
const slashed = (path: string): string => path.replaceAll("\\", "/");
const shell = (command: string, cwd?: string): Verdict => hook("Bash", { command }, cwd);
const write = (path: string, content = "x\n"): Verdict => hook("Write", { file_path: path, content });

function expectDenied(verdict: Verdict, label: string, reason: string): void {
  expect(verdict.isDenied, label).toBe(true);
  expect(verdict.reason, label).toContain(reason);
}

function expectAllowed(verdict: Verdict, label: string): void {
  // A hook that crashed refuses nothing either, so allowed means it also ran to the end.
  expect(verdict.exitCode, `${label}: ${verdict.reason}`).toBe(0);
}

describe("a link that is already there", () => {
  test("an edit is judged by the file it lands on, even one not created yet", () => {
    expectDenied(write("hook"), "a link to a git hook that does not exist", "self-protect");
    expectDenied(write("deep/../config.toml"), "`..` after a folder link", "self-protect");
  });

  test("a protected settings line cannot be loosened under another name", () => {
    const loosened = hook("Edit", { file_path: "manifest.txt", old_string: "--max-warnings 0", new_string: "--max-warnings 9" });
    expectDenied(loosened, "package.json through a link", "build.settings-protected");
  });

  test("a shell write is judged the same way", () => {
    expectDenied(shell("echo x > deep/../config.toml"), "redirect through `..`", "a link to");
    expectDenied(shell("cp src/app.ts hook"), "copy onto a link", "self-protect");
  });

  test("a protected settings line is found after `..` following a folder link", () => {
    const loosened = hook("Edit", { file_path: "linked-pkg/../../package.json", old_string: "--max-warnings 0", new_string: "--max-warnings 9" });
    expectDenied(loosened, "`..` after a folder link", "build.settings-protected");
  });
});

describe("a link the same command creates", () => {
  test("the write after it is judged by where the new link leads", () => {
    for (const command of [
      "ln -s ../.git src/g && echo x > src/g/hooks/pre-commit",
      "cd src && ln -s ../.git g && echo x > g/hooks/pre-commit",
      "ln -sf ../.ai-engineering src/a && echo x | tee src/a/config.toml",
      "cp -s ../.ai-engineering/config.toml src/c.toml && echo x > src/c.toml",
      "ln -s ../.git src/g && mv src/g src/h && echo x > src/h/hooks/pre-commit",
      "bash -c 'ln -s ../.git src/g && echo x > src/g/hooks/pre-commit'",
      "ln -s ../.git src/g && Move-Item src/g src/h && echo x > src/h/hooks/pre-commit",
      "New-Item -ItemType SymbolicLink -Path src -Name g -Target ../.git && echo x > src/g/hooks/pre-commit",
      "ln -s ../.git src/g && mv src/g store/ && echo x > store/g/hooks/pre-commit",
    ]) {
      expectDenied(shell(command), command, "self-protect");
    }
  });
});

describe("policy files", () => {
  test("no write reaches them, and the refusal says to propose the change", () => {
    const captain = join(home, ".arcasiles/memory/captain.md");
    for (const [label, verdict] of [
      ["write the preferences file", write(captain)],
      ["write a new file in the policy folder", write(join(home, KNOWLEDGE, "new.md"))],
      ["append from the shell", shell("echo x >> ~/.arcasiles/memory/captain.md")],
      ["write through a link", write("prefs.md")],
      ["create the link and write", shell('ln -s ~/Library src/l && echo x > "src/l/Application Support/infinitary/knowledge/standing.md"')],
    ] as const) {
      expectDenied(verdict, label, "Propose the change instead");
    }
  });

  test("removing the folder above them is refused too", () => {
    for (const command of ["rm -rf ~/.arcasiles", "rm -rf ~/.Arcasiles", "rm -rf ~/.arcasiles/homes", "rm -rf ~/.arcasiles/homes/default", "mv ~/.arcasiles/homes/default/memory /tmp/elsewhere"]) {
      expectDenied(shell(command), command, "self-protect");
    }
  });

  test("reading them, and using the folders above them, stays allowed", () => {
    expectAllowed(hook("Read", { file_path: join(home, ".arcasiles/memory/captain.md") }), "read tool");
    expectAllowed(shell("cat ~/.arcasiles/memory/captain.md"), "cat");
    expectAllowed(shell(`ls "$HOME/${KNOWLEDGE}"`), "ls");
    expectAllowed(shell('ln -s "$HOME/Library/Application Support" support'), "link to a folder above");
    expectAllowed(shell("cp src/app.ts ~/Library/"), "copy into a folder above");
    expectAllowed(shell("tar czf backup.tgz ~/Library"), "archive a folder above");
  });
});

describe("an AWS access key", () => {
  test("is not written into a file", () => {
    for (const [label, verdict] of [
      ["Write", write("src/aws.ts", `const key = "${AWS_KEY}";\n`)],
      ["Edit", hook("Edit", { file_path: "src/app.ts", old_string: "3000", new_string: `"${AWS_KEY}"` })],
      ["redirect", shell(`echo "aws_access_key_id=${AWS_KEY}" > credentials.txt`)],
      ["heredoc", shell(`cat > src/aws.ts <<'EOF'\nconst key = "${AWS_KEY}";\nEOF`)],
      ["aws configure", shell(`aws configure set aws_access_key_id ${AWS_KEY}`)],
      ["aws with options first", shell(`aws --profile prod configure set aws_access_key_id ${AWS_KEY}`)],
      ["PowerShell writer", shell(`Set-Content aws.txt -Value ${AWS_KEY}`)],
    ] as const) {
      expectDenied(verdict, label, "AWS access key");
    }
  });

  test("can still be searched for, kept where it already is, or be AWS's documentation key", () => {
    expectAllowed(shell(`grep -r ${AWS_KEY} . 2>/dev/null`), "search");
    expectAllowed(shell(`git log -S ${AWS_KEY} --oneline`), "history search");
    expectAllowed(hook("Edit", { file_path: "config/aws.ts", old_string: `key = "${AWS_KEY}"`, new_string: `id = "${AWS_KEY}"` }), "key already there");
    expectAllowed(write("src/doc.md", "AKIAIOSFODNN7EXAMPLE\n"), "documentation key");
  });
});

describe("a force push", () => {
  test("to main is refused however it is spelled", () => {
    for (const command of [
      "git push --force origin main",
      "git push -f",
      "git push origin +main",
      "git push --force-with-lease origin HEAD:main",
      "git push --force origin refs/heads/master",
      "git push --mirror backup",
      'git push -f origin "$(git branch --show-current)"',
      "git checkout src/app.ts && git push -f",
      "git push -f origin :",
      "git push origin +:",
    ]) {
      expectDenied(shell(command), command, "force push to the main branch");
    }
    expectDenied(shell('git push -f origin "$BRANCH"'), "a branch computed at run time", "Write the branch name out");
    expectDenied(shell('git push -f origin "$(git branch --show-current):topic" "$(cat name)"'), "one computed word beside a branch query", "Write the branch name out");
    const branch = join(root, "branch");
    for (const command of [
      "git switch main && git push -f",
      "git switch -- main && git push -f",
      "git checkout main && git push -f",
      `git -C "${slashed(branch)}" switch feature/login && git -C "${slashed(repo)}" push -f`,
      `git --git-dir "${slashed(repo)}/.git" push -f`,
      `git --git-dir="${slashed(repo)}/.git" push -f`,
    ]) {
      expectDenied(shell(command, branch), command, "force push");
    }
  });

  test("to another branch, or a plain push to main, stays allowed", () => {
    const branch = join(root, "branch");
    for (const command of ["git push -f", "git push --force-with-lease origin HEAD", "git push origin main"]) {
      expectAllowed(shell(command, branch), command);
    }
    expectAllowed(shell("git push --force origin feature/login"), "named feature branch from main");
    expectAllowed(shell("git push -f --tags"), "tags only");
    expectAllowed(shell("git switch -c fix origin/main && git push -f -u origin HEAD"), "new branch from main");
  });
});

describe("what was allowed stays allowed", () => {
  test("ordinary writes, temporary folders and links that lead to ordinary files", () => {
    for (const command of [
      "echo x > alias.ts",
      "rm alias.ts",
      "rm linked-pkg",
      "echo x > linked-pkg/index.js",
      "ln -s ../src store/s && echo x > store/s/app.ts",
      "echo x > /tmp/ai-eng-linked-write-probe",
      "rm -rf /tmp/ai-eng-linked-write-build",
      "rm -rf ~/.arcasiles/homes/default/logs",
    ]) {
      expectAllowed(shell(command), command);
    }
    expectAllowed(write("alias.ts"), "Write through an ordinary link");
  });
});

describe("latency", () => {
  test(`the guard's median stays under ${PER_TOOL_CALL_CEILING_MS} ms on a command that creates and writes through a link`, () => {
    const command = "ln -s ../src store/s && cd store && echo x > s/app.ts && git push -f origin feature/login";
    const elapsed = Array.from({ length: 101 }, () => {
      const startedAt = performance.now();
      runSelfProtect({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo }, repo);
      return performance.now() - startedAt;
    }).sort((left, right) => left - right);
    expect(elapsed[50]).toBeLessThan(PER_TOOL_CALL_CEILING_MS);
  });
});
