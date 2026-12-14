// The Windows pull-request shards are a partition of the suite: every test file lands
// in exactly one of the four shards, a new file cannot fall between them, and a shard
// with nothing to run fails instead of passing green.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const PLATFORM_WORKFLOW = join(ROOT, ".github", "workflows", "platforms.yml");

type Step = { name?: string; env?: Record<string, unknown>; run?: string };
type Job = { name?: string; if?: string; needs?: string | string[]; strategy?: { matrix?: { shard?: string } }; steps?: Step[] };
type Workflow = { jobs?: Record<string, Job> };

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
});

describe("platforms workflow", () => {
  const workflow = Bun.YAML.parse(readFileSync(PLATFORM_WORKFLOW, "utf8")) as Workflow;
  const windowsJob = workflow.jobs?.["windows"];
  const prGate = workflow.jobs?.["windows-shards-gate"];

  test("splits Windows into four shards on pull requests and keeps the serial run otherwise", () => {
    expect(windowsJob).toBeDefined();
    const shardMatrix = windowsJob?.strategy?.matrix?.shard ?? "";
    expect(shardMatrix).toContain("[1, 2, 3, 4]");
    expect(shardMatrix).toContain("[0]");

    const commands = (windowsJob?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(commands).toContain(`bun scripts/test-shard.ts "$SHARD" ${SHARD_COUNT}`);
    expect(commands).toContain("bun test --parallel=1 --timeout 15000");
  });

  test("the pull-request fan-in carries the required Windows check name", () => {
    expect(prGate?.name).toContain("pull_request");
    expect(prGate?.name).toContain("'init-doctor-uninstall (windows-latest)'");
    expect(prGate?.if).toContain("always()");
    expect(prGate?.needs).toContain("windows");
  });
});
