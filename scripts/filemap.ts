#!/usr/bin/env bun
// scripts/filemap.ts — the source tree in FILEMAP.md, derived from the tree itself.
//
// FILEMAP.md asked to be updated on every file added, moved or removed, and fell 47
// files behind src/ and scripts/ instead. The block between its markers is generated
// here: `bun run filemap` rewrites it, and tests/filemap.spec.ts compares it byte for
// byte, failing on a file nobody described or a description left behind by a removed one.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const FILEMAP_PATH = join(ROOT, "FILEMAP.md");
export const BEGIN_MARKER = "<!-- filemap:source begin -->";
export const END_MARKER = "<!-- filemap:source end -->";
const GENERATED_ROOTS = ["src", "scripts"];
const LABEL_COLUMN = 33;

/** One line per folder and file: what it is for, never a restatement of its name. */
const TREE_DESCRIPTIONS: Record<string, string> = {
  "src/": "The governor: the CLI, the chain of guards, the git floor and the installers",
  "src/branding.ts": "The terminal identity: the palette comes from the generated src/theme.ts, never from here",
  "src/chain/": "What a host calls once per tool call, and how a denial is written for each surface family",
  "src/chain/dialect.ts": "One denial protocol per surface family: JSON on stdout, plus a status where the host reads one",
  "src/chain/mod.ts": "The dispatcher: the event-to-guards table, the verdict cache and one process per call",
  "src/cli.ts": "Raw argv and the prompts for what is missing; every human verb gets a line in --help",
  "src/commands/": "One module per CLI verb",
  "src/commands/config-ci.ts": "The CI half of `ai-eng config`: the [ci].provider rewrite and the gate file swapped with it",
  "src/commands/config.ts": "`ai-eng config`: add or remove surfaces, or switch the CI provider",
  "src/commands/check.ts": "`ai-eng check run`: the check catalogue, conformance.traceability with its conformance.json artefact, skills.lint, hygiene.diff, and an exit code a gate can read",
  "src/commands/check-result.ts": "The check-result record, kept here since its source platform-contracts was retired at 1.0.0, and the tool stamp every check writes",
  "src/commands/skills-lint.ts": "`skills.lint`: SKILL.md frontmatter, name and description limits, body token budget and licence-header sweep",
  "src/commands/hygiene-check.ts": "`hygiene.diff`: the added-line scan for suppression markers and home-directory paths, one finding line per hit",
  "src/commands/infinitary.ts": "`ai-eng infinitary add | remove`: put the guard inside Infinitary or take it out, and time it",
  "src/commands/detect-facts.ts": "The fact reader behind `ai-eng detect`: a bounded, link-refusing walk and the marker tables of design 8.3",
  "src/commands/detect.ts": "`ai-eng detect`: the project profile, one fact per line with the file that proves it, or one JSON document",
  "src/commands/rules.ts": "`ai-eng rules`: the pinned Engineering Rules catalogue, one line per rule or one record",
  "src/commands/rules-infinitary.ts": "`ai-eng rules infinitary`: the Infinitary runbook, themes and brief token budget built from the catalogue",
  "src/commands/contract.ts": "`ai-eng contract suggest`: AGENTS.md lines argued by refusals that repeat across sessions, printed and never written",
  "src/commands/traceability.ts": "The requirement record, the test-title scanner and which blocking requirements have an active citing test",
  "src/commands/traceability-gate.ts": "The seven refusals of conformance.traceability, the design-lock hash check and the conformance report it builds",
  "src/commands/doctor.ts": "`ai-eng doctor`: the check registry, a real adversarial payload and measured latency",
  "src/commands/init-shared.ts": "The install entries for one surface set, shared by init and update so the two never disagree",
  "src/commands/init.ts": "`ai-eng init`: install the governor in this repository, asking about the machine side first",
  "src/commands/uninstall.ts": "`ai-eng uninstall`: two scopes, sweeping every file the lock declares ai-eng's",
  "src/commands/update-binary.ts": "The binary half of `ai-eng update`: one registry read, the install delegated to the package manager",
  "src/commands/update.ts": "`ai-eng update`: the binary first, then the machine and this repository brought up to date",
  "src/commands/work.ts": "`ai-eng work`: the lane board and its three doors out — tidy, park, drop",
  "src/commands/worktree.ts": "The `ai-eng worktree` parser; merge transactions live in src/git/merge.ts",
  "src/embed.ts": "The binary is the payload: every skill and template is read from folders the binary carries",
  "src/env.ts": "Machine and repo paths, session identity and config reads: the floor every module needs",
  "src/floor/": "What the three-line git shims exec into: commits and pushes judged without an agent",
  "src/floor/entry.ts": "`ai-eng git <hook>`: the entry the three-line shims exec into",
  "src/floor/index.ts": "The git floor itself: the DECISIONS.md gate, the secret scan, the added-line hygiene scan and the push rules",
  "src/floor/hooks.ts": "The hooks the floor answers, named once: the shims to install, check and remove",
  "src/floor/template.ts": "Uninstall's restore of global Git template state recorded by older versions",
  "src/git/": "Git: the one runner, the context resolver, lanes, merges and worktree reads",
  "src/git/context.ts": "resolveContext: root, branch or detached head, linked worktree, and the base with where it came from",
  "src/git/lanes.ts": "The lane model: one task, one branch, one folder and, where there is a forge, one PR",
  "src/git/merge.ts": "Reviewed-SHA merge transaction: exact parents and tree, base-ref compare-and-swap, safe refresh",
  "src/git/run.ts": "The one Git runner: status, raw stdout and stderr, optional config isolation, commit identity — `isolatedGit` for every read outside a hook, `personalGit` for the declared exceptions that need the person's own config",
  "src/git/shared-worktree.ts": "Where a worktree lives, what a slug may be, and the git argv every `ai-eng worktree` verb runs",
  "src/git/worktree.ts": "The reads every worktree verb shares: location, registered list, cleanliness, in-progress operation",
  "src/guards/": "The guards, each a predicate over the payload or over the shared shell model",
  "src/guards/arch-rules.ts": "The one place that finds a project's layer rules: dependency-cruiser, import-linter, depguard, cargo-deny wrappers and ArchUnitNET",
  "src/guards/aws-key-write.ts": "The edits and commands that write an AWS access key into a file",
  "src/guards/checkpoint.ts": "The workflow gate: checkpoint schema, lifecycle, gate order and Stop enforcement in the chain",
  "src/guards/computed-ref.ts": "Which computed words of a git command are taken as refs, from what their own line shows",
  "src/guards/command-writes.ts": "The files a shell line writes, and where each lands once its links are followed",
  "src/guards/force-push.ts": "Whether a shell line force pushes onto the main or master branch",
  "src/guards/injection.ts": "Instruction-shaped text in whatever the agent is about to consume, judged by where it came from",
  "src/guards/lease.ts": "One folder, one writer: a second session's write in a folder written in the last fifteen minutes",
  "src/guards/local-rules.ts": "The declarative local rules the injection guard matches against a scope of the input",
  "src/guards/loop.ts": "The same call repeated, or the same failure retried with the arguments tweaked each time",
  "src/guards/indirect-readers.ts": "What find -exec, tar, git, interpreters and the search tool would print without naming the file as a reader does",
  "src/guards/no-stash.ts": "Work never leaves its branch for the stash, which belongs to no branch and shows on no board",
  "src/guards/no-verify.ts": "Anything that skips .git/hooks, and every comment that silences a linter or type checker",
  "src/guards/policy-files.ts": "Which files hold the person's policies, which an agent proposes changes to and never writes",
  "src/guards/policy.ts": "Command-scope policy: the classification core of bash-guard, ported and verified against the original",
  "src/guards/private-files.ts": "Which paths hold private keys or environment values, as written and as the file a link lands on",
  "src/guards/real-path.ts": "Where a path really lands, following links that exist or are about to",
  "src/guards/result.ts": "The verdict union every guard answers with, declared once so a new member lands in all of them",
  "src/guards/self-protect.ts": "Writes against the things that govern the agent, and nothing else",
  "src/guards/settings-protected.ts": "The settings guard: one table of protected line patterns, and the end-of-turn comparison with HEAD",
  "src/guards/shell.ts": "Just enough POSIX shell grammar to read a command the way the shell will",
  "src/guards/spoken-secret.ts": "The spoken-secret guard: a submitted prompt, a command or read whose purpose is to show a secret, or a tool result that carries a credential of a known shape",
  "src/guards/wrap.ts": "Test-command detector and the rewrite to `ai-eng wrap test` before the command runs",
  "src/install.ts": "The installer behind init, update and uninstall: templates to disk, idempotent, one rule per file",
  "src/notice.ts": "Two signals decided in one place: a newer release on the registry, and a repo installed by an older binary",
  "src/payload.ts": "Payload normalization and shared call fingerprints: both host spellings, one shape",
  "src/receipts.ts": "The receipt: one JSON per execution, append-only; the signature is the Receipt-Id trailer git keeps",
  "src/redact.ts": "Deterministic secret redaction: one table of credential shapes, shared with the spoken-secret guard",
  "src/shared-hash.ts": "The SHA-256 file hashing helper its callers share",
  "src/shared-hygiene.ts": "The marker table and home-path regex shared by the agent guard, the commit hook and the CI check",
  "src/shared-project-fs.ts": "Root-bound reads, rewrites and removals: no links and no path that leaves the repository",
  "src/shared-regex.ts": "ReDoS screening for patterns that arrive from configuration and run inside the hook",
  "src/shared-verbs.ts": "The verb vocabulary and its suggestion line: an unknown verb is answered with what to type instead",
  "src/surfaces/": "Each host: what it supports, where its carrier lives, and what wrote it on this machine",
  "src/surfaces/adapters.ts": "The surfaces registry and carrier table, read from surfaces.json",
  "src/surfaces/canon-install.ts": "Install the global canon once per machine and mirror it into the hosts' skill folders",
  "src/surfaces/carriers-install.ts": "Write and remove the carriers: the machine-side hook or plugin and the chain bundle beside it",
  "src/surfaces/infinitary.ts": "The two hook entries Infinitary runs, written into and removed from the person's Claude Code settings",
  "src/surfaces/machine-state.ts": "Custody of machine.json, the machine-side record of what wrote each carrier",
  "src/surfaces/surfaces.json": "What each host can enforce, measured: the table doctor and the docs follow",
  "src/theme.ts": "GENERATED from brand/tokens.json by `bun scripts/brand.ts gen`; never edited by hand",
  "src/ui.ts": "The CLI's prompts and messages over @clack/prompts, styled by src/theme.ts",
  "src/version.ts": "The product version read from package.json, the one place a version number is written",
  "src/stages/": "The delivery pipeline's stages, shared by the hooks and `ai-eng check run --stage`",
  "src/stages/stop.ts": "Stage 2, at the end of a turn: protected settings, the warning check of each stack whose files changed, and the project's architecture tool inside one 20 s budget",
  "src/workflow/": "The workflow checkpoint the chain gates on",
  "src/workflow/checkpoint.ts": "Checkpoint codec, legacy normalization and lifecycle transitions",
  "src/wrap/": "The deterministic test-output filter `ai-eng wrap test`",
  "src/wrap/index.ts": "`ai-eng wrap test --base64 <cmd>`: run the real command, print only failures and a summary",
  "src/wrap/paint.ts": "Pure painters for `ai-eng wrap test`: text in, failure blocks out, one shape per runner",
  "scripts/": "Maintenance and release tooling, none of it on the shipped binary's runtime path",
  "scripts/artifact-a11y.ts": "The static accessibility gate: the part of WCAG 2.2 AA that markup alone can prove",
  "scripts/artifact-axe.ts": "The browser gate `bun run a11y`: axe-core in system Chrome, keyboard, reflow, no script",
  "scripts/bench-chain.ts": "`bun run bench`: the chain's CPU budget, in process and through the installed command; a gate",
  "scripts/brand.ts": "The brand system compiled: brand/tokens.json into src/theme.ts, the CSS and the gallery",
  "scripts/build.ts": "The one build entry point: compile the binary to a scratch file and rename it into place",
  "scripts/chain-bundle.ts": "Build the chain module the in-process hosts import, as one self-contained file",
  "scripts/agy-hook-proof.ts": "Run the rendered agy hook line under cmd.exe on a Windows runner: absent allows with one reason line, present denies on stdout",
  "scripts/chain-entry.ts": "The `ai-eng chain` entry point those hosts import: chain(event, payload, opts)",
  "scripts/filemap.ts": "This generator: the source tree in FILEMAP.md, derived from the tree",
  "scripts/findings-check.ts": "Maintainer instrument: annotate a review round's findings with the evidence Git can check; never a gate",
  "scripts/findings-signals.ts": "Pure review-finding signal checks, tallies and round parsing for findings-check.ts",
  "scripts/first-install-probe.ts": "The first-install judge: init every surface and run each written hook line in the host's shells",
  "scripts/mutation-plan.ts": "The mutation campaign's budget judge: the measured ceiling, the estimate and the refusal that names both",
  "scripts/mutation-shards.ts": "Splits the nightly mutation campaign into shards and scores the whole core from their reports",
  "scripts/pack-binary.ts": "Stage the host binary and, when the release job left it, the signed macOS binary, into prebuilt/",
  "scripts/packed-binary.ts": "What the packed tarball may carry, and the hook line a shipped target must name: prebuilt/ai-eng-<target>",
  "scripts/package-consumer-smoke.ts": "Pack or take a tarball, install it in temp npm and Bun consumers, run `ai-eng --version`",
  "scripts/proof-cli-ux.sh": "Sandbox proofs for the CLI experience gates: EVIDENCE lines, exit 0 only when all hold",
  "scripts/proof-cli.sh": "Every human verb and lane flow end to end, against a real binary in a bare repo",
  "scripts/proof-bare-folder.sh": "The compiled binary on a folder nothing governs: init, doctor, uninstall, on a throwaway runner",
  "scripts/proof-installed-ci.sh": "The pipeline the governor installs into a repo, exercised on this commit's code: machine side, workflow, gate, pins",
  "scripts/quickstart-video.ts": "Analyze the real VHS quickstart recording, then render the brand cards, captions and highlights",
  "scripts/readme-assets.ts": "Render the README's five figures, dark and light, from the repository, with no image model",
  "scripts/readme-figures.ts": "The README's five figures as data and drawing: nodes, one-anchor edges, captions, text versions",
  "scripts/record-list.ts": "The weekly list of merged changes without a complete task record, kept in one issue; never a gate",
  "scripts/release-flags.ts": "The version decides the release flags: a prerelease never claims Latest",
  "scripts/release-policy.ts": "Release gate: a signed annotated tag on the dispatched SHA by an allowlisted key, NOTICE.md rights",
  "scripts/release-sbom.ts": "Runtime-only CycloneDX SBOM for a packed tarball, named by its sha256",
  "scripts/release-version.ts": "Release test for design 24.2 S10: package and changelog agree, the envelope copy (kept here; platform-contracts is retired at 1.0.0) matches its pin, and a schema field removed since the base commit needs a major bump",
  "scripts/report-scheduled-failure.sh": "One open issue for failed scheduled runs, with the end of each log",
  "scripts/surface-docs.ts": "`bun scripts/surface-docs.ts`: writes docs/configuration.md's standing table and the README's host lines from src/surfaces/surfaces.json",
  "scripts/sync-ci-template-pins.ts": "`bun run version-packages` step: rewrite AI_ENG_VERSION in both CI templates from package.json",
  "scripts/tokens.ts": "`bun run tokens`: skill-frontmatter and AGENTS-template byte counts",
  "scripts/system-scope.ts": "Which systems platforms.yml runs: those whose code a pull request touches, all on a night or a release",
  "scripts/test-shard.ts": "One time-balanced shard of the test suite, for the four Windows pull-request runners",
  "scripts/toolchain.sh": "The CI toolchain, installed only by download with bytes checked against the publisher",
};

