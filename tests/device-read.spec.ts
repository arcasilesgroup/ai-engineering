// The pre-read scan opens what a command names. A device never ends and a named pipe waits
// for a writer, so either one would hold the hook until the host gives up.
import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const INJECTION = resolve(import.meta.dir, "../src/guards/injection.ts");

/** In its own program, so a scan that hangs fails the test instead of hanging the suite. */
function preRead(command: string, cwd: string): { status: number | null; stdout: string } {
  const payload = JSON.stringify({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd });
  const script = `const { runInjection } = await import(${JSON.stringify(INJECTION)}); console.log(JSON.stringify(runInjection(${payload}) ?? "allowed"));`;
  const { status, stdout } = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 4_000, killSignal: "SIGKILL" });
  return { status, stdout: stdout.trim() };
}

describe.skipIf(process.platform === "win32")("a command that names a device or a pipe", () => {
  test("is judged without opening it", () => {
    const folder = mkdtempSync(join(tmpdir(), "ai-eng-device-"));
    try {
      execFileSync("mkfifo", [join(folder, "queue")]);
      for (const command of ["head -c 16 /dev/urandom", "cat /dev/zero | head -c 4", "cat queue"]) {
        expect(preRead(command, folder), command).toEqual({ status: 0, stdout: '"allowed"' });
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 20_000);
});
