// Executes the rendered agy hook line on a real Windows runner.
//
// This is the one artifact the repository renders per OS and never ran: a line cmd.exe
// cannot parse exits non-zero, and agy turns ONE non-zero exit into a denial of every tool
// call, so the failure mode is a locked editor rather than a broken feature. Rendering it
// (tests/surfaces.test.ts) proves a string exists; only running it proves agy can use it.
//
// Both arms are asserted against the golden fixtures the suite reads, so the line this
// repository claims and the line CI runs cannot drift apart:
//   - absent:  the guard allows and writes exactly one reason line to stderr, leaving
//              stdout (agy's decision channel) silent;
//   - present: the guard gets out of the way and the chain's deny reaches stdout.
//
// It refuses to pass off Windows: a green tick on macOS or Linux would prove nothing, which
// is exactly the claim the capability matrix used to make.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { embeddedTemplate } from "../src/embed.ts";
import { withLauncher } from "../src/surfaces/adapters.ts";
import { agyCommands, goldenAgyHooks } from "../tests/agy-hook.ts";

/** The sentence the guard writes when it cannot find the binary. A silent allow would hide
 *  a guard that never ran, so the text itself is part of the contract. */
const ALLOW_REASON = "ai-eng: not found in PATH, allowing this call";
/** What a chain that DID judge the call answers: agy reads this on stdout. */
const DENY = { decision: "deny", reason: "[ai-eng] no-verify" };

const failures: string[] = [];

function check(arm: string, passed: boolean, detail: string): void {
  if (passed) return;
  failures.push(`${arm}: ${detail}`);
}

function text(value: string | null): string {
  return value ?? "";
}

/** `cmd` and `where` live in the system folders, which must resolve; nothing else may, so a
 *  real ai-eng on the runner's PATH cannot make the absent arm prove nothing. */
function runHook(command: string, shimDir: string) {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  const systemPath = [join(systemRoot, "System32"), systemRoot, join(systemRoot, "System32", "Wbem")].join(delimiter);
  return spawnSync(join(systemRoot, "System32", "cmd.exe"), ["/d", "/s", "/c", command], {
    encoding: "utf8",
    env: { ...process.env, PATH: [shimDir, systemPath].join(delimiter) },
  });
}

if (process.platform !== "win32") {
  console.error("agy-hook-proof: this proof means nothing off Windows; run it on a windows-latest runner.");
  process.exit(1);
}

const template = embeddedTemplate("settings.agy.json.tpl");
const rendered = agyCommands(withLauncher(template, "ai-eng.cmd"));
const golden = goldenAgyHooks("windows");
console.log("agy-hook-proof: templates/settings.agy.json.tpl rendered for launcher ai-eng.cmd");
check(
  "render",
  JSON.stringify(rendered) === JSON.stringify(golden),
  `the rendered line differs from tests/fixtures/agy-hook/windows.hooks.txt\n  rendered: ${JSON.stringify(rendered, null, 2)}\n  golden:   ${JSON.stringify(golden, null, 2)}`,
);
// The other direction is not executed here — the POSIX suites run it on their own runners —
// but a drift there would mean the two fixtures no longer describe the same carrier.
check(
  "posix render",
  JSON.stringify(agyCommands(withLauncher(template, "ai-eng"))) === JSON.stringify(goldenAgyHooks("posix")),
  "the POSIX line drifted from tests/fixtures/agy-hook/posix.hooks.txt",
);

const sandbox = mkdtempSync(join(tmpdir(), "agy-hook-proof-"));
const withoutBinary = join(sandbox, "no-ai-eng");
const withBinary = join(sandbox, "with-ai-eng");
mkdirSync(withoutBinary, { recursive: true });
mkdirSync(withBinary, { recursive: true });
// A shim, not the real CLI: the arm under test is the guard's, and the answer it must let
// through is this one line.
writeFileSync(join(withBinary, "ai-eng.cmd"), `@echo ${JSON.stringify(DENY)}\r\n`);

try {
  for (const command of golden) {
    console.log(`\nagy-hook-proof: cmd.exe /d /s /c ${command}`);

    const absent = runHook(command, withoutBinary);
    check(
      "absent/exit",
      absent.status === 0,
      `must exit 0 — agy denies on any non-zero exit — got ${absent.status}, stderr ${JSON.stringify(text(absent.stderr))}`,
    );
    check("absent/stdout", text(absent.stdout) === "", `agy's decision channel must stay silent, got ${JSON.stringify(text(absent.stdout))}`);
    const reasonLines = text(absent.stderr).trim().split(/\r?\n/);
    check(
      "absent/stderr",
      reasonLines.length === 1 && reasonLines[0] === ALLOW_REASON,
      `expected exactly one reason line ${JSON.stringify(ALLOW_REASON)}, got ${JSON.stringify(text(absent.stderr))}`,
    );

    const present = runHook(command, withBinary);
    check(
      "present/exit",
      present.status === 0,
      `must exit 0, got ${present.status}, stderr ${JSON.stringify(text(present.stderr))}`,
    );
    check("present/stderr", text(present.stderr) === "", `the guard must print nothing of its own, got ${JSON.stringify(text(present.stderr))}`);
    let decision: unknown;
    try {
      decision = JSON.parse(text(present.stdout).trim());
    } catch {
      decision = undefined;
    }
    check(
      "present/stdout",
      JSON.stringify(decision) === JSON.stringify(DENY),
      `the deny must reach agy's decision channel on stdout, got ${JSON.stringify(text(present.stdout))}`,
    );
  }
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`agy-hook-proof: FAIL ${failure}`);
  process.exit(1);
}
console.log(`\nagy-hook-proof: ok — ${golden.length} rendered lines ran under cmd.exe; absent allows with one reason line, present denies on stdout`);
