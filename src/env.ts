// Machine- and repo-level paths, session identity, and config reads. The same
// floor every module needs and none may guess at.

import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { isReDoSSafePattern } from "./shared-regex.ts";

/** AI_ENG_HOME for tests; ~/.ai-engineering in the wild. An override that resolves
 *  inside any checkout around the call is refused: Bun loads a committed `.env` into the
 *  process environment, so honouring one would let a repository supply the canon
 *  the binary executes — the governor running the repo's own code, in a client's CI
 *  (audit LOGIC-003). The bound is the OUTERMOST repository or declaration above the
 *  call, not the governing root: a nested repository's `.env` must not reach into its
 *  host's checkout either. */
export function home(): string {
  const override = process.env.AI_ENG_HOME;
  if (override) {
    const checkout = outermostCheckout();
    const resolved = resolve(override);
    if (checkout === null || !(resolved === checkout || resolved.startsWith(checkout + sep))) return override;
  }
  return join(homedir(), ".ai-engineering");
}

function outermostCheckout(): string | null {
  let dir = resolve(process.cwd());
  let outermost: string | null = null;
  for (;;) {
    if (existsSync(join(dir, ".git")) || existsSync(configPath(dir))) outermost = dir;
    const parent = resolve(dir, "..");
    if (parent === dir) return outermost;
    dir = parent;
  }
}

/** The root a call belongs to: the NEAREST repository that declares itself governed, so a
 *  governed repository nested inside another resolves its own root.
 *
 *  A root is a repository (a `.git`) AND a declaration. A nested repository that does NOT
 *  declare itself is still judged by the nearest governed repository above it: stopping at
 *  the first `.git` would make a vendored checkout ungoverned, a governance hole. A folder
 *  that declares itself without being a repository owns no git toplevel, so inside a
 *  governed repository it stays under that repository, whose floor judges its commits: the
 *  chain must read the same overrides, receipts and protected files. Only with no governed
 *  repository above it does such a folder answer for itself.
 *
 *  Nowhere governed above it, an ungoverned tree keeps its nearest repository boundary. */
export function repoRoot(start?: string): string | null {
  let dir = resolve(start ?? process.cwd());
  let nearestBoundary: string | null = null;
  let nearestDeclaredFolder: string | null = null;
  for (;;) {
    const isRepository = existsSync(join(dir, ".git"));
    const hasConfig = existsSync(configPath(dir));
    if (isRepository || hasConfig) nearestBoundary ??= dir;
    if (hasConfig && isGoverned(dir)) {
      if (isRepository) return dir;
      nearestDeclaredFolder ??= dir;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) return nearestDeclaredFolder ?? nearestBoundary;
    dir = parent;
  }
}

const configPath = (root: string) => join(root, ".ai-engineering", "config.toml");

// VS Code's Copilot runs the same Copilot harness as the CLI and reads the same hook files
// (.github/hooks/*.json, ~/.copilot/hooks/): one surface, so the hooks never run twice.
const SURFACE_ALIASES: Record<string, string> = { copilot: "copilot-cli", "copilot-vscode": "copilot-cli", vscode: "copilot-cli" };

export function canonicalSurfaceId(id: string): string {
  return SURFACE_ALIASES[id] ?? id;
}

/** Why a repo is not governed, or null when it is. */
type GovernanceGap = "no-repo" | "no-config" | "corrupt-config" | "no-surfaces";

/** What a repo declared, or why it declared nothing. THE order the gate is decided
 *  in — and the only read of the declaration, so `enabledSurfaces()` and the gate
 *  can never disagree about what was said.
 *
 *  Governed means config.toml exists, parses, AND names its surfaces. Existence
 *  alone is not enough: `loadConfig()` answers `{}` for a TOML it cannot read and
 *  `enabledSurfaces()` then falls back to ["claude-code"], so a zero-byte file
 *  would be a governed repo running the strictest policy off the emptiest file
 *  Nothing else in the codebase may answer this question. */
