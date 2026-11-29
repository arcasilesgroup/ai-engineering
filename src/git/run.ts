// src/git/run.ts — the one Git runner: status, raw stdout and stderr, never a throw.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Git's documented "no config file" value. Not os.devNull: Git for Windows maps the literal
 *  "/dev/null" to NUL, but cannot access(2) node's `\\.\nul` and fails every command. */
const NO_CONFIG_FILE = "/dev/null";

export interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
  /** Raw stdout, present only when the run asked for bytes (`binary`): a blob read back
   *  for a scan must be the bytes git holds, not their lossy UTF-8 decoding. */
  stdoutBytes?: Buffer;
}

export interface GitRunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Bytes a run may print before the runtime kills it. Absent, the runtime's own ceiling
   *  applies; a read whose legitimate output can exceed it sizes its own. */
  maxBuffer?: number;
  /** Ignore the user's global and system config, config injected through the environment,
   *  and the repository-discovery variables (GIT_DIR, GIT_WORK_TREE, ...) a hook inherits,
   *  so cwd and the repository's own config alone decide what git sees (LEARNINGS R8). `env` is
   *  then layered on top, so a caller can pass values it resolved on purpose. */
  isolated?: boolean;
  /** Ask for the raw bytes as well as their text form; `stdoutBytes` carries them. */
  binary?: boolean;
  /** Milliseconds a run may take before the runtime kills it; a killed run reports status 1
   *  like any other failure, so a best-effort network read can promise a ceiling. */
  timeout?: number;
}

/** What spawnSync hands back once `encoding` is either side of the text/bytes line. */
interface Spawned {
  status: number | null;
  stdout: string | Buffer | null;
  stderr: string | Buffer | null;
  error?: Error;
  signal: NodeJS.Signals | null;
}

let repositoryEnvVars: string[] | undefined;

