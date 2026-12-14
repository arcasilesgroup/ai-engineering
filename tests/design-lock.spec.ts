// The design that landed in the repository is the design the lock names.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

test("[REQ-CONF-001] the design hash in spec/design.lock matches docs/v6/design.md", () => {
  const lock = JSON.parse(readFileSync(join(ROOT, "spec", "design.lock"), "utf8")) as {
    path: string;
    algorithm: string;
    sha256: string;
  };
  const bytes = readFileSync(join(ROOT, "docs", "v6", "design.md"));
  const digest = createHash("sha256").update(bytes).digest("hex");
  expect(lock).toEqual({ path: "docs/v6/design.md", algorithm: "sha256", sha256: digest });
});

test("[REQ-CONF-004] the repository carries the design, the lock, the requirements and the tasks", () => {
  expect(existsSync(join(ROOT, "docs", "v6", "design.md"))).toBe(true);
  expect(existsSync(join(ROOT, "spec", "design.lock"))).toBe(true);
  expect(existsSync(join(ROOT, "spec", "requirements.json"))).toBe(true);
  const tasks = readdirSync(join(ROOT, "spec", "tasks"));
  expect(tasks).toContain("V0-09.json");
});