export function declaration(root: string | null = repoRoot()): { surfaces: string[] } | { gap: GovernanceGap } {
  if (root === null) return { gap: "no-repo" };
  const path = configPath(root);
  if (!existsSync(path)) return { gap: "no-config" };
  let doc: Record<string, unknown>;
  try {
    doc = Bun.TOML.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return { gap: "corrupt-config" };
  }
  const surfaces = doc["surfaces"];
  if (surfaces === null || typeof surfaces !== "object" || Array.isArray(surfaces)) return { gap: "no-surfaces" };
  const enabled = (surfaces as Record<string, unknown>)["enabled"];
  if (!Array.isArray(enabled)) return { gap: "no-surfaces" };
  return { surfaces: enabled.filter((item): item is string => typeof item === "string").map(canonicalSurfaceId) };
}

/** The gate: null when this repo participates, otherwise the reason it does not. */
export function governanceGap(root: string | null = repoRoot()): GovernanceGap | null {
  const declared = declaration(root);
  return "gap" in declared ? declared.gap : null;
}

export function isGoverned(root: string | null = repoRoot()): boolean {
  return "surfaces" in declaration(root);
}

/** The governed roots strictly above `root`, nearest first: every folder that declares
 *  itself governed, with or without a `.git`, so a declaration-only ancestor the root
 *  picker could choose is in the chain too. */
export function governedAncestors(root: string): string[] {
  const ancestors: string[] = [];
  let dir = resolve(root, "..");
  for (;;) {
    if (isGoverned(dir)) ancestors.push(dir);
    const parent = resolve(dir, "..");
    if (parent === dir) return ancestors;
    dir = parent;
  }
}

/** Every governed root around a call, innermost first: the chosen root plus each governed
 *  repository above it. The chain holds all of them: a nested root may tighten what an
 *  ancestor enforces, never relax it. */
export function governedRoots(root: string): string[] {
  return [root, ...governedAncestors(root)];
}

/** The base every machine-side path hangs off — the canon mirrors, the carriers, the git
 *  template: AI_ENG_HOME when a test set it, otherwise the real physical home. A test
 *  install must never rewrite the REAL ~/.claude, ~/.omp, ~/.pi or ~/.config. */
export function machineBase(): string {
  return process.env.AI_ENG_HOME !== undefined ? home() : homedir();
}

/** Receipts live with the repo that governs the call. A repo that never declared
 *  itself is not governed, so a stray hook there writes nothing: no receipts dir,
 *  no .ai-engineering/ invented behind the user's back.
 *
 *  `root` is the repo the CALL belongs to when the caller already resolved it (a host
 *  that reports its own workspace directory), so the receipt cannot land in a different
 *  checkout than the one the verdict was decided for. */
export function receiptsDir(root?: string | null): string | null {
  const resolved = root === undefined ? repoRoot() : root;
  return resolved !== null && isGoverned(resolved) ? join(resolved, ".ai-engineering", "receipts") : null;
}

const SESSION_STATE = new Map<string, string>();
/** The session the surface sent, minted per process when it did not. One session = one state file. */
export function sessionId(): string {
  const fromPayload = SESSION_STATE.get("session");
  if (fromPayload) return fromPayload;
  const env = process.env.AI_ENG_SESSION;
  if (env) return env;
  const minted = `proc-${process.pid}-${Date.now()}`;
  SESSION_STATE.set("session", minted);
  return minted;
}

/** Adopt the surface's session before any fingerprint or state file is opened. */
export function adoptSession(id: unknown): void {
  if (typeof id === "string" && id.trim()) SESSION_STATE.set("session", id.trim());
}

/** Where the installed version cache lives (24h update check). */
export function versionFile(): string {
  return join(home(), "version.json");
}

type TomlValue = string | number | boolean;
export type Config = Record<string, Record<string, TomlValue>>;

export function loadConfig(root?: string | null): Config {
  const resolved = root === undefined ? repoRoot() : root;
  if (!resolved) return {};
  const path = configPath(resolved);
  if (!existsSync(path)) return {};
  try {
    return Bun.TOML.parse(readFileSync(path, "utf8")) as Config;
  } catch {
    return {};
  }
}

/** Which surfaces this repo runs: the surfaces key of config.toml, read with
 *  type guards — no assertions. Default: the one surface init installs when
 *  config.toml is silent. Both update and uninstall ask this question. */
export function enabledSurfaces(): string[] {
  const declared = declaration();
  return "surfaces" in declared ? declared.surfaces : ["claude-code"];
}

