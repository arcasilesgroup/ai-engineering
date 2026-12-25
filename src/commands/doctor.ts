// `ai-eng doctor` — 12 checks + one real test. The difference with theater: it
// EXECUTES an adversarial payload and measures real latency. A hook that does not
// deny, or denies slow, is FAIL — not WARN.
import { canonDrift } from "../embed.ts";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, unlinkSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { safeProjectPath } from "../shared-project-fs.ts";
import { archRulesFile } from "../guards/arch-rules.ts";
import { spawn, spawnSync } from "node:child_process";
import { isolatedGit, personalGit } from "../git/run.ts";
import { repoRoot, loadConfig, home, governanceGap, enabledSurfaces, receiptsDir } from "../env.ts";
import {
  gcReceipts,
  gateClassLatencies,
  RECEIPT_HEALTH_WINDOW_DAYS,
  receiptsTtlDays,
  summarizeReceipts,
  type DenyLedger,
  type ReceiptSummary,
} from "../receipts.ts";
import { EXIT_STATUS_DEFAULT, PACKAGED_BINARY_CALL, isOurs, parseLock, portableHookText } from "../install.ts";
import { SURFACES, machineCarrier, repoCarrier, carrierDefinition, carrierFiles, carrierPath, hookLauncher, isOnPath, packagedBinaryStamp, surfaceEnforcement, surfaceStanding, type Carrier, type Surface } from "../surfaces/adapters.ts";
import { machineStateUnavailable, readMachineState } from "../surfaces/machine-state.ts";
import { declaredStorageState, hasWebFloorConfig, refuseText, webFloorStanding } from "./init-shared.ts";
import { FLOOR_HOOKS } from "../floor/hooks.ts";
import { VERSION, compareVersions } from "../version.ts";
import { runChain } from "../chain/mod.ts";
import { readOverrides, overrideDaysLeft, overrideProblem } from "../chain/dialect.ts";
import * as ui from "../ui.ts";

export type CheckResult = { readonly name: string; readonly status: "ok" | "warn" | "fail"; readonly detail: string };

const CEILING_MS = 50;
const FRICTION_BUDGET_PER_1000 = 50;
const MIN_FRICTION_SAMPLE = 10;

/** The version of the JSON document `ai-eng doctor --json` prints; its fields and the
 *  gate-class mapping are documented in docs/cli.md. Bump the number when a field is
 *  removed or changes meaning. */
export const DOCTOR_JSON_SCHEMA = "urn:ai-eng:doctor:1";


function checkAgents(root: string | null): CheckResult {
  // 1. AGENTS.md present, rule-bearing, under the context ceiling.
  const agentsPath = root ? join(root, "AGENTS.md") : null;
  if (!agentsPath || !existsSync(agentsPath)) return { name: "AGENTS.md", status: "fail", detail: "missing — the contract was never installed" };
  const content = readFileSync(agentsPath, "utf8");
  const rules = (content.match(/^[ \t]*(?:\d+\.|-)[ \t]+\S/gm) ?? []).length;
  const lines = content.split("\n").length;
  return { name: "AGENTS.md", status: lines <= 120 && rules >= 6 ? "ok" : "warn", detail: `${rules} rules · ${lines} lines${lines > 120 ? " (over the context ceiling)" : ""}` };
}

function checkEngHome(): CheckResult | null {
  const override = process.env["AI_ENG_HOME"];
  if (!override) return null;
  const effective = home();
  const where = effective === override
    ? `AI_ENG_HOME=${override} moves the machine home (canon, carriers and rules) there`
    : `AI_ENG_HOME=${override} is refused inside a repository — the machine home stays ${effective}`;
  return {
    name: "AI_ENG_HOME",
    status: "warn",
    detail: `${where} · unset AI_ENG_HOME (remove it from the environment) to return to ~/.ai-engineering`,
  };
}

function checkConfig(gap: string | null, surfaces: string[]): CheckResult {
  // 3. config.toml — this IS the gate. Absent, corrupt and declared are three
  //    different states, and "I could not read it" must never read as ok: the chain
  //    treats an unreadable file as an undeclared repo, so a green here would be a
  //    lie about the exact file the policy hangs on (F2).
  const detail = gap === null
    ? `governed · surfaces: ${surfaces.length > 0 ? surfaces.join(", ") : "none declared"}`
    : ({
        "no-config": "absent — the gate reads this file; without it this repo is not governed",
        "corrupt-config": "unparseable — the chain treats this repo as ungoverned; fix the TOML or re-run ai-eng init",
        "no-surfaces": "no [surfaces] enabled list — the gate needs the declaration, not just the file",
      } as Record<string, string>)[gap] ?? "no repository above this directory";
  return { name: "config.toml", status: gap === null ? "ok" : "fail", detail };
}

async function checkMirrors(root: string | null): Promise<CheckResult | null> {
  // 3b. Skill mirrors: the canon only reaches IDEs through them. A mirror dir
  //    missing its links fails in silence (an ENOENT inside installCanon).
  if (!root) return null;
  const { mirrorTargets } = await import("../surfaces/canon-install.ts");
  const mirrors = mirrorTargets();
  let mirrorOK = 0;
  let mirrorBroken = 0;
  for (const target of mirrors) {
    if (!existsSync(target.dir)) {
      mirrorBroken += 1;
      continue;
    }
    // A dangling link is not a mirror: the canon it pointed at is gone, so the
    // editor reads an empty directory. Resolution is what makes the link real.
    const liveLinks = readdirSync(target.dir, { withFileTypes: true }).filter((e) => e.isSymbolicLink() && existsSync(join(target.dir, e.name)));
    if (liveLinks.length > 0) mirrorOK += 1;
    else mirrorBroken += 1;
  }
  return {
    name: "mirrors",
    status: mirrorBroken === 0 ? "ok" : "warn",
    detail: mirrorBroken === 0 ? `${mirrorOK}/${mirrors.length} mirrors carry linked skills` : `${mirrorBroken}/${mirrors.length} mirrors empty or missing → ai-eng init --global`,
  };
}

function checkCanon(): CheckResult {
  // 4. Canon: skills and page templates must byte-match the binary's payload.
  //    The repo lock never contains skills (it lists hooks, settings, config), so
  //    filtering the lock by skills/ counts 0 forever. A skills folder that matches
  //    with templates missing is still incomplete: canonDrift counts both.
  const canon = canonDrift(home());
  const canonTotal = canon.verified + canon.drift + canon.missing;
  // A canon can be complete and dirty at once: an orphan is invisible to a payload
  // walk, so without the extras walk a renamed asset sits in every install while
  // this line reads 101/101. `foreign` is reported and never counted against
  // health — it is somebody's, and we do not delete it.
  const canonBits = [`${canon.verified}/${canonTotal} files verified`, `${canon.drift} drift`, `${canon.missing} missing`];
  // Stale is ai-eng's own (a page, skill, agent or script this binary no longer ships):
  // update sweeps it, and names any path the filesystem refuses.
  if (canon.stale > 0) canonBits.push(`${canon.stale} stale (ai-eng update sweeps what ai-eng no longer ships)`);
  if (canon.foreign > 0) canonBits.push(`${canon.foreign} not ours (left alone)`);
  return { name: "canon", status: canon.drift === 0 && canon.missing === 0 && canon.stale === 0 ? "ok" : "warn", detail: canonBits.join(" · ") };
}

function checkAssets(root: string | null): CheckResult | null {
  // 4b. Assets outdated: the installed lock records which binary version installed
  //    it. Binary newer than lock → the repo runs stale hooks (distinct
  //    from "a newer binary exists" — only update fixes this one).
  const lockPath = root ? join(root, ".ai-engineering", "ai-eng.lock") : null;
  if (!lockPath || !existsSync(lockPath)) {
    // Silent absence lets a half-uninstalled repo hide: no lock is a state, not a
    // non-event — say so.
    if (!root) return null;
    return { name: "assets", status: "warn", detail: "no ai-eng.lock — governance files were never (re)installed: run ai-eng init" };
  }
  const lockVersion = String(parseLock(readFileSync(lockPath, "utf8")).version || "");
  let detail: string;
  if (!lockVersion) detail = "lock has no version — run ai-eng update";
  else if (lockVersion === VERSION) detail = `installed by ${VERSION}`;
  else detail = `binary ${VERSION} · files installed by ${lockVersion} → ai-eng update`;
  return { name: "assets", status: lockVersion === VERSION ? "ok" : "warn", detail };
}

