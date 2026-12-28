#!/usr/bin/env bun
/**
 * runbooks.ts — offers some skills as Infinitary runbooks (docs/skills.md, "As Infinitary runbooks").
 *
 *   bun scripts/runbooks.ts build <folder>    — write the runbook folders there
 *   bun scripts/runbooks.ts publish [remote]  — push each folder as the branch runbook/<id>
 *
 * `skills/` stays the one source: a runbook folder is built from it and lives only on its
 * generated branch, whose root Infinitary's "add from a git address" reads.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const PUBLIC_REPOSITORY = "https://github.com/arcasilesgroup/ai-engineering.git";

export interface Runbook {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly skills: readonly string[];
}

export const RUNBOOKS: readonly Runbook[] = [
  {
    id: "writing-and-documents",
    name: "Writing and documents",
    description: "Write documents and screen text, and check documents against what the project really holds.",
    skills: ["ai-write", "ai-audit-docs"],
  },
  {
    id: "design-and-web",
    name: "Design and web",
    description: "Measure visual defects in a real browser, and make a product findable by search and answer engines.",
    skills: ["ai-audit-design", "ai-geo-seo"],
  },
  {
    id: "security-and-load",
    name: "Security and load",
    description: "Audit code for exploitable vulnerabilities, and load a system until it breaks, safely.",
    skills: ["ai-security", "ai-stress-test"],
  },
  {
    id: "advice-and-backlog",
    name: "Advice and backlog",
    description: "Advise on how to build a project, and rank a GitHub or Azure DevOps backlog without changing it.",
    skills: ["ai-architect", "ai-triage"],
  },
];

// Infinitary admits guidance only (its docs/runbooks.md), so programs and page templates
// stay out of a runbook and the skill fetches them from the public repository when it runs.
const RUNBOOK_EXTENSIONS = new Set([".md", ".txt", ".json", ".html", ".css", ".svg", ".png", ".jpg", ".webp"]);
const FETCHED_EXTENSIONS = new Set([".mjs", ".cjs", ".tpl"]);
/** Type declarations and another host's metadata: a runbook session reads neither. */
const UNUSED_EXTENSIONS = new Set([".mts", ".yaml"]);

interface Replacement {
  readonly file: string;
  readonly from: string;
  readonly to: string;
}

