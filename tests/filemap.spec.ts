import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { BEGIN_MARKER, END_MARKER, renderFileMap, sourceFiles } from "../scripts/filemap.ts";

const ROOT = resolve(import.meta.dir, "..");
const FILEMAP = join(ROOT, "FILEMAP.md");

function render() {
  return renderFileMap(readFileSync(FILEMAP, "utf8"));
}

/** The file paths the generated block lists, read back from its own rows. */
function generatedPaths(): string[] {
  const { text } = render();
  const block = text.slice(text.indexOf(BEGIN_MARKER) + BEGIN_MARKER.length, text.indexOf(END_MARKER));
  const stack: string[] = [];
  const paths: string[] = [];
  for (const line of block.split("\n")) {
    const label = line.trim().split(" ")[0] ?? "";
    if (label === "" || label === "```") continue;
    const depth = (line.length - line.trimStart().length) / 2;
    const isFolder = label.endsWith("/");
    stack.length = depth;
    stack[depth] = isFolder ? label.slice(0, -1) : label;
    if (!isFolder) paths.push(stack.slice(0, depth + 1).join("/"));
  }
  return paths.sort();
}

/** The worktree top git resolves from here: the oracle asks the repository, not the copy. */
function gitTop(): string {
  return execFileSync("git", ["-C", ROOT, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
}

/** The skip rules, spelled out here: borrowing the generator's predicate would hide its regressions. */
const SKIPPED_FOLDERS = ["node_modules", "dist", "generated", "coverage"];

/** Whether the map should list this repository-relative file path. */
function isListedPath(path: string): boolean {
  const segments = path.split("/");
  const file = segments.pop() ?? "";
  const inSkippedFolder = segments.some((folder) => folder.startsWith(".") || SKIPPED_FOLDERS.includes(folder));
  return !inSkippedFolder && !file.startsWith(".");
}

/** The paths git holds under the generated roots, from two surfaces the generator does not use. */
function gitSurfacedPaths(): string[] {
  const top = gitTop();
  const tracked = execFileSync("git", ["-C", top, "ls-files", "--cached", "--", "src", "scripts"], {
    encoding: "utf8",
  });
  const status = execFileSync("git", ["-C", top, "status", "--porcelain", "-uall", "--", "src", "scripts"], {
    encoding: "utf8",
  });
  const paths = tracked.split("\n").filter((path) => path !== "");
  for (const line of status.split("\n")) {
    if (!line.startsWith("?? ")) continue;
    paths.push(line.slice(3));
  }
  return paths.filter(isListedPath).sort();
}

describe("FILEMAP.md source tree", () => {
  // The map promised updates nobody made and fell 47 files behind. The generator is
  // the promise now: an undescribed file, or a description left behind by a removed
  // one, fails here before it can drift.
  test("describes every folder and file under src/ and scripts/, and only those", () => {
    // A walk that returned nothing would pass the empty lists below, so pin that it walks.
    expect(sourceFiles()).toEqual(expect.arrayContaining(["src/cli.ts", "scripts/filemap.ts"]));
    expect(render()).toMatchObject({ missing: [], stale: [] });
  });

  test("is the map the tree generates, byte for byte", () => {
    const current = readFileSync(FILEMAP, "utf8");
    expect(render().text).toBe(current);
  });

  // The rows come from the generator's own walk, so a walk that drops tracked files would
  // otherwise pass here and be repaired by regenerating. Git's own surfaces are the oracle.
  // An untracked file is covered by the walk itself, not by this comparison: a clean
  // checkout has none, so both sides would still agree with `--others` gone.
  test("lists exactly the paths git holds under src/ and scripts/", () => {
    expect(generatedPaths()).toEqual(gitSurfacedPaths());
  });

  // A toolchain or an editor drops these into a source folder on a real machine; git
  // ignores them, and the map must too, or the gate demands a description of .DS_Store.
  test("leaves a dropped local file out of the walk and out of git's list alike", () => {
    const dropped = join(ROOT, "src", ".DS_Store");
    writeFileSync(dropped, "");
    try {
      expect(sourceFiles()).not.toContain("src/.DS_Store");
      expect(generatedPaths()).toEqual(gitSurfacedPaths());
    } finally {
      rmSync(dropped, { force: true });
    }
  });

  // The walk reads the disk, never the index, so it answers the same in a checkout and in
  // a copy outside any repository (the mutation sandbox). Consulting git there would
  // return nothing and be read as every described file having gone from the tree.
  test("walks a copy outside any git repository, skipping installs and dot-directories", () => {
    const copy = mkdtempSync(join(tmpdir(), "ai-eng-filemap-"));
    try {
      const files = [
        "src/a.ts",
        "src/nested/b.ts",
        "scripts/c.ts",
        "node_modules/pkg/d.ts",
        "src/.cache/e.ts",
        "src/.DS_Store",
        "scripts/trace.log",
      ];
      for (const path of files) {
        mkdirSync(join(copy, dirname(path)), { recursive: true });
        writeFileSync(join(copy, path), "");
      }
      expect(sourceFiles(copy)).toEqual(["scripts/c.ts", "src/a.ts", "src/nested/b.ts"]);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});
