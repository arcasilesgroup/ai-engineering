// Six runbooks a person adds to Infinitary by git address: four hold eight skills, with `skills/`
// as their one source, and two are published as their folder stands. These checks build and
// publish them as the workflow does.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { buildRunbook, buildRunbooks, publishRunbooks, READY_RUNBOOKS, RUNBOOKS } from "../scripts/runbooks.ts";

const ROOT = join(import.meta.dir, "..");
// The endings Infinitary admits in an added runbook (its docs/runbooks.md).
const ADMITTED = new Set([".md", ".txt", ".json", ".html", ".css", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp"]);
const work = mkdtempSync(join(tmpdir(), "ai-eng-runbooks-spec-"));
const built = join(work, "built");

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout;
}

beforeAll(() => {
  buildRunbooks(ROOT, built);
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("skills offered as Infinitary runbooks", () => {
  test("four runbooks hold the eight skills as guidance Infinitary admits", () => {
    const offered = Object.fromEntries(
      RUNBOOKS.map(({ id }) => [id, readdirSync(join(built, id, "skills")).sort()]),
    );
    expect(offered).toEqual({
      "writing-and-documents": ["ai-audit-docs", "ai-write"],
      "design-and-web": ["ai-audit-design", "ai-geo-seo"],
      "security-and-load": ["ai-security", "ai-stress-test"],
      "advice-and-backlog": ["ai-architect", "ai-triage"],
    });
    expect(filesUnder(built).filter((file) => !ADMITTED.has(extname(file)))).toEqual([]);
  });

  test("a runbook differs from its skill only by the fetch notes and what Clean UI covers", () => {
    const changed = RUNBOOKS.flatMap(({ id }) => {
      const skills = join(built, id, "skills");
      return filesUnder(skills).filter(
        (file) => !readFileSync(join(skills, file)).equals(readFileSync(join(ROOT, "skills", file))),
      );
    });
    expect(changed.sort()).toEqual([
      "ai-audit-design/SKILL.md",
      "ai-geo-seo/SKILL.md",
      "ai-security/SKILL.md",
      "ai-triage/SKILL.md",
      "ai-write/references/interface-text.md",
    ]);
  });

  test("a runbook holds every guidance file of its skills", () => {
    for (const { id, skills } of RUNBOOKS) {
      const source = skills.flatMap((skill) =>
        filesUnder(join(ROOT, "skills", skill)).map((file) => `${skill}/${file}`),
      );
      expect(filesUnder(join(built, id, "skills")).sort()).toEqual(
        source.filter((file) => ADMITTED.has(extname(file))).sort(),
      );
    }
  });

  test("building over an earlier build is refused, so no old file ships", () => {
    const [first] = RUNBOOKS;
    expect(() => buildRunbook(ROOT, first!, join(built, first!.id))).toThrow("is not empty");

    const target = join(work, "ready-built-before");
    mkdirSync(join(target, "web-page-check"), { recursive: true });
    writeFileSync(join(target, "web-page-check", "old.md"), "from an earlier build");
    expect(() => buildRunbooks(ROOT, target)).toThrow("web-page-check is not empty");
  });

  test("a skill's program is fetched from the commit its fetch note names", () => {
    const skill = readFileSync(join(built, "design-and-web/skills/ai-geo-seo/SKILL.md"), "utf8");
    const commit = / ([0-9a-f]{40})$/m.exec(skill)?.[1] ?? "no commit named";
    expect(git(ROOT, "show", `${commit}:skills/ai-geo-seo/scripts/probe.mjs`)).toBe(
      readFileSync(join(ROOT, "skills/ai-geo-seo/scripts/probe.mjs"), "utf8"),
    );
  });

  test("publishing puts each runbook at its branch's root and repeats without a new commit", () => {
    const source = join(work, "source");
    const remote = join(work, "remote.git");
    git(work, "clone", "--quiet", "--shared", ROOT, source);
    git(work, "init", "--quiet", "--bare", remote);
    git(source, "config", "user.name", "Runbook test");
    git(source, "config", "user.email", "runbooks@example.invalid");

    publishRunbooks(source, remote);
    const tips = git(remote, "for-each-ref", "--format=%(refname:short) %(objectname)");
    const repeated = publishRunbooks(source, remote);

    expect(git(remote, "show", "runbook/design-and-web:runbook.json")).toContain('"skills": "skills"');
    expect(repeated.filter((line) => line.endsWith("unchanged"))).toHaveLength(6);
    for (const { id, source: folder } of READY_RUNBOOKS) {
      expect(git(remote, "rev-parse", `runbook/${id}^{tree}`)).toBe(git(source, "rev-parse", `HEAD:${folder}`));
    }
    expect(git(remote, "for-each-ref", "--format=%(refname:short) %(objectname)")).toBe(tips);
  });
});
