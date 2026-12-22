#!/usr/bin/env bun
// src/cli.ts — raw argv, prompts only for what's missing (@clack/prompts). Human
// verbs get a line in --help. Machine verbs are named on one line: agents and
// hooks type them, people do not. Both lists come from shared-verbs.ts.

import { readSync } from "node:fs";
import { VERSION, versionLine } from "./version.ts";
import { showLogo } from "./branding.ts";
import { noticeNow, refreshVersionCache, REFRESH_ENV } from "./notice.ts";
import { info, warn } from "./ui.ts";
import { chainMain } from "./chain/mod.ts";
import { surfaceDialect, surfaceHasNoJudge } from "./surfaces/adapters.ts";
import { canonicalSurfaceId } from "./env.ts";
import { doctorMain } from "./commands/doctor.ts";
import { initMain } from "./commands/init.ts";
import { updateMain } from "./commands/update.ts";
import { uninstallMain } from "./commands/uninstall.ts";
import { configMain } from "./commands/config.ts";
import { worktreeMain } from "./commands/worktree.ts";
import { workMain } from "./commands/work.ts";
import { checkMain } from "./commands/check.ts";
import { detectMain } from "./commands/detect.ts";
import { infinitaryMain } from "./commands/infinitary.ts";
import { rulesMain } from "./commands/rules.ts";
import { contractMain } from "./commands/contract.ts";
import { wrapMain } from "./wrap/index.ts";
import { floor } from "./floor/entry.ts";
import { suggestVerb, renderVerbHelp, renderHelpJson, HUMAN_VERBS, MACHINE_VERBS, ALL_VERBS } from "./shared-verbs.ts";


// The detached child a session start spawns to refresh the version cache: its arguments
// only had to start it, so none of them is read — not even as a request for help.
const isRefreshChild = process.env[REFRESH_ENV] === "1";

const argv = process.argv.slice(2);
const BOOLS: Record<string, true> = { yes: true, global: true, help: true, version: true, gc: true, force: true, json: true, verbose: true };
const boolFlags: Record<string, true> = {};
const valueFlags: Record<string, string> = {};
const positionals: string[] = [];
const surfaceList: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]!;
  if (arg === "--surface" || arg.startsWith("--surface=")) {
    const value = arg === "--surface" ? (argv[++i] ?? "") : arg.slice("--surface=".length);
    surfaceList.push(...value.split(",").filter(Boolean));
  } else if (arg.startsWith("--") && BOOLS[arg.slice(2)]) {
    boolFlags[arg.slice(2)] = true;
  } else if (arg.startsWith("--")) {
    // `--ci=azure-pipelines` and `--ci azure-pipelines` are the same flag.
    const equals = arg.indexOf("=");
    if (equals > 2) valueFlags[arg.slice(2, equals)] = arg.slice(equals + 1);
    else valueFlags[arg.slice(2)] = argv[++i] ?? "";
  } else {
    positionals.push(arg);
  }
}
const flags: { _: string[] } & Record<string, string | boolean | undefined> = Object.assign(
  { _: positionals } as { _: string[] } & Record<string, string | boolean | undefined>,
  boolFlags,
  valueFlags,
);
const verb = positionals[0];

if (flags.version && !isRefreshChild) {
  process.stdout.write(`${versionLine()}\n`);
  process.exit(0);
}
/** The whole map, on two labelled groups: who runs the verb is the first thing a reader
 *  needs and the one thing a flat list of ten lines hides. */
function showMenu(): void {
  showLogo(VERSION);
  const nameWidth = Math.max(...[...HUMAN_VERBS, ...MACHINE_VERBS].map((entry) => entry.verb.length)) + 2;
  process.stdout.write("\nFor people:\n");
  for (const { verb: name, description } of HUMAN_VERBS)
    process.stdout.write(`  ai-eng ${name.padEnd(nameWidth)}${description}\n`);
  process.stdout.write("\nFor hooks, CI and agents:\n");
  for (const { verb: name, description } of MACHINE_VERBS)
    process.stdout.write(`  ai-eng ${name.padEnd(nameWidth)}${description}\n`);
  process.stdout.write("\nRun 'ai-eng <command> --help' for flags.\n");
}

if (!isRefreshChild && flags.help) {
  // The verb's own answer first; the global menu is the last resort, not the first.
  const own = verb === undefined ? null : renderVerbHelp(verb);
  if (own !== null) {
    process.stdout.write(own);
    process.exit(0);
  }
  if (verb === undefined) {
    if (flags.json) process.stdout.write(renderHelpJson());
    else showMenu();
    process.exit(0);
  }
  // An unknown verb keeps the unknown-verb error below: it names the nearest verb, and
  // the menu would bury the typo under ten lines nobody asked about.
}
if (!isRefreshChild && verb === undefined) {
  showMenu();
  process.exit(2);
}

/** The hook payload. Reading fd 0 directly with `readSync` avoids both the Bun 1.4 async
 *  `Bun.stdin.text()` early-exit bug on Windows (oven-sh/bun#41850) and the ~8 ms CPU cost
 *  of initializing Node's `process.stdin` stream/TTY subsystem on every hook call. Any bytes
 *  already drained before `EAGAIN`/`EWOULDBLOCK` (or a Windows fallback) are kept in `chunks`
 *  and joined with whatever arrives from `process.stdin`, so a non-blocking pipe never drops
 *  a partial or delayed-EOF payload. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  try {
    readStdinSync(chunks);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EAGAIN" && code !== "EWOULDBLOCK" && process.platform !== "win32") throw error;
    for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Appends fd 0 to `chunks` until EOF; throws whatever a blocking read cannot handle. */
