// The binary IS the payload: init/update/installCanon read every
// skill and template from the payload folders the binary carries — never from the network.

import { randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, ftruncateSync, openSync, writeFileSync, mkdirSync, chmodSync, existsSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, lstatSync, realpathSync, type BigIntStats, type Dirent, type Stats } from "node:fs";
import { basename, join, dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { hashFile } from "./shared-hash.ts";
import { PUBLISHED_SKILL_DIGESTS, digestOfFiles } from "./shared-skill-texts.ts";
import {
  isFilesystemRefusal, pathIsWithin, pruneEmptyDirectoryWithin, readProjectFileSnapshot, safeProjectPath, unlinkProjectPath,
  withSafeProjectParent, writeProjectFile, type ProjectFileSnapshot,
} from "./shared-project-fs.ts";

/** The folders the binary carries. `bun build --compile --asset <folder>` (scripts/build.ts)
 *  embeds each at its own relative path; run from source, they are the checkout's or the
 *  npm package's folders. `generated/` holds the chain bundle, a build artifact. */
export const PAYLOAD_FOLDERS = ["skills", "agents", "templates", "generated"] as const;

/** True when this process is the compiled release binary, which carries the payload in
 *  Bun's embedded filesystem; false when bun runs the TypeScript source. */
export function isReleaseBinary(): boolean {
  return Bun.embeddedFiles.length > 0;
}

/** True when this process runs the released program: the compiled binary, or the source
 *  of an installed package (the npm tarball ships no tests folder); false in this
 *  repository's checkout, where the test seams belong. */
export function isReleasedProgram(): boolean {
  return isReleaseBinary() || !existsSync(join(import.meta.dir, "..", "tests"));
}

/** Where the payload folders sit. Compiled, they sit beside the binary's entry inside Bun's
 *  embedded filesystem (`/$bunfs/root`, `B:\~BUN\root`); `import.meta.dir` cannot say so,
 *  because --bytecode freezes it to the path of the machine that built the binary. From
 *  source (a checkout, the npm package, the test suite) they sit one level above src/. */
function payloadRoot(): string {
  return isReleaseBinary() ? dirname(Bun.main) : join(import.meta.dir, "..");
}

let payloadCache: Map<string, string> | null = null;

/** Every payload file, "skills/ai-debug/SKILL.md" → its absolute path, sorted by key.
 *  .DS_Store is the OS talking, never payload. Read once per process. */
function payloadFiles(): Map<string, string> {
  if (payloadCache) return payloadCache;
  const root = payloadRoot();
  const entries: Array<[string, string]> = [];
  for (const folder of PAYLOAD_FOLDERS) {
    const base = join(root, folder);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base, { recursive: true }).map(String)) {
      const path = join(base, name);
      if (basename(name) === ".DS_Store" || !statSync(path).isFile()) continue;
      entries.push([`${folder}/${name.split(sep).join("/")}`, path]);
    }
  }
  payloadCache = new Map(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return payloadCache;
}

/** Every embedded path under a prefix (e.g. "skills/" or "templates/"). */
export function embeddedUnder(prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [path, ref] of payloadFiles()) {
    if (path.startsWith(prefix)) out.set(path, ref);
  }
  return out;
}

/** The skills canon: every file under skills/. */
export function canonSkills(): Map<string, string> {
  return embeddedUnder("skills/");
}

export type CanonDrift = { verified: number; drift: number; missing: number; stale: number; foreign: number };

/** What sits in the machine home beside this binary's payload.
 *  - `stale`: an entry inside a skill folder this binary ships that the payload does not
 *    have. The folder is ai-eng's whole, so a renamed asset, a page an older release
 *    shipped and a file added there by hand are the same thing: swept.
 *  - `retired`: a skill folder, agent, script or page template an earlier ai-eng installed
 *    (its ownership record names it) that this binary no longer ships. Swept.
 *  - `foreign`: anything else in the skills home — a skill of your own, in a folder of its
 *    own name. Never touched. An unrecorded file in the templates folder is the user's
 *    as well, and stays out of this list so the sweep never touches it.
 *  Dot entries are the OS talking (.DS_Store) and are ignored. A payload walk never sees an
 *  orphan, so without this walk a renamed asset lives in every installed canon forever. */