/** The hooks folder git reads, as the row prints it: relative inside the repo, absolute
 *  outside it (a custom core.hooksPath, or a linked worktree's shared git dir). */
function shownHooksDir(root: string, hooksDir: string): string {
  // Asked without `--path-format`, git answers in its own spelling: relative exactly when
  // it reads the folder from inside the work tree. Letting git say which case this is
  // keeps the row the same on every platform — comparing its answer against a
  // re-resolved root instead disagreed on Windows, where the two spell the drive, the
  // separators and a short temp name differently.
  const spelled = personalGit(root, ["rev-parse", "--git-path", "hooks"]);
  const own = spelled.status === 0 ? spelled.stdout.trim() : "";
  // No repository to answer from: the floor's own folder under the root is the one the
  // row has always named, and the one `ai-eng init` would fill.
  const shown = own === "" ? ".git/hooks" : isAbsolute(own) ? hooksDir : own;
  return `${shown.replaceAll("\\", "/")}/`;
}

/** The main checkout whose shared git dir a linked worktree reads, or `""` when this root
 *  owns the hooks folder it fills. Init writes `<cwd>/.git/hooks`, and in a linked worktree
 *  `.git` is a file naming another checkout's git dir, so init run here reaches nothing git
 *  reads. A git dir no checkout owns (a bare repository) names no checkout either. */
