// The requirement record of design 26.3, and the task record of design 25.1.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRequirements, requirementIssues, type RequirementRecord } from "../src/commands/traceability.ts";

const ROOT = join(import.meta.dir, "..");
const PATH_OR_GLOB = /^[A-Za-z0-9_.@*-]+(?:\/[A-Za-z0-9_.@*?-]+)*\/?$/;
const TASK_KEYS = [
  "id",
  "title",
  "milestone",
  "role",
  "why",
  "spec_ids",
  "inputs",
  "outputs",
  "acceptance",
  "depends_on",
  "done_when",
] as const;

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}

function isInRepository(entry: string): boolean {
  if (!entry.includes("*") && !entry.includes("?")) return existsSync(join(ROOT, entry));
  return Array.from(new Bun.Glob(entry).scanSync({ cwd: ROOT, onlyFiles: false })).length > 0;
}

test("[REQ-CONF-002] a requirement record has the fields section 26.3 names", () => {
  const loaded = loadRequirements(ROOT);
  expect(loaded.issues).toEqual([]);
  const first = loaded.requirements[0];
  expect(first).toBeDefined();
  if (!first) return;
  const broken: RequirementRecord = { ...first, statement: "" };
  expect(requirementIssues(broken, 0).some((issue) => issue.includes("statement"))).toBe(true);
});

test("[REQ-TASK-001] every task file matches the task record", () => {
  const requirementIds = new Set(loadRequirements(ROOT).requirements.map((requirement) => requirement.id));
  const directory = join(ROOT, "spec", "tasks");
  const names = readdirSync(directory).filter((name) => name.endsWith(".json"));
  const tasks = names.map((name) => {
    const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as Record<string, unknown>;
    return { name, value };
  });
  const ids = new Set(tasks.map((task) => task.value.id));

  for (const { name, value } of tasks) {
    expect(Object.keys(value).sort()).toEqual([...TASK_KEYS].sort());
    expect(name).toBe(`${value.id as string}.json`);
    expect(value.milestone).toBe((value.id as string).split("-")[0]);
    expect(value.role === "implementer" || value.role === "verifier").toBe(true);
    expect(typeof value.title).toBe("string");
    expect((value.title as string).trim().length).toBeGreaterThan(0);
    expect(typeof value.why).toBe("string");
    expect((value.why as string).trim().length).toBeGreaterThan(0);
    expect(typeof value.done_when).toBe("string");
    expect(isStringList(value.spec_ids)).toBe(true);
    expect(isStringList(value.acceptance)).toBe(true);
    expect((value.acceptance as string[]).length).toBeGreaterThan(0);
    expect(isStringList(value.depends_on)).toBe(true);
    for (const specId of value.spec_ids as string[]) expect(requirementIds.has(specId)).toBe(true);
    for (const dependency of value.depends_on as string[]) {
      expect(ids.has(dependency)).toBe(true);
      expect(dependency).not.toBe(value.id);
    }
    const inputs = value.inputs as Record<string, unknown>;
    const outputs = value.outputs as Record<string, unknown>;
    expect(isStringList(inputs.sections)).toBe(true);
    expect((inputs.sections as string[]).length).toBeGreaterThan(0);
    expect(isStringList(inputs.files) || (Array.isArray(inputs.files) && inputs.files.length === 0)).toBe(true);
    expect(isStringList(inputs.commands) || (Array.isArray(inputs.commands) && inputs.commands.length === 0)).toBe(true);
    expect(Array.isArray(outputs.files)).toBe(true);
    expect(Array.isArray(outputs.records)).toBe(true);
    for (const entry of inputs.files as string[]) {
      expect(entry).toMatch(PATH_OR_GLOB);
      expect(isInRepository(entry)).toBe(true);
    }
    for (const entry of outputs.files as string[]) expect(entry).toMatch(PATH_OR_GLOB);
  }
});