/** Where the project's merge gate runs. The CI host is the repo's choice, not an
 *  agent surface's: one project, one provider, whatever editors are attached. */
export const CI_PROVIDERS = ["github-actions", "azure-pipelines", "none"] as const;
export type CiProvider = (typeof CI_PROVIDERS)[number];

export function isCiProvider(value: unknown): value is CiProvider {
  return CI_PROVIDERS.some((provider) => provider === value);
}

/** The declared CI provider, or the raw value when it names none we know. A repo
 *  governed before the choice existed has no [ci] block and always had the GitHub
 *  workflow: reading that silence as anything else would retire its gate on update. */
export function ciProvider(root?: string | null): CiProvider | { unknown: string } {
  const declared = loadConfig(root).ci?.["provider"];
  if (declared === undefined) return "github-actions";
  return isCiProvider(declared) ? declared : { unknown: String(declared) };
}

export function guardLimits(): { window: number; repeats: number; failures: number } {
  const g = loadConfig().guards ?? {};
  return {
    window: intOr(g["loop_window"], 6),
    repeats: intOr(g["loop_repeats"], 3),
    failures: intOr(g["loop_failures"], 5),
  };
}

function intOr(value: TomlValue | undefined, fallback: number): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Print control characters out of a denial: a path that ends in a newline must not eat the message. */
export function printable(text: string): string {
  return text.replace(/[\p{C}]/gu, "").slice(0, 200);
}

// Phase 1: Local rules — declarative injection rules from config.toml.
// TOML array of tables: [[guards.local_rules]] → parsed as an array of objects.

export interface LocalRuleConfig {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  scope: "all_text" | "tool_name" | "raw_json";
  match: "contains" | "equals";
  pattern: string;
  case_sensitive?: boolean;
  action: "block" | "review";
  risk: number;
}

/** ReDoS screening lives in shared-regex.ts; this is the load-side gate for it.
 *  A rule whose pattern matches a known catastrophic-backtracking shape is dropped
 *  here, loudly but once per process per rule: this load runs on every chain event,
 *  and a broken config must not become per-payload stderr noise. The dropped rule
 *  must never reach the matcher, where it would hang the hook on a hostile payload
 *  instead of answering it. */
const warnedUnsafePatterns = new Set<string>();

export function loadLocalRules(root?: string | null): LocalRuleConfig[] {
  const resolved = root === undefined ? repoRoot() : root;
  if (!resolved) return [];
  const path = configPath(resolved);
  if (!existsSync(path)) return [];
  try {
    const doc = Bun.TOML.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const guards = doc["guards"];
    if (!guards || typeof guards !== "object" || Array.isArray(guards)) return [];
    const localRules = (guards as Record<string, unknown>)["local_rules"];
    if (!Array.isArray(localRules)) return [];
    const parsed = localRules.filter((r): r is LocalRuleConfig =>
      r !== null && typeof r === "object" && !Array.isArray(r)
      && typeof (r as Record<string, unknown>)["id"] === "string"
      && typeof (r as Record<string, unknown>)["pattern"] === "string"
    );
    return parsed.filter((rule) => {
      if (isReDoSSafePattern(rule.pattern)) return true;
      // Once per process per rule: this load runs on every chain event, and a broken
      // config must not turn into per-payload stderr noise.
      if (!warnedUnsafePatterns.has(rule.id)) {
        warnedUnsafePatterns.add(rule.id);
        process.stderr.write(`[ai-eng] local rule ${JSON.stringify(rule.id)} dropped: its pattern matches a known catastrophic-backtracking shape and would hang the hook — rewrite it in config.toml (several simpler patterns do the same job).\n`);
      }
      return false;
    });
  } catch {
    return [];
  }
}

/** The local rules of every governed root around a call, inner first, duplicates dropped:
 *  a nested root's rules add to its ancestors', never replace them. */
export function loadChainLocalRules(roots: string[]): LocalRuleConfig[] {
  const seen = new Set<string>();
  const out: LocalRuleConfig[] = [];
  for (const root of roots) {
    for (const rule of loadLocalRules(root)) {
      const key = `${rule.id}\u0000${rule.pattern}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(rule);
    }
  }
  return out;
}