function initCheckout(root: string): string {
  const located = personalGit(root, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"]);
  if (located.status !== 0) return "";
  const [common = "", own = ""] = located.stdout.trim().split("\n");
  return common === own || basename(common) !== ".git" ? "" : dirname(common);
}

/** The next step for a missing floor, as `git config --show-scope --get core.hooksPath`
 *  answers it (`global\t/…`), with `checkout` naming the main checkout init has to run in
 *  when this root is a linked worktree. Init installs in `.git/hooks/` and never redirects
 *  a `core.hooksPath` of the user's, so naming init alone sends the person round the same
 *  FAIL; the unset has to carry the scope the value lives in, because `--unset` without a
 *  flag reaches the local one only, and an environment override is not a file to unset. */
function repairForHooksPath(answered: string, checkout: string): string {
  const init = checkout === "" ? "run ai-eng init" : `run ai-eng init in the main checkout at ${checkout}`;
  const tab = answered.indexOf("\t");
  const scope = tab < 0 ? "" : answered.slice(0, tab);
  const value = (tab < 0 ? answered : answered.slice(tab + 1)).trim();
  if (value.length === 0) return init;
  if (scope === "command") {
    return `core.hooksPath is yours (${value}, environment): drop the GIT_CONFIG_COUNT override from the environment and ${init}, or call the ai-eng shim from your own hook`;
  }
  const named = scope === "" || scope === "local" ? value : `${value}, ${scope}`;
  const flag = scope === "" || scope === "local" ? "" : ` --${scope}`;
  return `core.hooksPath is yours (${named}): unset it with git config${flag} --unset core.hooksPath and ${init}, or call the ai-eng shim from your own hook`;
}

function checkGitFloor(root: string | null): CheckResult | null {
  // 5. git floor: marker-managed shims in .git/hooks/ + gitleaks present.
  if (!root) return null;
  // `--git-path hooks` is where git reads them: the shared git dir in a linked worktree,
  // where `.git` is a file and `.git/hooks` does not exist. The declared exception to R8:
  // the question is where git on THIS machine looks for hooks, and a global or system
  // core.hooksPath decides that. Isolated, it would call the floor installed for a
  // repository whose commits a foreign hooksPath still bypasses.
  const located = personalGit(root, ["rev-parse", "--path-format=absolute", "--git-path", "hooks"]);
  const hooksDir = located.status === 0 && located.stdout.trim() ? located.stdout.trim() : join(root, ".git", "hooks");
  const wired = FLOOR_HOOKS.every((name) => {
    const p = join(hooksDir, name);
    return existsSync(p) && readFileSync(p, "utf8").includes("ai-eng git floor shim");
  });
  const gitleaks = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  const gitleaksLine = gitleaks.status === 0 ? "present" : "MISSING (HARD FAIL)";
  const shown = shownHooksDir(root, hooksDir);
  const configured = personalGit(root, ["config", "--show-scope", "--get", "core.hooksPath"]);
  const repair = repairForHooksPath((configured.stdout ?? "").trim(), initCheckout(root));
  const detail = wired ? `marker hooks in ${shown} · gitleaks ${gitleaksLine}` : `marker hooks missing from ${shown} — ${repair}`;
  let status: CheckResult["status"];
  if (wired && gitleaks.status === 0) status = "ok";
  else if (wired) status = "warn";
  else status = "fail";
  return { name: "git floor", status, detail };
}

/** The secrets gate's own baseline: the live exemptions (.gitleaksignore fingerprints
 *  + .gitleaksrc.toml allowlist paths) against what was recorded the first time doctor
 *  looked. A widened allowlist is how a secret walks past the floor two commits later
 *  (widen in one commit, filter the secret in the next), so entries the baseline does
 *  not hold are a warning; narrowing is never a warning. Whether an entry is
 *  justified is the reader's call — the row names it. */
const ALLOWLIST_BASELINE = join(".ai-engineering", "allowlist-baseline.txt");

function liveAllowlistEntries(root: string): string[] {
  const entries: string[] = [];
  const ignorePath = join(root, ".gitleaksignore");
  if (existsSync(ignorePath)) {
    for (const line of readFileSync(ignorePath, "utf8").split("\n")) {
      const entry = line.trim();
      if (entry.length > 0 && !entry.startsWith("#")) entries.push(`ignore:${entry}`);
    }
  }
  const configPath = join(root, ".gitleaksrc.toml");
  if (existsSync(configPath)) {
    try {
      const parsed = Bun.TOML.parse(readFileSync(configPath, "utf8")) as { allowlist?: { paths?: unknown } };
      const paths = Array.isArray(parsed.allowlist?.paths)
        ? (parsed.allowlist.paths as unknown[]).filter((p): p is string => typeof p === "string")
        : [];
      entries.push(...paths.map((p) => `path:${p}`));
    } catch {
      entries.push("config:unreadable");
    }
  }
  return entries;
}

function checkSecretsAllowlist(root: string | null): CheckResult | null {
  // Only a governed repo carries a baseline: creating .ai-engineering in a repo that
  // never ran init would be doctor governing by side effect.
  if (!root || !existsSync(join(root, ".ai-engineering"))) return null;
  const live = liveAllowlistEntries(root);
  if (live.length === 0) return null;
  const baselinePath = join(root, ALLOWLIST_BASELINE);
  const baseline = existsSync(baselinePath)
    ? readFileSync(baselinePath, "utf8").split("\n").map((l) => l.trim()).filter((l) => l.length > 0)
    : null;
  if (baseline === null) {
    // First look: what exists now becomes the recorded baseline — the widening this
    // check exists for is the one that happens after a baseline is on disk.
    try {
      writeFileSync(baselinePath, `${live.join("\n")}\n`);
    } catch {
      return { name: "secrets allowlist", status: "warn", detail: `cannot record the baseline at ${ALLOWLIST_BASELINE} — the live allowlist holds ${live.length} entries` };
    }
    return { name: "secrets allowlist", status: "ok", detail: `baseline recorded (${live.length} ${live.length === 1 ? "entry" : "entries"})` };
  }
  const baselineSet = new Set(baseline);
  const widened = live.filter((entry) => !baselineSet.has(entry));
  if (widened.length === 0) return { name: "secrets allowlist", status: "ok", detail: `${live.length} ${live.length === 1 ? "entry matches" : "entries match"} the baseline` };
  return { name: "secrets allowlist", status: "warn", detail: `widened beyond the recorded baseline: ${widened.join(", ")} — review the commit that added it, or re-record the baseline if it is legitimate` };
}

function checkChainTest(gap: string | null): CheckResult {
  // 6. THE REAL TEST: adversarial payload must deny, under the latency ceiling.
  //    In a repo that never declared itself the allow IS the answer: the gate is
  //    open by design there, so calling it a broken chain would be a false alarm in
  //    every repo that has not run init — and a WARN a reader learns to ignore.
  const t0 = Date.now();
  const outcome = runChain(
    { tool_name: "Bash", tool_input: { command: "git commit -n -m x" }, tool_use_id: `doctor-${t0}`, session_id: `doctor-${t0}` },
    "PreToolUse",
    { inProcess: true, ignoreOverrides: true },
  );
  const ms = Date.now() - t0;
  let status: CheckResult["status"];
  let detail: string;
  if (gap !== null) {
    status = "warn";
    detail = `not governed (${gap}) — the chain applies no policy here, so an allow is the gate working`;
  } else if (outcome.action === "deny") {
    status = ms <= CEILING_MS ? "ok" : "warn";
    detail = `adversarial payload (git commit -n) → DENY in ${ms}ms`;
  } else {
    status = "fail";
    detail = `adversarial payload NOT denied (${outcome.action}) in ${ms}ms`;
  }
  return { name: "chain test", status, detail };
}

/** The deviation rule (LEARNINGS R1): the last 7 days of denies over 3x the preceding 7. Both
 *  windows are 7 days, so comparing sums is comparing daily means; 3x is fixed in
 *  code — a knob needs a band to calibrate against and there is one.
 *  The series comes from the RAW receipts (their 30-day TTL always covers the
 *  14-day window), never from summary.json: the aggregate is attacker-writable
 *  inside the repo like every local file, and a forged or deleted baseline is how
 *  run-1's audit found the WARN silenced while the line printed ok. A young repo
 *  (no runs at all in the prior week) has no baseline and stays SILENT — that is
 *  the honest absence of history, not a forgery.
 *  todo: names the dominant guard of the whole live window, not of the spike
 *  week per day — upgrade only if it ever misnames a real one. */
function denySpike(live: ReceiptSummary | null): { last7: number; prior7: number; guard: string } | null {
  if (live === null) return null;
  const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
  let last7 = 0;
  let prior7 = 0;
  let priorRuns = 0;
  for (let i = 0; i < 7; i += 1) last7 += live.daily[day(i)]?.denies ?? 0;
  for (let i = 7; i < 14; i += 1) {
    prior7 += live.daily[day(i)]?.denies ?? 0;
    priorRuns += live.daily[day(i)]?.runs ?? 0;
  }
  if (priorRuns === 0) return null; // no baseline in the raw trail: silent, not forgeable-by-absence
  // A storm, not a blip: the rule needs 3+ denies over the band. Without the floor,
  // doctor's own chain-test deny would out-shout a quiet prior week (1 vs 0) and the
  // row would WARN on every repo the human touches.
  if (last7 < 3 || last7 <= 3 * prior7) return null;
  const top = Object.entries(live.per_guard).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "chain";
  return { last7, prior7, guard: top };
}

function checkReceipts(dir: string | null, summary: ReceiptSummary): CheckResult {
  // 7. receipts aggregate vs budget — four numbers plus the top denier, the
  // ledger's repeats and the 7-day deviation, all on the same line.
  let detail = `last ${RECEIPT_HEALTH_WINDOW_DAYS}d: ${summary.total} runs · ${summary.denies} denies · p50 ${summary.p50}ms · p95 ${summary.p95}ms (ceiling ${CEILING_MS})`;
  if (summary.denies > 0) {
    const topOf = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "-";
    detail += ` · top ${topOf(summary.per_guard)}/${topOf(summary.per_tool)}`;
  }
  let repeats = 0;
  try {
    const ledger = JSON.parse(readFileSync(join(dir!, "denies.json"), "utf8")) as DenyLedger;
    // Forged shapes (string n, NaN, object) coerce to 0, never NaN — the repeats
    // count a human reads cannot be made to vanish or inflate by writing the file
    // (audit run-1 F2b).
    repeats = Object.values(ledger).reduce((sum, e) => {
      const n = typeof e?.n === "number" && Number.isFinite(e.n) ? Math.floor(e.n) : 0;
      return sum + Math.max(0, n - 1);
    }, 0);
  } catch {
    /* no ledger yet */
  }
  if (repeats > 0) detail += ` · repeats ${repeats}`;
  const spike = denySpike(dir === null ? null : summary);
  if (spike) detail += ` · spike ${spike.last7} vs ${spike.prior7} the week before (${spike.guard})`;
  return { name: "receipts", status: summary.p95 <= CEILING_MS && spike === null ? "ok" : "warn", detail };
}

function checkFriction(summary: ReceiptSummary): CheckResult {
  // 7b. friction rate: denies per 1000 real chain calls + false-positive count, so a
  // 50% deny rate or labelled false positives can never pass silently under latency-only checks.
  const overRate = summary.friction_calls >= MIN_FRICTION_SAMPLE && summary.denies_per_1000 > FRICTION_BUDGET_PER_1000;
  const hasFalsePositives = summary.false_positives > 0;
  let detail = `${summary.denies_per_1000} denies/1000 (${summary.friction_denies}/${summary.friction_calls} calls · ${summary.false_positives} false positives)`;
  if (overRate || hasFalsePositives) {
    detail += ` · over budget (${FRICTION_BUDGET_PER_1000}/1000, 0 false positives)`;
  }
  return { name: "friction", status: overRate || hasFalsePositives ? "warn" : "ok", detail };
}

function checkOverrides(root: string | null): CheckResult {
  // 8. overrides: active → permanent WARN until they expire; expired → the
  //    guard is live again but the entry is still dead config, so it is named with
  //    the fix; any other entry the chain refuses (no reason, no date, too far out, no
  //    such guard, a wildcard) is named with why. The row shows the action, not just the fact.
  const overrides = readOverrides(root);
  const now = Date.now();
  const described = overrides.map((entry) => {
    const days = overrideDaysLeft(entry, now);
    const problem = overrideProblem(entry, now);
    let label: string;
    if (problem !== null) label = `refused: ${problem}`;
    else if (days === 0) label = "expires today";
    else label = `expires in ${days}d`;
    return { entry, isExpired: days !== null && days < 0, label };
  });
  const rows = described
    .filter((d) => !d.isExpired)
    .map((d) => `${d.entry.name} — ${d.entry.reason.slice(0, 40)} (${d.label})`);
  const stale = described
    .filter((d) => d.isExpired)
    .map((d) => `${d.entry.name} — expired ${String(d.entry.until).slice(0, 10)} → remove it from .ai-engineering/overrides.toml`);
  const detail = described.length === 0 ? "none active" : [...rows, ...stale].join(" · ");
  return { name: "overrides", status: described.length === 0 ? "ok" : "warn", detail };
}

/** A source tree is `src/` at the root, or `<package>/src/` one level down
 *  (`kit/src`, `web/src`). An empty `src/` still counts: the check is "code can
 *  live here", and the existing doctor pin is that directory's presence. */
function hasSourceTree(root: string): boolean {
  if (existsSync(join(root, "src"))) return true;
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return false;
  }
  for (const name of names) {
    if (name.startsWith(".") || name === "node_modules") continue;
    if (existsSync(join(root, name, "src"))) return true;
  }
  return false;
}

/** The manifests that say a folder holds code even with no src/ (a Go module, a Python
 *  package laid out flat). */
const CODE_MANIFESTS = ["package.json", "pyproject.toml", "setup.cfg", "go.mod", "Cargo.toml"];

