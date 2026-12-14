#!/usr/bin/env bun
// scripts/test-shard.ts — one time-balanced shard of the test suite, for the four
// Windows pull-request runners. The weights come from a Windows platforms log, so the
// slowest file on Windows (worktree-command.spec.ts) gets a shard of its own and the
// other three shards finish together. A shard that selects no file exits non-zero: an
// empty shard must fail, never pass as a green job.

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dir, "..");
export const SHARD_COUNT = 4;
const TIMINGS_PATH = join(REPO_ROOT, "tests", "fixtures", "test-shards", "windows-timings.json");
const DEFAULT_FILE_WEIGHT_MS = 6_000;
const TEST_FILE_NAME = /[._](?:test|spec)\.[cm]?[jt]sx?$/;

type Timings = { version: number; files: Record<string, number> };

/** Relative POSIX paths of every file Bun's default test discovery would load. */
export function discoverTestFiles(root: string = REPO_ROOT): string[] {
  const found: string[] = [];
  const visit = (folder: string, prefix: string): void => {
    const entries = readdirSync(folder, { withFileTypes: true }).sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
    for (const entry of entries) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        visit(join(folder, entry.name), relative);
        continue;
      }
      if (entry.isFile() && TEST_FILE_NAME.test(entry.name)) found.push(relative);
    }
  };
  visit(root, "");
  return found;
}

/** Per-file durations measured on windows-latest, in milliseconds. */
export function loadTimings(path: string = TIMINGS_PATH): Record<string, number> {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<Timings>;
  if (parsed.version !== 1 || parsed.files === undefined || typeof parsed.files !== "object") {
    throw new Error(`test-shard: ${path} must hold {"version":1,"files":{...}}`);
  }
  const files: Record<string, number> = {};
  for (const [file, weight] of Object.entries(parsed.files)) {
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
      throw new Error(`test-shard: ${path} has an invalid weight for ${file}`);
    }
    files[file] = weight;
  }
  return files;
}

/** Longest-processing-time-first: heaviest files first, each into the lightest shard. */
export function partitionTestFiles(
  files: string[],
  timings: Record<string, number> = {},
  shardCount: number = SHARD_COUNT,
): string[][] {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`test-shard: shard count must be a positive integer, got ${shardCount}`);
  }
  const shards: string[][] = Array.from({ length: shardCount }, () => []);
  const loads = Array.from({ length: shardCount }, () => 0);
  const weightOf = (file: string): number => timings[file] ?? DEFAULT_FILE_WEIGHT_MS;
  const heaviestFirst = [...files].sort((left, right) => {
    const difference = weightOf(right) - weightOf(left);
    if (difference !== 0) return difference;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  for (const file of heaviestFirst) {
    let lightest = 0;
    for (let index = 1; index < shardCount; index += 1) {
      if ((loads[index] ?? 0) < (loads[lightest] ?? 0)) lightest = index;
    }
    const shard = shards[lightest];
    if (shard === undefined) continue;
    shard.push(file);
    loads[lightest] = (loads[lightest] ?? 0) + weightOf(file);
  }
  return shards;
}

/** The files of one 1-based shard; an empty shard is a failure, not a green run. */
export function shardTestFiles(
  shardNumber: number,
  shardCount: number = SHARD_COUNT,
  root: string = REPO_ROOT,
  timings: Record<string, number> = loadTimings(),
): string[] {
  if (!Number.isInteger(shardNumber) || shardNumber < 1 || shardNumber > shardCount) {
    throw new Error(`test-shard: unknown shard ${shardNumber}/${shardCount}`);
  }
  const shards = partitionTestFiles(discoverTestFiles(root), timings, shardCount);
  const files = shards[shardNumber - 1] ?? [];
  if (files.length === 0) {
    throw new Error(`test-shard: shard ${shardNumber}/${shardCount} selected no test files`);
  }
  return files;
}

function parsePositiveInteger(text: string | undefined, label: string): number {
  if (text === undefined || !/^\d+$/.test(text)) {
    throw new Error(`test-shard: ${label} must be a positive integer`);
  }
  return Number.parseInt(text, 10);
}

function toCliPath(file: string): string {
  return process.platform === "win32" ? file.replaceAll("/", "\\") : file;
}

function main(args: string[]): number {
  try {
    const shardNumber = parsePositiveInteger(args[0], "shard");
    const shardCount = args[1] === undefined ? SHARD_COUNT : parsePositiveInteger(args[1], "shard count");
    for (const file of shardTestFiles(shardNumber, shardCount)) console.log(toCliPath(file));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