/** What Infinitary's Clean UI runbook already tells a crewmate, left out of the runbook copy. */
const LEFT_TO_CLEAN_UI: readonly Replacement[] = [
  {
    file: "ai-write/references/interface-text.md",
    from: `1. **Delete text a person can act without.** If removing a sentence leaves the
   action and the result clear, cut it. Cut over-explanation first, then
   sublabels under fields that already say what they hold.
2. **Use customer words, one name per thing.** Say what the person sees and
   does, in their language. Keep one term for one concept on every screen,
   label, message and control. Keep code names, file paths, ticket numbers and
   internal process words off the screen.
3. **Put secondary help in a tooltip.** Move background and "how it works"
   detail into a tooltip beside the control it explains. Keep visible what a
   person needs to act: the next step, the format, the consequence and how to
   fix an error. An error names the field or step, what is wrong and the fix.
`,
    to: `Rules 1 to 3 (cut what a person can act without, one name per thing in their
words, secondary help behind a tooltip) are practices 1 to 3 of Infinitary's
Clean UI: open the clean-ui skill. One point it leaves out: an error names the
field or step, what is wrong and the fix.

`,
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `Grade each screen heavy, light or none. Leave a good screen alone.

**Say less**
1. Each fact appears once per page.
2. Nothing stays that a person would not miss.
3. A number stays only if someone can act on it.
4. A badge marks an exception, never the normal case.
5. A section that does not apply is hidden. An empty state shows an action only if the person can add the data.
6. A field has one label. A line under it is only for an error; "optional" goes in the label.

**Lead the eye**
7. One element dominates each view.
8. The page is simple, with one strong anchor, not bland.
9. The main content is above the fold on a 14-inch laptop, and holds at narrow widths.
10. Colour carries meaning.
11. An icon matches its meaning. Never the sparkles icon.
12. A brand, tool or integration shows its logo instead of its name.

**Use the space**
13. Text uses the shared page container, with no extra maximum width.
14. A control sits beside what it changes.
15. Monospace is for code, commands and identifiers. Menus and numbers use the text face.
16. Charts use straight lines and square marks, and show lone points.

**Behave**
17. The whole row is clickable, with a cue before hover.
18. A summary comes first; long lists end in "Show more".
19. One skeleton, shaped like the final layout. No empty flash while loading.
20. No dialog opens another.
21. Tabs and filters live in the address.
22. A component is reused, and a change reaches every sibling page.

**For a large redesign**
23. Study real apps that solve the same job.
24. Draw three different structures and wait for a choice.
25. Before showing, critique your screen and delete more.`,
    to: `Grade each screen heavy, light or none. Leave a good screen alone.

Rules 1, 2, 3, 5, 7, 9, 14, 18 and 22 are already in Infinitary's Clean UI runbook: open the clean-ui skill.

**Say less**
4. A badge marks an exception, never the normal case.
6. A field has one label. A line under it is only for an error; "optional" goes in the label.

**Lead the eye**
8. The page is simple, with one strong anchor, not bland.
10. Colour carries meaning.
11. An icon matches its meaning. Never the sparkles icon.
12. A brand, tool or integration shows its logo instead of its name.

**Use the space**
13. Text uses the shared page container, with no extra maximum width.
15. Monospace is for code, commands and identifiers. Menus and numbers use the text face.
16. Charts use straight lines and square marks, and show lone points.

**Behave**
17. The whole row is clickable, with a cue before hover.
19. One skeleton, shaped like the final layout. No empty flash while loading.
20. No dialog opens another.
21. Tabs and filters live in the address.

**For a large redesign**
23. Study real apps that solve the same job.
24. Draw three different structures and wait for a choice.
25. Before showing, critique your screen and delete more.`,
  },
];

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

