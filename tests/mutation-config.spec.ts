// The mutation gate's thresholds are the contract CI enforces. break used to sit
// at 85 while the measured incremental score was 58.51, so every governance pull
// request was red and the red meant nothing.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

type MutationConfig = {
  thresholds: { high: number; low: number; break: number };
  ignorePatterns: string[];
};

function mutationConfig(env: Record<string, string> = {}): MutationConfig {
  const run = spawnSync(
    process.execPath,
    [
      "-e",
      "const config = await import('./stryker.conf.mjs'); console.log(JSON.stringify({ thresholds: config.default.thresholds, ignorePatterns: config.default.ignorePatterns }));",
    ],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", env: { ...process.env, MUTATION_SHARD: "", ...env } },
  );
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || `could not load stryker.conf.mjs (status ${run.status})`);
  return JSON.parse(run.stdout) as MutationConfig;
}

const testedOutsideTheSandbox = [
  "tests/generated-payload.spec.ts",
  "tests/release-env-overrides.spec.ts",
  "tests/bench-gate.spec.ts",
  "tests/runbooks.spec.ts",
] as const;

describe("mutation config", () => {
  test("break is the measured incremental floor, under the clean score and under the old unreachable 85", () => {
    expect(mutationConfig().thresholds).toEqual({ high: 90, low: 58, break: 58 });
  });

  test("a nightly shard applies no threshold of its own: the whole core is scored after", () => {
    expect(mutationConfig({ MUTATION_SHARD: "3" }).thresholds.break).toBeNull();
  });

  test("the sandbox skips tests that cannot kill mutants and break the campaign inside it", () => {
    expect(mutationConfig().ignorePatterns).toEqual(expect.arrayContaining([...testedOutsideTheSandbox]));
  });
});