export type CanonExtras = { stale: string[]; retired: string[]; foreign: string[] };

/** Page templates the machine home installs beside the skills: `templates/<file>.html.tpl`
 *  only. Settings, hook and plugin templates stay in the binary and are rendered in place. */
function pageTemplates(): Map<string, string> {
  const pages = new Map<string, string>();
  for (const [key, ref] of embeddedUnder("templates/")) {
    const name = key.slice("templates/".length);
    if (name.endsWith(".html.tpl") && !name.includes("/")) pages.set(key, ref);
  }
  return pages;
}

/** Every payload file ai-eng installs into the machine home, keyed as it lands there
 *  ("skills/…", "agents/…", "scripts/…", "templates/<file>.html.tpl"). */
export function machinePayload(): Map<string, string> {
  return new Map([...canonSkills(), ...embeddedUnder("agents/"), ...embeddedUnder("scripts/"), ...pageTemplates()]);
}

export function canonExtras(homeDir: string): CanonExtras {
  const payload = machinePayload();
  const shipped = new Set([...canonSkills().keys()].map(skillFolderOf));
  const recorded = readCanonOwnership(homeDir) ?? new Map<string, string>();
  const recordedSkills = new Set([...recorded.keys()].filter((key) => key.startsWith("skills/")).map(skillFolderOf));
  const stale: string[] = [];
  const retired: string[] = [];
  const foreign: string[] = [];
  for (const entry of listEntries(join(homeDir, "skills"))) {
    if (entry.name.startsWith(".")) continue;
    const key = `skills/${entry.name}`;
    if (shipped.has(entry.name) && entry.isDirectory()) {
      stale.push(...walkEntries(join(homeDir, key), key).filter((path) => !payload.has(path)));
    } else if (recordedSkills.has(entry.name) && entry.isDirectory()) {
      retired.push(key);
    } else {
      foreign.push(key);
    }
  }
  // An agent, script or page template ai-eng recorded and no longer ships: only the recorded
  // name is ours. A file in the templates folder the record does not name is the user's and
  // is never walked. ~/.claude/agents may be a link into the agents folder and hold the
  // user's own agents.
  for (const key of recorded.keys()) {
    if (key.startsWith("skills/") || payload.has(key)) continue;
    if (isFileOrLink(join(homeDir, key))) retired.push(key);
  }
  const byPath = (a: string, b: string): number => a.localeCompare(b, "en");
  return { stale: stale.sort(byPath), retired: retired.sort(byPath), foreign: foreign.sort(byPath) };
}

/** A payload file's key as an installer records it: `skills/<skill>/<file…>`, `agents/<file>`,
 *  `scripts/<file…>` or `templates/<file>`, with no empty, `.` or `..` segment and no dot-led name. */
export function isRecordKey(key: string): boolean {
  const segments = key.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === ".." || segment.includes("\\"))) return false;
  if (segments.length < 2 || segments[1]!.startsWith(".")) return false; // a dot-led skill, agent, script or template is never ours
  if (segments[0] === "skills") return segments.length >= 3;
  if (segments[0] === "agents" || segments[0] === "templates") return segments.length === 2;
  return segments[0] === "scripts" && segments.length >= 2;
}

/** "skills/ai-verify/SKILL.md" → "ai-verify". */
function skillFolderOf(key: string): string {
  return key.split("/")[1] ?? "";
}

function listEntries(directory: string): Dirent[] {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return []; // an unreadable directory is reported by nobody and breaks nothing
  }
}

/** Every file and link under a folder, as home-relative keys. Links are entries, never followed.
 *  Dot entries are skipped in a shipped folder that stays, and taken with a folder that goes whole. */
function walkEntries(directory: string, key: string, isWholeFolder = false): string[] {
  const out: string[] = [];
  for (const entry of listEntries(directory)) {
    if (entry.name.startsWith(".") && !isWholeFolder) continue;
    const childKey = `${key}/${entry.name}`;
    if (entry.isDirectory() && !entry.isSymbolicLink()) out.push(...walkEntries(join(directory, entry.name), childKey, isWholeFolder));
    else out.push(childKey);
  }
  return out;
}

