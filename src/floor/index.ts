// The git floor: what the 3-line shims call. Independent of every agent surface —
// this runs even for a person committing from Vim. gitleaks missing is HARD
// FAIL, never silent degradation.
//
// These reads keep the environment git gave this process. The floor runs as a hook inside
// git's own run, where GIT_DIR and GIT_INDEX_FILE name the repository and index git is
// operating on; the isolated runner drops them, which in a worktree or a custom index
// would judge the wrong tree. Everything else in the codebase reads through isolatedGit.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { governedRoots, repoRoot } from "../env.ts";
import { overrideActive, readRootOverrides } from "../chain/dialect.ts";
import { namedBase, namedBaseTrackingRef } from "../git/context.ts";
import { isolatedGit, runGit } from "../git/run.ts";
import type { OverrideUse } from "../receipts.ts";
import { formatHygieneFinding, scanAddedLines } from "../shared-hygiene.ts";

type FloorResult = { ok: boolean; lines: string[]; override?: OverrideUse };

/** The install line both gitleaks hints print: pre-commit and pre-push must never drift
 *  apart, and the specs read this same source. Each one works without administrator
 *  rights first, because a managed PC may allow nothing above the user's own folders. */
export function gitleaksInstallHint(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    return "winget install --id Gitleaks.Gitleaks -e, or where winget is blocked, fetch gitleaks.exe with the curl and tar built into Windows into a folder on your user PATH (https://github.com/arcasilesgroup/ai-engineering/blob/main/docs/install.md, section Without administrator rights)";
  }
  if (platform === "darwin") return "brew install gitleaks";
  return "download the binary from the gitleaks releases page into ~/.local/bin (or, with sudo, apt install gitleaks)";
}

/** pre-commit: diff --check · gitleaks --staged · added-line hygiene · DECISIONS.md if >10 files or new dep. */
export function preCommit(cwd = repoRoot() ?? process.cwd(), homeDirectory = homedir()): FloorResult {
  const lines: string[] = [];
  const check = runGit(["diff", "--cached", "--check"], { cwd });
  if (check.status !== 0) {
    lines.push("diff --check found whitespace problems:");
    lines.push(`${check.stdout}${check.stderr}`.trim().replace(/\r\n?/g, "\n").replace(/\n+/g, " | "));
    return { ok: false, lines };
  }
  const leaks = stageSecrets(cwd);
  if (!leaks.ok) return { ok: false, lines: [...lines, ...leaks.lines] };
  lines.push(...leaks.lines);
  const hygiene = stagedHygiene(cwd, homeDirectory);
  if (!hygiene.ok) return { ok: false, lines: [...lines, ...hygiene.lines] };
  lines.push(...hygiene.lines);
  const decisions = decisionsBlock(cwd);
  if (!decisions.ok) return { ok: false, lines: [...lines, ...decisions.lines] };
  if (decisions.lines.length > 0) lines.push(...decisions.lines);
  return { ok: true, lines, ...(hygiene.override !== undefined ? { override: hygiene.override } : {}) };
}

/** The staged lines the commit adds, judged for linter suppressions and home paths. */
function stagedHygiene(cwd: string, homeDirectory: string): FloorResult {
  const diff = runGit(
    ["-c", "core.quotePath=false", "diff", "--cached", "--unified=0", "--no-color", "--no-ext-diff", "--find-renames"],
    { cwd, maxBuffer: 32 * 1024 * 1024 },
  );
  if (diff.status !== 0) {
    return { ok: false, lines: [`cannot read the staged diff to check suppressions and machine paths: ${diff.stderr.trim() || `git exited ${diff.status}`}`] };
  }
  const findings = scanAddedLines(diff.stdout, { homeDirectory });
  if (findings.length === 0) return { ok: true, lines: [] };
  const entries = readRootOverrides(governedRoots(cwd)).flatMap((root) => root.entries);
  const excuse = overrideActive(entries, "no-verify");
  if (excuse !== null) {
    return {
      ok: true,
      lines: findings.map((finding) => `warning: ${formatHygieneFinding(finding)}`),
      override: { key: excuse.name, reason: excuse.reason, until: excuse.until ?? "" },
    };
  }
  return { ok: false, lines: findings.map(formatHygieneFinding) };
}

function whichGitleaks(): string | null {
  const probe = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  return probe.status === 0 ? "gitleaks" : null;
}