function checkArch(root: string | null): CheckResult {
  // 9. layer rules. A repo with no code has nothing to layer yet, and that is fine. A repo
  //    with code and no rules is told where they come from: choosing layers is judgement,
  //    so the remedy is the skill that proposes them, not a file doctor could write.
  if (!root) return { name: "arch", status: "ok", detail: "no repo" };
  const rulesFile = archRulesFile(root);
  if (rulesFile) return { name: "arch", status: "ok", detail: `layer rules in ${rulesFile}` };
  const hasCode = hasSourceTree(root) || CODE_MANIFESTS.some((name) => existsSync(join(root, name)));
  if (!hasCode) return { name: "arch", status: "ok", detail: "no code yet — layer rules come once there is" };
  return { name: "arch", status: "warn", detail: "no layer rules — run /ai-refresh-project to propose them" };
}

function checkWebFloor(root: string | null): CheckResult {
  // 9b. The floor switches on by detection: a tree that renders a page gets the a11y CI job
  //     and no file to write. `web-floor.config.*` is the optional override the engine reads
  //     by itself (routes, widths, storage state), and the session cookies it points at must
  //     never be committed.
  if (!root) return { name: "web floor", status: "ok", detail: "no repo" };
  const { evidence, floorScript, moduleConfig, canOpen, source, configBase } = webFloorStanding(root);
  const hasConfig = hasWebFloorConfig(root);
  const storageState = hasConfig ? declaredStorageState(root) : null;
  if (storageState !== null && trackedByGit(root, storageState)) {
    return {
      name: "web floor",
      status: "warn",
      detail: `the storage state ${storageState} is tracked by git — it holds session cookies; gitignore it and never commit it`,
    };
  }
  if (evidence === null) {
    if (!hasConfig) return { name: "web floor", status: "ok", detail: "no page to measure — the floor arrives with a web UI" };
    return {
      name: "web floor",
      status: "warn",
      detail: "web-floor.config.* declares a floor, but nothing here gives the job a page to open — it switches on by detection, so no job runs it. Add the site framework, the index.html, the built page, the a11y script, or the reachable base this project really has",
    };
  }
  if (!canOpen && moduleConfig !== null) {
    return {
      name: "web floor",
      status: "warn",
      detail: `a page by detection (${evidence}), but doctor cannot confirm the job has a page to measure: a module config it does not run may set a base, and there is no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, and no start script it can serve — a start script counts only alongside a framework or a page`,
    };
  }
  if (!canOpen) {
    return {
      name: "web floor",
      status: "warn",
      detail: `a page by detection (${evidence}), but doctor cannot confirm the job has a page to measure: no a11y, web:floor or web-floor script, no built page git tracks in an output folder the job measures, no index.html entry page, no reachable base URL in web-floor.config.json, and no start script it can serve — a start script counts only alongside a framework or a page. Declare the script that measures the pages, or the start script that serves them`,
    };
  }
  const runs = floorScript ?? "the published engine";
  const measures = source === null ? "" : `, measuring ${source}`;
  const override = hasConfig && !configBase ? ", with web-floor.config.* as the override" : "";
  return {
    name: "web floor",
    status: "ok",
    detail: `a page by detection (${evidence}) — the a11y CI job runs ${runs}${measures}${override}`,
  };
}

function checkSpecSlot(root: string | null): CheckResult {
  // 10. milestone slots: a live contract, and the artifacts a dead one leaves behind.
  //     A milestone that never opened a contract has no live contract to close, so its
  //     brainstorm.html would stay immortal and doctor would call the slot clean —
  //     which is why orphans are reported.
  const specPath = root ? join(root, ".ai-engineering", "spec.html") : null;
  const hasContract = specPath !== null && existsSync(specPath);
  if (hasContract) {
    const lockPath = join(root ?? "", ".ai-engineering", "ai-eng.lock");
    const pinned = existsSync(lockPath) ? Boolean(parseLock(readFileSync(lockPath, "utf8")).spec_sha256) : false;
    // A pre-rename brainstorm.md under a live contract is stale slot material: the
    // slot is brainstorm.html since the artifact design landed. Name it so
    // the session deletes or migrates it instead of leaving it immortal.
    const legacy = root && existsSync(join(root, ".ai-engineering", "brainstorm.md"));
    if (pinned && legacy) return { name: "spec slot", status: "warn", detail: "contract approved (sha256 in lock) · legacy brainstorm.md present — migrate to brainstorm.html or delete it" };
    return { name: "spec slot", status: pinned ? "ok" : "warn", detail: pinned ? "contract approved (sha256 in lock)" : "live spec.html WITHOUT approval — STOP 1 pending or zombie contract" };
  }
  const orphans = root
    ? ["brainstorm.html", "recap.html"].filter((name) => existsSync(join(root, ".ai-engineering", name)))
    : [];
  if (orphans.length === 0) return { name: "spec slot", status: "ok", detail: "clean slot: 0 zombie contracts" };
  return { name: "spec slot", status: "warn", detail: `orphan ${orphans.join(" + ")} with no live contract — the milestone it belongs to is closed: delete it (git keeps the history)` };
}

function checkResearchCache(root: string | null): CheckResult {
  const cacheDir = root ? join(root, ".ai-engineering", "research-cache") : null;
  if (!cacheDir || !existsSync(cacheDir)) return { name: "research cache", status: "ok", detail: "no cache directory (created on first research run)" };
  const files = readdirSync(cacheDir).filter((f) => f.endsWith(".md"));
  if (files.length === 0) return { name: "research cache", status: "ok", detail: "empty cache" };
  const now = Date.now();
  const stale: string[] = [];
  const fresh: string[] = [];
  for (const file of files) {
    const filePath = join(cacheDir, file);
    try {
      const ageMs = now - statSync(filePath).mtimeMs;
      const ageDays = Math.floor(ageMs / 86_400_000);
      if (ageDays > 30) stale.push(`${file} (${ageDays}d)`);
      else fresh.push(file);
    } catch {
      fresh.push(file);
    }
  }
  const lines: string[] = [`${files.length} files`];
  if (stale.length > 0) lines.push(`${stale.length} stale (>30d): ${stale.join(", ")}`);
  if (fresh.length > 0) lines.push(`${fresh.length} fresh`);
  return { name: "research cache", status: stale.length > 0 ? "warn" : "ok", detail: lines.join(" · ") };
}

/** A missing carrier fails the row only when it is the only file its reader has on a verified
 *  host: then the denial the README promises there is gone. An unverified or advisory host
 *  promises no denial, and a verified host with a second carrier for the same reader warns
 *  whatever the state of that second carrier: the rule is the count, not redundancy. */
function isCarrierRequired(surface: Surface, carrier: Carrier): boolean {
  const readerCarriers = surface.carriers.filter((other) => other.reader === carrier.reader);
  return surfaceStanding(surface) === "enforced, verified" && readerCarriers.length === 1;
}

/** The Grok Build version `cursor-agent` answers with, or null for Cursor's own CLI and for
 *  no CLI. Grok Build installs itself under Cursor's command name but reads hooks by its own
 *  rules, so the file alone cannot tell whether a denial will land. Cursor's CLI answers with
 *  a date (`2026.11.22-e9042b2`), Grok Build with `grok 2.0.13 (…)`. */
function grokBuildAsCursorAgent(): string | null {
  // On Windows the CLI is a `.cmd` shim, which spawnSync cannot execute without a shell.
  const probe = spawnSync("cursor-agent", ["--version"], { encoding: "utf8", timeout: 5000, shell: process.platform === "win32" });
  return /^grok (\d+\.\d+\.\d+)/.exec((probe.stdout ?? "").trim())?.[1] ?? null;
}

