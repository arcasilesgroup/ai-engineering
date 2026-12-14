// The Windows pull-request shards are a partition of the suite: every test file lands
// in exactly one of the four shards, a new file cannot fall between them, and a shard
// with nothing to run fails instead of passing green.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  discoverTestFiles,
  loadTimings,
  partitionTestFiles,
  SHARD_COUNT,
  shardTestFiles,
} from "../scripts/test-shard.ts";

const ROOT = resolve(import.meta.dir, "..");

function withTempSuite(files: string[], run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-test-shards-"));
  try {
    for (const file of files) {
      const path = join(root, file);
      mkdirSync(resolve(path, ".."), { recursive: true });
      writeFileSync(path, "");
    }
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("test shards", () => {
  test("the four shards together equal the current suite, with every file in one shard", () => {
    const files = discoverTestFiles(ROOT);
    expect(files).toContain("tests/arch.spec.ts");
    expect(files).toContain("tests/adversarial/chain.spec.ts");
    expect(files.length).toBeGreaterThan(100);

    const shards = partitionTestFiles(files, loadTimings(), SHARD_COUNT);
    expect(shards).toHaveLength(4);
    for (const shard of shards) expect(shard.length).toBeGreaterThan(0);

    const assigned = shards.flat();
    expect(new Set(assigned).size).toBe(assigned.length);
    expect([...assigned].sort()).toEqual([...files].sort());
  });

  test("a newly added test file lands in a shard instead of falling between them", () => {
    const added = ["tests/one.spec.ts", "tests/nested/two.test.ts", "tests/three_test.ts"];
    withTempSuite(added, (root) => {
      const assigned = partitionTestFiles(discoverTestFiles(root), {}, SHARD_COUNT).flat();
      expect(assigned.sort()).toEqual([...added].sort());
    });
  });

  test("a shard that selects no test file throws instead of passing green", () => {
    withTempSuite(["tests/one.spec.ts", "tests/two.spec.ts"], (root) => {
      expect(shardTestFiles(1, 4, root, {})).toHaveLength(1);
      expect(() => shardTestFiles(3, 4, root, {})).toThrow(/selected no test files/);
      expect(() => shardTestFiles(5, 4, root, {})).toThrow(/unknown shard/);
    });
  });

  test("the CLI emits ./-prefixed POSIX paths bun test matches as exact files", () => {
    const result = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "test-shard.ts"), "1", String(SHARD_COUNT)], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    const paths = result.stdout.toString().trim().split(/\r?\n/);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(path.startsWith("./")).toBe(true);
      expect(path).not.toContain("\\");
      expect(existsSync(join(ROOT, path))).toBe(true);
    }
  });
});