/** The variables git itself lists as repository-local (config injection included), asked of git once per process (LEARNINGS R7). */
function localEnvVars(cwd: string): string[] | Error {
  if (repositoryEnvVars !== undefined) return repositoryEnvVars;
  const done = spawnSync("git", ["rev-parse", "--local-env-vars"], { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const names = (done.stdout ?? "").split("\n").filter((name) => name !== "");
  if (done.error !== undefined || done.status !== 0 || !names.includes("GIT_DIR")) {
    return new Error(`cannot list git's repository variables (git rev-parse --local-env-vars): ${done.stderr || String(done.error ?? `exit ${done.status}`)}`);
  }
  repositoryEnvVars = names;
  return names;
}

/** The injected-config names among git's local variables: config a wrapper hands the run
 *  through the environment rather than through a file. */
const INJECTED_CONFIG_VARS = new Set(["GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT"]);

/** The environment without the variables that relocate the repository, and — unless
 *  `keepsInjectedConfig` — without the config injected through it too. */
function scopedEnv(cwd: string, keepsInjectedConfig: boolean): NodeJS.ProcessEnv | Error {
  const names = localEnvVars(cwd);
  if (names instanceof Error) return names;
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of names) {
    if (keepsInjectedConfig && INJECTED_CONFIG_VARS.has(name)) continue;
    delete env[name];
  }
  return env;
}

/** Keyed by the config files in force, so a changed GIT_CONFIG_GLOBAL is read again. */
const lineEndingConfigs = new Map<string, string>();

/** The global config an isolated run sees: nothing, except the person's core.autocrlf.
 *  Isolation drops the system and global files, and on Windows the system file is where
 *  core.autocrlf=true lives: without it git calls every CRLF checkout modified and
 *  refuses to remove a clean worktree. That one value crosses, in a file of its own in a
 *  private directory — global precedence, so a repository's own setting still wins, and
 *  nothing else (no hook path, no alias) comes along. Read once per process. */
function isolatedGlobalConfig(): string {
  const key = `${process.env["GIT_CONFIG_GLOBAL"] ?? ""}\0${process.env["GIT_CONFIG_SYSTEM"] ?? ""}`;
  const known = lineEndingConfigs.get(key);
  if (known !== undefined) return known;
  let file = NO_CONFIG_FILE;
  // Outside any repository, so only the system and global files answer.
  const done = spawnSync("git", ["config", "--get", "core.autocrlf"], { cwd: tmpdir(), encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const value = (done.stdout ?? "").trim().toLowerCase();
  if (done.status === 0 && ["true", "false", "input"].includes(value)) {
    try {
      file = join(mkdtempSync(join(tmpdir(), "ai-eng-git-")), "config");
      writeFileSync(file, `[core]\n\tautocrlf = ${value}\n`, { mode: 0o600 });
    } catch {
      file = NO_CONFIG_FILE; // no file, no setting: the read is as before
    }
  }
  lineEndingConfigs.set(key, file);
  return file;
}

function isolatedEnv(cwd: string, overrides: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv | Error {
  const env = scopedEnv(cwd, false);
  if (env instanceof Error) return env;
  return { ...env, GIT_CONFIG_GLOBAL: isolatedGlobalConfig(), GIT_CONFIG_SYSTEM: NO_CONFIG_FILE, GIT_CONFIG_NOSYSTEM: "1", ...overrides };
}

export function runGit(args: string[], opts: GitRunOptions): GitResult {
  try {
    const baseEnv = opts.isolated === true ? isolatedEnv(opts.cwd, opts.env) : opts.env ?? process.env;
    // Isolation that cannot be established denies: the run never falls back to the ambient environment.
    if (baseEnv instanceof Error) return { status: 1, stdout: "", stderr: baseEnv.message };
    const env = { ...baseEnv, GIT_TERMINAL_PROMPT: "0" };
    const limits = {
      ...(opts.maxBuffer === undefined ? {} : { maxBuffer: opts.maxBuffer }),
      ...(opts.timeout === undefined ? {} : { timeout: opts.timeout }),
    };
    const done = spawnSync("git", args, { cwd: opts.cwd, encoding: opts.binary === true ? "buffer" : "utf8", env, ...limits }) as unknown as Spawned;
    const bytes = done.stdout instanceof Buffer ? done.stdout : null;
    const stdout = bytes === null ? String(done.stdout ?? "") : bytes.toString("utf8");
    const stderr = String(done.stderr ?? "");
    const result = (status: number, text: string, error: string): GitResult =>
      bytes === null ? { status, stdout: text, stderr: error } : { status, stdout: text, stderr: error, stdoutBytes: bytes };
    // A spawn failure (no git binary, missing cwd) or a signal leaves no exit status.
    if (done.error !== undefined || done.status === null) {
      return result(1, stdout, stderr || String(done.error ?? `git stopped by ${done.signal}`));
    }
    return result(done.status, stdout, stderr);
  } catch (error) {
    return { status: 1, stdout: "", stderr: String(error) };
  }
}

/** The one call every read outside a hook makes: the runner with nothing but cwd and the
 *  repository's own config deciding what git sees (R8). Nothing wraps it a second time. */
export function isolatedGit(cwd: string, args: string[], opts: Omit<GitRunOptions, "cwd" | "isolated"> = {}): GitResult {
  return runGit(args, { ...opts, cwd, isolated: true });
}

/** The declared exception to R8: a run whose answer IS the person's own Git configuration —
 *  where a global `core.hooksPath` sends the hooks, which branch `git init` creates, which
 *  `url.<base>.insteadOf` rewrite or credential helper makes a network remote reachable.
 *  The system and global config files stay in force, and so does config injected through
 *  the environment; only the repository-relocating variables are dropped, so cwd still
 *  decides the repository, and it never prompts. */
export function personalGit(cwd: string, args: string[], opts: Omit<GitRunOptions, "cwd" | "isolated"> = {}): GitResult {
  const env = scopedEnv(cwd, true);
  if (env instanceof Error) return { status: 1, stdout: "", stderr: env.message };
  return runGit(args, { ...opts, cwd, env: { ...env, ...opts.env } });
}

const IDENTITY_FIX = 'set it with `git config --global user.name "Your Name"` and `git config --global user.email "you@example.com"`';

/** `git var GIT_*_IDENT` prints `Name <email> <epoch> <offset>`. */
const IDENT_LINE = /^(.+) <([^<>]*)> \d+ [+-]\d{4}$/;

/** The author and committer an isolated commit records. The isolated runner ignores the
 *  global config where most machines keep the identity, so git itself is asked, with the
 *  normal config and environment, through `git var`: it applies git's own precedence
 *  (GIT_AUTHOR_* / GIT_COMMITTER_* env, then author.* / committer.*, then user.*, then
 *  EMAIL) and the names are passed explicitly. Only the repository-relocating variables
 *  are dropped, so cwd still decides the repository (LEARNINGS R8). Where git would refuse to
 *  commit, this refuses too. */
export function commitIdentityEnv(cwd: string): NodeJS.ProcessEnv | Error {
  const env = scopedEnv(cwd, false);
  if (env instanceof Error) return env;
  const identity: NodeJS.ProcessEnv = {};
  for (const role of ["AUTHOR", "COMMITTER"]) {
    const read = runGit(["var", `GIT_${role}_IDENT`], { cwd, env });
    const parsed = IDENT_LINE.exec(read.stdout.trim());
    if (read.status !== 0 || parsed === null) {
      const reason = read.stderr.trim().split("\n").pop() || `git var GIT_${role}_IDENT exited ${read.status}`;
      return new Error(`no Git commit identity (${reason}); ${IDENTITY_FIX}`);
    }
    identity[`GIT_${role}_NAME`] = parsed[1];
    identity[`GIT_${role}_EMAIL`] = parsed[2];
  }
  return identity;
}