/** The one line doctor and installCanon print for files of ours the filesystem would not let go. */
export function refusedStaleCanonText(paths: readonly string[]): string {
  return `${paths.length} file(s) ai-eng no longer ships — removal refused by the filesystem (a read-only, locked or busy folder), retried by the next ai-eng update: ${paths.join(", ")}. Make the folder writable, then run ai-eng update`;
}

/** The record of every machine payload file an installer wrote, path → sha256, in the
 *  machine home. It is how a later binary knows a skill, agent, script or page template it
 *  stopped shipping was ai-eng's to remove. Beside it, `skillDigests` keeps every skill text
 *  written here: how a later binary knows a copy in an agent's folder is ai-eng's to refresh. */
export const CANON_OWNERSHIP_NAME = "canon-owned.json";

/** Only a `{ files: { path: sha256 } }` document whose every path has the shape an installer
 *  writes is this installer's record (older releases wrote `unproven` and `refused` lists
 *  beside it; they are read past). The record decides what gets deleted, so one odd key —
 *  "", "agents", "skills/.." — makes the whole record untrusted rather than a delete target. */
function parseCanonOwnership(text: string): Map<string, string> | null {
  try {
    const record = JSON.parse(text) as { files?: unknown };
    if (record === null || typeof record !== "object" || record.files === null || typeof record.files !== "object") return null;
    const files = new Map<string, string>();
    for (const [path, hash] of Object.entries(record.files as Record<string, unknown>)) {
      if (typeof hash !== "string" || !isRecordKey(path)) return null;
      files.set(path, hash);
    }
    return files;
  } catch {
    return null;
  }
}

/** The `{ version, ts }` record installCanon and the notice check write to version.json, and nothing else. */
export function isVersionCacheRecord(text: string): boolean {
  try {
    const record = JSON.parse(text) as Record<string, unknown>;
    const keys = Object.keys(record).sort((left, right) => left.localeCompare(right));
    return keys.length === 2 && keys[0] === "ts" && keys[1] === "version"
      && typeof record["version"] === "string" && typeof record["ts"] === "number";
  } catch {
    return false;
  }
}

/** The record is removable only while it parses and nothing it vouches for is left: it is
 *  the one proof that such a file is ai-eng's, so deleting it first strands that file. */
export function isRemovableCanonOwnershipRecord(homeDir: string, text: string): boolean {
  const owned = parseCanonOwnership(text);
  if (owned === null) return false;
  return ![...owned.keys()].some((path) => isPathPresent(join(homeDir, path)));
}

