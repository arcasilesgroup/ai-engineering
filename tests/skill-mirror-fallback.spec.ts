// The Windows portability of the skill mirrors (Bloque 1, item 3): when the OS refuses
// symlinks — a stock Windows laptop without developer mode refuses `dir` symlinks — the
// mirrors fall back to a junction and then to a verified copy, so `init --global` still
// leaves every mirror usable; and the removal side sweeps ai-eng's copies while keeping
// the user's own folders. A copy is ai-eng's while it holds a text some version of ai-eng wrote:
// an update brings an older one to the installed text, and keeps and names an edited one.

import { afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digestOfFiles } from "../src/shared-skill-texts.ts";
import { inspectSkillCopies, installCanon, mirrorTargets } from "../src/surfaces/canon-install.ts";
import { removeMachineArtifacts } from "../src/surfaces/carriers-install.ts";
import { VERSION } from "../src/version.ts";

let sandbox: string;
const OWNED_ENV = ["AI_ENG_HOME", "PI_CODING_AGENT_DIR", "GIT_CONFIG_GLOBAL"] as const;
let inherited: Record<string, string | undefined> = {};

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "ai-eng-mirror-fallback-"));
  inherited = Object.fromEntries(OWNED_ENV.map((key) => [key, process.env[key]]));
});

afterEach(() => {
  for (const key of OWNED_ENV) {
    const value = inherited[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true });
  sandbox = mkdtempSync(join(tmpdir(), "ai-eng-mirror-fallback-"));
});

/** The no-links-at-all refusal: a stock Windows laptop without developer mode refuses
 *  `dir` symlinks, and an OS (or policy) that refuses links refuses `junction` too —
 *  so the chain ends at the verified copy on every platform, deterministically. */
function refuseDirSymlinks(): () => void {
  const original = fs.symlinkSync.bind(fs);
  const spy = spyOn(fs, "symlinkSync").mockImplementation((...args: unknown[]) => {
    if (args[2] === "dir" || args[2] === "junction") {
      const error = new Error("operation not permitted") as NodeJS.ErrnoException;
      error.code = "EPERM";
      throw error;
    }
    return (original as (...callArgs: unknown[]) => unknown)(...args);
  });
  return () => spy.mockRestore();
}

function useHome(name: string): string {
  const dir = join(sandbox, name);
  mkdirSync(join(dir, "skills"), { recursive: true });
  process.env["AI_ENG_HOME"] = dir;
  process.env["GIT_CONFIG_GLOBAL"] = join(dir, "gitconfig");
  delete process.env["PI_CODING_AGENT_DIR"];
  return dir;
}