export interface RenderedFileMap {
  text: string;
  /** Folders and files the tree holds that TREE_DESCRIPTIONS does not describe. */
  missing: string[];
  /** Descriptions that name a folder or file the tree no longer holds. */
  stale: string[];
}

/** Folders that hold no source of ours: installs and build output. */
const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "prebuilt", "generated", "coverage"]);

/** Files the map never lists: dot files, lockfiles of other package managers, logs and keys. */
const SKIPPED_FILES = /^\.|^package-lock\.json$|\.(bun-build|log|pem|key)$/;

/** Whether the map lists this repository-relative file path. */
export function isMappedPath(path: string): boolean {
  const segments = path.split("/");
  const file = segments.pop() ?? "";
  if (segments.some((folder) => folder.startsWith(".") || SKIPPED_FOLDERS.has(folder))) return false;
  return !SKIPPED_FILES.test(file);
}

/** Every file under the generated roots, read from disk: no git index is needed. */
function treePaths(root: string): Set<string> {
  const paths: string[] = [];
  const visit = (folder: string): void => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIPPED_FOLDERS.has(entry.name)) continue;
        visit(path);
        continue;
      }
      if (isMappedPath(path)) paths.push(path);
    }
  };
  for (const generated of GENERATED_ROOTS) visit(generated);
  return new Set(paths);
}

