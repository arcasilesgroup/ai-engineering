// The cross-session ledger of refusals: one small file (.ai-engineering/receipts/denies.json)
// keyed by the action itself, the same tool with the same input, whoever sends it and in
// whichever session. A second refusal of the same call gains one clause on the message; the
// ledger never changes a verdict, and neither does a broken one.

import { describe, expect, test, afterAll, beforeEach } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChain } from "../src/chain/mod.ts";
import { pruneDenyLedger, type DenyLedger } from "../src/receipts.ts";
import { doctorMain } from "../src/commands/doctor.ts";

let scratch: string;
let cwdBefore: string;
let homeBefore: string | undefined;
beforeEach(() => {
  if (!scratch) {
    scratch = mkdtempSync(join(tmpdir(), "ai-eng-ledger-"));
    cwdBefore = process.cwd();
    homeBefore = process.env.AI_ENG_HOME;
    // The verdict cache lives in the machine home: unisolated, a second run of this suite
    // would replay the first one's verdicts.
    process.env.AI_ENG_HOME = mkdtempSync(join(tmpdir(), "ai-eng-ledger-home-"));
    process.chdir(scratch);
  }
  rmSync(join(scratch, ".ai-engineering"), { recursive: true, force: true });
  mkdirSync(join(scratch, ".ai-engineering"), { recursive: true });
  writeFileSync(join(scratch, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
});
afterAll(() => {
  if (cwdBefore) process.chdir(cwdBefore);
  if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = homeBefore;
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

const LEDGER = (): string => join(scratch!, ".ai-engineering", "receipts", "denies.json");
const readLedger = (): DenyLedger => JSON.parse(readFileSync(LEDGER(), "utf8")) as DenyLedger;

/** A call the guard refuses in any session. */
const refusedCommit = (sessionId: string) => ({
  tool_name: "Bash",
  tool_input: { command: "git commit --no-verify -m x" },
  tool_use_id: `u-${sessionId}`,
  session_id: sessionId,
});
const RUN = (payload: Record<string, unknown>) => runChain(payload, "PreToolUse", { inProcess: true });

describe("deny ledger — the repeat clause", () => {
  test("the clause appears only on the second denial of the exact call, with the count before it", () => {
    const first = RUN(refusedCommit("ledger-s1"));
    expect(first.action).toBe("deny");
    if (first.action === "deny") expect(first.reason).not.toContain("denied");
    expect(existsSync(LEDGER())).toBe(true);
    expect(Object.values(readLedger())[0]).toMatchObject({ n: 1 });

    const second = RUN(refusedCommit("ledger-s2"));
    expect(second.action).toBe("deny");
    if (second.action === "deny") {
      expect(second.reason.endsWith(" · this exact call has been denied 1 times before")).toBe(true);
    }
    expect(Object.values(readLedger())[0]!.n).toBe(2);
  });
});

describe("deny ledger — signal, never verdict", () => {
  test("allows, rewrites and an unreadable payload never touch the ledger", () => {
    RUN({ tool_name: "Read", tool_input: { file_path: "harmless.md" }, tool_use_id: "a1", session_id: "ledger-a" });
    RUN({ tool_name: "Bash", tool_input: { command: "bun test" }, tool_use_id: "w1", session_id: "ledger-w" }); // wrap rewrites
    expect(RUN(null as unknown as Record<string, unknown>).action).toBe("review");
    expect(existsSync(LEDGER())).toBe(false);
  });

  test("a broken ledger — torn content or an unwritable file — changes no verdict and no reason byte", () => {
    mkdirSync(join(scratch, ".ai-engineering", "receipts"), { recursive: true });
    writeFileSync(LEDGER(), "{ not json");
    const first = RUN(refusedCommit("ledger-x1"));
    expect(first.action).toBe("deny");
    if (first.action === "deny") {
      expect(first.by).toBe("no-verify"); // the torn file read as no prior: guard's own words stand
      expect(first.reason).not.toContain("times before");
    }

    chmodSync(LEDGER(), 0o444); // the chain cannot write its state at all
    const second = RUN(refusedCommit("ledger-x2"));
    expect(second.action).toBe("deny");
    if (second.action === "deny") expect(second.reason).not.toContain("times before");
    chmodSync(LEDGER(), 0o644);
  });
});

describe("deny ledger — the gc that owns its life", () => {
  test("prunes the ledger: last_seen past 90 days falls off and the file caps at the newest 500", () => {
    mkdirSync(join(scratch, ".ai-engineering", "receipts"), { recursive: true });
    const fresh = new Date().toISOString();
    const old = new Date(Date.now() - 95 * 86_400_000).toISOString();
    const ledger: DenyLedger = { dead: { n: 7, last_seen: old } };
    for (let i = 0; i < 520; i++) ledger[`k${i}`] = { n: 1, last_seen: new Date(Date.parse(fresh) - i * 1000).toISOString() };
    writeFileSync(LEDGER(), JSON.stringify(ledger));
    pruneDenyLedger(LEDGER());
    const kept = readLedger();
    expect(kept.dead).toBeUndefined();
    expect(Object.keys(kept).length).toBe(500);
    expect(kept.k0).toBeDefined(); // newest survives the cap
    expect(kept.k519).toBeUndefined(); // oldest of the fresh ones does not
  });

  test("a forged oversized ledger is trimmed by the very next denial — no unbounded read+rewrite", () => {
    // Audit run-1 F1: the file is attacker-writable and read+rewritten on the deny
    // hot path; without a hot-path cap a 16 MB plant made every deny cost ~50-80 ms.
    mkdirSync(join(scratch, ".ai-engineering", "receipts"), { recursive: true });
    const plant: DenyLedger = {};
    for (let i = 0; i < 600; i++) plant[`pad-${i}-${"x".repeat(60)}`] = { n: 1, last_seen: new Date().toISOString() };
    writeFileSync(LEDGER(), JSON.stringify(plant));
    const out = RUN(refusedCommit("ledger-cap"));
    expect(out.action).toBe("deny");
    expect(Object.keys(readLedger()).length).toBeLessThanOrEqual(500);
  });

  test("the mtime sweep never deletes denies.json however stale it looks", async () => {
    // One stale receipt forces the gc to actually run its deletion pass.
    const receipts = join(scratch, ".ai-engineering", "receipts");
    mkdirSync(receipts, { recursive: true });
    writeFileSync(join(receipts, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json"), "{}");
    writeFileSync(LEDGER(), JSON.stringify({ k: { n: 1, last_seen: new Date().toISOString() } }));
    const old = new Date(Date.now() - 365 * 86_400_000);
    const stale = join(receipts, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json");
    utimesSync(stale, old, old); // force the deletion pass to actually run
    utimesSync(LEDGER(), old, old); // a year old by every clock the sweep reads
    const chunks: string[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((c: unknown) => { chunks.push(String(c)); return true; }) as typeof process.stdout.write;
    try {
      await doctorMain({ gc: true });
    } finally {
      process.stdout.write = stdout;
    }
    expect(chunks.join("")).toContain("aggregated into summary.json"); // the sweep really ran
    expect(existsSync(LEDGER())).toBe(true);
    expect(existsSync(join(receipts, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef12.json"))).toBe(false);
  });

  test("the mtime sweep survives a planted directory named like a receipt", async () => {
    // Audit run-1 F4: bomb.json as a DIRECTORY made unlinkSync throw EPERM before
    // the summary write — every gc run died and the spike baseline froze.
    const receipts = join(scratch, ".ai-engineering", "receipts");
    mkdirSync(join(receipts, "bomb.json"), { recursive: true });
    const old = new Date(Date.now() - 365 * 86_400_000);
    utimesSync(join(receipts, "bomb.json"), old, old);
    const stale = join(receipts, "2026-01-01T00-00-00-000Z-PreToolUse-abcdef13.json");
    writeFileSync(stale, "{}");
    utimesSync(stale, old, old);
    const chunks: string[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((c: unknown) => { chunks.push(String(c)); return true; }) as typeof process.stdout.write;
    let threw = "";
    try {
      await doctorMain({ gc: true });
    } catch (e) {
      threw = String(e);
    } finally {
      process.stdout.write = stdout;
    }
    expect(threw).toBe(""); // the sweep does not die on the planted directory
    expect(chunks.join("")).toContain("aggregated into summary.json"); // it finishes
    expect(existsSync(join(receipts, "bomb.json"))).toBe(true); // dirs are left for a human
    expect(existsSync(stale)).toBe(false); // real stale receipts still sweep
  });
});