function git(cwd: string, args: readonly string[], env: Record<string, string> = {}): string {
  const run = spawnSync("git", [...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr.trim()}`);
  return run.stdout.trim();
}

/** The last commit that changed a skill, so a runbook changes only when its skill does. */
function skillCommit(root: string, skill: string): string {
  return git(root, ["log", "-1", "--format=%H", "--", `skills/${skill}`]);
}

function fetchNote(skill: string, fetched: readonly string[], commit: string): string {
  return `> **This runbook holds no programs or page templates.** Before the first step that uses
> ${fetched.map((file) => `\`${file}\``).join(", ")}, fetch this skill at the commit it was built from:
>
> \`\`\`sh
> dir="$(mktemp -d)"
> git -C "$dir" init -q
> git -C "$dir" fetch -q --depth 1 ${PUBLIC_REPOSITORY} ${commit}
> git -C "$dir" checkout -q FETCH_HEAD
> \`\`\`
>
> Those files are then under \`$dir/skills/${skill}/\`. Run a program with \`node\`, never by its path alone.
`;
}

function withNote(skillText: string, note: string): string {
  const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(skillText)?.[0];
  if (!frontmatter) throw new Error("a SKILL.md starts without frontmatter");
  return `${frontmatter}\n${note}${skillText.slice(frontmatter.length)}`;
}

function replaceOnce(text: string, { file, from, to }: Replacement): string {
  if (text.split(from).length !== 2) throw new Error(`skills/${file} no longer holds the passage a runbook leaves out`);
  return text.replace(from, () => to);
}

function writeSkill(root: string, skill: string, target: string): void {
  const source = join(root, "skills", skill);
  const fetched: string[] = [];
  for (const file of filesUnder(source)) {
    const extension = extname(file);
    if (FETCHED_EXTENSIONS.has(extension)) fetched.push(file);
    if (FETCHED_EXTENSIONS.has(extension) || UNUSED_EXTENSIONS.has(extension)) continue;
    if (!RUNBOOK_EXTENSIONS.has(extension)) throw new Error(`skills/${skill}/${file}: a runbook cannot hold it`);
    mkdirSync(dirname(join(target, file)), { recursive: true });
    copyFileSync(join(source, file), join(target, file));
  }
  for (const replacement of LEFT_TO_CLEAN_UI.filter((one) => one.file.startsWith(`${skill}/`))) {
    const path = join(target, replacement.file.slice(skill.length + 1));
    writeFileSync(path, replaceOnce(readFileSync(path, "utf8"), replacement));
  }
  if (fetched.length === 0) return;
  const entry = join(target, "SKILL.md");
  writeFileSync(entry, withNote(readFileSync(entry, "utf8"), fetchNote(skill, fetched, skillCommit(root, skill))));
}

export function buildRunbook(root: string, runbook: Runbook, folder: string): void {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const { id, name, description } = runbook;
  const manifest = { id, name, description, author: "arcasilesgroup", version, skills: "skills" };
  mkdirSync(folder, { recursive: true });
  // A file left by an earlier build would ship with the runbook, so only an empty folder is filled.
  if (readdirSync(folder).length > 0) throw new Error(`${folder} is not empty; build into a new folder`);
  writeFileSync(join(folder, "runbook.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  // Infinitary refuses a file without an extension, so the licence takes one.
  copyFileSync(join(root, "LICENSE"), join(folder, "LICENSE.txt"));
  for (const notice of ["NOTICE.md", "THIRD-PARTY-NOTICES.md"]) copyFileSync(join(root, notice), join(folder, notice));
  for (const skill of runbook.skills) writeSkill(root, skill, join(folder, "skills", skill));
}

/** The commit for `folder`, on top of the branch's tip; the tip itself when nothing changed. */
function commitFolder(root: string, folder: string, tip: string, message: string): string {
  const index = { GIT_INDEX_FILE: `${folder}.index`, GIT_WORK_TREE: folder };
  // Line-ending settings of whoever publishes must not rewrite the files.
  git(root, ["-c", "core.autocrlf=false", "add", "--all", "--force", "."], index);
  const tree = git(root, ["write-tree"], index);
  if (tip && git(root, ["rev-parse", `${tip}^{tree}`]) === tree) return tip;
  return git(root, ["commit-tree", tree, ...(tip ? ["-p", tip] : []), "-m", message]);
}

export function publishRunbooks(root: string, remote: string): string[] {
  const work = mkdtempSync(join(tmpdir(), "ai-eng-runbooks-"));
  try {
    return RUNBOOKS.map((runbook) => {
      const branch = `runbook/${runbook.id}`;
      const folder = join(work, runbook.id);
      buildRunbook(root, runbook, folder);
      const isPublished = git(root, ["ls-remote", remote, `refs/heads/${branch}`]) !== "";
      if (isPublished) git(root, ["fetch", "--quiet", remote, `refs/heads/${branch}`]);
      const tip = isPublished ? git(root, ["rev-parse", "FETCH_HEAD"]) : "";
      const commit = commitFolder(root, folder, tip, `chore: build the ${runbook.id} runbook`);
      if (commit === tip) return `${branch} unchanged`;
      git(root, ["push", "--quiet", remote, `${commit}:refs/heads/${branch}`]);
      return `${branch} published`;
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [command, target] = process.argv.slice(2);
  if (command === "build" && target) {
    for (const runbook of RUNBOOKS) buildRunbook(ROOT, runbook, join(target, runbook.id));
  } else if (command === "publish") {
    console.log(publishRunbooks(ROOT, target ?? "origin").join("\n"));
  } else {
    console.error("usage: bun scripts/runbooks.ts build <folder> | publish [remote]");
    process.exit(2);
  }
}
