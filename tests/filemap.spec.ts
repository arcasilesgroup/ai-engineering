import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderFileMap, sourceFiles } from "../scripts/filemap.ts";

const ROOT = resolve(import.meta.dir, "..");
const FILEMAP = join(ROOT, "FILEMAP.md");

function render() {
  return renderFileMap(readFileSync(FILEMAP, "utf8"));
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
});
