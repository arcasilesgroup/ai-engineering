// Intent: the checks at the end of a turn go back to the agent that made the change, and hold
// nobody for good (approved plan for the small guard: no stop without an end). This spec owns
// the count that ends it; which findings there are belongs to settings-protected.spec.ts and
// architecture-rules.spec.ts.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runStopChecks } from "../src/guards/stop-checks.ts";
import type { GuardResult } from "../src/guards/result.ts";
import { runStopStage } from "../src/stages/stop.ts";

const STRICT = "[*.cs]\ndotnet_diagnostic.CA1000.severity = error\ndotnet_diagnostic.CA2000.severity = error\n";

let root: string;
let cache: string;
/** What the checks find in the weakened file. */
let finding: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ai-eng-stop-checks-")));
  cache = join(root, ".ai-engineering", "cache");
  setRule(STRICT);
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base");
  weaken("CA1000");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function git(...args: string[]): void {
  const run = spawnSync("git", args, { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(root, "no-config") } });
  expect(run.status, run.stderr.toString()).toBe(0);
}

function setRule(text: string): void {
  writeFileSync(join(root, ".editorconfig"), text);
}

/** Leaves `rule` below its committed severity. */
function weaken(rule: string): void {
  setRule(STRICT.replace(`${rule}.severity = error`, `${rule}.severity = none`));
  finding = runStopStage(root).problems.join("; ");
  expect(finding).toContain(rule);
}

const refusal = (): GuardResult => ({ deny: true, reason: `the checks at the end of this turn failed: ${finding}. Fix this before you finish.` });
const counterFile = (session: string): string => join(cache, "stop-checks", `${createHash("sha256").update(session).digest("hex")}.txt`);

function stop(session?: string): GuardResult {
  return runStopChecks({ tool_name: "", tool_input: {}, hook_event_name: "Stop", _event: "Stop", ...(session === undefined ? {} : { session_id: session }) }, root);
}

/** What the guard says on stderr while `act` runs. */
function said(act: () => void): string[] {
  const lines: string[] = [];
  const spy = spyOn(process.stderr, "write").mockImplementation(((chunk: string) => lines.push(chunk) > 0) as never);
  try {
    act();
  } finally {
    spy.mockRestore();
  }
  return lines;
}

/** False where the platform lets nobody but an administrator create a link (Windows). */
function canLink(target: string, path: string, type?: "dir"): boolean {
  try {
    symlinkSync(target, path, type);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    return false;
  }
}

describe("the count of refused turns", () => {
  test("after three refusals of one finding the turn ends, warned once; another finding counts again", () => {
    for (let refused = 1; refused <= 3; refused += 1) expect(stop("a")).toEqual(refusal());
    const lines = said(() => {
      expect(stop("a")).toBeUndefined();
      expect(stop("a")).toBeUndefined();
    });
    expect(lines).toEqual([`[ai-eng] stop-checks: warning: the turn ended after 3 refusals with this still open: ${finding}\n`]);
    weaken("CA2000");
    expect(stop("a")).toEqual(refusal());
  });

  test("each session has its own private count, which goes once the checks pass", () => {
    for (let refused = 1; refused <= 3; refused += 1) stop("a");
    expect(stop("b")).toEqual(refusal());
    expect(readFileSync(counterFile("a"), "utf8")).toBe(`3\n${finding}`);
    expect(readFileSync(counterFile("b"), "utf8")).toBe(`1\n${finding}`);
    // Windows keeps no owner, group or other bits.
    if (process.platform !== "win32") expect(statSync(counterFile("a")).mode & 0o777).toBe(0o600);
    setRule(STRICT);
    expect(stop("a")).toBeUndefined();
    expect(existsSync(counterFile("a"))).toBe(false);
    expect(existsSync(counterFile("b"))).toBe(true);
  });

  test("a session name is trimmed, and a missing or blank one shares one count", () => {
    for (const session of [" padded ", "padded", "padded"]) expect(stop(session)).toEqual(refusal());
    for (const session of [undefined, "", "   "]) expect(stop(session)).toEqual(refusal());
    said(() => {
      expect(stop("padded")).toBeUndefined();
      expect(stop("unknown")).toBeUndefined();
    });
  });

  test("a stored value that is no count of this finding starts again at one", () => {
    mkdirSync(dirname(counterFile("a")), { recursive: true });
    for (const stored of [`abc\n${finding}`, `-5\n${finding}`, `0\n${finding}`, `1.5\n${finding}`, "3", "3\nanother finding"]) {
      writeFileSync(counterFile("a"), stored);
      expect(stop("a"), stored).toEqual(refusal());
      expect(readFileSync(counterFile("a"), "utf8"), stored).toBe(`1\n${finding}`);
    }
  });
});

// Without a count the same finding could hold the turn forever, so it is said and the turn ends.
describe("a count that cannot be kept", () => {
  const unkept = (why: string): string => `[ai-eng] stop-checks: warning: ${finding} (not returned to the agent: ${why})\n`;

  test("a file where the folder belongs ends the turn with a warning", () => {
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, "mine");
    expect(said(() => expect(stop("a")).toBeUndefined())).toEqual([unkept(`${cache} is not a real directory`)]);
    expect(readFileSync(cache, "utf8")).toBe("mine");
  });

  test("a linked folder is not followed", () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    mkdirSync(dirname(cache), { recursive: true });
    if (!canLink(elsewhere, cache, "dir")) return;
    expect(said(() => expect(stop("a")).toBeUndefined())).toEqual([unkept(`${cache} is not a real directory`)]);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  test("a folder or a link where the count belongs is not followed", () => {
    mkdirSync(counterFile("a"), { recursive: true });
    expect(said(() => expect(stop("a")).toBeUndefined())).toEqual([unkept(`${counterFile("a")} is not a regular file`)]);
    const theirs = join(root, "theirs.txt");
    writeFileSync(theirs, "mine");
    if (!canLink(theirs, counterFile("b"))) return;
    expect(said(() => expect(stop("b")).toBeUndefined())).toEqual([unkept(`${counterFile("b")} is not a regular file`)]);
    expect(readFileSync(theirs, "utf8")).toBe("mine");
  });
});