function checkSurfaces(root: string | null, surfaces: string[], isVerbose: boolean): CheckResult[] {
  // 11. surfaces: two questions that must never share one line.
  //     (a) the MACHINE carrier — is it where that host actually reads, and is it the
  //         one this binary ships? Existence is not the question: the OMP carrier sat
  //         in `.agents/hooks/` for a year, absent from nothing and read by nobody.
  //     (b) the REPO declaration — for the two hosts whose readers live in the
  //         checkout, is their carrier in the repo?
  const rows: CheckResult[] = [];
  for (const id of surfaces) {
    const surface = SURFACES.find((s) => s.id === id);
    if (!surface) continue;
    const machine = machineCarrier(surface);
    const repo = repoCarrier(surface);
    const files = carrierFiles(id);
    const grokBuild = id === "cursor" ? grokBuildAsCursorAgent() : null;
    const parts: string[] = [];
    let status: CheckResult["status"] = "ok";
    let isMachineCarrierOurs = false;
    // Grok Build's file matters only where Grok Build answers to `cursor-agent`: Cursor's own
    // CLI never reads it, so its absence there is nothing to report.
    const isMachineCarrierRead = machine?.reader !== "grok-build" || grokBuild !== null;
    if (machine && files && (isMachineCarrierRead || existsSync(carrierPath(machine)))) {
      const absolute = carrierPath(machine);
      if (!existsSync(absolute)) {
        status = isCarrierRequired(surface, machine) ? "fail" : "warn";
        parts.push(`machine carrier ~/${machine.path} missing → ai-eng update`);
      } else if (machine.kind === "module") {
        // A missing chain bundle beside a current entry is drift, not a crash: the
        // half-installed module host is exactly the state this check exists to report,
        // and a health check that throws on it reports nothing at all.
        const chainPath = machine.chain === undefined ? null : carrierPath(machine, machine.chain);
        const chainDrift =
          chainPath !== null && files.chain !== null && (!existsSync(chainPath) || readFileSync(chainPath, "utf8") !== files.chain);
        const drift = readFileSync(absolute, "utf8") !== files.main || chainDrift;
        if (drift) status = "warn";
        parts.push(drift ? `machine carrier ~/${machine.path} is NOT the one this binary ships → ai-eng update` : `machine carrier ~/${machine.path} matches the binary`);
      } else {
        // A Windows install calls the .cmd/.exe shim by name, and an npm install on POSIX
        // calls the packaged binary by path (adapters.ts hookLauncher).
        const text = readFileSync(absolute, "utf8");
        const ours = /ai-eng chain /.test(portableHookText(text));
        const isPartial = ours && machine.reader === "grok-build" && !hasEveryShippedHook(text, files.main);
        isMachineCarrierOurs = ours && !isPartial;
        if (!isMachineCarrierOurs) status = "warn";
        const entries = isPartial ? "is missing some ai-eng entries → ai-eng update" : ours ? "carries the ai-eng entries" : "has no ai-eng entries → ai-eng update";
        parts.push(`machine carrier ~/${machine.path} ${entries}`);
        // A Windows render names one shim. Swap npm for bun (or back) and that name is gone:
        // the host errors on every call while the file still looks like ours.
        const current = hookLauncher();
        for (const launcher of new Set([...text.matchAll(/(ai-eng\.(?:cmd|exe)) chain /g)].map((match) => match[1]!))) {
          if (isOnPath(launcher) || !isOnPath(current)) continue;
          status = status === "fail" ? "fail" : "warn";
          parts.push(`machine carrier ~/${machine.path} calls ${launcher}, which is not on PATH; this PATH runs ${current} → ai-eng update`);
        }
        // The packaged binary goes with its package: uninstalled, superseded by a newer
        // install, or pinned to a different package copy, every hook line naming it drifts
        // or errors while the file still looks like ours.
        for (const binary of new Set([...text.matchAll(PACKAGED_BINARY_CALL)].map((match) => match[1]!))) {
          if (!existsSync(binary)) {
            status = status === "fail" ? "fail" : "warn";
            parts.push(`machine carrier ~/${machine.path} calls ${binary}, which no longer exists → ai-eng update`);
            continue;
          }
          const stamp = packagedBinaryStamp(binary);
          if (stamp !== VERSION) {
            status = status === "fail" ? "fail" : "warn";
            parts.push(
              `machine carrier ~/${machine.path} calls ${binary}, stamped ${stamp ?? "none"} instead of ${VERSION} → ai-eng update`,
            );
            continue;
          }
          if (current.startsWith("'") && current !== `'${binary}'`) {
            status = status === "fail" ? "fail" : "warn";
            parts.push(`machine carrier ~/${machine.path} calls ${binary}, not this install's ${current} → ai-eng update`);
          }
        }
      }
    }
    if (repo) {
      const present = root !== null && existsSync(join(root, repo.path));
      if (!present) {
        if (isCarrierRequired(surface, repo)) status = "fail";
        else if (status === "ok") status = "warn";
      }
      parts.push(present ? `repo carrier ${repo.path} present` : `repo carrier ${repo.path} missing → ai-eng update`);
    }
    if (parts.length === 0) parts.push("no carrier: guard wiring is not implemented for this host");
    if (grokBuild !== null && machine !== null) {
      const trust = isMachineCarrierOurs ? "; an interactive session runs it once you trust the folder" : "";
      parts.push(`cursor-agent on PATH is Grok Build ${grokBuild}, which runs ~/${machine.path} and not Cursor's hook file${trust}`);
    }
    // The row's own caveat, from one place: the surface's measured `note` field, not a
    // substring guess by the row printer. It runs to a paragraph with sources, so it
    // waits behind --verbose: a status row stays one line.
    if (isVerbose && surface.note !== undefined) parts.push(surface.note);
    // The enforced / advisory split closes the row: the note is the explanation, this is
    // the verdict, and the same column the capability matrix
    // (docs/surface-capability-matrix.md) records. A surface that only observes — or only
    // denies through the host's own permissions — is advisory, not enforced.
    parts.push(grokBuild !== null && !isMachineCarrierOurs ? "NOT enforced on this cursor-agent" : surfaceEnforcement(surface));
    rows.push({ name: `surface ${id}`, status, detail: parts.join(" · ") });
  }
  return rows;
}

type ClaudeHook = { event: string; command: string; isBlocking: boolean };

/** The ai-eng hook lines in Claude Code's settings, by event, and whether each one says
 *  `onFailure: "block"`. Null when the file is not an object we can read. */
function claudeHooks(settingsText: string): ClaudeHook[] | null {
  let settings: unknown;
  try {
    settings = JSON.parse(settingsText);
  } catch {
    return null;
  }
  const events = (settings as { hooks?: unknown } | null)?.hooks;
  if (events === null || typeof events !== "object") return null;
  const found: ClaudeHook[] = [];
  for (const [event, matchers] of Object.entries(events)) {
    if (!Array.isArray(matchers)) continue;
    for (const matcher of matchers) {
      const hooks = (matcher as { hooks?: unknown } | null)?.hooks;
      if (!Array.isArray(hooks)) continue;
      for (const hook of hooks as Array<{ command?: unknown; onFailure?: unknown } | null>) {
        // The installer's own marker, never the word "ai-eng" anywhere in the string: a line
        // of the user's that wraps or quotes our command is theirs, and this check must not
        // count it, judge it, or run it.
        if (!isOurs(hook)) continue;
        found.push({ event, command: (hook as { command: string }).command, isBlocking: hook?.onFailure === "block" });
      }
    }
  }
  return found;
}

/** Whether the installed file still runs every event the shipped one does. One event gone is
 *  a guard or a Stop check that never runs, in a file that still looks like ours. */
function hasEveryShippedHook(installedText: string, shippedText: string): boolean {
  const installed = claudeHooks(installedText) ?? [];
  const shipped = claudeHooks(shippedText) ?? [];
  return shipped.every(({ event }) => installed.some((hook) => hook.event === event && hook.command.includes(`chain ${event}`)));
}

/** How long the hook is given to reach the chain before the kill lands. A kill at spawn
 *  time would hit the shell that was told to run the hook, not the hook: the row would say
 *  "killed" about a process that never started. The host's own hook timeout is far longer, so
 *  a second spent starting is still mid-call. */
const KILL_AFTER_MS = 1000;

type KillOutcome = { isKilled: boolean; described: string };

/** Start the hook the way the host does and kill it before it can answer. Its stdin stays
 *  open so the chain is still waiting for its payload when the kill lands: a hook that died
 *  mid-call, not one that finished. */