/** Folder → its children, `true` for a folder and `false` for a file. */
type Tree = Map<string, Map<string, boolean>>;

function treeOf(paths: Set<string>): Tree {
  const tree: Tree = new Map();
  const childrenOf = (folder: string): Map<string, boolean> => {
    const existing = tree.get(folder);
    if (existing !== undefined) return existing;
    const created = new Map<string, boolean>();
    tree.set(folder, created);
    return created;
  };
  for (const path of paths) {
    const [root, ...rest] = path.split("/");
    const file = rest.pop();
    if (root === undefined || file === undefined) continue;
    let folder = root;
    for (const segment of rest) {
      childrenOf(folder).set(segment, true);
      folder = `${folder}/${segment}`;
    }
    childrenOf(folder).set(file, false);
  }
  return tree;
}

function describe(path: string, missing: string[]): string {
  const description = TREE_DESCRIPTIONS[path];
  if (description === undefined) {
    missing.push(path);
    return "";
  }
  return description;
}

function renderSourceTree(root: string): { lines: string[]; missing: string[]; stale: string[] } {
  const paths = treePaths(root);
  const tree = treeOf(paths);
  const lines: string[] = [];
  const missing: string[] = [];

  const isPresent = (path: string): boolean =>
    path.endsWith("/") ? tree.has(path.slice(0, -1)) : paths.has(path);

  const emit = (depth: number, label: string, description: string): void => {
    const entry = `${"  ".repeat(depth)}${label}`;
    if (description === "") {
      lines.push(entry);
      return;
    }
    const start = entry.length >= LABEL_COLUMN ? `${entry} ` : entry.padEnd(LABEL_COLUMN, " ");
    lines.push(`${start}${description}`);
  };

  // Every path comes from the disk, so a new source file is listed before anyone commits
  // it and fails until described, while installs and dot-directories never appear.
  const walk = (folder: string, depth: number): void => {
    const children = tree.get(folder);
    if (children === undefined) return;
    for (const name of [...children.keys()].sort()) {
      const path = `${folder}/${name}`;
      if (children.get(name) === true) {
        emit(depth, `${name}/`, describe(`${path}/`, missing));
        walk(path, depth + 1);
        continue;
      }
      emit(depth, name, describe(path, missing));
    }
  };

  for (const root of GENERATED_ROOTS) {
    if (!isPresent(`${root}/`)) continue;
    emit(0, `${root}/`, describe(`${root}/`, missing));
    walk(root, 1);
  }

  const stale = Object.keys(TREE_DESCRIPTIONS).filter((path) => !isPresent(path));
  return { lines, missing, stale };
}