function canonSkillNames(base: string): string[] {
  return readdirSync(join(base, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

function write(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

/** Puts skills an older release shipped, by name and SKILL.md text, into the canon and into
 *  ai-eng's record of what it installed. */
function recordRetired(base: string, skills: Record<string, string>): void {
  const recordPath = join(base, "canon-owned.json");
  const record = JSON.parse(readFileSync(recordPath, "utf8")) as { files: Record<string, string> };
  for (const [name, body] of Object.entries(skills)) {
    write(join(base, "skills", name, "SKILL.md"), body);
    record.files[`skills/${name}/SKILL.md`] = createHash("sha256").update(body).digest("hex");
  }
  writeFileSync(recordPath, JSON.stringify(record));
}

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** ai-debug as every release from 3.0.7 to 5.1.0 published it: one SKILL.md. */
const PUBLISHED_DEBUG = readFileSync(join(import.meta.dir, "fixtures", "release", "ai-debug-5.1.0.md"), "utf8");

/** Notes in the record that an earlier ai-eng wrote each text as the skill's whole folder. */
function recordEarlierTexts(base: string, texts: Record<string, string>): void {
  const recordPath = join(base, "canon-owned.json");
  const record = JSON.parse(readFileSync(recordPath, "utf8")) as { skillDigests: Record<string, string[]> };
  for (const [name, body] of Object.entries(texts)) {
    record.skillDigests[name] = [digestOfFiles(new Map([["SKILL.md", sha256(body)]])), ...(record.skillDigests[name] ?? [])];
  }
  writeFileSync(recordPath, JSON.stringify(record));
}

/** Puts one text as the whole folder of a skill in a mirror. */
function writeCopy(folder: string, body: string): void {
  rmSync(folder, { recursive: true, force: true });
  write(join(folder, "SKILL.md"), body);
}

const outdatedSkillCopies = (): number => inspectSkillCopies().flatMap((mirror) => mirror.outdated).length;

/** Every path under a folder, so a leftover of a replaced copy shows. */
const pathsUnder = (folder: string): string[] => readdirSync(folder, { recursive: true }).map(String).sort();

function keptFolderWarning(path: string): string {
  return `⚠ 1 folder(s) under the name of a skill ai-eng no longer ships differ from ai-eng's own copy — kept, yours to delete: ${path}`;
}

describe("skill mirrors without symlinks", () => {
  test("when the OS refuses skill symlinks, every mirror gets a verified copy and stays usable", () => {
    const base = useHome("copy-install");
    // A real directory of the user's under a canon skill's name is never replaced.
    write(join(base, ".claude", "skills", "ai-debug", "SKILL.md"), "mine\n");

    const refuse = refuseDirSymlinks();
    let lines: string[];
    try {
      lines = installCanon(VERSION);
    } finally {
      refuse();
    }

    const skills = canonSkillNames(base);
    expect(skills.length).toBeGreaterThan(0);
    const targets = mirrorTargets();
    for (const [index, target] of targets.entries()) {
      const expectedCopies = index === 0 ? skills.length - 1 : skills.length;
      expect(lines).toContain(`✓ Copy → ${target.label} (${expectedCopies} skills)`);
      for (const name of skills) {
        if (index === 0 && name === "ai-debug") continue;
        const entry = lstatSync(join(target.dir, name));
        expect(entry.isSymbolicLink()).toBe(false);
        expect(entry.isDirectory()).toBe(true);
        // Usable: the mirror holds exactly the canon's bytes.
        expect(readFileSync(join(target.dir, name, "SKILL.md"), "utf8")).toBe(readFileSync(join(base, "skills", name, "SKILL.md"), "utf8"));
      }
    }
    expect(readFileSync(join(base, ".claude", "skills", "ai-debug", "SKILL.md"), "utf8")).toBe("mine\n");
  });

  // Source: D-030. An update of an older installation removes the seven retired skills, and where
  // links are refused each mirror holds them as folders that no sweep of links reaches.
  test("an update takes a retired skill's copy out of every mirror, and keeps and names an edited one", () => {
    const base = useHome("copy-retired");
    const retired = { "ai-pr": "# ai-pr as 5.1.0 shipped it\n", "ai-brainstorm": "# ai-brainstorm as 5.1.0 shipped it\n" };
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordRetired(base, retired);
      for (const [name, body] of Object.entries(retired)) {
        for (const target of mirrorTargets()) write(join(target.dir, name, "SKILL.md"), body);
      }
      const edited = join(base, ".agents", "skills", "ai-pr", "SKILL.md");
      writeFileSync(edited, "edited by hand\n");

      const lines = installCanon(VERSION);

      expect(canonSkillNames(base)).not.toContain("ai-pr");
      const left = mirrorTargets().flatMap((target) => Object.keys(retired).map((name) => join(target.dir, name))).filter((path) => existsSync(path));
      expect(left).toEqual([join(base, ".agents", "skills", "ai-pr")]);
      expect(readFileSync(edited, "utf8")).toBe("edited by hand\n");
      expect(lines.filter((line) => line.includes("no longer ships differ"))).toEqual([keptFolderWarning(join(base, ".agents", "skills", "ai-pr"))]);
    } finally {
      refuse();
    }
  });

  // Source: D-030. Where links work, a mirror holds links to the retired skill, which go in
  // silence; only a folder of the person's that happens to have its name is worth a line.
  test("an update names a person's own folder under a retired skill's name, never ai-eng's links", () => {
    const base = useHome("linked-retired");
    const mine = join(base, ".claude", "skills", "ai-pr");
    write(join(mine, "SKILL.md"), "mine\n");
    installCanon(VERSION);
    recordRetired(base, { "ai-pr": "# ai-pr as 5.1.0 shipped it\n" });
    const linkedMirrors = mirrorTargets().map((target) => join(target.dir, "ai-pr")).filter((path) => path !== mine);
    for (const path of linkedMirrors) symlinkSync(join(base, "skills", "ai-pr"), path, "dir");

    const lines = installCanon(VERSION);

    expect(lines.filter((line) => line.includes("no longer ships differ"))).toEqual([keptFolderWarning(mine)]);
    expect(linkedMirrors.filter((path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined)).toEqual([]);
    expect(readFileSync(join(mine, "SKILL.md"), "utf8")).toBe("mine\n");
  });

  // Source: D-030. The retired skills are looked for on every update of an older installation, so
  // one mirror the person cannot read must cost a line, never the rest of the update.
  // Root reads every folder, so nothing is refused there.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("an update names a retired skill it cannot reach and finishes every other mirror", () => {
    const base = useHome("unreadable-retired");
    const retired = { "ai-pr": "# ai-pr as 5.1.0 shipped it\n" };
    const unreadable = join(base, ".claude", "skills");
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordRetired(base, retired);
      for (const target of mirrorTargets()) write(join(target.dir, "ai-pr", "SKILL.md"), retired["ai-pr"]);
      chmodSync(unreadable, 0o000);

      const lines = installCanon(VERSION);

      expect(lines.filter((line) => line.includes("did not let ai-eng check or remove"))).toEqual([
        `⚠ 1 path(s) under the name of a skill ai-eng no longer ships — the filesystem did not let ai-eng check or remove them; look at each, keep what is yours and delete the rest: ${join(unreadable, "ai-pr")}`,
      ]);
      expect(canonSkillNames(base)).not.toContain("ai-pr");
      const readable = mirrorTargets().filter((target) => target.dir !== unreadable);
      expect(readable.filter((target) => existsSync(join(target.dir, "ai-pr")))).toEqual([]);
    } finally {
      chmodSync(unreadable, 0o755);
      refuse();
    }
  });

  // Root ignores the mode, so nothing is refused there.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a removed skill's copy in a read-only folder stays whole, and the next install takes it out although the canon forgot the skill", () => {
    const base = useHome("retired-locked");
    const retired = { "ai-pr": "# ai-pr as 5.1.0 shipped it\n" };
    const locked = join(base, ".claude", "skills");
    const copy = join(locked, "ai-pr", "SKILL.md");
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordRetired(base, retired);
      recordEarlierTexts(base, retired);
      write(copy, retired["ai-pr"]);
      chmodSync(locked, 0o555);

      installCanon(VERSION);

      expect(readFileSync(copy, "utf8")).toBe(retired["ai-pr"]);
      expect(canonSkillNames(base)).not.toContain("ai-pr");
      chmodSync(locked, 0o755);
      expect(inspectSkillCopies().flatMap((mirror) => mirror.leftover)).toEqual(["~/.claude/skills/ai-pr"]);

      const lines = installCanon(VERSION);

      expect(lines).toContain(`✓ removed 1 copy of skills ai-eng no longer ships: ${join(locked, "ai-pr")}`);
      expect(pathsUnder(locked)).toEqual(pathsUnder(join(base, "skills")));
    } finally {
      chmodSync(locked, 0o755);
      refuse();
    }
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a removed skill's link in a read-only folder is named, and the next install takes it out", () => {
    const base = useHome("retired-link-locked");
    const locked = join(base, ".claude", "skills");
    const link = join(locked, "ai-pr");
    installCanon(VERSION);
    symlinkSync(join(base, "skills", "ai-pr"), link, "dir");
    chmodSync(locked, 0o555);
    try {
      const lines = installCanon(VERSION);

      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual([
        "⚠ ~/.claude/skills: 1 link(s) to a skill ai-eng no longer ships not removed — the filesystem refused: ai-pr. Make the folder writable, then run ai-eng update",
      ]);
      chmodSync(locked, 0o755);
      expect(inspectSkillCopies().flatMap((mirror) => mirror.leftover)).toEqual(["~/.claude/skills/ai-pr"]);
      installCanon(VERSION);
      expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  test("an install takes out an unedited copy of a skill removed before this run, and leaves an edited one and the person's own skill", () => {
    const base = useHome("retired-earlier");
    const earlier = { "ai-pr": "# ai-pr as 5.1.0 shipped it\n", "ai-brainstorm": "# ai-brainstorm as 5.1.0 shipped it\n" };
    const [unedited, edited, own] = ["ai-pr", "ai-brainstorm", "my-skill"].map((name) => join(base, ".agents", "skills", name));
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordEarlierTexts(base, earlier);
      write(join(unedited!, "SKILL.md"), earlier["ai-pr"]);
      write(join(edited!, "SKILL.md"), `${earlier["ai-brainstorm"]}mine\n`);
      write(join(own!, "SKILL.md"), "mine\n");

      const lines = installCanon(VERSION);

      expect(existsSync(unedited!)).toBe(false);
      expect(readFileSync(join(edited!, "SKILL.md"), "utf8")).toBe(`${earlier["ai-brainstorm"]}mine\n`);
      expect(readFileSync(join(own!, "SKILL.md"), "utf8")).toBe("mine\n");
      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual([keptFolderWarning(edited!)]);
    } finally {
      refuse();
    }
  });

  // Releases up to 5.1.0 dropped these from the record, so only the published names still say
  // that a folder under one was once ai-eng's.
  test("an install keeps and names an edited copy of a skill dropped before 5.1.0, in every mirror", () => {
    useHome("dropped-edited");
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      const edited = mirrorTargets().map((target) => join(target.dir, "ai-git-cleanup"));
      for (const folder of edited) writeCopy(folder, "edited by hand\n");

      const lines = installCanon(VERSION);

      for (const folder of edited) expect(readFileSync(join(folder, "SKILL.md"), "utf8")).toBe("edited by hand\n");
      expect(lines.filter((line) => line.includes("no longer ships differ"))).toEqual([
        `⚠ ${edited.length} folder(s) under the name of a skill ai-eng no longer ships differ from ai-eng's own copy — kept, yours to delete: ${edited.join(", ")}`,
      ]);
    } finally {
      refuse();
    }
  });

  test("an update brings a copy a published release wrote to the installed text, in every mirror", () => {
    const base = useHome("copy-published");
    for (const target of mirrorTargets()) writeCopy(join(target.dir, "ai-debug"), PUBLISHED_DEBUG);
    const refuse = refuseDirSymlinks();
    try {
      const lines = installCanon(VERSION);

      const installed = readFileSync(join(base, "skills", "ai-debug", "SKILL.md"), "utf8");
      expect(installed).not.toBe(PUBLISHED_DEBUG);
      for (const target of mirrorTargets()) {
        expect(readFileSync(join(target.dir, "ai-debug", "SKILL.md"), "utf8")).toBe(installed);
        expect(pathsUnder(target.dir)).toEqual(pathsUnder(join(base, "skills")));
        expect(lines).toContain(`✓ Copy → ${target.label} (${canonSkillNames(base).length} skills)`);
      }
      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual([]);
    } finally {
      refuse();
    }
  });

  test("an update brings a copy an earlier run recorded to the installed text, files added or gone since included", () => {
    const base = useHome("copy-recorded");
    const earlier = { "ai-verify": "# ai-verify as an earlier ai-eng wrote it, in one file\n" };
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordEarlierTexts(base, earlier);
      for (const target of mirrorTargets()) writeCopy(join(target.dir, "ai-verify"), earlier["ai-verify"]);
      expect(outdatedSkillCopies()).toBe(mirrorTargets().length);

      installCanon(VERSION);

      expect(outdatedSkillCopies()).toBe(0);
      for (const target of mirrorTargets()) expect(pathsUnder(target.dir)).toEqual(pathsUnder(join(base, "skills")));
      // The record still knows the earlier text: another machine folder may hold it.
      const record = JSON.parse(readFileSync(join(base, "canon-owned.json"), "utf8")) as { skillDigests: Record<string, string[]> };
      expect(record.skillDigests["ai-verify"]).toHaveLength(2);
      expect(record.skillDigests["ai-note"]).toHaveLength(1);
    } finally {
      refuse();
    }
  });

  test("an update keeps and names an older copy the person edited or added a file to", () => {
    const base = useHome("copy-edited");
    const edited = join(base, ".agents", "skills", "ai-debug");
    const extended = join(base, ".claude", "skills", "ai-debug");
    for (const folder of [edited, extended]) writeCopy(folder, PUBLISHED_DEBUG);
    writeFileSync(join(edited, "SKILL.md"), `${PUBLISHED_DEBUG}\nmy own line\n`);
    writeFileSync(join(extended, "my-notes.md"), "mine\n");
    const refuse = refuseDirSymlinks();
    try {
      const lines = installCanon(VERSION);

      expect(readFileSync(join(edited, "SKILL.md"), "utf8")).toBe(`${PUBLISHED_DEBUG}\nmy own line\n`);
      expect(readFileSync(join(extended, "SKILL.md"), "utf8")).toBe(PUBLISHED_DEBUG);
      expect(readFileSync(join(extended, "my-notes.md"), "utf8")).toBe("mine\n");
      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual(["~/.claude/skills", "~/.agents/skills"].map((label) =>
        `⚠ ${label}: 1 folder(s) under a skill's name differ from ${join(base, "skills")} — kept, never overwritten: ai-debug. To take the installed text, move the folder away, then run ai-eng init --global`));
      expect(outdatedSkillCopies()).toBe(0);
    } finally {
      refuse();
    }
  });

  // Root writes in a read-only folder, so nothing is refused there.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a copy the filesystem will not let go stays whole and named, and the next update brings it up to date", () => {
    const base = useHome("copy-refused");
    const locked = join(base, ".claude", "skills");
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      writeCopy(join(locked, "ai-debug"), PUBLISHED_DEBUG);
      chmodSync(locked, 0o555);

      const lines = installCanon(VERSION);

      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual([
        "⚠ ~/.claude/skills: 1 skill folder(s) not refreshed completely — a file in use, or the filesystem refused: ai-debug. Close the agent that reads them, then run ai-eng update",
      ]);
      expect(readFileSync(join(locked, "ai-debug", "SKILL.md"), "utf8")).toBe(PUBLISHED_DEBUG);
      expect(outdatedSkillCopies()).toBe(1);

      chmodSync(locked, 0o755);
      installCanon(VERSION);
      expect(outdatedSkillCopies()).toBe(0);
      expect(pathsUnder(locked)).toEqual(pathsUnder(join(base, "skills")));
    } finally {
      chmodSync(locked, 0o755);
      refuse();
    }
  });

  test("a new copy refused halfway gives the older one back", () => {
    const base = useHome("copy-halfway");
    const refuse = refuseDirSymlinks();
    installCanon(VERSION);
    writeCopy(join(base, ".claude", "skills", "ai-debug"), PUBLISHED_DEBUG);
    const fullDisk = spyOn(fs, "cpSync").mockImplementation((_source: unknown, destination: unknown) => {
      write(join(String(destination), "SKILL.md"), "half a te");
      throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    });
    try {
      const lines = installCanon(VERSION);

      expect(lines.filter((line) => line.includes("not refreshed completely"))).toHaveLength(1);
      expect(readFileSync(join(base, ".claude", "skills", "ai-debug", "SKILL.md"), "utf8")).toBe(PUBLISHED_DEBUG);
      expect(readdirSync(join(base, ".claude", "skills")).sort()).toEqual(canonSkillNames(base));
    } finally {
      fullDisk.mockRestore();
      refuse();
    }
  });

  test("a retired skill's older copy goes with the skill, and the removal takes older copies too", () => {
    const base = useHome("copy-older-removal");
    const earlier = { "ai-pr": "# ai-pr as a release before the last one wrote it\n" };
    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
      recordRetired(base, { "ai-pr": "# ai-pr as 5.1.0 shipped it\n" });
      recordEarlierTexts(base, earlier);
      for (const target of mirrorTargets()) writeCopy(join(target.dir, "ai-pr"), earlier["ai-pr"]);

      const lines = installCanon(VERSION);

      expect(lines.filter((line) => line.startsWith("⚠"))).toEqual([]);
      expect(mirrorTargets().filter((target) => existsSync(join(target.dir, "ai-pr")))).toEqual([]);
    } finally {
      refuse();
    }
    for (const target of mirrorTargets()) writeCopy(join(target.dir, "ai-debug"), PUBLISHED_DEBUG);

    removeMachineArtifacts();

    expect(mirrorTargets().filter((target) => existsSync(join(target.dir, "ai-debug")))).toEqual([]);
  });

  test("the removal sweeps ai-eng's verified copies and keeps the user's own and edited folders", () => {
    const base = useHome("copy-removal");
    write(join(base, ".claude", "skills", "my-own-skill", "SKILL.md"), "mine\n");

    const refuse = refuseDirSymlinks();
    try {
      installCanon(VERSION);
    } finally {
      refuse();
    }
    // A copy edited after the install can no longer be proven ai-eng's, so it stays.
    const edited = join(base, ".agents", "skills", "ai-debug");
    writeFileSync(join(edited, "SKILL.md"), "edited by hand\n");

    removeMachineArtifacts();

    for (const name of canonSkillNames(base)) {
      if (name === "ai-debug") continue;
      for (const target of mirrorTargets()) {
        expect(existsSync(join(target.dir, name))).toBe(false);
      }
    }
    expect(readFileSync(join(base, ".claude", "skills", "my-own-skill", "SKILL.md"), "utf8")).toBe("mine\n");
    expect(readFileSync(join(edited, "SKILL.md"), "utf8")).toBe("edited by hand\n");
  });
});