function readStdinSync(chunks: Buffer[]): void {
  const buffer = Buffer.allocUnsafe(65_536);
  for (;;) {
    let bytes: number;
    try {
      bytes = readSync(0, buffer, 0, buffer.length, null);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EINTR") continue;
      if (code === "EOF") return;
      throw error;
    }
    if (bytes === 0) return;
    chunks.push(Buffer.from(buffer.subarray(0, bytes)));
  }
}

async function main(): Promise<number> {
  if (isRefreshChild) {
    await refreshVersionCache();
    return 0;
  }
  const handler = verb !== undefined ? verbMain[verb] : undefined;
  if (handler) {
    const code = await handler();
    // Once, at the end of a verb a person typed and that succeeded. Not after `update`:
    // it asks the registry itself, and a relaunched run would answer for the old binary.
    if (code === 0 && verb !== "update" && flags.json !== true && HUMAN_VERBS.some((entry) => entry.verb === verb)) {
      for (const notice of noticeNow()) {
        if (notice.kind === "newer") info(notice.line);
        else warn(notice.line);
      }
    }
    return code;
  }
  const typed = String(verb);
  const suggestion = suggestVerb(typed);
  process.stderr.write(`unknown verb: ${typed}\n`);
  process.stderr.write(
    suggestion
      ? `did you mean \`ai-eng ${suggestion}\`? run \`ai-eng --help\` for the rest.\n`
      : "run `ai-eng --help` for the human verbs and the machine ones.\n",
  );
  return 2;
}

/** One handler per verb. The verb list is ALL_VERBS; a verb added there without
 *  a handler here crashes on boot instead of answering "unknown verb". */
const verbMain: Record<string, () => number | Promise<number>> = {
  chain: async () => {
    const event = String(flags._[1] ?? "");
    if (!event) {
      process.stderr.write("usage: ai-eng chain <event> < payload-json\n");
      return 2;
    }
    const raw = await readStdin();
    // The typed token may be an alias (`copilot`, `vscode`): resolve it here, at the same
    // boundary init and config resolve theirs, so the hook never silently answers in the
    // claude dialect just because the id was spelled the way the host is installed.
    const surface = canonicalSurfaceId(surfaceList[0] ?? "claude-code");
    chainMain(event, raw, { surface, dialect: surfaceDialect(surface), hasNoJudge: surfaceHasNoJudge(surface) });
    return 0; // chainMain exits on its own when it denies
  },
  git: () => floor(String(flags._[1] ?? ""), flags._[2] != null ? String(flags._[2]) : undefined),
  wrap: () => wrapMain(process.argv.slice(3).map(String)),
  worktree: () => worktreeMain(flags._.slice(1).map(String), flags.force === true),
  init: () => initMain({ yes: flags.yes === true, global: flags.global === true, surface: surfaceList, ...(typeof flags.ci === "string" ? { ci: flags.ci } : {}) }),
  doctor: () => doctorMain({ gc: flags.gc === true, verbose: flags.verbose === true, json: flags.json === true }),
  config: () => {
    const configFlags: { add?: string; remove?: string; ci?: string } = {};
    if (typeof flags.add === "string") configFlags.add = flags.add;
    if (typeof flags.remove === "string") configFlags.remove = flags.remove;
    if (typeof flags.ci === "string") configFlags.ci = flags.ci;
    return configMain(configFlags);
  },
  update: () => updateMain({ yes: flags.yes === true }),
  work: () => workMain(flags._.slice(1).map(String), { json: flags.json === true, ...(typeof flags.until === "string" ? { until: flags.until } : {}) }),
  check: () =>
    checkMain(flags._.slice(1).map(String), {
      json: flags.json === true,
      ...(typeof flags.task === "string" ? { task: flags.task } : {}),
      ...(typeof flags.base === "string" ? { base: flags.base } : {}),
      ...(typeof flags.out === "string" ? { out: flags.out } : {}),
      ...(typeof flags.stage === "string" ? { stage: flags.stage } : {}),
    }),
  detect: () => detectMain(flags._.slice(1).map(String), { json: flags.json === true }),
  rules: () =>
    rulesMain(flags._.slice(1).map(String), {
      json: flags.json === true,
      ...(typeof flags.out === "string" ? { out: flags.out } : {}),
    }),
  contract: () => contractMain(flags._.slice(1).map(String)),
  infinitary: () => infinitaryMain(flags._.slice(1).map(String)),
  uninstall: () => uninstallMain(),
};
const unhandledVerbs = ALL_VERBS.filter((name) => !(name in verbMain));
if (unhandledVerbs.length > 0) throw new Error(`verb without a handler: ${unhandledVerbs.join(", ")}`);

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`ai-eng: ${error instanceof Error ? error.message : String(error)}\n`);
    // A crash inside a hook is the one failure that can lock a session out: Claude Code turns
    // a guard that cannot answer into a refusal (onFailure: block), and the fix must work
    // without the binary that just crashed. Only Claude reads that settings file, so only a
    // Claude Code hook names it.
    if (verb === "chain") {
      process.stderr.write(
        canonicalSurfaceId(surfaceList[0] ?? "claude-code") === "claude-code"
          ? "ai-eng: to recover from a hook that keeps crashing, run `npx ai-engineering@latest update`, or remove the ai-eng hook entries from ~/.claude/settings.json.\n"
          : "ai-eng: to recover from a hook that keeps crashing, run `npx ai-engineering@latest update`.\n",
      );
    }
    process.exit(2);
  });
