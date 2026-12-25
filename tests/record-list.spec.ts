// The weekly list of design 0.10 (DV62). Intent, the owner's answer of 2026-12-25:
// "A weekly list of missing records, never a block", in one place, with at most one
// open task for the whole list. The change is pull request 965 of this repository.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { incompleteChanges, ISSUE_TITLE, mergedChanges, writeList, type MergedChange } from "../scripts/record-list.ts";

const ROOT = join(import.meta.dir, "..");
const RECORD = "spec/tasks/GUARD-MISSES-ETC-AND-ETC-WRITES.json";
const CHANGE: MergedChange = {
  sha: "13d251e711c053a78d4e0a65f5deee3d5e7639ad",
  subject: "fix(guards): judge dotted system paths",
  branch: "inf/guard-misses-etc-and-etc-writes-26d4",
  files: [".changeset/dotted-system-paths.md", RECORD, "src/guards/policy.ts", "tests/policy-guard.spec.ts"],
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** This repository's own requirements and task records, copied where a test may edit them. */
function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-record-list-"));
  roots.push(root);
  cpSync(join(ROOT, "spec"), join(root, "spec"), { recursive: true });
  return root;
}

function commit(root: string, date: string, subject: string, files: readonly string[]): string {
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), `${subject}\n`, { flag: "a" });
  }
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Record Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Record Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_DATE: date,
  };
  const git = (args: readonly string[]): string => {
    const run = spawnSync("git", [...args], { cwd: root, env, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
    return run.stdout.trim();
  };
  git(["init", "-q", "-b", "main"]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", subject]);
  return git(["rev-parse", "HEAD"]);
}

function history(): { readonly root: string; readonly unrecorded: string; readonly release: string } {
  const root = checkout();
  commit(root, "2026-12-20T10:00:00Z", "chore: base", ["README.md"]);
  const unrecorded = commit(root, "2026-12-26T10:00:00Z", "fix: a change nobody recorded", ["src/one.ts"]);
  const release = commit(root, "2026-12-28T10:00:00Z", "chore: version packages", ["CHANGELOG.md"]);
  return { root, unrecorded, release };
}

/** Stands in for the GitHub CLI: answers the two reads and keeps every write. */
function gitHub(issues: readonly object[]) {
  const writes: (readonly string[])[] = [];
  const gh = (args: readonly string[]): string => {
    if (args[1] === "list") return JSON.stringify(args[0] === "issue" ? issues : []);
    writes.push(args);
    return "";
  };
  return { gh, writes };
}

describe("a merged change and its task record", () => {
  test("[REQ-TASK-001] a record that lists every changed file leaves nothing to list", () => {
    expect(incompleteChanges(ROOT, [CHANGE])).toEqual([]);
  });

  test("[REQ-TASK-001] a change with no record, or with a file its record omits, is listed with what is missing", () => {
    const unrecorded = { ...CHANGE, branch: "inf/no-record-0000", files: ["src/guards/policy.ts"] };
    const widened = { ...CHANGE, files: [...CHANGE.files, "src/cli.ts"] };

    expect(incompleteChanges(ROOT, [unrecorded, widened]).map((change) => change.missing)).toEqual([
      "no task record",
      "record GUARD-MISSES-ETC-AND-ETC-WRITES does not list src/cli.ts",
    ]);
  });

  test("[REQ-TASK-001] an existing record that lost a field is listed, not thrown on", () => {
    const root = checkout();
    const record = JSON.parse(readFileSync(join(root, RECORD), "utf8")) as Record<string, unknown>;
    writeFileSync(join(root, RECORD), JSON.stringify({ ...record, why: "", done_when: "" }));

    expect(incompleteChanges(root, [CHANGE]).map((change) => change.missing)).toEqual([
      "record GUARD-MISSES-ETC-AND-ETC-WRITES: why is empty, done_when is empty",
    ]);
  });

  test("[REQ-DEC-037] a release pull request is left out, and the same branch name from a person is not", () => {
    const { root, release } = history();
    const pullRequest = {
      headRefName: "changeset-release/main",
      isCrossRepository: false,
      mergeCommit: { oid: release },
    };
    const listed = (login: string) =>
      mergedChanges(root, "2026-12-25T00:00:00Z", [{ ...pullRequest, author: { login } }]).map((change) => change.subject);

    expect(listed("app/github-actions")).toEqual(["fix: a change nobody recorded"]);
    expect(listed("someone")).toEqual(["chore: version packages", "fix: a change nobody recorded"]);
  });
});

describe("the one issue the weekly run keeps", () => {
  test("[REQ-DEC-037] the first run opens one issue for the whole list", () => {
    const { root, unrecorded } = history();
    const { gh, writes } = gitHub([]);

    const body = writeList(root, gh);

    expect(body).toContain("## Merged changes without a complete task record (2)");
    expect(body).toContain(`- ${unrecorded.slice(0, 8)} fix: a change nobody recorded: no task record`);
    expect(writes).toEqual([["issue", "create", "--title", ISSUE_TITLE, "--body", body]]);
  });

  test("[REQ-DEC-037] while an issue is open the run rewrites it and opens no second one", () => {
    const { root } = history();
    const { gh, writes } = gitHub([{ number: 7, title: ISSUE_TITLE, state: "OPEN", closedAt: null }]);

    const body = writeList(root, gh);

    expect(writes).toEqual([["issue", "edit", "7", "--body", body]]);
  });

  test("[REQ-DEC-037] closing the issue settles what it named: the next list starts from that moment", () => {
    const { root } = history();
    const { gh } = gitHub([{ number: 7, title: ISSUE_TITLE, state: "CLOSED", closedAt: "2026-12-27T00:00:00Z" }]);

    const body = writeList(root, gh);

    expect(body).toContain("## Merged changes without a complete task record (1)");
    expect(body).not.toContain("fix: a change nobody recorded");
  });
});