function killHook(command: string): Promise<KillOutcome> {
  return new Promise((resolve) => {
    let isSettled = false;
    const finish = (outcome: KillOutcome): void => {
      if (isSettled) return;
      isSettled = true;
      resolve(outcome);
    };
    const child = spawn(command, { shell: true, detached: true, stdio: ["pipe", "ignore", "ignore"] });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopTimer = (): void => {
      if (timer !== undefined) clearTimeout(timer);
    };
    child.once("spawn", () => {
      timer = setTimeout(() => {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }, KILL_AFTER_MS);
    });
    // A spawn that fails, and a kill that lands on a child already gone, both emit "error":
    // unhandled, either one aborts the whole run instead of reporting this row.
    child.once("error", (error) => {
      stopTimer();
      finish({ isKilled: false, described: `could not be started (${error.message})` });
    });
    child.once("close", (status, signal) => {
      stopTimer();
      if (signal === "SIGKILL") return finish({ isKilled: true, described: "" });
      finish({ isKilled: false, described: signal === null ? `exited ${status} before the kill` : `exited on ${signal} before the kill` });
    });
  });
}

/** The recovery for a hook that cannot run, which is what a lockout looks like: `ai-eng`
 *  itself may be the missing piece, so the line that fixes it works without it. */
const CLAUDE_HOOK_RECOVERY = "run npx ai-engineering@latest update, or remove the ai-eng hook entries from ~/.claude/settings.json";

/** The first Claude Code release that honors `onFailure`: below it the host lets a crashed
 *  guard through, so a green row there would be a lie about the one thing this check proves. */
const CLAUDE_ONFAILURE_VERSION = "2.1.295";

/** The version `claude --version` reports, or null when no usable answer came back. */
function claudeHostVersion(): string | null {
  // On Windows an npm install is a `claude.cmd` shim, which spawnSync cannot execute without
  // a shell (adapters.ts probes opencode the same way). The timeout keeps a host that hangs
  // from stalling the whole run.
  const probe = spawnSync("claude", ["--version"], { encoding: "utf8", timeout: 2000, shell: process.platform === "win32" });
  const match = /^v?(\d+\.\d+\.\d+)/.exec((probe.stdout ?? "").trim());
  return match === null ? null : match[1]!;
}

async function checkKillTest(surfaces: string[]): Promise<CheckResult | null> {
  // 11c. the crash, across the host boundary. Inside the chain a throwing guard denies; a hook
  //      that dies, cannot start or times out is the host's call, and Claude Code lets the
  //      action through unless the hook says `onFailure: "block"` (hooks reference, 2.1.295+).
  //      Killing the real hook proves it dies without an answer; the flag decides what the host
  //      then does with that silence. Only the PreToolUse line carries the flag: a session that
  //      cannot start or end must not be stopped by the same missing binary.
  const surface = SURFACES.find((candidate) => candidate.id === "claude-code");
  const machine = surface === undefined ? undefined : machineCarrier(surface);
  if (!surfaces.includes("claude-code") || machine === undefined || machine === null) return null;
  const path = carrierPath(machine);
  if (!existsSync(path)) return null;
  const hooks = claudeHooks(readFileSync(path, "utf8"));
  const preToolUse = hooks?.find((hook) => hook.event === "PreToolUse");
  if (preToolUse === undefined) {
    const state = hooks === null
      ? `~/${machine.path} cannot be read as settings, so no ai-eng guard is in the host's hands`
      : `the ai-eng PreToolUse hook is missing from ~/${machine.path}, so every tool call goes unguarded`;
    return { name: "kill test", status: "warn", detail: `${state} → ${CLAUDE_HOOK_RECOVERY}` };
  }
  const hostVersion = claudeHostVersion();
  const isHostCurrent = hostVersion !== null && compareVersions(hostVersion, CLAUDE_ONFAILURE_VERSION) >= 0;
  const hostText = hostVersion === null
    ? "this host's Claude Code version could not be read, and a crash blocks on 2.1.295 and later only → update Claude Code, then run ai-eng doctor"
    : isHostCurrent
      ? `Claude Code ${hostVersion} reads it`
      : `Claude Code ${hostVersion} predates 2.1.295, the first release that blocks on a crash → update Claude Code`;
  const isCurrent = preToolUse.isBlocking && isHostCurrent;
  const verdict = !preToolUse.isBlocking
    ? `Claude Code lets the call through (an older settings file: the PreToolUse hook has no onFailure: block) → ${CLAUDE_HOOK_RECOVERY}`
    : isHostCurrent
      ? "Claude Code refuses the call (the PreToolUse hook sets onFailure: block)"
      : "the PreToolUse hook sets onFailure: block; whether this host blocks a crash on it is not established";
  const status: CheckResult["status"] = isCurrent ? "ok" : "warn";
  // The hook line is a POSIX shell command, so on Windows the kill waits for a Windows probe
  // and the row reads the installed line instead. PowerShell answers 0 for a shim that never
  // started unless the line defaults the status before the call; the same default is inert in
  // Git Bash, which reports the chain's own 127 there, and both statuses block.
  if (process.platform === "win32") {
    if (!preToolUse.command.includes(EXIT_STATUS_DEFAULT)) {
      return { name: "kill test", status: "warn", detail: `the Windows line has no fail-closed status default, so PowerShell answers 0 when the shim cannot start and an older settings file can let the call through (onFailure: block ${preToolUse.isBlocking ? "set" : "missing"}) → ${CLAUDE_HOOK_RECOVERY} · ${hostText}; the kill itself is a live-host follow-up` };
    }
    return { name: "kill test", status, detail: `${verdict} · the Windows line answers non-zero when the shim cannot start: 2 under PowerShell, 127 in Git Bash · ${hostText}; the kill itself is a live-host follow-up` };
  }
  const killed = await killHook(preToolUse.command);
  if (!killed.isKilled) {
    return { name: "kill test", status: "warn", detail: `the PreToolUse hook ${killed.described}, so this row proves nothing → ${CLAUDE_HOOK_RECOVERY}` };
  }
  return { name: "kill test", status, detail: `killed ai-eng chain PreToolUse mid-call → no verdict · ${verdict} · ${hostText}` };
}

function checkMachineState(surfaces: string[]): CheckResult | null {
  // 11b. the machine STATE — the third question, and the one no file answers: which
  //      binary wrote the carriers, and whether this one is older than that record. A
  //      downgrade is not cosmetic: the carrier is the new binary's, the chain it calls
  //      would be the old one, and the old one has no gate — so the policy would fall
  //      back onto repos that never asked for it (F7).
  const unavailable = machineStateUnavailable();
  if (unavailable !== null) return { name: "machine state", status: "warn", detail: refuseText(unavailable) };
  const state = readMachineState();
  if (Object.keys(state.carriers).length === 0) return null;
  const downgrade = state.version !== "" && state.version !== VERSION && compareVersions(state.version, VERSION) > 0;
  const changed = surfaces.filter((id) => {
    const files = carrierFiles(id);
    const recorded = state.carriers[id];
    return files !== null && recorded !== undefined && recorded !== carrierDefinition(files.main);
  });
  let status: CheckResult["status"];
  let detail: string;
  if (downgrade) {
    status = "warn";
    detail = `carriers were written by ${state.version} and this binary is ${VERSION} — a DOWNGRADE: they would call an older chain that has no gate → install ${state.version} again, or update with it`;
  } else if (changed.length > 0) {
    status = "warn";
    detail = `carrier definition changed since ${state.version}: ${changed.join(", ")}${changed.includes("codex") ? " — Codex re-asks for trust in /hooks after any byte change" : " → ai-eng update"}`;
  } else {
    status = "ok";
    detail = `carriers written by ${VERSION} · definitions unchanged`;
  }
  return { name: "machine state", status, detail };
}

function checkBehaviors(root: string | null): CheckResult {
  // 12. behaviors lint — same frontmatter rules as skills.
  const behaviorsDir = root ? join(root, ".agents", "behaviors") : null;
  if (behaviorsDir && existsSync(behaviorsDir)) {
    const bad: string[] = [];
    for (const entry of readdirSync(behaviorsDir)) {
      const behavior = join(behaviorsDir, entry, "BEHAVIOR.md");
      if (!existsSync(behavior)) continue;
      const lint = lintBehavior(readFileSync(behavior, "utf8"), entry);
      if (lint) bad.push(`${entry}: ${lint}`);
    }
    return { name: "behaviors", status: bad.length === 0 ? "ok" : "fail", detail: bad.length === 0 ? "frontmatter ok" : bad.join(" · ") };
  }
  return { name: "behaviors", status: "ok", detail: "no behaviors declared" };
}

