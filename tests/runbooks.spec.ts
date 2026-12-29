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

const READINGS = join(import.meta.dir, "fixtures/web-page-check");
const BROUGHT_FAULTS = [
  ...[320, 390, 820, 1440].flatMap((width) => [
    `/ @${width}px [links] main > p:nth-of-type(5) > a links to "/offers-2027", which answered HTTP 404`,
    `/ @${width}px [axe] color-contrast on .note — Elements must meet minimum color contrast ratio thresholds`,
    `/ @${width}px [contrast] "From 14 euros a month" in main > p.note:nth-of-type(3) measures 1.92:1 (#bbbbbb on #ffffff at 16px); the floor is 4.5:1`,
  ]),
  "12 new faults",
];

/** Runs the comparison exactly as the page check's skill hands it to an agent. */
function faultsListed(before: string, after: string): string[] {
  const skill = readFileSync(join(built, "web-page-check/skills/web-page-check/SKILL.md"), "utf8");
  const comparison = /node -e '([^']+)'/.exec(skill)?.[1];
  if (comparison === undefined) throw new Error("the page check's skill holds no comparison");
  const run = spawnSync("node", ["-e", comparison, before, after], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout.trimEnd().split("\n");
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

  // The page check exists to count only the faults a change brings, so these two tests hold it to that.
  // Both readings are web-quality 1.4.0's own, of one page. Between them the page gained a first
  // paragraph and a broken link, its prices changed and its note turned pale.
  test("the page check lists only the faults a change brings", () => {
    expect(faultsListed(join(READINGS, "before.json"), join(READINGS, "after.json"))).toEqual(BROUGHT_FAULTS);
  });

  test("the page check lists a new broken link when the change repaired an old one", () => {
    const { findings } = JSON.parse(readFileSync(join(READINGS, "after.json"), "utf8")) as { findings: { message: string }[] };
    const repaired = join(work, "after-with-old-link-repaired.json");
    writeFileSync(repaired, JSON.stringify({ findings: findings.filter(({ message }) => !message.includes("/plans-2026")) }));

    expect(faultsListed(join(READINGS, "before.json"), repaired)).toEqual(BROUGHT_FAULTS);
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
