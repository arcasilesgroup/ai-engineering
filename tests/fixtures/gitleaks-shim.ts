// A `gitleaks` stand-in the floor finds on PATH on every platform. The floor probes and
// runs a bare `gitleaks`, which Windows resolves only to an executable, never to a
// `#!/bin/sh` script; so the stand-in is tests/fixtures/gitleaks-shim-main.ts compiled
// once per file, and each test writes the answer it should give beside it.
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

/** A `bun build --compile` writes a ~90 MB binary, which a slow Windows runner can take
 *  longer to finish than Bun's per-hook timeout; hooks and tests that build the shim use
 *  this ceiling instead of the run's global timeout. */
export const GITLEAKS_SHIM_BUILD_TIMEOUT_MS = 60_000;

export type GitleaksBehaviour =
  /** `version` passes; a scan exits 1 with a finding when the scanned tree holds an AWS key id. */
  | { mode: "grep" }
  /** Only the floor's exact argv gets `scanOut`/`scanStderr` and `scanExit`; anything else exits 42 with BADECHO.
   *  `version` is the text the version command prints, 8.30.0 when left out. `dir --help`
   *  passes, as in every gitleaks that has the command. */
  | { mode: "strict"; scanExit: number; scanOut?: string; scanStderr?: string; version?: string; versionExit?: number }
  /** Records GITLEAKS_CONFIG (or "unset") to `record`, copies the config to `record.copy`, passes. */
  | { mode: "record-env"; record: string }
  /** Like the real binary with exemptions: honours the handed GITLEAKS_CONFIG allowlist
   *  paths and a .gitleaksignore in the scan root; finds the AWS key otherwise. */
  | { mode: "leaky" }
  /** Like `gitleaks git`: reads the patches of `git log -p` over the --log-opts range — or
   *  over every ref when there is none, as the real binary does — and finds an AWS key id
   *  on an added line. `record` receives the argv and whether GITLEAKS_CONFIG was set. */
  | { mode: "history"; record?: string }
  /** Like every gitleaks before 8.19.0: `version` prints this text and exits 0, and `dir` and
   *  `git` are unknown commands that exit 1. */
  | { mode: "outdated"; version: string };

/** Compiles the stand-in into a fresh directory and returns that directory. */
export function compileGitleaksShim(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-eng-gitleaks-shim-"));
  const binary = join(dir, process.platform === "win32" ? "gitleaks.exe" : "gitleaks");
  // cwd is the stand-in's own folder: `bun build --compile` writes its ~90 MB scratch in the
  // cwd, and a test run killed mid-compile left it in the repository root, where nothing
  // ever removed it. Here it dies with the folder.
  const built = spawnSync(process.execPath, ["build", "--compile", join(import.meta.dir, "gitleaks-shim-main.ts"), "--outfile", binary], { encoding: "utf8", cwd: dir });
  if (built.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    // Every field, because a Windows runner once failed this with empty stderr and no
    // error, and the message said only "undefined".
    const why = [
      `exit ${String(built.status)}`,
      built.signal ? `signal ${built.signal}` : "",
      built.error ? `error ${String(built.error)}` : "",
      built.stderr.trim() ? `stderr: ${built.stderr.trim()}` : "",
      built.stdout.trim() ? `stdout: ${built.stdout.trim()}` : "",
    ].filter(Boolean).join(" · ");
    throw new Error(`cannot compile the gitleaks stand-in: ${why}`);
  }
  return dir;
}

/** Sets what the stand-in answers and puts it first on PATH. */
export function useGitleaksShim(dir: string, behaviour: GitleaksBehaviour, pathBefore: string): void {
  writeFileSync(join(dir, "gitleaks-shim.json"), JSON.stringify(behaviour));
  process.env.PATH = `${dir}${delimiter}${pathBefore}`;
}

/** A PATH holding git's own directory and nothing else: how "gitleaks is not installed"
 *  is proved without depending on what this machine has elsewhere on PATH. */
export function pathWithOnlyGit(): string {
  const git = Bun.which("git");
  if (git === null) throw new Error("git is not on PATH");
  const onlyGit = dirname(realpathSync(git));
  if (Bun.which("gitleaks", { PATH: onlyGit }) !== null) throw new Error(`${onlyGit} also holds gitleaks`);
  return onlyGit;
}

/** The install hint the floor prints on the OS running the test, so an assertion
 *  on it holds on every CI leg, not only the one that runs brew. Read from the
 *  floor itself so production and assertion can never drift apart. */
export { gitleaksInstallHint } from "../../src/floor/gitleaks.ts";
