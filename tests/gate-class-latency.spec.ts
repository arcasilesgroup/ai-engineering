// Per-gate-class latency for `ai-eng doctor --json` (design 7.3, V0-10 Clause 9):
// nearest-rank percentiles, honest empty classes, and the JSON document's shape.
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctorMain, DOCTOR_JSON_SCHEMA } from "../src/commands/doctor.ts";
import { versionFile } from "../src/env.ts";
import {
  GATE_CLASS_IDS,
  gateClassLatencies,
  gateClassOf,
  nearestRank,
  type GateClassLatencyReport,
  type Receipt,
} from "../src/receipts.ts";
import { VERSION } from "../src/version.ts";

const temps: string[] = [];
const ORIGINAL_CWD = process.cwd();
const ORIGINAL_HOME = process.env.AI_ENG_HOME;

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  process.chdir(ORIGINAL_CWD);
  if (ORIGINAL_HOME === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = ORIGINAL_HOME;
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function receipt(event: string, latencyMs: number, overrides: Partial<Receipt> = {}): Receipt {
  return {
    schema: "urn:ai-eng:receipt:2",
    operation_id: "abcdef12",
    event,
    surface: "claude-code",
    tool: "Bash",
    guards: { ran: [], denied_by: null },
    latency_ms: latencyMs,
    outcome: "allow",
    ts: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

function writeReceipts(dir: string, receipts: unknown[]): void {
  mkdirSync(dir, { recursive: true });
  for (const [index, item] of receipts.entries()) {
    writeFileSync(join(dir, `2026-12-15T00-00-0${index}Z-PreToolUse-abcdef12.json`), JSON.stringify(item));
  }
}

describe("nearestRank", () => {
  test("empty list has no percentile", () => {
    expect(nearestRank([], 0.5)).toBeNull();
    expect(nearestRank([], 0.95)).toBeNull();
  });

  test("one sample is both p50 and p95", () => {
    expect(nearestRank([42], 0.5)).toBe(42);
    expect(nearestRank([42], 0.95)).toBe(42);
  });

  test("picks index floor(q * n), clamped to the last sample", () => {
    const five = [10, 20, 30, 40, 50];
    expect(nearestRank(five, 0.5)).toBe(30);
    expect(nearestRank(five, 0.95)).toBe(50);
    const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(nearestRank(ten, 0.5)).toBe(6);
    expect(nearestRank(ten, 0.95)).toBe(10);
    // Two samples: floor(0.5 * 2) = 1, the upper one — the formula the repo has always used.
    expect(nearestRank([7, 9], 0.5)).toBe(9);
  });
});

describe("gateClassOf", () => {
  test("maps every design 7.3 gate receipt to its class", () => {
    expect(gateClassOf({ event: "PreToolUse", surface: "claude-code" })).toBe("per-tool-call");
    expect(gateClassOf({ event: "PostToolUse", surface: "cursor" })).toBe("per-tool-call");
    expect(gateClassOf({ event: "UserPromptSubmit", surface: "claude-code" })).toBe("per-tool-call");
    expect(gateClassOf({ event: "SessionStart", surface: "claude-code" })).toBe("session-start");
    expect(gateClassOf({ event: "SessionEnd", surface: "claude-code" })).toBe("session-end");
    expect(gateClassOf({ event: "Stop", surface: "claude-code" })).toBe("stop");
    expect(gateClassOf({ event: "git-pre-commit", surface: "git" })).toBe("commit");
    expect(gateClassOf({ event: "git-commit-msg", surface: "git" })).toBe("commit");
    expect(gateClassOf({ event: "git-pre-push", surface: "git" })).toBe("push");
  });

  test("a wrapped runner, a dead event alias, and unknown events belong to no gate class", () => {
    expect(gateClassOf({ event: "PostToolUse", surface: "wrap" })).toBeNull();
    expect(gateClassOf({ event: "pre-commit", surface: "git" })).toBeNull();
    expect(gateClassOf({ event: "commit-msg", surface: "git" })).toBeNull();
    expect(gateClassOf({ event: "pre-push", surface: "git" })).toBeNull();
    expect(gateClassOf({ event: "SomethingElse", surface: "claude-code" })).toBeNull();
  });
});

describe("gateClassLatencies", () => {
  test("empty history keeps every class with explicit nulls", () => {
    const report = gateClassLatencies(tempDir("ai-eng-gate-empty-"));
    expect(report.receipts_read).toBe(0);
    expect(Object.keys(report.gate_classes)).toEqual([...GATE_CLASS_IDS]);
    for (const id of GATE_CLASS_IDS) {
      expect(report.gate_classes[id]).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
    }
  });

  test("no receipts folder at all reports the same nulls", () => {
    const report = gateClassLatencies(join(tempDir("ai-eng-gate-absent-"), "receipts"));
    expect(report.gate_classes["per-tool-call"]).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
  });

  test("computes nearest-rank p50 and p95 per class with the samples they came from", () => {
    const dir = tempDir("ai-eng-gate-stats-");
    writeReceipts(dir, [
      receipt("PreToolUse", 10),
      receipt("PreToolUse", 20),
      receipt("PreToolUse", 30),
      receipt("PostToolUse", 40),
      receipt("UserPromptSubmit", 50),
      receipt("SessionStart", 60),
      receipt("SessionEnd", 25),
      receipt("Stop", 72),
      receipt("Stop", 78),
      receipt("git-pre-commit", 90),
      receipt("git-commit-msg", 35),
      receipt("git-pre-push", 120),
    ]);
    const report = gateClassLatencies(dir);
    expect(report.receipts_read).toBe(12);
    expect(report.gate_classes["per-tool-call"]).toEqual({ samples: 5, p50_ms: 30, p95_ms: 50 });
    expect(report.gate_classes["session-start"]).toEqual({ samples: 1, p50_ms: 60, p95_ms: 60 });
    expect(report.gate_classes["session-end"]).toEqual({ samples: 1, p50_ms: 25, p95_ms: 25 });
    expect(report.gate_classes.stop).toEqual({ samples: 2, p50_ms: 78, p95_ms: 78 });
    expect(report.gate_classes.commit).toEqual({ samples: 2, p50_ms: 90, p95_ms: 90 });
    expect(report.gate_classes.push).toEqual({ samples: 1, p50_ms: 120, p95_ms: 120 });
    expect(Object.keys(report.gate_classes)).toEqual(["per-tool-call", "session-start", "session-end", "stop", "commit", "push"]);
  });

  test("doctor's synthetic probe, forged latencies, and non-gate receipts are not samples", () => {
    const dir = tempDir("ai-eng-gate-probe-");
    writeReceipts(dir, [
      receipt("PreToolUse", 1, { session_id: "doctor-1740000000000" }),
      receipt("PreToolUse", 40),
      receipt("PreToolUse", -5),
      { ...receipt("PreToolUse", 40), latency_ms: "fast" },
      { ...receipt("PreToolUse", 40), latency_ms: null },
      receipt("PostToolUse", 500, { surface: "wrap" }),
      receipt("SomethingElse", 70),
      null,
    ]);
    const report = gateClassLatencies(dir);
    expect(report.receipts_read).toBe(6);
    expect(report.gate_classes["per-tool-call"]).toEqual({ samples: 1, p50_ms: 40, p95_ms: 40 });
    expect(Object.keys(report.gate_classes)).toEqual(["per-tool-call", "session-start", "session-end", "stop", "commit", "push"]);
  });
});

type Run = { code: number; out: string };

async function doctorJson(cwd: string): Promise<Run> {
  const chunks: string[] = [];
  const stdout = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as never);
  try {
    const code = await doctorMain({ json: true, cwd });
    return { code, out: chunks.join("") };
  } finally {
    stdout.mockRestore();
  }
}

function governedSandbox(): string {
  const home = tempDir("ai-eng-gate-home-");
  const root = tempDir("ai-eng-gate-repo-");
  process.env.AI_ENG_HOME = home;
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  mkdirSync(join(root, ".ai-engineering"), { recursive: true });
  writeFileSync(join(root, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
  process.chdir(root);
  return root;
}

type DoctorDocument = {
  schema: string;
  version: string;
  generated_at: string;
  healthy: boolean;
  checks: { name: string; status: string; detail: string }[];
  receipts_read: number;
  gate_classes: GateClassLatencyReport["gate_classes"];
};

describe("ai-eng doctor --json", () => {
  test("prints one JSON document with per-gate-class latency and no TUI frame", async () => {
    const root = governedSandbox();
    writeReceipts(join(root, ".ai-engineering", "receipts"), [
      receipt("PreToolUse", 10),
      receipt("PreToolUse", 20),
      receipt("PreToolUse", 30),
      receipt("Stop", 72),
    ]);
    const run = await doctorJson(root);
    expect(run.out.trimStart().startsWith("{")).toBe(true);
    expect(run.out).not.toContain("doctor ·");
    const document = JSON.parse(run.out) as DoctorDocument;
    expect(document.schema).toBe(DOCTOR_JSON_SCHEMA);
    expect(document.version).toBe(VERSION);
    expect(Number.isNaN(Date.parse(document.generated_at))).toBe(false);
    expect(document.healthy).toBe(run.code === 0);
    expect(Array.isArray(document.checks)).toBe(true);
    expect(document.checks.every((c) => typeof c.name === "string" && typeof c.detail === "string")).toBe(true);
    expect(document.receipts_read).toBe(4);
    expect(Object.keys(document.gate_classes)).toEqual(["per-tool-call", "session-start", "session-end", "stop", "commit", "push"]);
    expect(document.gate_classes["per-tool-call"]).toEqual({ samples: 3, p50_ms: 20, p95_ms: 30 });
    expect(document.gate_classes.stop).toEqual({ samples: 1, p50_ms: 72, p95_ms: 72 });
    expect(document.gate_classes["session-start"]).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
    expect(document.gate_classes["session-end"]).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
    expect(document.gate_classes.push).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
  });

  test("empty receipt history prints the same structure with explicit nulls", async () => {
    const root = governedSandbox();
    const run = await doctorJson(root);
    const document = JSON.parse(run.out) as DoctorDocument;
    expect(document.schema).toBe(DOCTOR_JSON_SCHEMA);
    expect(document.receipts_read).toBe(0);
    expect(Object.keys(document.gate_classes)).toEqual(["per-tool-call", "session-start", "session-end", "stop", "commit", "push"]);
    for (const id of GATE_CLASS_IDS) {
      expect(document.gate_classes[id]).toEqual({ samples: 0, p50_ms: null, p95_ms: null });
    }
  });

  test("a pending update notice never follows the document on stdout", () => {
    const root = governedSandbox();
    writeFileSync(versionFile(), JSON.stringify({ version: VERSION, ts: Date.now() }));
    writeFileSync(join(root, ".ai-engineering", "ai-eng.lock"), "version = \"0.0.1\"\n\n[assets]\n");
    const cli = join(import.meta.dir, "..", "src", "cli.ts");
    const env = { ...process.env, NO_COLOR: "1", AI_ENG_NO_UPDATE_NOTICES: "" };
    const run = Bun.spawnSync([process.execPath, cli, "doctor", "--json"], { cwd: root, env });
    const stdout = run.stdout.toString();
    const document = JSON.parse(stdout) as DoctorDocument;
    expect(document.schema).toBe(DOCTOR_JSON_SCHEMA);
    expect(stdout).not.toContain("installed with ai-eng");
  });
});