/** A file or a link at the path (a folder is never a recorded agent or script). */
function isFileOrLink(path: string): boolean {
  try {
    const entry = lstatSync(path);
    return entry.isFile() || entry.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Present as a name: a dangling link counts, which existsSync (it follows links) misses. */
export function isPathPresent(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    // Only a plain "no such entry" is absence; anything we cannot inspect may still be there.
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    return code !== "ENOENT" && code !== "ENOTDIR";
  }
}

/** Null when there is no record this installer can trust: none yet, unreadable, or not its shape. */
function readCanonOwnership(homeDir: string): Map<string, string> | null {
  const text = canonOwnershipText(homeDir);
  return text === null ? null : parseCanonOwnership(text);
}

function canonOwnershipText(homeDir: string): string | null {
  const absolute = safeProjectPath(homeDir, CANON_OWNERSHIP_NAME);
  const snapshot = absolute === null ? null : readProjectFileSnapshot(homeDir, absolute);
  return snapshot === null ? null : snapshot.content.toString("utf8");
}

/** Each skill this binary ships → the digest of its text. */
export function shippedSkillDigests(): Map<string, string> {
  const filesBySkill = Map.groupBy(canonSkills(), ([key]) => skillFolderOf(key));
  return new Map([...filesBySkill].map(([skill, files]) => {
    const hashes = files.map(([key, ref]): [string, string] => [key.slice(`skills/${skill}/`.length), hashFile(embeddedPath(ref))]);
    return [skill, digestOfFiles(new Map(hashes))];
  }));
}

/** The skill texts earlier runs wrote on this machine, from the ownership record. A record
 *  without them (releases up to 5.1.0 wrote none) or with odd ones recognises no copy. */
function recordedSkillDigests(homeDir: string): Map<string, string[]> {
  const text = canonOwnershipText(homeDir);
  if (text === null || parseCanonOwnership(text) === null) return new Map();
  const { skillDigests } = JSON.parse(text) as { skillDigests?: unknown };
  if (typeof skillDigests !== "object" || skillDigests === null) return new Map();
  const isDigestList = (value: unknown): value is string[] => Array.isArray(value) && value.every((digest) => typeof digest === "string");
  return new Map(Object.entries(skillDigests).filter((entry): entry is [string, string[]] => isDigestList(entry[1])));
}

/** Every text of each skill ai-eng is known to have written, as digests: a folder in an agent's
 *  skills folder that holds one of them is ai-eng's own copy, and nobody edited it. */
export function knownSkillDigests(homeDir: string): Map<string, Set<string>> {
  const known = new Map<string, Set<string>>();
  const shipped = [...shippedSkillDigests()].map(([skill, digest]): [string, string[]] => [skill, [digest]]);
  for (const [skill, digests] of [...Object.entries(PUBLISHED_SKILL_DIGESTS), ...recordedSkillDigests(homeDir), ...shipped]) {
    known.set(skill, new Set([...(known.get(skill) ?? []), ...digests]));
  }
  return known;
}

/** A `templates/` path that is a regular file, reached without following a link.
 *  existsSync follows a directory link and would treat the user's page as installed. */
function installedTemplateFile(homeDir: string, key: string): string | null {
  const absolute = safeProjectPath(homeDir, key);
  if (absolute === null) return null;
  try {
    return lstatSync(absolute).isFile() ? absolute : null;
  } catch {
    return null;
  }
}

/** Sha256 of an embedded payload file, or null when this binary does not hold it. */
function embeddedFileHash(ref: string): string | null {
  const embedded = embeddedPath(ref);
  if (!existsSync(embedded)) return null;
  return hashFile(embedded);
}

/** The embedded hash when the installed template is that regular file, byte for byte. */
function matchingTemplateHash(homeDir: string, key: string, ref: string): string | null {
  const installed = installedTemplateFile(homeDir, key);
  const shipped = embeddedFileHash(ref);
  if (installed === null || shipped === null) return null;
  if (hashFile(installed) === shipped) return shipped;
  return null;
}

/** An older record key still names something ai-eng owns. A page template counts only
 *  while it is a regular file: a link, or a non-directory where `templates/` belongs,
 *  is the user's setup and must not stay in the record. */
function keepsRecordedPath(homeDir: string, path: string, alsoKeep: readonly string[]): boolean {
  if (path.startsWith("templates/")) return installedTemplateFile(homeDir, path) !== null;
  const left = path.startsWith("skills/") ? join(homeDir, "skills", skillFolderOf(path)) : join(homeDir, path);
  return isPathPresent(left) || alsoKeep.some((kept) => path === kept || path.startsWith(`${kept}/`));
}

/** Skill folders, agents and scripts this binary ships, plus page templates the ownership
 *  record names or that are regular files byte-identical to the shipped template.
 *  Uninstall removes this set. A template the record does not name, whose bytes differ,
 *  is the user's and is absent here. Skill folders stay on the payload union: the folder
 *  is ai-eng's whole. */
export function recordedMachinePaths(homeDir: string): string[] {
  const keys = new Set<string>(readCanonOwnership(homeDir)?.keys() ?? []);
  for (const [key, ref] of machinePayload()) {
    if (key.startsWith("templates/")) {
      if (keys.has(key)) continue;
      if (matchingTemplateHash(homeDir, key, ref) !== null) keys.add(key);
      continue;
    }
    keys.add(key);
  }
  const paths = new Set<string>();
  for (const key of keys) paths.add(key.startsWith("skills/") ? `skills/${skillFolderOf(key)}` : key);
  return [...paths].sort((a, b) => a.localeCompare(b, "en"));
}

/** Remember the payload this binary just installed, so a later binary that stops shipping a
 *  skill, agent or script knows it is ai-eng's to remove. Whatever an earlier record names
 *  that is still on disk (a removal the filesystem refused) stays named, so the next run
 *  retries it; so does `alsoKeep`, a retired path (or skill folder) still left outside the
 *  home (an agent's copy in ~/.claude/agents, a skill's slash command). Each skill's text is
 *  added to the ones earlier runs wrote, never replaces them: a copy whose refresh the
 *  filesystem refused still holds an older one. The record is staged under a private name and renamed over its own: a rename
 *  replaces the directory entry, so a file of the user's hard-linked at that name keeps its
 *  bytes. A link or a non-file at the name is refused, and the warning is returned. */
export function recordCanonOwnership(homeDir: string, alsoKeep: readonly string[] = []): string | null {
  const files: Record<string, string> = {};
  for (const [path, hash] of readCanonOwnership(homeDir) ?? []) {
    if (keepsRecordedPath(homeDir, path, alsoKeep)) files[path] = hash;
  }
  for (const [path, ref] of machinePayload()) {
    // A page template is recorded only once this run can see the regular file it
    // wrote. Stamping the embedded hash when `templates/` is a link or a file would
    // make a later uninstall delete a page ai-eng never wrote (LEARNINGS R39).
    if (path.startsWith("templates/")) {
      const shipped = matchingTemplateHash(homeDir, path, ref);
      if (shipped !== null) files[path] = shipped;
      continue;
    }
    const shipped = embeddedFileHash(ref);
    if (shipped !== null) files[path] = shipped;
  }
  const skillDigests = recordedSkillDigests(homeDir);
  for (const [skill, digest] of shippedSkillDigests()) {
    skillDigests.set(skill, [...new Set([...(skillDigests.get(skill) ?? []), digest])]);
  }
  const refusal = `${join(homeDir, CANON_OWNERSHIP_NAME)} is a link, not a regular file, or not writable — ownership record not written; a skill ai-eng stops shipping will not be swept`;
  let canonicalHome: string;
  try {
    canonicalHome = realpathSync(homeDir);
  } catch {
    return refusal;
  }
  const byName = <T>(entries: Iterable<[string, T]>): Record<string, T> => Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b, "en")));
  const record = `${JSON.stringify({ files: byName(Object.entries(files)), skillDigests: byName(skillDigests) }, null, 2)}\n`;
  const isWritten = withSafeProjectParent(canonicalHome, join(canonicalHome, CANON_OWNERSHIP_NAME), (name) => replaceRegularFile(name, record));
  return isWritten ? null : refusal;
}

