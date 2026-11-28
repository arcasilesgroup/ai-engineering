import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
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

  // The rows come from the generator's own walk, so a walk that drops entries would
  // otherwise pass here and be repaired by regenerating. Git's list is the oracle.
  test("lists exactly the paths git would ship under src/ and scripts/", () => {
    const listed = execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", "--", "src", "scripts"],
      { cwd: ROOT, encoding: "utf8" },
    );
    const expected = listed.split("\n").filter((path) => path !== "").sort();
    expect(generatedPaths()).toEqual(expected);
  });
});