/** >10 files touched or a dependency changed → a DECISIONS.md block is required. */
function decisionsBlock(cwd: string): FloorResult {
  const nameOnly = runGit(["diff", "--cached", "--name-only"], { cwd }).stdout.trim();
  const files = nameOnly ? nameOnly.split("\n").filter((f) => f.length > 0) : [];
  const dependencyTouched = files.some((f) => /^(package\.json|Cargo\.toml|go\.mod|pyproject\.toml|Gemfile|composer\.json|pom\.xml|Package\.swift|.*\.csproj)$/.test(f));
  if (files.length <= 10 && !dependencyTouched) return { ok: true, lines: [] };
  const decisionsPath = join(cwd, "DECISIONS.md");
  if (!existsSync(decisionsPath)) {
    return { ok: false, lines: [`this commit touches ${files.length} files${dependencyTouched ? " (or a dependency)" : ""} and requires a DECISIONS.md block that records why — none exists. Add DECISIONS.md with a ## D-NNN block (≤6 lines) or shrink the commit.`] };
  }
  const content = readFileSync(decisionsPath, "utf8");
  const blocks = content.split(/^## /m).length - 1;
  if (blocks === 0) {
    return { ok: false, lines: ["DECISIONS.md exists but carries no ## D-NNN block — add one (≤6 lines) or shrink the commit."] };
  }
  return { ok: true, lines: [] };
}

/** The staged scan's exceptions: the allowlist `paths` of HEAD's .gitleaksrc.toml and
 *  the fingerprints of HEAD's .gitleaksignore — the reviewed baseline. A commit can
 *  widen the list and exploit it only in a LATER commit, never in the one that lands
 *  the widening, and only those two travel: this gate must not become a general trust
 *  in whatever config the working tree carries (pre-push loads the full file; this one
 *  stays narrow). The default rules always apply; no HEAD file, no parse, no paths →
 *  no exception from it, which is the fail-narrow direction. The argv is
 *  `dir --redact --no-banner --exit-code 1 .`, run from inside the scratch directory,
 *  so fingerprints stay repo-relative and match HEAD's .gitleaksignore. */

/** The dials of the staged exemption itself. When the staged diff touches any of them,
 *  the scan runs with NO exemption (no HEAD allowlist, no materialised
 *  .gitleaksignore): the editor of the allowlist cannot benefit from it, so a commit
 *  that widens the list while carrying its own secret — or its own fingerprint — is
 *  judged by the default rules. */
const ALLOWLIST_FILES = new Set([".gitleaksrc.toml", ".gitleaksignore", ".gitleaks.toml", "gitleaks.toml"]);

function headExemptionsEnv(cwd: string, scratch: string): NodeJS.ProcessEnv | undefined {
  const headIgnore = runGit(["show", "HEAD:.gitleaksignore"], { cwd });
  if (headIgnore.status === 0) writeFileSync(join(scratch, ".gitleaksignore"), headIgnore.stdout);
  const head = runGit(["show", "HEAD:.gitleaksrc.toml"], { cwd });
  if (head.status !== 0) return undefined;
  try {
    const parsed = Bun.TOML.parse(head.stdout) as { allowlist?: { paths?: unknown } };
    const paths = Array.isArray(parsed.allowlist?.paths)
      ? (parsed.allowlist.paths as unknown[]).filter((entry): entry is string => typeof entry === "string")
      : [];
    if (paths.length === 0) return undefined;
    const config = join(scratch, ".gitleaksrc.toml");
    writeFileSync(config, `[extend]\nuseDefault = true\n\n[allowlist]\npaths = ${JSON.stringify(paths)}\n`);
    return { ...process.env, GITLEAKS_CONFIG: config };
  } catch {
    return undefined;
  }
}

function stageSecrets(cwd: string): FloorResult {
  const gitleaks = whichGitleaks();
  if (!gitleaks) {
    return {
      ok: false,
      lines: [
        "gitleaks is not installed — HARD FAIL: the commit is not scanned for secrets, so it is refused.",
        `Install it: ${gitleaksInstallHint()}`,
      ],
    };
  }
  // `git --staged` scans 0 commits on a fresh HEAD and passes silently, so the
  // floor scans the files actually staged.
  const staged = runGit(["diff", "--cached", "--name-only", "--diff-filter=ACM"], { cwd }).stdout
    .split("\n")
    .map((f) => f.trim())
    .filter((f) => f.length > 0);
  if (staged.length === 0) return { ok: true, lines: [] };
  // The commit that edits the exemption dials is scanned without them (see
  // ALLOWLIST_FILES): basenames match because gitleaks honours a .gitleaksignore only
  // at the scan root, but a stray nested copy must not survive either.
  const isEditingAllowlist = staged.some((f) => ALLOWLIST_FILES.has(basename(f)));
  // The bytes git will commit, not the bytes on disk: a staged secret whose working
  // copy is overwritten would pass this gate and reach the commit (audit FLOOR-01).
  // `gitleaks git --staged` scans zero on a fresh HEAD, so the staged blobs are
  // materialised and scanned as files.
  const scratch = mkdtempSync(join(tmpdir(), "ai-eng-staged-"));
  const present: string[] = [];
  try {
    for (const file of staged) {
      // A materialised .gitleaksignore is an exemption the reviewed baseline never
      // carried: when the commit edits the dials, they never reach the scan at all.
      if (isEditingAllowlist && ALLOWLIST_FILES.has(basename(file))) continue;
      const blob = runGit(["show", `:${file}`], { cwd, binary: true });
      if (blob.status !== 0 || blob.stdoutBytes === undefined) continue;
      const copy = join(scratch, file);
      mkdirSync(dirname(copy), { recursive: true });
      writeFileSync(copy, blob.stdoutBytes);
      present.push(copy);
    }
    if (present.length === 0) return { ok: true, lines: [] };
    const env = isEditingAllowlist ? undefined : headExemptionsEnv(cwd, scratch);
    const args = ["dir", "--redact", "--no-banner", "--exit-code", "1", "."];
    execFileSync(gitleaks, args, { cwd: scratch, stdio: "pipe", env });
    return { ok: true, lines: [] };
  } catch (error) {
    const e = error as { stdout?: unknown; stderr?: unknown; message?: string };
    const asText = (v: unknown): string => {
      if (Buffer.isBuffer(v)) return v.toString();
      if (typeof v === "string") return v;
      return "";
    };
    const out = `${asText(e.stdout)}\n${asText(e.stderr)}`.trim() || (e.message ?? "");
    const findings = out
      .split("\n")
      .filter((l) => l.startsWith("File:") || l.startsWith("RuleID:") || l.startsWith("Finding:"))
      .slice(0, 10)
      .join("\n");
    return { ok: false, lines: ["gitleaks: secret in the staged files → BLOCKED.", (findings || out.slice(0, 800)).split(scratch).join("<staged>")] };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
/** The eleven Conventional Commit types this repository's history is held to. One list, two
 *  askers: commit-msg judges the subject a person or an agent writes, and pre-push re-judges
 *  the subjects that arrive by a route the commit-msg hook never runs for — the pipeline
 *  writes its own fix commits, and it rewrites subjects after the commit exists. Both read
 *  the rule from here so the two doors can never disagree (LEARNINGS R6). */
const CONVENTIONAL_SUBJECT = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: \S/;

/** The longest subject a commit may carry, from AGENTS.md: "Commit messages: subject ≤ 50
 *  chars; body explains WHY when it is not obvious". One number, both doors: a person's
 *  `git commit` and a push carrying a subject no hook ever saw are held to the same rule. */
const MAX_SUBJECT_CHARS = 50;

/** What a refused subject broke, and what to do about it. `cause` completes "the message …"
 *  at commit-msg and "pre-push: <sha> …" at the push, so both doors report one rule in the
 *  same words. `fix` is the instruction, printed as given by commit-msg and followed by the
 *  push's own rewrite note. */
export type SubjectProblem = { cause: string; fix: string };

/** A line as a refusal shows it: at most 72 characters, so a two-thousand-character
 *  subject cannot fill the terminal. Code points, so a surrogate pair is never cut in half. */
function shownLine(line: string): string {
  return Array.from(line).slice(0, 72).join("");
}

/** Why a commit subject breaks the rule, or null when it keeps it. */
export function subjectProblem(subject: string): SubjectProblem | null {
  if (!CONVENTIONAL_SUBJECT.test(subject)) {
    return { cause: `does not follow the Conventional Commits convention: "${shownLine(subject)}"`, fix: "Format: type(scope): description" };
  }
  // Counted as characters a person reads, not UTF-16 units: an accented or emoji subject is
  // measured the way its author counts it.
  const length = Array.from(subject).length;
  if (length > MAX_SUBJECT_CHARS) {
    return {
      cause: `has a ${length}-character subject and the rule allows ${MAX_SUBJECT_CHARS}: "${shownLine(subject)}"`,
      fix: `Keep the subject to ${MAX_SUBJECT_CHARS} characters or fewer, with the detail in the body`,
    };
  }
  return null;
}

/** A fixed prefix plus the detail it names, cut to the limit: the room left after the prefix
 *  is spent on the informative tail, so a long branch name loses its ending instead of the
 *  whole subject. */
function boundedSubject(prefix: string, detail: string): string {
  const room = MAX_SUBJECT_CHARS - Array.from(prefix).length;
  return `${prefix}${Array.from(detail).slice(0, room).join("")}`;
}

/** Every subject `ai-eng` stamps on a commit it makes itself. The tooling is held to the rule
 *  its hooks ask a person, so a landing, an invalidation or a requested-changes commit can
 *  never be refused by the floor that writes it. One table, so the next generated commit
 *  starts from a bounded subject and a test can hold each one to the rule. */
export const floorSubjects = {
  merge: (branch: string) => boundedSubject("chore: merge ", branch),
  invalidateReview: (branch: string) => boundedSubject("chore: invalidate review ", branch),
  requestedChanges: (slug: string) => boundedSubject("chore: request changes ", slug),
} satisfies Record<string, (detail: string) => string>;

/** One `Governance-Override:` trailer: the guard key, its end date and the reason, on one
 *  line whatever the reason holds. */
export function governanceOverrideTrailer(use: OverrideUse): string {
  const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
  return `Governance-Override: ${oneLine(use.key)} (until ${oneLine(use.until).slice(0, 10)}) — ${oneLine(use.reason)}`;
}

/** A `Governance-Override:` line the floor did not write: the message author's, or one left
 *  by a commit made under an exception that has since ended. Neither may reach history. */
const MODEL_OVERRIDE_LINE = /^Governance-Override:.*(?:\r?\n)?/gm;

/** git's comment character when nothing says otherwise. The check reads `#` without asking
 *  `git config core.commentChar`: commit-msg sits on the hot path, and spawning git there
 *  would cost more than the whole trailer check. */
const GIT_COMMENT_CHAR = "#";

/** The scissors line git writes in a verbose commit message: everything from here down is the
 *  diff, which git never commits, so neither it nor any comment line is judged. */
const SCISSORS_LINE = /^#\s*-+\s*>8\s*-+\s*$/;

/** A Conventional Commits 1.0.0 footer line: a token followed by `: ` or ` #`, with the
 *  `BREAKING CHANGE` token exception. The Assisted-by trailer has its own pattern because its
 *  space after the colon is optional. */
const FOOTER_LINE = /^(?:BREAKING CHANGE|[A-Za-z0-9][A-Za-z0-9._-]*)(?::[ \t]+|[ \t]+#)/;

/** The `Assisted-by` trailer token, case-insensitive and with or without the space after the
 *  colon. The capture is the value the grammar check reads. */
const ASSISTED_BY_LINE = /^assisted-by(?::[ \t]*|[ \t]+#)(.*)$/i;

/** `<harness>/<model>`: no whitespace, both halves present, one slash between them. */
const ASSISTED_BY_VALUE = /^[^\s/]+\/[^\s/]+$/;

/** The commit message as git will read it: the scissors section and comment lines are gone,
 *  and trailing whitespace each line carries is trimmed the way git's cleanup does. */
function readableMessageLines(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const scissorsAt = lines.findIndex((line) => SCISSORS_LINE.test(line));
  const visible = scissorsAt === -1 ? lines : lines.slice(0, scissorsAt);
  return visible
    .filter((line) => !line.startsWith(GIT_COMMENT_CHAR))
    .map((line) => line.replace(/[ \t\r]+$/, ""));
}

/** The final footer block of a Conventional Commits message, or null when the last paragraph
 *  is body prose. The block takes every contiguous trailing paragraph that opens with a footer,
 *  so a trailer split into its own blank-line-delimited paragraph (the `Receipt-Id:` the floor
 *  stamps below the author's trailers) is judged with the rest, while a prose sentence or a
 *  quoted line in the body is never judged as a trailer. */
function finalFooterBlock(lines: string[]): string[] | null {
  const paragraphs: string[][] = [];
  let paragraph: string[] = [];
  for (const line of lines) {
    if (line === "") {
      if (paragraph.length > 0) paragraphs.push(paragraph);
      paragraph = [];
      continue;
    }
    paragraph.push(line);
  }
  if (paragraph.length > 0) paragraphs.push(paragraph);
  if (paragraphs.length < 2) return null;
  const isFooterParagraph = (candidate: string[]): boolean => {
    const first = candidate[0] ?? "";
    return ASSISTED_BY_LINE.test(first) || FOOTER_LINE.test(first);
  };
  if (!isFooterParagraph(paragraphs[paragraphs.length - 1] ?? [])) return null;
  const block: string[][] = [];
  for (let index = paragraphs.length - 1; index > 0; index -= 1) {
    const candidate = paragraphs[index] ?? [];
    if (!isFooterParagraph(candidate)) break;
    block.unshift(candidate);
  }
  return block.flat();
}

type FooterEntry = { isAssistedBy: boolean; value: string; line: string };

/** Why the Assisted-by footer in the final block is malformed, or null when there is none or
 *  every one of them matches `<harness>/<model>`. */
function assistedByProblem(lines: string[]): SubjectProblem | null {
  const block = finalFooterBlock(lines);
  if (block === null) return null;
  const entries: FooterEntry[] = [];
  let current: FooterEntry | null = null;
  for (const line of block) {
    const assisted = ASSISTED_BY_LINE.exec(line);
    if (assisted !== null) {
      if (current !== null) entries.push(current);
      current = { isAssistedBy: true, value: assisted[1] ?? "", line };
      continue;
    }
    if (FOOTER_LINE.test(line)) {
      if (current !== null) entries.push(current);
      current = { isAssistedBy: false, value: "", line };
      continue;
    }
    // A footer value may span lines until the next footer token; an Assisted-by value with a
    // continuation line carries whitespace and is therefore malformed.
    if (current !== null) current.value += `\n${line}`;
  }
  if (current !== null) entries.push(current);
  for (const entry of entries) {
    if (!entry.isAssistedBy || ASSISTED_BY_VALUE.test(entry.value)) continue;
    return {
      cause: `has a malformed Assisted-by trailer: "${shownLine(entry.line)}"`,
      fix: "Format: Assisted-by: <harness>/<model> (no spaces in the value)",
    };
  }
  return null;
}

/** commit-msg: convention + Receipt-Id trailer, plus one `Governance-Override:` trailer per
 *  exception that excused a denial while HEAD stood at HEAD or at HEAD's parent — the two
 *  commits the new one stands on. Never one for an entry that merely sits in
 *  overrides.toml: an exception nothing used would be false history (T19). A line
 *  already in the message about an exception is no evidence of one either: the floor is the
 *  only writer of that trailer, so it removes the rest and stamps what the file grants. */
export function commitMsg(msgFile: string, receiptId: string | (() => string), overrides: OverrideUse[] = []): FloorResult {
  const lines: string[] = [];
  let content: string;
  try {
    content = readFileSync(msgFile, "utf8");
  } catch {
    return { ok: false, lines: ["commit-msg: cannot read the commit message."] };
  }
  const message = readableMessageLines(content);
  const first = message[0] ?? "";
  const problem = subjectProblem(first);
  if (problem !== null) return { ok: false, lines: [`the message ${problem.cause}`, problem.fix] };
  const trailerProblem = assistedByProblem(message);
  if (trailerProblem !== null) return { ok: false, lines: [`the message ${trailerProblem.cause}`, trailerProblem.fix] };
  const derived = overrides.map(governanceOverrideTrailer);
  // The floor is the only writer of this trailer: a line the message carries that the file
  // does not grant is removed, and one it does grant stays where it is, so an amend is
  // idempotent and history names only exceptions a person wrote.
  const kept = content.replace(MODEL_OVERRIDE_LINE, (line) => (derived.includes(line.replace(/\r?\n$/, "")) ? line : "")).trimEnd();
  // Appended to a trailer block already there, or opening one after a blank line.
  const missing = derived.filter((trailer) => !kept.includes(trailer));
  const hasReceipt = kept.includes("Receipt-Id:");
  const added = hasReceipt ? missing : [...missing, `Receipt-Id: ${typeof receiptId === "function" ? receiptId() : receiptId}`];
  const next = added.length === 0 ? `${kept}\n` : `${kept}${hasReceipt ? "\n" : "\n\n"}${added.join("\n")}\n`;
  if (next !== content) writeFileSync(msgFile, next);
  return { ok: true, lines };
}

/** One line git hands pre-push on stdin: what is pushed, and where the remote ref stood. */
type PushTuple = { localSha: string; remoteRef: string; remoteSha: string };

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const isZero = (sha: string): boolean => /^0+$/.test(sha);

/** `<local ref> <local sha> <remote ref> <remote sha>` per pushed ref, or the first line
 *  that is not one: a hook that cannot read what is pushed cannot say it is clean. */
function pushTuples(raw: string): PushTuple[] | { malformed: string } {
  const tuples: PushTuple[] = [];
  for (const line of raw.split("\n").map((entry) => entry.trim()).filter((entry) => entry.length > 0)) {
    const [localRef, localSha, remoteRef, remoteSha, ...rest] = line.split(/\s+/);
    if (localRef === undefined || remoteRef === undefined || rest.length > 0 || !OBJECT_ID.test(localSha ?? "") || !OBJECT_ID.test(remoteSha ?? "")) {
      return { malformed: line };
    }
    tuples.push({ localSha: localSha!, remoteRef, remoteSha: remoteSha! });
  }
  return tuples;
}

/** The commits this push sends, as `git log` revisions: every new tip, minus what the
 *  remote already has — the old tip of a ref it moves, or the remote's base for a ref it
 *  creates. One revision list for every ref, so a commit two refs share is scanned once.
 *  A deletion sends nothing. Whatever cannot be measured refuses, never widens or skips.
 *  `base` is where the remote's base stands in this clone: everything it reaches was
 *  authored on the base, whoever pushes here inherited it and cannot rewrite it. */
function outgoingRevisions(cwd: string, tuples: PushTuple[]): { tips: string[]; known: string[]; base: string | null } | { refused: string } {
  const tips = new Set<string>();
  const known = new Set<string>();
  const base = namedBaseTrackingRef(cwd);
  for (const tuple of tuples) {
    if (isZero(tuple.localSha)) continue;
    tips.add(tuple.localSha);
    if (!isZero(tuple.remoteSha)) {
      if (runGit(["cat-file", "-e", `${tuple.remoteSha}^{commit}`], { cwd }).status !== 0) {
        return { refused: `pre-push: ${tuple.remoteRef} on the remote is at ${tuple.remoteSha.slice(0, 12)}, which this clone does not have, so the outgoing commits cannot be told apart — git fetch, then push again.` };
      }
      known.add(tuple.remoteSha);
      continue;
    }
    if (base === null || base.commit === null) {
      const where = base === null ? "the remote's base branch" : base.ref;
      return { refused: `pre-push: ${tuple.remoteRef} is new on the remote and ${where} is not in this clone, so the outgoing commits cannot be told apart — git fetch, or set [git] base in .ai-engineering/config.toml, then push again.` };
    }
    known.add(base.commit);
  }
  return { tips: [...tips], known: [...known], base: base?.commit ?? null };
}

/** `[sha, subject]` for every commit a revision list selects. A read that fails is not "no
 *  commits": the caller refuses rather than judging less than it was asked to. The buffer
 *  is sized for a range of a quarter million commits: the default would turn a long-lived
 *  branch's first push into a spawn failure the person cannot read as a subject problem. */
function outgoingSubjects(cwd: string, revisions: string[]): Array<[string, string]> | { refused: string } {
  const done = isolatedGit(cwd, ["log", "--format=%H%x1f%s", ...revisions], { maxBuffer: 64 * 1024 * 1024 });
  if (done.status !== 0) return { refused: `pre-push: cannot read the commits this push sends: ${done.stderr.trim().slice(0, 200)}` };
  return done.stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [sha, subject] = line.split("\x1f");
      return [sha ?? "", subject ?? ""];
    });
}

/** pre-push: block direct pushes to the detected base + hold the outgoing subjects to the
 *  Conventional Commits rule + gitleaks over exactly the commits this push sends. The branch
 *  protection rule (PR required) lives on the forge, but admins can bypass it — this local
 *  guard catches that. The whole history is CI's scan, not this hook's: unpublished refs (a
 *  stash, an archive ref) are not what a push sends. */
export function prePush(cwd = repoRoot() ?? process.cwd()): FloorResult {
  const lines: string[] = [];
  let baseRef: string;
  try {
    // namedBase, not resolveContext: a base that is the current branch must still be guarded.
    const base = namedBase(cwd);
    // A guard that cannot name the base cannot rule out a push to it, so it denies (LEARNINGS R8).
    if (base === null) {
      return { ok: false, lines: ['pre-push: no base branch could be resolved — set [git] base = "<branch>" in .ai-engineering/config.toml, then push again.'] };
    }
    baseRef = `refs/heads/${base}`;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, lines: [`pre-push: cannot resolve detected base: ${detail}`] };
  }
  // The pre-push hook shim captures stdin into AI_ENG_PUSH_REFS before calling us,
  // so we read it from the environment instead of fd 0 (which may already be consumed).
  const raw = process.env.AI_ENG_PUSH_REFS ?? "";
  // The base rule reads the remote ref of every line, parseable or not: it runs first.
  for (const line of raw.split("\n")) {
    const remoteRef = line.trim().split(/\s+/)[2];
    if (remoteRef === baseRef) {
      return { ok: false, lines: [`direct push to detected base ${baseRef} is not allowed — open a PR instead.`] };
    }
  }
  const gitleaks = whichGitleaks();
  if (!gitleaks) {
    return { ok: false, lines: [`gitleaks is not installed — HARD FAIL: the push is not scanned for secrets, so it is refused. ${gitleaksInstallHint()}`] };
  }
  const tuples = pushTuples(raw);
  if ("malformed" in tuples) {
    return { ok: false, lines: [`pre-push: cannot read the pushed ref "${tuples.malformed.slice(0, 200)}" — expected "<local ref> <local sha> <remote ref> <remote sha>".`] };
  }
  const outgoing = outgoingRevisions(cwd, tuples);
  if ("refused" in outgoing) return { ok: false, lines: [outgoing.refused] };
  // Only deletions, or nothing at all: no commit leaves this clone.
  if (outgoing.tips.length === 0) return { ok: true, lines };
  // The commit-msg hook only sees the routes that run hooks. The pipeline writes its fix
  // commits itself and rewrites their subjects afterwards, so a bad subject can enter with
  // no hook in sight (PR #823: three did). The routes that commit in this clone leave through
  // one door, so the same rule is asked again over the commits this push introduces (LEARNINGS R6);
  // `git push --no-verify`, `git -c core.hooksPath=/dev/null push` and a commit written on the
  // forge bypass that door.
  const revisions = [...outgoing.tips, "--not", ...outgoing.known];
  // Merging or rebasing onto an advanced base puts that base's own commits in the range:
  // judged here they would refuse a push over history the pusher did not write. The base
  // commit keeps it out, and merges are skipped because git writes them, not a person.
  const judged = [...outgoing.tips, "--not", ...(outgoing.base === null ? outgoing.known : [...outgoing.known, outgoing.base]), "--no-merges"];
  const subjects = outgoingSubjects(cwd, judged);
  if ("refused" in subjects) return { ok: false, lines: [subjects.refused] };
  for (const [sha, subject] of subjects) {
    const problem = subjectProblem(subject);
    if (problem === null) continue;
    return {
      ok: false,
      lines: [`pre-push: ${sha.slice(0, 12)} ${problem.cause}`, `${problem.fix} — rewrite that commit's subject before pushing.`],
    };
  }
  // Object ids only, handed to gitleaks as one argv element: no ref name reaches a shell.
  const range = revisions.join(" ");
  // The project's allowlist when it has one. ai-eng never installs that file, and a -c (or
  // the shim's GITLEAKS_CONFIG) naming a missing one makes gitleaks exit 1 before scanning
  // — which this hook would report as a secret: gitleaks' own rules apply instead.
  const config = join(cwd, ".gitleaksrc.toml");
  const hasConfig = existsSync(config);
  const { GITLEAKS_CONFIG: _unset, ...withoutConfig } = process.env;
  try {
    execFileSync(gitleaks, ["git", "--redact", "-v", `--log-opts=${range}`, ...(hasConfig ? ["-c", config] : [])], { cwd, stdio: "pipe", env: hasConfig ? process.env : withoutConfig });
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? "";
    return { ok: false, lines: ["gitleaks in pre-push: secret in the unpushed history → BLOCKED.", out.toString().slice(0, 2000)] };
  }
  return { ok: true, lines };
}
