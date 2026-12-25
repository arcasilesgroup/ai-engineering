#!/usr/bin/env bun
// scripts/system-scope.ts — which systems platforms.yml runs. With a pull request's base
// commit, only those whose code the change touches; with none (a night or a release), all.

import { spawnSync } from "node:child_process";

export type System = "windows" | "macos";

const SYSTEMS: System[] = ["windows", "macos"];

/** Where code lives. A sentence about Windows in a document runs nothing. */
const CODE_ROOTS = ["src", "bin", "scripts", "tests", "packages", "templates"];

/** What every system run is made of: its workflows, the scripts they call and the pinned
 *  versions. None has to name a system to change what a system runs. */
const SHARED_PATHS = new RegExp(
  [
    "^\\.github/workflows/(platforms|first-install)\\.yml$",
    "^scripts/(agy-hook-proof|first-install-probe|system-scope|test-shard)\\.ts$",
    "^scripts/proof-bare-folder\\.sh$",
    "^tests/fixtures/test-shards/",
    "^(package\\.json|bun\\.lock)$",
  ].join("|"),
);

const PATH_NAMES: Record<System, RegExp> = {
  windows: /windows|win32|powershell|\.ps1$|\.cmd$/i,
  macos: /macos|darwin/i,
};

/** A changed line that names a system switch. Prose words like "Windows" are left out. */
const LINE_MARKS: Record<System, RegExp> = {
  windows: /\bwin32\b|\bwindows-|powershell|pwsh|cmd\.exe|\.ps1\b|\.cmd\b/i,
  macos: /\bdarwin\b|\bmacos-/i,
};

export function touchedSystems(paths: string[], changedLines: string[]): System[] {
  if (paths.some((path) => SHARED_PATHS.test(path))) return [...SYSTEMS];
  const codePaths = paths.filter((path) => CODE_ROOTS.includes(path.split("/")[0] ?? ""));
  return SYSTEMS.filter(
    (system) =>
      codePaths.some((path) => PATH_NAMES[system].test(path)) ||
      changedLines.some((line) => LINE_MARKS[system].test(line)),
  );
}

function git(cwd: string, args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  // A diff that cannot be read must fail the run, never read as "nothing changed".
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

export function changeSince(cwd: string, base: string): System[] {
  const range = `${base}...HEAD`;
  const paths = git(cwd, ["diff", "--name-only", "--no-renames", range]).split("\n").filter(Boolean);
  const changedLines = git(cwd, ["diff", "--unified=0", "--no-renames", range, "--", ...CODE_ROOTS])
    .split("\n")
    .filter((line) => /^[+-](?![+-]{2} )/.test(line));
  return touchedSystems(paths, changedLines);
}

/** The step outputs platforms.yml reads. Linux's probe runs always: it is part of the one
 *  Linux run. The published-package rows report a baseline, so a pull request skips them. */
export function outputs(systems: System[], isPullRequest: boolean): string {
  const unix = [
    // check.yml already runs a pull request's Linux suite and bare-folder proof.
    ...(isPullRequest ? [] : ["ubuntu-latest"]),
    ...(systems.includes("macos") ? ["macos-latest"] : []),
  ];
  const probes = ["ubuntu-latest", ...systems.map((system) => `${system}-latest`)];
  const sources = isPullRequest ? ["checkout"] : ["checkout", "published"];
  return [
    `unix=${JSON.stringify(unix)}`,
    `windows=${systems.includes("windows")}`,
    `probes=${JSON.stringify(probes)}`,
    `sources=${JSON.stringify(sources)}`,
  ].join("\n");
}

if (import.meta.main) {
  const base = process.argv[2] ?? "";
  console.log(outputs(base ? changeSince(process.cwd(), base) : [...SYSTEMS], base !== ""));
}
