// `ai-eng update` — brings the machine and this repo up to date. First the binary
// (update-binary.ts): one registry read, the install delegated to the package manager
// that installed ai-eng, and a relaunch of the new binary. Then the sync, which is
// still ZERO network: the payload leaves the binary now installed. What
// What ai-eng wrote is ai-eng's and always receives this binary's bytes, edited or not
// (an edit is overwritten: commit or copy it first to keep it); what it never wrote, and seeded config the project edited, is the
// project's and is never rewritten.
// It refreshes BOTH halves ai-eng installed: the machine side (the global canon and
// its mirrors) and this repo's assets. cli-ux-14 work point 04: compute the sync
// plan first, show it, confirm Apply, then write — never the reverse. Human-facing lines go through
// src/ui.ts.

import { existsSync, readFileSync, writeFileSync, chmodSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { confirm, isCancel } from "@clack/prompts";
import { install, buildLock, lockText, parseLock, sha256, mergeSharedText, SEEDED_CONFIG } from "../install.ts";
import type { PlanEntry } from "../install.ts";
import { repoRoot, enabledSurfaces, home, isGoverned, ciProvider, CI_PROVIDERS } from "../env.ts";
import { canonDrift, isFilesystemRefusal, refusedChangeText, type CanonDrift } from "../embed.ts";
import { installCanon, inspectSkillCopies, keptRetiredText, type SkillCopies } from "../surfaces/canon-install.ts";
import { installMachineCarriers, sweepMovedRepoCarriers } from "../surfaces/carriers-install.ts";
import { machineStateFile } from "../surfaces/machine-state.ts";
import { retireNpmPowerShellShim } from "../surfaces/adapters.ts";
import { isolatedGit } from "../git/run.ts";
import { updateBinary } from "./update-binary.ts";
import { FLOOR_HOOKS } from "../floor/hooks.ts";
import { installLineRow, planEntries, refuseText } from "./init-shared.ts";
import { retiredPaths, retiredPlanNote, sweepRetiredAssets } from "./uninstall.ts";
import { VERSION } from "../version.ts";
import * as ui from "../ui.ts";
import { scriptedInput } from "../ui.ts";

export type SyncPlan = {
  current: string[]; // byte-identical to what this binary installs, or a merge with nothing to add
  updates: string[]; // ai-eng's, holding other bytes (an older release, or an edit): rewritten
  fresh: string[]; // not on disk yet
  yours: string[]; // the project's: never written by ai-eng, or seeded config it edited
  verbatim: string[]; // subset of current that byte-matches ours — provably ours
};
export function syncPlan(entries: PlanEntry[], root: string, previousAssets: Record<string, string>): SyncPlan {
  const plan: SyncPlan = { current: [], updates: [], fresh: [], yours: [], verbatim: [] };
  for (const entry of entries) {
    const absolute = join(root, entry.path);
    if (!existsSync(absolute)) {
      plan.fresh.push(entry.path);
      continue;
    }
    const currentHash = sha256(readFileSync(absolute, "utf8"));
    if (currentHash === sha256(entry.ours)) {
      plan.current.push(entry.path);
      plan.verbatim.push(entry.path);
      continue;
    }
    // A file we share with the user is never written whole: install() merges our entries
    // into it by marker, so the merge IS the update — and a settings file the user already
    // had before init is exactly the file that must receive our hooks. Planned as an
    // update only when the merge would really change it, so a second update says nothing.
    if (entry.merge === true) {
      const merged = mergeSharedText(readFileSync(absolute, "utf8"), entry.ours);
      if (!("refused" in merged) && merged.changed) plan.updates.push(entry.path);
      else plan.current.push(entry.path);
      continue;
    }
    const recorded = previousAssets[entry.path];
    if (!recorded || (SEEDED_CONFIG.has(entry.path) && currentHash !== recorded)) {
      plan.yours.push(entry.path); // never ai-eng's, or seeded config the project made its own
      continue;
    }
    plan.updates.push(entry.path); // ai-eng's: an older release, or an edit — rewritten
  }
  return plan;
}

function isCanonCurrent(canon: CanonDrift): boolean {
  return canon.drift === 0 && canon.missing === 0 && canon.stale === 0;
}

/** What the agents' skills folders still owe this binary, one phrase per kind. A matching canon
 *  says nothing about them: a folder refused during an earlier run stays behind it. */
function skillFoldersBehind(mirrors: readonly SkillCopies[]): string[] {
  const count = (kind: "outdated" | "missing" | "leftover"): number => mirrors.reduce((total, mirror) => total + mirror[kind].length, 0);
  const phrases: Array<[number, string, string]> = [
    [count("outdated"), "skill copy out of date", "skill copies out of date"],
    [count("missing"), "skill missing from an agent's folder", "skills missing from agents' folders"],
    [count("leftover"), "removed skill left behind", "removed skills left behind"],
  ];
  return phrases.filter(([total]) => total > 0).map(([total, one, many]) => `${total} ${total === 1 ? one : many}`);
}

/** The install names these itself; a run with nothing to repair has to as well. */
function keptRetiredRows(mirrors: readonly SkillCopies[]): ui.Row[] {
  const kept = mirrors.flatMap((mirror) => mirror.editedRetired);
  return kept.length === 0 ? [] : [{ mark: "warn", text: keptRetiredText(kept) }];
}

function unreadableRows(mirrors: readonly SkillCopies[]): ui.Row[] {
  return mirrors.flatMap(({ dir, unreadable }): ui.Row[] => unreadable === null ? [] : [{ mark: "warn", text: refusedChangeText(dir, unreadable) }]);
}

/** The machine half of an update: the global canon, the declared surfaces' carriers,
 *  the sweep of pre-2.2.0 repo carriers, and the git floor. Carriers live on the
 *  machine — at the home path each host actually reads (the carrier table in
 *  surfaces/adapters.ts and its carrier-install modules), not in the repo checkout — so none of it is a
 *  repo-side
 *  asset, and that is exactly why it must not sit behind the plan's early returns.
 *  `doctor` sends a machine that lost its carrier here ("→ ai-eng update"); a repo
 *  whose own assets are current is the normal shape of that machine, and returning
 *  before this made the remedy a no-op.
 *
 *  Every part reports, changed or not. A half that stays silent about the canon it just
 *  verified reads as a half that never looked, and "all 7 assets current" then buries the
 *  only question the run was asked. The rows carry the outcome, so there is no need for
 *  two kinds of proof: `written` for a change, `muted` for a part that checked out. */
function installMachineSide(root: string, canon: CanonDrift): { rows: ui.Row[]; written: number; unchecked: number } {
  const rows: ui.Row[] = [];
  let written = 0;
  // The repair rewrites edited pages and sweeps extras: a write, so it runs here, after Apply.
  const mirrors = inspectSkillCopies();
  const behind = skillFoldersBehind(mirrors);
  const canonRepair = isCanonCurrent(canon) && behind.length === 0 ? [] : installCanon(VERSION);
  // The install names a folder it cannot read itself.
  const unchecked = canonRepair.length > 0 ? [] : unreadableRows(mirrors);
  if (canonRepair.length > 0) {
    written += 1;
    const counts: Array<[number, string]> = [[canon.drift, "drifted"], [canon.missing, "missing"], [canon.stale, "stale"]];
    const why = [...counts.filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`), ...behind].join(" · ");
    rows.push({
      mark: "ok",
      text: isCanonCurrent(canon) ? "agents' skills folders were behind the global canon" : "global canon outdated or incomplete — re-installed",
      dim: why,
    });
    rows.push(...canonRepair.map((line) => installLineRow(line, "sub")));
  } else {
    rows.push({ mark: "muted", text: `global canon · ${canon.verified} files match ai-eng ${VERSION}` });
  }
  rows.push(...unchecked);
  if (canonRepair.length === 0) rows.push(...keptRetiredRows(mirrors));
  // Every update, healthy canon or not: npm writes the .ps1 back on a reinstall of the same version.
  const retiredShim = retireNpmPowerShellShim();
  if (retiredShim !== null) {
    rows.push(installLineRow(retiredShim));
    if (retiredShim.startsWith("✓")) written += 1;
  }
  const machineReport = installMachineCarriers(enabledSurfaces());
  written += machineReport.written.length;
  rows.push(...machineReport.written.map((path) => ui.fileRow("installed", path, "machine carrier")));
  written += machineReport.retired.length;
  rows.push(...machineReport.retired.map((path) => ui.fileRow("removed", path, "OpenCode loads every file in its plugin folder")));
  rows.push(...machineReport.untouched.map((path) => ui.fileRow("unchanged", path, "machine carrier already current")));
  rows.push(...machineReport.refused.map((refused): ui.Row => ({ mark: "warn", text: refuseText(refused) })));
  const moved = sweepMovedRepoCarriers(root);
  written += moved.removed.length;
  rows.push(...moved.removed.map((path) => ui.fileRow("removed", path, "moved to the machine")));
  rows.push(...moved.kept.map((path): ui.Row => ({ mark: "warn", text: `${path} kept`, dim: "not ours any more — review by hand" })));
  rows.push(...moved.refused.map((path): ui.Row => ({ mark: "warn", text: `${path} kept`, dim: "still ai-eng's, but it could not be removed or rewritten (changed meanwhile, or a read-only, locked or busy folder) — the next ai-eng update retries" })));
  // The ledger this half is written into: version + the hash of every carrier. Named
  // because it is the file a later `uninstall` reads, and an unreported write is the
  // question this report exists to answer.
  rows.push({ mark: "muted", text: `${machineStateFile()} · version + carrier hashes` });
  return { rows, written, unchecked: unchecked.length };
}

/** The block the machine half prints as — the same one in every path, so "nothing to
 *  write" and "3 written" are the same sentence with a different count. */
function machineSection(machine: { rows: ui.Row[]; written: number }): void {
  ui.section("Machine side", machine.rows, machine.written === 0 ? "nothing to write" : `${machine.written} written`);
}

/** Outside a repo there is no repo to sync: the binary step above, then the global canon. */
function updateMachineOnly(): number {
  ui.frame(ui.frameTitle("update", "this machine", VERSION));
  const canon = canonDrift(home());
  const mirrors = inspectSkillCopies();
  if (isCanonCurrent(canon) && skillFoldersBehind(mirrors).length === 0) {
    ui.section("Machine side", [{ mark: "muted", text: `global canon · ${canon.verified} files match ai-eng ${VERSION}` }, ...keptRetiredRows(mirrors), ...unreadableRows(mirrors)], "nothing to write");
  } else {
    ui.section("Machine side", installCanon(VERSION).map((line) => installLineRow(line)), isCanonCurrent(canon) ? "agents' skills folders were behind the global canon" : "global canon re-installed");
  }
  ui.end("outside a repo: the machine side only. Next: ai-eng update inside a repo.");
  return 0;
}

/** `binary: false` is init's re-init path: it syncs, and installing a new ai-eng is
 *  only ever asked for by the verb that says so. */
export async function updateMain(opts: { yes?: boolean; binary?: boolean } = {}): Promise<number> {
  if (opts.binary !== false) {
    const handedOver = await updateBinary({ yes: opts.yes === true });
    if (handedOver !== null) return handedOver;
  }
  const input = scriptedInput();
  const root = repoRoot();
  if (root === null) return updateMachineOnly();
  if (!isGoverned(root)) {
    ui.frame(ui.frameTitle("update", basename(root), VERSION));
    ui.fail("not in a governed repo — nothing written");
    ui.end("Next: ai-eng init");
    return 2;
  }
  const lockPath = join(root, ".ai-engineering", "ai-eng.lock");
  // A missing lock is a recoverable state, not an abort: `uninstall` (project
  // scope) deletes the lock but keeps config.toml, and init then hands off here
  // — "no lock, run init" is a deadlock. Empty
  // previous assets = nothing recorded as ours: absent files install fresh, any
  // file on disk is treated as the user's, and the lock is rebuilt at the end.
  const previous = existsSync(lockPath) ? parseLock(readFileSync(lockPath, "utf8")) : { version: "", assets: {} };
  const surfaces = enabledSurfaces();
  // An unknown provider would retire the gate the repo has: refuse before writing anything.
  const ci = ciProvider(root);
  if (typeof ci !== "string") {
    ui.frame(ui.frameTitle("update", basename(root), VERSION));
    ui.fail(`[ci].provider = "${ci.unknown}" is not one of ${CI_PROVIDERS.join(", ")} — nothing written`);
    ui.end("Next: fix .ai-engineering/config.toml");
    return 2;
  }
  const shipped = planEntries(surfaces, ci, root);
  // In a linked worktree `.git` is a file naming the shared git dir, and the hooks there are
  // the main checkout's: git runs the same shims for every worktree. Writing them from here
  // would mkdir under a file (ENOTDIR); the lock keeps their entries all the same, so a lock
  // committed from a worktree still says ai-eng owns them.
  const isLinkedWorktree = isLinkedWorktreeRoot(root);
  const isSharedHook = (path: string): boolean => isLinkedWorktree && path.startsWith(".git/hooks/");
  // Config is user-owned; update must not rewrite legacy keys or their bytes.
  const entries: PlanEntry[] = shipped.filter((entry) => entry.path !== CONFIG_PATH && !isSharedHook(entry.path));
  const plan = syncPlan(entries, root, previous.assets);
  // Recorded by an earlier release and no longer shipped: still ai-eng's, so it goes.
  const retired = retiredPaths(previous.assets, shipped);
  // Planned with the sweep's own decision: a settings file is stripped, not removed, and a path
  // the sweep keeps (escaping the repo, linked, absent) is no planned write.
  const retiredOnDisk = retired.flatMap((path) => {
    const note = retiredPlanNote(root, path, previous.assets);
    return note === null ? [] : [{ path, note }];
  });
  const pending = [...plan.updates, ...plan.fresh, ...retiredOnDisk.map((retiredRow) => retiredRow.path)];
  // Nothing to write, yet the lock still claims a file that is no longer ai-eng's (config
  // the project edited) or no longer shipped, or names an older binary — doctor asks for
  // `ai-eng update` then, so update must answer it: the lock is rebuilt with no Apply question.
  const isLockStale = retired.length > 0
    || plan.yours.some((path) => previous.assets[path] !== undefined)
    || (existsSync(lockPath) && previous.version !== VERSION);

  // The frame states the repo's state in plain words: "unknown" would be a fallback
  // lying about a recoverable state, and no internal verb reaches a user anyway.
  const origin = !existsSync(lockPath)
    ? "no ai-eng.lock here yet: ai-eng will create its files fresh"
    : previous.version
      ? `previous install by ai-eng ${previous.version}`
      : "previous install by an older ai-eng";
  ui.frame(ui.frameTitle("update", basename(root), VERSION));
  ui.info(origin);
  // The machine side travels with the repo side. The canon is what a surface
  // actually reads, and it drifts the moment the binary ships different skills —
  // twenty stale skills reported as "all assets current" is the gap, and
  // repairing it by hand means knowing that `init --global` does it. Same
  // predicate init and doctor use: health is a measurement.
  //
  // Repaired here, reported with the rest of the machine half: one block, printed
  // once. A canon section of its own printed before the questions left the run
  // looking like two unrelated commands (cli-ux-14).
  const canon = canonDrift(home());
  if (pending.length === 0 && !isLockStale) {
    // The repo half reports what it holds, not only how many: a bare "all 7 assets
    // current" cannot say whether anything was verified (cli-ux-14).
    ui.section("Repo assets", [
      { mark: "muted", text: `all ${plan.current.length} assets current — nothing to sync` },
      ...(plan.current.length > 0 ? [{ mark: "sub", text: ui.pathList(plan.current) } satisfies ui.Row] : []),
      ...yoursRows(plan.yours),
    ]);
    const machine = installMachineSide(root, canon);
    machineSection(machine);
    const nothingWritten = machine.unchecked === 0
      ? `Nothing written — the repo and the machine already match ai-eng ${VERSION} · Next: ai-eng doctor`
      : `Nothing written — ${machine.unchecked} agent folder(s) could not be checked · Next: make them writable, then ai-eng update`;
    ui.end(machine.written === 0 ? nothingWritten : `Machine side updated to ai-eng ${VERSION} · the repo already matched · Next: ai-eng doctor`);
    return 0;
  }
  // Concept blocks, not line-spam: one block per idea, and Apply only
  // when something will actually be written. There is no decision to ask about: a file
  // ai-eng wrote takes this binary's bytes, and a file of the project's is never touched.
  // A shared settings file is merged by marker: only ai-eng's entries change, so it is
  // never announced as overwritten, edited or not.
  const mergedPaths = new Set(entries.filter((entry) => entry.merge === true).map((entry) => entry.path));
  const rows: ui.Row[] = [
    ...plan.updates.map((path) => ui.fileRow("updated", path, updateNote(root, path, previous.assets, mergedPaths))),
    ...plan.fresh.map((path) => ui.fileRow("installed", path)),
    ...retiredOnDisk.map(({ path, note }) => note === "removed"
      ? ui.fileRow("removed", path, `no longer shipped by ai-eng ${VERSION}`)
      : ui.fileRow("updated", path, note)),
  ];
  if (plan.current.length > 0) {
    rows.push({ mark: "muted", text: `${plan.current.length} already current — untouched` }, { mark: "sub", text: ui.pathList(plan.current) });
  }
  rows.push(...yoursRows(plan.yours));
  ui.section("What needs to sync", rows, [
    plan.updates.length > 0 ? `${plan.updates.length} update${plan.updates.length === 1 ? "" : "s"}` : "",
    plan.fresh.length > 0 ? `${plan.fresh.length} new` : "",
    retiredOnDisk.length > 0 ? `${retiredOnDisk.length} retired` : "",
  ].filter((part) => part.length > 0).join(" · "));
  const writeCount = pending.length;
  const apply = opts.yes === true || writeCount === 0 ? true : await confirm({ message: `Apply? ${writeCount} write${writeCount === 1 ? "" : "s"}`, initialValue: true, input: input as never });
  if (isCancel(apply) || apply === false) {
    ui.cancelled("Nothing written.");
    return 0;
  }
  const report = install(root, entries, (path) => {
    const hash = previous.assets[path];
    return hash ? `sha256:${hash}` : null;
  });
  const retiredRows: ui.Row[] = [];
  const retiredKept = sweepRetiredAssets(root, retired, previous.assets, retiredRows);
  // Freshly written git shims must stay executable or git silently ignores them.
  const shimRefusals: ui.Row[] = [];
  for (const shim of FLOOR_HOOKS) {
    const shimPath = join(root, ".git", "hooks", shim);
    try {
      if (existsSync(shimPath)) chmodSync(shimPath, 0o755);
    } catch (error) {
      if (!isFilesystemRefusal(error)) throw error;
      shimRefusals.push({ mark: "warn", text: refusedChangeText(shimPath, error) });
    }
  }
  const resultRows: ui.Row[] = [
    { mark: "ok", text: `${report.written.length} asset${report.written.length === 1 ? "" : "s"} synced`, dim: "sha256 recorded in ai-eng.lock" },
    ...report.refused.map((refused): ui.Row => ({ mark: "warn", text: refuseText(refused) })),
    ...shimRefusals,
    ...retiredRows,
  ];
  ui.section("Synced", resultRows, report.yours.length > 0 ? `${report.yours.length} file${report.yours.length === 1 ? "" : "s"} of yours untouched` : "nothing of yours touched");
  machineSection(installMachineSide(root, canon));
  // The lock is the ownership ledger: it may only claim files this run actually
  // made ours — written now, or already byte-identical to ours (verbatim). A MERGED
  // file is ours by entry, not by hash: the merge is what puts our hooks in it, and
  // uninstall is what takes them back out, so the lock has to carry the path or the sweep
  // never finds it. A file we could not merge (not JSON) is not ours and is not claimed.
  // A file of the project's is never claimed: recording it would make the next update
  // overwrite it and uninstall delete it, and the binary never owned it.
  const refused = new Set(report.refused.map((entry) => entry.path));
  const merged = entries.filter((entry) => entry.merge === true && !refused.has(entry.path)).map((entry) => entry.path);
  const oursNow = new Set([...report.written, ...plan.verbatim, ...merged]);
  const lock = buildLock(
    // The shared hooks ride in plan order, so a lock written from a worktree diffs like one
    // written from the main checkout.
    shipped.filter((entry) => oursNow.has(entry.path) || isSharedHook(entry.path)),
    VERSION,
    { spec_sha256: previous.spec_sha256, base_sha: previous.base_sha },
  );
  // A recorded file this run could not write or remove (read-only, or a link now at its name)
  // is still ai-eng's: it keeps its previous entry, so the next update retries it and uninstall
  // knows it. So does config.toml while it holds the bytes ai-eng recorded: update never
  // rewrites it, yet until its first edit it is ai-eng's for uninstall to take back.
  const mergedEntries = new Set(entries.filter((entry) => entry.merge === true).map((entry) => entry.path));
  for (const [path, recorded] of Object.entries(previous.assets)) {
    const isRefusedWrite = refused.has(path) && !mergedEntries.has(path);
    const isUntouchedConfig = path === CONFIG_PATH && existsSync(join(root, path)) && sha256(readFileSync(join(root, path), "utf8")) === recorded;
    if (isRefusedWrite || retiredKept.includes(path) || isUntouchedConfig) lock.assets[path] = recorded;
  }
  try {
    writeFileSync(lockPath, lockText(lock));
  } catch (error) {
    if (!isFilesystemRefusal(error)) throw error;
    ui.section("Recorded", [{ mark: "warn", text: `ai-eng.lock not written — ${refusedChangeText(lockPath, error)}` }]);
    ui.end("The ownership ledger was not recorded · Next: make .ai-engineering/ writable, then ai-eng update");
    return 1;
  }
  ui.section("Recorded", [{ mark: "ok", text: `ai-eng.lock · ${Object.keys(lock.assets).length} assets with sha256` }]);
  const status = isolatedGit(root, ["status", "--porcelain"]);
  const changesAreVisible = status.status !== 0 || status.stdout.trim().length > 0;
  ui.end(changesAreVisible ? "Review the diff. Next: ai-eng doctor" : "Nothing to commit. Next: ai-eng doctor");
  return 0;
}

const CONFIG_PATH = ".ai-engineering/config.toml";

/** The block naming the project's files a run leaves alone. */
function yoursRows(yours: string[]): ui.Row[] {
  if (yours.length === 0) return [];
  return [{ mark: "muted", text: `${yours.length} yours (not written by ai-eng, or config you edited) — untouched` }, { mark: "sub", text: ui.pathList(yours) }];
}

/** What the Apply plan says an update does to one path. */
function updateNote(root: string, path: string, recorded: Record<string, string>, mergedPaths: ReadonlySet<string>): string {
  if (mergedPaths.has(path)) return `ai-eng's entries refreshed to ${VERSION}, your keys kept`;
  return isEditedSinceWritten(root, path, recorded)
    ? `edited since ai-eng wrote it — ai-eng's file, overwritten with ${VERSION} (commit or copy the edit first to keep it)`
    : `new version from binary ${VERSION}`;
}

/** Whether a file ai-eng wrote no longer holds the bytes the lock recorded for it. */
function isEditedSinceWritten(root: string, path: string, recorded: Record<string, string>): boolean {
  const hash = recorded[path];
  return hash !== undefined && sha256(readFileSync(join(root, path), "utf8")) !== hash;
}

/** True when `root` is a linked worktree: its `.git` is a file pointing at the shared git dir. */
function isLinkedWorktreeRoot(root: string): boolean {
  try {
    return statSync(join(root, ".git")).isFile();
  } catch {
    return false;
  }
}
