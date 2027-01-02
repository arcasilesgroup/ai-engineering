// Intent: the guard's third stop, an overwrite of the main branch. A force push to main is
// refused however it is spelled, one whose branch only the run shows goes ahead with a note, and
// every other push runs without a word (approved plan for the small guard, question 1: "it
// runs, and the task notes it").

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMainBranch } from "../src/guards/main-branch.ts";
import type { GuardResult } from "../src/guards/result.ts";

const REFUSED = {
  deny: true,
  reason: "this force push would erase what others merged into the main branch. Push a branch of your own and open a pull request instead.",
} as const;
const NOTED = {
  review: true,
  deny: false,
  reason: "nothing here can tell which branch this force push lands on, because the line only computes it when it runs. Write the branch name out next time.",
  rule: { id: "unreadable-force-push", name: "unreadable force push", risk: 0.3 },
} as const;

let root: string;
/** A checkout with `main` checked out, and one with `feature/login`. */
let onMain: string;
let onFeature: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ai-eng-main-branch-"));
  onMain = join(root, "on-main");
  onFeature = join(root, "on-feature");
  for (const [checkout, branch] of [[onMain, "main"], [onFeature, "feature/login"]] as const) {
    mkdirSync(join(checkout, ".git"), { recursive: true });
    mkdirSync(join(checkout, "src"));
    writeFileSync(join(checkout, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    writeFileSync(join(checkout, "src", "app.ts"), "export const port = 3000;\n");
  }
  // A file that shares the branch's name: `git checkout main` still moves to the branch.
  writeFileSync(join(onFeature, "main"), "notes\n");
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

/** A path as a shell line carries it: unquoted Windows backslashes would be read as escapes. */
const slashed = (path: string): string => path.replaceAll("\\", "/");
const judge = (command: string, cwd: string): GuardResult =>
  runMainBranch({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd });

describe("a force push to main is refused", () => {
  test.each([
    "git push --force origin main",
    "git push -f",
    "git push origin +main",
    "git push --force-with-lease origin HEAD:main",
    "git push --force origin refs/heads/master",
    "git push --mirror backup",
    // git reads a unique prefix as the option, so the guard must too.
    "git push --force-w origin main",
    "git push --force-with-lease --no-force origin main",
    "git push --mirr backup",
    'git push -f origin "$(git branch --show-current)"',
    "git checkout src/app.ts && git push -f",
    "git push -f origin :",
    "git push origin +:",
    "git push -f origin 'refs/heads/*'",
    "bash -c 'git push --force origin main'",
  ])("%s", (command) => {
    expect(judge(command, onMain)).toEqual(REFUSED);
  });

  test("from a feature branch, once the line moves to main or names a checkout that is on it", () => {
    for (const command of [
      "git switch main && git push -f",
      "git switch -- main && git push -f",
      "git checkout main && git push -f",
      "git switch main && git switch feature/login && git switch - && git push -f",
      "git switch main && git switch --create fix && git checkout @{-1} && git push -f",
      `git -C "${slashed(onFeature)}" switch feature/login && git -C "${slashed(onMain)}" push -f`,
      `git --git-dir "${slashed(onMain)}/.git" push -f`,
      `git --git-dir="${slashed(onMain)}/.git" push -f`,
      `cd "${slashed(onMain)}" && git push -f`,
      "git push -f --al origin",
      "git push -f --branche origin",
      "git push -f --rep=origin main",
    ]) {
      expect(judge(command, onFeature), command).toEqual(REFUSED);
    }
  });
});

test("a force push whose branch only the run shows goes ahead with a note", () => {
  for (const command of [
    'git push -f origin "$BRANCH"',
    'git push -f origin "$(git branch --show-current):topic" "$(cat name)"',
    'cd "$WORK" && git push -f',
    // The branch before this one is in git's own history, not in the line.
    "git switch - && git push -f",
    "git checkout @{-1} && git push -f",
  ]) {
    expect(judge(command, onMain), command).toEqual(NOTED);
  }
});

test("any other push runs without a word", () => {
  for (const command of [
    "git push -f",
    "git push --force-with-lease origin HEAD",
    "git push origin main",
    "git switch main && git pull && git switch - && git rebase main && git push --force-with-lease",
    "git checkout main && git pull && git checkout @{-1} && git push -f",
  ]) {
    expect(judge(command, onFeature), command).toBeUndefined();
  }
  for (const command of [
    "git push origin main",
    "git push --force origin feature/login",
    "git push -f --tags",
    "git push -f --ta origin",
    "git push -f --no-force origin main",
    "git push --mirror --no-mirr origin main",
    "git switch -c fix origin/main && git push -f -u origin HEAD",
    "git switch --create fix origin/main && git push -f -u origin HEAD",
    'git commit -m "docs: never git push --force origin main"',
    "echo git push --force origin main",
  ]) {
    expect(judge(command, onMain), command).toBeUndefined();
  }
});
