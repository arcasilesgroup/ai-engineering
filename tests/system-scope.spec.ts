// Intent (one suite run per pull request): "a pull request that touches code for one system
// still runs that system's tests". scripts/system-scope.ts decides that for platforms.yml.
// The changed lines below are lines this repository's source carries.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changeSince, outputs, touchedSystems } from "../scripts/system-scope.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, args: string[]): void {
  const identity = ["-c", "user.name=scope", "-c", "user.email=scope@example.invalid", "-c", "commit.gpgsign=false"];
  const result = spawnSync("git", [...identity, ...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

/** A repository whose `base` tag is the pull request's base and whose head writes `files`. */
function branchWriting(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), "system-scope-"));
  roots.push(repo);
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "base"]);
  git(repo, ["tag", "base"]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "change"]);
  return repo;
}

describe("the systems a pull request runs", () => {
  test("a changed line that switches on a system runs that system", () => {
    const windows = branchWriting({ "src/install.ts": 'const isWindows = process.platform === "win32";\n' });
    const macos = branchWriting({ "src/install.ts": 'const isMac = process.platform === "darwin";\n' });
    expect(changeSince(windows, "base")).toEqual(["windows"]);
    expect(changeSince(macos, "base")).toEqual(["macos"]);
  });

  test("a system script runs its system by name, whatever its lines say", () => {
    expect(touchedSystems(["scripts/agy-hook-windows.ts"], ["+const marker = 1;"])).toEqual(["windows"]);
  });

  test("portable code and documents that only mention a system run none", () => {
    const repo = branchWriting({
      "src/cli.ts": "export const maxAttempts = 3;\n",
      "docs/cli.md": "On Windows, run it under powershell.\n",
    });
    expect(changeSince(repo, "base")).toEqual([]);
  });

  test("what the system runs are made of runs every system", () => {
    for (const path of [
      ".github/workflows/platforms.yml",
      ".github/workflows/first-install.yml",
      "scripts/first-install-probe.ts",
      "scripts/test-shard.ts",
      "scripts/proof-bare-folder.sh",
      "bun.lock",
    ]) {
      expect({ path, systems: touchedSystems([path], []) }).toEqual({ path, systems: ["windows", "macos"] });
    }
  });

  test("a base that cannot be read fails instead of reading as no change", () => {
    const repo = branchWriting({ "src/cli.ts": "export const maxAttempts = 3;\n" });
    expect(() => changeSince(repo, "no-such-base")).toThrow(/failed/);
  });

  test("a pull request runs Linux once and adds only what it touched; a night runs all", () => {
    expect(outputs([], true).split("\n")).toEqual([
      "unix=[]",
      "windows=false",
      'probes=["ubuntu-latest"]',
      'sources=["checkout"]',
    ]);
    expect(outputs(["windows", "macos"], false).split("\n")).toEqual([
      'unix=["ubuntu-latest","macos-latest"]',
      "windows=true",
      'probes=["ubuntu-latest","windows-latest","macos-latest"]',
      'sources=["checkout","published"]',
    ]);
  });
});