async function runChecks(cwd = process.cwd(), isVerbose = false): Promise<{ results: CheckResult[]; fail: boolean }> {
  const root = repoRoot(cwd);
  const gap = governanceGap(root);
  const surfaces = gap === null ? enabledSurfaces() : [];
  const results: CheckResult[] = [checkAgents(root), checkConfig(gap, surfaces)];
  const engHome = checkEngHome();
  if (engHome) results.push(engHome);
  const mirrors = await checkMirrors(root);
  if (mirrors) results.push(mirrors);
  results.push(checkCanon());
  const assets = checkAssets(root);
  if (assets) results.push(assets);
  const floor = checkGitFloor(root);
  if (floor) results.push(floor);
  const allowlist = checkSecretsAllowlist(root);
  if (allowlist) results.push(allowlist);
  results.push(checkChainTest(gap));
  const dir = receiptsDir(root);
  const receiptSummary = summarizeReceipts(dir ?? undefined);
  results.push(checkReceipts(dir, receiptSummary));
  results.push(checkFriction(receiptSummary));
  results.push(checkOverrides(root));
  results.push(checkArch(root));
  results.push(checkWebFloor(root));
  results.push(checkSpecSlot(root));
  results.push(checkResearchCache(root));
  results.push(...checkSurfaces(root, surfaces, isVerbose));
  const state = checkMachineState(surfaces);
  if (state) results.push(state);
  const killTest = await checkKillTest(surfaces);
  if (killTest) results.push(killTest);
  results.push(checkBehaviors(root));
  return { results, fail: results.some((r) => r.status === "fail") };
}

/** The files whose citation protects an artifact from gc. spec.html, plan.html and
 *  brainstorm.html die at close, so immunity they granted would die with them. */
const PERMANENT_GOVERNORS = ["DECISIONS.md", "NOTICE", join(".ai-engineering", "arch.rules.json")];

/** Cited by a working file that outlives the milestone — the only immunity there is.
 *  The citation is the artifact's own name, or its number qualified by its folder
 *  (`research/014`): a bare `014` also matches `D-014`, and immunity handed out by a
 *  decision *number* would protect artifacts nobody ever referenced. */
function citedByGovernor(root: string, folder: string, name: string): boolean {
  const nnn = /^(\d{3})/.exec(name)?.[1];
  const qualified = nnn ? `${folder}/${nnn}` : null;
  for (const governor of PERMANENT_GOVERNORS) {
    const path = join(root, governor);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    if (text.includes(name)) return true;
    if (qualified !== null && text.includes(qualified)) return true;
  }
  return false;
}

/** Deleting from the tree is only safe when git already holds the file: the history IS
 *  the archive, and a file nobody committed has no history to fall back on. */
function trackedByGit(root: string, path: string): boolean {
  return isolatedGit(root, ["ls-files", "--error-unmatch", "--", path]).status === 0;
}

/** Age in days from the last commit that touched the path — an mtime is a checkout, not a date. */
function committedAgeDays(root: string, path: string): number | null {
  const out = isolatedGit(root, ["log", "-1", "--format=%ct", "--", path]);
  const seconds = Number(out.stdout.trim());
  return out.status === 0 && Number.isFinite(seconds) && seconds > 0 ? (Date.now() / 1000 - seconds) / 86_400 : null;
}

/** Should this entry be collected (deleted) during gc? Returns "immune" if cited
 *  by a governor, "collect" if old enough and tracked by git, "skip" otherwise. */
function collectVerdict(root: string, folder: string, dir: string, name: string, olderDays: number): "immune" | "collect" | "skip" {
  if (citedByGovernor(root, folder, name)) return "immune";
  const age = committedAgeDays(root, join(dir, name));
  if (age === null || age < olderDays || !trackedByGit(root, join(dir, name))) return "skip";
  return "collect";
}

function gcFolder(root: string, folder: string, maxFiles: number, olderDays: number): string[] {
  // The NNN folders: cited is immune, young is left alone, and only what git already
  // holds is ever deleted — the tree is the cache of the living, git is the archive.
  const lines: string[] = [];
  const dir = join(root, ".ai-engineering", folder);
  if (!existsSync(dir)) return lines;
  const entries = readdirSync(dir).filter((name) => name !== "summary.json");
  const collected: string[] = [];
  const notFiles: string[] = [];
  let immune = 0;
  for (const name of entries) {
    const verdict = collectVerdict(root, folder, dir, name, olderDays);
    if (verdict === "immune") { immune += 1; continue; }
    if (verdict === "skip") continue;
    // git tracks what is *inside* a directory, so a directory reaches "collect" — unlink would throw EISDIR.
    if (!lstatSync(join(dir, name)).isFile()) { notFiles.push(name); continue; }
    unlinkSync(join(dir, name));
    collected.push(`${folder}/${name}`);
  }
  if (collected.length > 0) lines.push(`✓ ${folder}/: archived ${collected.length} in git and deleted (${collected.join(", ")})`);
  if (notFiles.length > 0) lines.push(`⚠ ${folder}/: ${notFiles.length} entries are not plain files — left alone (${notFiles.join(", ")})`);
  if (immune > 0) lines.push(`  ${folder}/: ${immune} cited by a permanent governor — immune`);
  const remaining = readdirSync(dir).length;
  if (remaining > maxFiles) lines.push(`⚠ ${folder}/: ${remaining} > max_files=${maxFiles} — review before the next pass`);
  return lines;
}

/** Should this security run be pruned during gc? True if not cited by a governor,
 *  old enough, and already tracked by git. */
function shouldPruneRun(root: string, security: string, run: string, olderDays: number): boolean {
  if (citedByGovernor(root, "security", run)) return false;
  const age = committedAgeDays(root, join(security, run));
  if (age === null || age < olderDays || !trackedByGit(root, join(security, run))) return false;
  return true;
}

function gcSecurity(root: string, security: string, olderDays: number, keepRuns: number): string[] {
  // Security runs: the newest keep_runs are always live; beyond that the same rule.
  const lines: string[] = [];
  if (!existsSync(security)) return lines;
  const runs = readdirSync(security)
    .filter((name) => name.startsWith("run-"))
    // by the numeric suffix — run-10 is newer than run-2, but sorts before it as text
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const beyond = runs.slice(0, Math.max(0, runs.length - keepRuns));
  const collected: string[] = [];
  for (const run of beyond) {
    if (!shouldPruneRun(root, security, run, olderDays)) continue;
    rmSync(join(security, run), { recursive: true, force: true });
    collected.push(`security/${run}`);
  }
  if (collected.length > 0) lines.push(`✓ security/: archived ${collected.length} in git and deleted (keeping the last ${keepRuns})`);
  else if (runs.length > keepRuns) lines.push(`  security/: ${runs.length} runs, keeping the last ${keepRuns}`);
  return lines;
}

function gcResearchCache(root: string, olderDays: number): string[] {
  const cacheDir = join(root, ".ai-engineering", "research-cache");
  if (!existsSync(cacheDir)) return [];
  const files = readdirSync(cacheDir).filter((f) => f.endsWith(".md"));
  const now = Date.now();
  const deleted: string[] = [];
  for (const file of files) {
    const filePath = join(cacheDir, file);
    try {
      const ageMs = now - statSync(filePath).mtimeMs;
      const ageDays = Math.floor(ageMs / 86_400_000);
      if (ageDays > olderDays) {
        unlinkSync(filePath);
        deleted.push(`${file} (${ageDays}d)`);
      }
    } catch {
      /* skip */
    }
  }
  if (deleted.length > 0) return [`✓ research-cache/: pruned ${deleted.length} stale entries: ${deleted.join(", ")}`];
  return [];
}

