#!/usr/bin/env bun
/**
 * runbooks.ts — publishes the Infinitary runbooks (docs/skills.md, "As Infinitary runbooks").
 *
 *   bun scripts/runbooks.ts build <folder>    — write the runbook folders there
 *   bun scripts/runbooks.ts publish [remote]  — push each folder as the branch runbook/<id>
 *
 * `skills/` stays the one source of the skill runbooks: a runbook folder is built from it and
 * lives only on its generated branch, whose root Infinitary's "add from a git address" reads.
 * A ready runbook is published exactly as its folder stands.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    description:
      "Advise on how to build a project, rank a GitHub or Azure DevOps backlog without changing it, and file each new fault of your projects as one task once a day.",
    skills: ["ai-architect", "ai-triage"],
  },
];

export const READY_RUNBOOKS: readonly { readonly id: string; readonly source: string }[] = [
  // `ai-eng rules infinitary` writes it from the pinned rules package, and a test refuses drift.
  { id: "arcasiles-engineering-rules", source: "templates/infinitary/runbook" },
  { id: "web-page-check", source: "runbooks/web-page-check" },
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
    from: `1. Each fact appears once per page.
2. Nothing stays that a person would not miss.
3. A number stays only if someone can act on it.
`,
    to: `Rules 1, 2, 3, 5, 7, 9, 14, 18 and 22 (one fact per page, nothing a person
would not miss, numbers someone can act on, hidden sections that do not apply,
one dominant element, main content above the fold, a control beside what it
changes, a summary before long lists, and a component reused on every sibling
page) are already in Infinitary's Clean UI: open the clean-ui skill.

`,
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `5. A section that does not apply is hidden. An empty state shows an action only if the person can add the data.
`,
    to: "",
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `7. One element dominates each view.
`,
    to: "",
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `9. The main content is above the fold on a 14-inch laptop, and holds at narrow widths.
`,
    to: "",
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `14. A control sits beside what it changes.
`,
    to: "",
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `18. A summary comes first; long lists end in "Show more".
`,
    to: "",
  },
  {
    file: "ai-audit-design/SKILL.md",
    from: `22. A component is reused, and a change reaches every sibling page.
`,
    to: "",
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

/** A file left by an earlier build would ship with the runbook, so only an empty folder is filled. */
function openEmptyFolder(folder: string): void {
  mkdirSync(folder, { recursive: true });
  if (readdirSync(folder).length > 0) throw new Error(`${folder} is not empty; build into a new folder`);
}

export function buildRunbook(root: string, runbook: Runbook, folder: string): void {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const { id, name, description } = runbook;
  const manifest = { id, name, description, author: "arcasilesgroup", version, skills: "skills" };
  openEmptyFolder(folder);
  writeFileSync(join(folder, "runbook.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  // Infinitary refuses a file without an extension, so the licence takes one.
  copyFileSync(join(root, "LICENSE"), join(folder, "LICENSE.txt"));
  for (const notice of ["NOTICE.md", "THIRD-PARTY-NOTICES.md"]) copyFileSync(join(root, notice), join(folder, notice));
  for (const skill of runbook.skills) writeSkill(root, skill, join(folder, "skills", skill));
}

/** Every runbook in its own folder under `target`, named by its id; returns the ids. */
export function buildRunbooks(root: string, target: string): string[] {
  for (const runbook of RUNBOOKS) buildRunbook(root, runbook, join(target, runbook.id));
  for (const { id, source } of READY_RUNBOOKS) {
    const folder = join(target, id);
    openEmptyFolder(folder);
    cpSync(join(root, source), folder, { recursive: true });
  }
  return [...RUNBOOKS, ...READY_RUNBOOKS].map(({ id }) => id);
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
    return buildRunbooks(root, work).map((id) => {
      const branch = `runbook/${id}`;
      const isPublished = git(root, ["ls-remote", remote, `refs/heads/${branch}`]) !== "";
      if (isPublished) git(root, ["fetch", "--quiet", remote, `refs/heads/${branch}`]);
      const tip = isPublished ? git(root, ["rev-parse", "FETCH_HEAD"]) : "";
      const commit = commitFolder(root, join(work, id), tip, `chore: build the ${id} runbook`);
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
    buildRunbooks(ROOT, target);
  } else if (command === "publish") {
    console.log(publishRunbooks(ROOT, target ?? "origin").join("\n"));
  } else {
    console.error("usage: bun scripts/runbooks.ts build <folder> | publish [remote]");
    process.exit(2);
  }
}