export function sourceFiles(root = ROOT): string[] {
  return [...treePaths(root)].sort();
}

/**
 * The whole FILEMAP.md, with the tree between its markers replaced.
 *
 * Everything outside the markers is hand-written and passed through untouched.
 */
export function renderFileMap(filemap: string, root = ROOT): RenderedFileMap {
  const { lines, missing, stale } = renderSourceTree(root);
  const begin = filemap.indexOf(BEGIN_MARKER);
  const end = filemap.indexOf(END_MARKER);
  if (begin === -1 || end === -1 || end < begin) {
    throw new Error(`FILEMAP.md must carry ${BEGIN_MARKER} before ${END_MARKER}`);
  }
  const head = filemap.slice(0, begin + BEGIN_MARKER.length);
  const tail = filemap.slice(end);
  const text = `${head}\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n${tail}`;
  return { text, missing, stale };
}

if (import.meta.main) {
  const current = readFileSync(FILEMAP_PATH, "utf8");
  const { text, missing, stale } = renderFileMap(current);

  if (missing.length > 0 || stale.length > 0) {
    if (missing.length > 0) console.error(`describe these in scripts/filemap.ts:\n  ${missing.join("\n  ")}`);
    if (stale.length > 0) console.error(`drop these from scripts/filemap.ts, gone from the tree:\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  if (text === current) {
    console.log("FILEMAP.md is current.");
  } else {
    writeFileSync(FILEMAP_PATH, text);
    console.log("FILEMAP.md regenerated from the tree.");
  }
}