/** Replace `name` (in the current directory) through a private staged file and a rename. */
function replaceRegularFile(name: string, contents: string): boolean {
  try {
    if (!lstatSync(name).isFile()) return false;
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) return false;
  }
  const staged = `.${name}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  let isStaged = false;
  try {
    writeFileSync(staged, contents, { flag: "wx", mode: 0o644 });
    isStaged = true;
    renameSync(staged, name);
    return true;
  } catch {
    if (isStaged) {
      try {
        unlinkSync(staged);
      } catch {
        /* already gone */
      }
    }
    return false;
  }
}

/** Remove one file or link under the machine home, bound to its checked parent. A link goes
 *  as a link: what it points at is never touched. */
export function removeMachineEntry(homeDir: string, key: string): boolean {
  const parent = safeProjectPath(homeDir, dirname(key));
  if (parent === null) return false;
  const absolute = join(parent, basename(key));
  // Bigint ids: as JS numbers an NTFS file id past 2^53 rounds, and a link swapped in a moment
  // later could share the judged link's id.
  let entry: BigIntStats;
  try {
    entry = lstatSync(absolute, { bigint: true });
  } catch {
    return true; // already gone
  }
  if (entry.isSymbolicLink()) {
    return withSafeProjectParent(homeDir, absolute, (name) => {
      // Still the very link that was judged: a file swapped in at the name is not removed.
      const current = lstatSync(name, { bigint: true });
      if (!current.isSymbolicLink() || current.dev !== entry.dev || current.ino !== entry.ino) return false;
      unlinkSync(name);
      return true;
    });
  }
  const snapshot = readProjectFileSnapshot(homeDir, absolute);
  return snapshot !== null && unlinkProjectPath(homeDir, absolute, snapshot);
}

/** Remove a machine path ai-eng owns — a file, a link, or a folder with everything in it —
 *  then the folders it leaves empty, up to (not including) the home's top-level folder.
 *  Returns the keys the filesystem would not let go. */
export function removeMachinePath(homeDir: string, key: string): string[] {
  // The home's real spelling: the folder prune checks each parent against its realpath, and
  // a home under a linked folder (macOS /var → /private/var) would fail that check.
  let canonicalHome: string;
  let isFolder = false;
  try {
    canonicalHome = realpathSync(homeDir);
    const entry = lstatSync(join(canonicalHome, key));
    isFolder = entry.isDirectory() && !entry.isSymbolicLink();
  } catch {
    return [];
  }
  const absolute = join(canonicalHome, key);
  const refused = (isFolder ? walkEntries(absolute, key, true) : [key]).filter((entry) => !removeMachineEntry(homeDir, entry));
  if (isFolder) pruneEmptyFoldersUnder(homeDir, absolute);
  const top = join(canonicalHome, key.split("/")[0]!);
  let directory = isFolder ? absolute : dirname(absolute);
  while (directory !== top && pathIsWithin(top, directory)) {
    if (!pruneEmptyDirectoryWithin(homeDir, directory)) break;
    directory = dirname(directory);
  }
  // A folder the walk could not see into (unreadable) is still
  // there: report it, or the sweep claims success and retries it forever in silence.
  if (isFolder && refused.length === 0 && isPathPresent(absolute)) return [key];
  return refused;
}

/** Empty folders below `directory` (deepest first) go; the walk never follows a link. */
function pruneEmptyFoldersUnder(homeDir: string, directory: string): void {
  for (const entry of listEntries(directory)) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const child = join(directory, entry.name);
    pruneEmptyFoldersUnder(homeDir, child);
    pruneEmptyDirectoryWithin(homeDir, child);
  }
}

/** Sweep everything canonExtras calls ai-eng's and not shipped: stale entries inside the
 *  skill folders we ship, and retired skills, agents, scripts and page templates. Edited or
 *  not, they are ai-eng's — a file of your own belongs in a folder of your own, or as an
 *  unrecorded name in the templates folder. */
export function removeStaleCanonFiles(homeDir: string): { removed: string[]; refused: string[] } {
  const extras = canonExtras(homeDir);
  const removed: string[] = [];
  const refused: string[] = [];
  for (const key of [...extras.stale, ...extras.retired]) {
    const left = removeMachinePath(homeDir, key);
    if (left.length === 0) removed.push(key);
    else refused.push(...left);
  }
  return { removed, refused };
}

/** Skills and page templates, the files whose bytes decide whether the canon is healthy.
 *  Agents and scripts are installed with them but are not this measurement: init and
 *  update skip installCanon when drift, missing and stale are all zero, so a page
 *  template left out of the count is never written on a machine whose skills already match. */
function canonDriftEntries(): Map<string, string> {
  return new Map([...canonSkills(), ...pageTemplates()]);
}

/** The installed canon against this binary's payload, byte for byte — the one
 *  predicate `init`, `update` and `doctor` share (health is a measurement, not a claim).
 *  Existence probes and a marker file are not enough: notice.ts caches the
 *  REGISTRY version in the same version.json that installCanon wrote the
 *  INSTALLED version into, so a canon reads "intact · nothing to install" with
 *  files missing. Page templates are in the same missing / drift / verified loop
 *  as skills. It counts the entries the payload does not have as well: a
 *  canon can be complete and dirty at once, and only the extras walk sees both
 *  halves. */
export function canonDrift(homeDir: string): CanonDrift {
  const extras = canonExtras(homeDir);
  const stale = extras.stale.length + extras.retired.length + retainedOutsideHome(homeDir);
  const out: CanonDrift = { verified: 0, drift: 0, missing: 0, stale, foreign: extras.foreign.length };
  for (const [path, ref] of canonDriftEntries()) {
    const installed = join(homeDir, path);
    const embedded = embeddedPath(ref);
    if (!existsSync(installed)) out.missing += 1;
    else if (existsSync(embedded) && hashFile(installed) === hashFile(embedded)) out.verified += 1;
    else out.drift += 1;
  }
  return out;
}

/** Retired paths the record keeps naming although the home no longer has them: the record
 *  keeps such a path only while a copy outside the home is left (an agent in ~/.claude/agents,
 *  a skill's slash command) after a refused removal, and only installCanon retries it. */
function retainedOutsideHome(homeDir: string): number {
  const shipped = new Set([...machinePayload().keys()].map((key) => key.startsWith("skills/") ? `skills/${skillFolderOf(key)}` : key));
  return recordedMachinePaths(homeDir).filter((path) => !shipped.has(path) && !isPathPresent(join(homeDir, path))).length;
}

/** Materialize all embedded skills into a target directory. The embedded refs are
 *  absolute paths at runtime — Bun rewrites the import to the asset's real location,
 *  and in a compiled binary it is the virtualized copy inside the executable. */
export function materializeSkills(destRoot: string): string[] {
  return materializePrefix("skills/", destRoot);
}

/** Materialize embedded agents/*.md into a target directory. */
export function materializeAgents(destRoot: string): string[] {
  return materializePrefix("agents/", destRoot);
}

/** Materialize embedded templates/*.html.tpl into the machine home's templates folder. */
export function materializeTemplates(destRoot: string): string[] {
  return materializePrefix("templates/", destRoot, pageTemplates());
}

function materializePrefix(prefix: string, destRoot: string, embedded = embeddedUnder(prefix)): string[] {
  const lines: string[] = [];
  const executablePattern = /\.(mjs|sh)$/;
  try {
    ensureRealDirectory(destRoot);
  } catch (error) {
    if (error instanceof LinkedPathRefusal) return [`⚠ ${linkedPathsText([error.path])}`];
    if (!isFilesystemRefusal(error)) throw error;
    return [`⚠ ${refusedChangeText(destRoot, error)}`];
  }
  const canonicalRoot = realpathSync(destRoot);
  let count = 0;
  const refused: string[] = [];
  const linked: string[] = [];
  for (const [path, ref] of embedded) {
    const dest = resolve(canonicalRoot, path.slice(prefix.length));
    assertInsideRoot(canonicalRoot, dest);
    // Everything under a link already refused is skipped: it is named once, by the link.
    if (linked.some((link) => pathIsWithin(link, dest))) continue;
    const source = embeddedPath(ref);
    try {
      resolvedFromRef(source, dest, executablePattern, canonicalRoot);
    } catch (error) {
      // One refused file must not stop the rest of the payload, or the lock after it.
      if (error instanceof LinkedPathRefusal) {
        linked.push(error.path);
        continue;
      }
      if (!isFilesystemRefusal(error)) throw error;
      refused.push(`${dest} (${error.code})`);
      continue;
    }
    count += 1;
  }
  lines.push(`materialized ${count} assets → ${destRoot}`);
  if (linked.length > 0) lines.push(`⚠ ${linkedPathsText(linked)}`);
  if (refused.length > 0) lines.push(`⚠ ${refused.length} file(s) not written — the filesystem refused (read-only, locked or busy); left as they are: ${refused.join(", ")}. Make them writable, then run ai-eng update`);
  return lines;
}

/** A link, or a file where a folder belongs (or the reverse), on a path the payload writes.
 *  It is somebody's setup (a dotfiles link, say): a refusal to report, never written through. */
class LinkedPathRefusal extends Error {
  readonly code = "ELOOP";
  constructor(readonly path: string) {
    super(`refusing to materialize through a symlink or a path of another kind: ${path}`);
  }
}

/** The one line for the paths materialize would not write through. */
function linkedPathsText(paths: readonly string[]): string {
  return `${paths.length} path(s) where ai-eng installs are links or not its own folders or files — never written through, left as they are (the link and what it points at untouched): ${paths.join(", ")}. Move one aside to let ai-eng install there`;
}

/** The root folder of a payload: created when absent, refused when a link or not a folder. */
function ensureRealDirectory(directory: string): void {
  let stat: Stats;
  try {
    stat = lstatSync(directory);
  } catch (error) {
    if (!isFilesystemRefusal(error) || error.code !== "ENOENT") throw error;
    mkdirSync(directory, { recursive: true });
    stat = lstatSync(directory);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new LinkedPathRefusal(directory);
}

/** One warning for a write, delete or rename the filesystem refused: the path, the errno and the step. */
export function refusedChangeText(path: string, error: NodeJS.ErrnoException): string {
  return `${path} — the filesystem refused the change (${error.code}); left as it is. Make it writable, then run again`;
}

/** The filesystem path an embedded ref points at. In a compiled binary the ref is
 *  already the path Bun reads the asset from; in the source tree it is relative to
 *  this module. It must NOT be round-tripped through a URL when it is already
 *  absolute: the pathname of a file URL carries a leading slash and, on Windows,
 *  drops the drive letter, so init cannot read a template (ENOENT
 *  /~BUN/root/settings.claude.json-*.tpl) there, while macOS and Linux resolve
 *  the mangled path anyway. */
export function embeddedPath(ref: string, base: string = import.meta.url): string {
  if (ref.startsWith("/") || /^[A-Za-z]:[\\/]/.test(ref)) return ref;
  return fileURLToPath(new URL(ref, base));
}

function assertInsideRoot(root: string, candidate: string): void {
  if (!pathIsWithin(root, candidate)) {
    throw new Error(`embedded asset destination escapes its root: ${candidate}`);
  }
}

function ensureContainedDirectory(root: string, directory: string): void {
  assertInsideRoot(root, directory);
  let current = root;
  for (const component of relative(root, directory).split(sep).filter(Boolean)) {
    current = join(current, component);
    let stat;
    try {
      stat = lstatSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      mkdirSync(current);
      stat = lstatSync(current);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new LinkedPathRefusal(current);
    assertInsideRoot(root, realpathSync(current));
  }
}

function resolvedFromRef(source: string, dest: string, executablePattern: RegExp, root: string): void {
  if (!existsSync(source)) return; // missing asset: init reports the count, doctor catches drift
  ensureContainedDirectory(root, dirname(dest));
  try {
    const stat = lstatSync(dest);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new LinkedPathRefusal(dest);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  // O_NOFOLLOW: a link that appears after the check is refused (ELOOP), never written through.
  let descriptor = openSync(dest, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o666);
  if (fstatSync(descriptor).nlink > 1) {
    // A second name (a hard link from the user's dotfiles) would receive our bytes too: our
    // name gets a fresh file of its own, and the other name keeps what it holds.
    closeSync(descriptor);
    unlinkSync(dest);
    descriptor = openSync(dest, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o666);
  }
  try {
    ftruncateSync(descriptor, 0);
    writeFileSync(descriptor, readFileSync(source));
  } finally {
    closeSync(descriptor);
  }
  if (executablePattern.test(dest)) chmodSync(dest, 0o755);
}

function readEmbeddedText(ref: string): string {
  return readFileSync(embeddedPath(ref), "utf8");
}

/** One embedded template by its name under templates/ ("AGENTS.md.tpl"), rendered with {{vars}}. */
export function embeddedTemplate(name: string, vars: Record<string, string> = {}): string {
  const ref = payloadFiles().get(`templates/${name}`);
  if (!ref) throw new Error(`template not embedded: ${name}`);
  let out = readEmbeddedText(ref);
  for (const [k, v] of Object.entries(vars)) out = out.split(`{{${k}}}`).join(v);
  return out;
}

/** Source of the chain bundle for in-process plugin hosts: a self-contained module,
 *  not a pointer into src/ (whose relative imports die in a foreign repo). Built by
 *  scripts/chain-bundle.ts into generated/ and carried like any other payload file. */
export function embeddedChainBundle(): string {
  const ref = payloadFiles().get("generated/chain/ai-eng-chain.ts");
  if (!ref) throw new Error("chain bundle not built — run: bun scripts/chain-bundle.ts");
  return readEmbeddedText(ref);
}

// The root-bound file operations live in shared-project-fs.ts so the chain bundle can use
// them without the embedded assets; installers keep importing them from here.
export {
  isFilesystemRefusal, pathIsWithin, pruneEmptyDirectoryWithin, readProjectFileSnapshot, safeProjectPath, unlinkProjectPath,
  withSafeProjectParent, writeProjectFile, type ProjectFileSnapshot,
};