/** A verdict is cached per session; a week past its last write, no session is still asking. */
const VERDICT_TTL_DAYS = 7;

/** A plain file at this path, never a link: gc only removes what it can see is ours. */
function isPlainFile(path: string): boolean {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/** The gitignored cache: verdicts past their week, and retention claims for days gone by.
 *  Neither is in git, and neither is read again once stale. */
function gcCache(root: string): string[] {
  const cache = safeProjectPath(root, ".ai-engineering/cache");
  if (cache === null || !existsSync(cache)) return [];
  return [...gcVerdicts(root), ...gcRetentionClaims(cache)];
}

function gcVerdictDir(dir: string): number {
  if (!existsSync(dir)) return 0;
  const cutoff = Date.now() - VERDICT_TTL_DAYS * 86_400_000;
  let deleted = 0;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!name.endsWith(".json") || !isPlainFile(path) || statSync(path).mtimeMs >= cutoff) continue;
    unlinkSync(path);
    deleted += 1;
  }
  return deleted;
}

/** The live book is under the machine home, beside the loop window. Files left in
 *  the repo from before that move are still swept: they are the writable allow
 *  the governed party used to be able to plant. */
function gcVerdicts(root: string): string[] {
  const legacy = safeProjectPath(root, ".ai-engineering/cache/verdicts");
  const live = join(home(), "cache", "verdicts");
  let deleted = gcVerdictDir(live);
  if (legacy !== null && legacy !== live) deleted += gcVerdictDir(legacy);
  return deleted > 0 ? [`✓ cache/verdicts/: ${deleted} older than ${VERDICT_TTL_DAYS} days deleted`] : [];
}

function gcRetentionClaims(cache: string): string[] {
  const today = `receipts-retention-${new Date().toISOString().slice(0, 10)}`;
  let claims = 0;
  for (const name of readdirSync(cache)) {
    if (!name.startsWith("receipts-retention-") || name === today || !isPlainFile(join(cache, name))) continue;
    unlinkSync(join(cache, name));
    claims += 1;
  }
  return claims > 0 ? [`✓ cache/: ${claims} old retention claim${claims === 1 ? "" : "s"} deleted`] : [];
}

/** Every plain file under a folder, by path relative to it; links are never followed. */
function filesUnder(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory() && !entry.isSymbolicLink()) out.push(...filesUnder(join(dir, entry.name), relative));
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}

/** Removes the folders under `dir` that the collection left empty, deepest first. */
function pruneEmptyFolders(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const child = join(dir, entry.name);
    pruneEmptyFolders(child);
    if (readdirSync(child).length === 0) rmSync(child, { recursive: true });
  }
}

/** The workflow artifacts (checkpoints, feature pages, test plans): the same rule as the
 *  NNN folders, file by file through every subfolder. Cited is immune, young stays, and only
 *  what git already holds is deleted. */
function gcWorkflow(root: string, olderDays: number): string[] {
  const dir = safeProjectPath(root, ".ai-engineering/workflow");
  if (dir === null || !existsSync(dir)) return [];
  const collected: string[] = [];
  for (const relative of filesUnder(dir).sort((a, b) => a.localeCompare(b, "en"))) {
    const path = join(dir, relative);
    if (collectVerdict(root, "workflow", dirname(path), basename(path), olderDays) !== "collect") continue;
    unlinkSync(path);
    collected.push(`workflow/${relative}`);
  }
  if (collected.length === 0) return [];
  pruneEmptyFolders(dir);
  return [`✓ workflow/: archived ${collected.length} in git and deleted (${collected.join(", ")})`];
}

/** `doctor --gc`: delete what ai-eng left behind and git no longer needs; the person
 *  commits the deletions in one commit. */
function gc(cwd = process.cwd()): string[] {
  const root = repoRoot(cwd);
  const lines: string[] = [];
  if (!root) return ["no repo: nothing to collect"];
  const config = loadConfig();
  const gcConfig = config["gc"] ?? {};
  const maxFiles = Number(gcConfig["max_files"] ?? 25);
  const ttlDays = receiptsTtlDays(config);
  const olderDays = Number(String(gcConfig["older_than"] ?? "90d").replace("d", ""));
  const keepRuns = Number(gcConfig["keep_runs"] ?? 5);
  const receipts = gcReceipts(root, ttlDays);
  if (receipts.refused !== null) {
    lines.push(`⚠ receipts: ${receipts.refused} is a link or resolves outside the repository — retention skipped, nothing deleted`);
    // Every folder below hangs off .ai-engineering: when that is not the repo's own, none is collected.
    if (receipts.refused === ".ai-engineering") return lines;
  }
  if (receipts.deleted > 0) lines.push(`✓ receipts: ${receipts.deleted} aggregated into summary.json and deleted (ttl ${ttlDays}d)`);
  for (const folder of ["research", "reports", join("design", "audits")]) {
    lines.push(...gcFolder(root, folder, maxFiles, olderDays));
  }
  lines.push(
    ...gcResearchCache(root, olderDays),
    ...gcSecurity(root, join(root, ".ai-engineering", "security"), olderDays, keepRuns),
    ...gcWorkflow(root, olderDays),
    ...gcCache(root),
  );
  if (lines.length === 0) lines.push("✓ gc: nothing to collect");
  return lines;
}

function lintBehavior(content: string, folder: string): string | null {
  const match = /^---\n([\s\S]*?)\n---/.exec(content);
  if (!match) return "no frontmatter";
  const body = match[1] ?? "";
  const name = /^name:\s*(.+)$/m.exec(body)?.[1]?.trim();
  if (name !== folder) return `name=${name} ≠ folder ${folder}`;
  const description = /^description:\s*(.+)$/m.exec(body)?.[1]?.trim() ?? "";
  if (description.length === 0 || description.length > 1024) return "description empty or >1024";
  return null;
}

export async function doctorMain(flags: { gc?: boolean; verbose?: boolean; json?: boolean; cwd?: string }): Promise<number> {
  if (flags.gc) {
    const spin = ui.spinner();
    spin.start("Collecting old files");
    const lines = gc();
    spin.stop();
    for (const line of lines) process.stdout.write(`${line}\n`);
    return 0;
  }
  if (flags.json === true) {
    // One document on stdout and no frame: a reader can pipe doctor into jq. The exit
    // code still mirrors the human run (2 when a check failed).
    const { results, fail } = await runChecks(flags.cwd, flags.verbose === true);
    const gateLatencies = gateClassLatencies(receiptsDir(repoRoot(flags.cwd)));
    const document = {
      schema: DOCTOR_JSON_SCHEMA,
      version: VERSION,
      generated_at: new Date().toISOString(),
      healthy: !fail,
      checks: results.map((r) => ({ name: r.name, status: r.status, detail: r.detail })),
      receipts_read: gateLatencies.receipts_read,
      gate_classes: gateLatencies.gate_classes,
    };
    process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
    return fail ? 2 : 0;
  }
  const root = repoRoot(flags.cwd) ?? flags.cwd ?? process.cwd();
  ui.frame(ui.frameTitle("doctor", basename(root), VERSION));
  const spin = ui.spinner();
  spin.start("Checking hooks");
  const { results, fail } = await runChecks(flags.cwd, flags.verbose === true);
  spin.stop();
  // One block per status — the eye scans three ideas, not twelve lines
  // (the ✓/▲/✗ families).
  const toRow = (r: CheckResult): ui.Row => ({ mark: r.status, text: `${r.name} · ${r.detail}` });
  const oks = results.filter((r) => r.status === "ok");
  const warns = results.filter((r) => r.status === "warn");
  const fails = results.filter((r) => r.status === "fail");
  if (fails.length > 0) ui.section("FAIL — the chain is broken here", fails.map(toRow));
  if (warns.length > 0) ui.section("Attention", warns.map(toRow));
  ui.section("Checks passed", oks.map(toRow));
  ui.summary(oks.length, warns.length, fails.length);
  ui.end(fail ? "Next: fix the FAIL lines, then ai-eng doctor" : "Chain verified.");
  return fail ? 2 : 0;
}
