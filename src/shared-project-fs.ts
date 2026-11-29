// Root-bound file operations, shared by the canon sweep, carrier cleanup, uninstall and
// receipt retention: a file is read, rewritten or removed only through its checked parent,
// and only while it is still the exact file that was read (LEARNINGS R38). It also answers
// whether the filesystem folds case, so the checkpoint path guard and the plan's [P] file
// overlap check fold it the same way. Kept free of the embedded assets so the chain bundle
// can import it.

import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, readSync, realpathSync, rmdirSync, statSync, unlinkSync, writeSync, type BigIntStats } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** True when the filesystem holding `path` ignores case (macOS and Windows defaults):
 *  the same folder answers under the case-swapped name. */
export function isCaseInsensitive(path: string): boolean {
  const swapped = path.replace(/[a-z]/gi, (letter) => (letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase()));
  if (swapped === path) return false;
  try {
    const named = statSync(path, { bigint: true });
    const other = statSync(swapped, { bigint: true });
    return named.dev === other.dev && named.ino === other.ino;
  } catch {
    return false;
  }
}

export function safeProjectPath(root: string, rel: string): string | null {
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(root);
  } catch {
    return null;
  }
  const absolute = resolve(canonicalRoot, rel);
  if (!pathIsWithin(canonicalRoot, absolute)) return null;

  let current = canonicalRoot;
  for (const component of relative(canonicalRoot, absolute).split(sep).filter(Boolean)) {
    current = join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink() || !pathIsWithin(canonicalRoot, realpathSync(current))) return null;
    } catch {
      return null;
    }
  }
  return absolute;
}

/** A refusal from the filesystem (EACCES, EPERM, EBUSY, ENOTEMPTY, EROFS, ENOSPC…) carries
 *  an errno code. Anything without one is a bug, and callers rethrow it. */
export function isFilesystemRefusal(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && typeof (error as NodeJS.ErrnoException).code === "string";
}

/** Runs `action` from inside the checked parent. A filesystem refusal anywhere in it is a
 *  returned `false`, never a throw: every caller already keeps the file and says so, and the
 *  command around it still has to finish its other work and write its lock. It changes the
 *  process's working directory, so only the CLI commands (each its own process) use it;
 *  anything the chain reaches uses withCheckedProjectParent. */
export function withSafeProjectParent(root: string, absolute: string, action: (name: string) => boolean): boolean {
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(root);
  } catch (error) {
    if (isFilesystemRefusal(error)) return false;
    throw error;
  }
  const parent = dirname(absolute);
  const previousDirectory = process.cwd();
  let changedDirectory = false;
  try {
    try {
      process.chdir(parent);
      changedDirectory = true;
    } catch {
      return false;
    }
    let currentDirectory: string;
    try {
      currentDirectory = realpathSync(".");
    } catch {
      return false;
    }
    if (currentDirectory !== parent || !pathIsWithin(canonicalRoot, currentDirectory)) return false;
    // Relative operations stay anchored here if the parent pathname is replaced.
    try {
      return action(basename(absolute));
    } catch (error) {
      if (isFilesystemRefusal(error)) return false;
      throw error;
    }
  } finally {
    if (changedDirectory) process.chdir(previousDirectory);
  }
}

/** How a guarded operation reaches the folder it acts in: it checks that folder, then runs
 *  `action` on the name to act through. */
export type ParentBinding = (root: string, absolute: string, action: (name: string) => boolean) => boolean;

/** withSafeProjectParent without the chdir, for code that runs inside a host's process: the
 *  chain is imported by the OMP/OpenCode plugins, and their working directory is not ours to
 *  move. The parent is proven a real folder inside the root right before `action` runs on
 *  `absolute`; Node has no *at() calls, so the window between that check and the action is
 *  the accepted pathname TOCTOU, and each action re-checks the file's own identity before it
 *  acts. A filesystem refusal is a returned `false`, never a throw. */
export function withCheckedProjectParent(root: string, absolute: string, action: (path: string) => boolean): boolean {
  try {
    const canonicalRoot = realpathSync(root);
    if (!isCheckedFolder(canonicalRoot, dirname(absolute))) return false;
    return action(absolute);
  } catch (error) {
    if (isFilesystemRefusal(error)) return false;
    throw error;
  }
}

/** True while `folder` is a real folder, spelled by its own real path, inside `canonicalRoot`.
 *  Throws the filesystem's refusal when the folder cannot be read. */
function isCheckedFolder(canonicalRoot: string, folder: string): boolean {
  return lstatSync(folder).isDirectory() && realpathSync(folder) === folder && pathIsWithin(canonicalRoot, folder);
}

/** Reads a regular file and removes it, opening it exactly once, for a sweep over many files
 *  that resolved `canonicalRoot` once (each extra open or root resolution is paid per file,
 *  and Windows resolves a path by opening a handle). The folder is checked before the read
 *  and again before the unlink, and the name must still be the very file that was opened and
 *  read (same dev, ino, size and times): a link, a directory or a file swapped meanwhile is
 *  kept. Returns the bytes removed, or null when the file was kept. */
export function takeCheckedProjectFile(canonicalRoot: string, absolute: string): Buffer | null {
  const folder = dirname(absolute);
  let descriptor: number | null = null;
  try {
    if (!isCheckedFolder(canonicalRoot, folder)) return null;
    const entryBefore = lstatSync(absolute, { bigint: true });
    if (entryBefore.isSymbolicLink() || !entryBefore.isFile()) return null;
    descriptor = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
    const opened = fstatSync(descriptor, { bigint: true });
    if (!sameFileVersion(entryBefore, opened)) return null;
    const content = readFileSync(descriptor);
    const afterRead = fstatSync(descriptor, { bigint: true });
    if (!sameFileVersion(opened, afterRead) || BigInt(content.length) !== afterRead.size) return null;
    if (!isCheckedFolder(canonicalRoot, folder) || !sameFileVersion(afterRead, lstatSync(absolute, { bigint: true }))) return null;
    unlinkSync(absolute);
    return content;
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

/** Identity and times stay exact bigints; the counts (links, bytes) are small and read as numbers. */
export type ProjectFileSnapshot = Pick<BigIntStats, "dev" | "ino" | "mtimeNs" | "ctimeNs"> & {
  nlink: number;
  size: number;
  content: Buffer;
  hash: string;
};

// Stats are read as bigints: an NTFS file id is 64 bits and passes 2^53, where a JS number
// drops its low bits and two files created a moment apart would share an id; the times are
// compared in nanoseconds, the precision a bigint stat keeps.
function sameFileVersion(left: BigIntStats, right: BigIntStats): boolean {
  return left.isFile() && right.isFile()
    && left.dev === right.dev
    && left.ino === right.ino
    && left.size === right.size
    && left.mtimeNs === right.mtimeNs
    && left.ctimeNs === right.ctimeNs;
}

function matchesProjectFile(stat: BigIntStats, snapshot: ProjectFileSnapshot): boolean {
  return stat.isFile()
    && stat.dev === snapshot.dev
    && stat.ino === snapshot.ino
    && stat.size === BigInt(snapshot.size)
    && stat.mtimeNs === snapshot.mtimeNs
    && stat.ctimeNs === snapshot.ctimeNs;
}

export function readProjectFileSnapshot(root: string, absolute: string, bindParent: ParentBinding = withSafeProjectParent): ProjectFileSnapshot | null {
  let snapshot: ProjectFileSnapshot | null = null;
  const didRead = bindParent(root, absolute, (name) => {
    let descriptor: number | null = null;
    try {
      const entryBefore = lstatSync(name, { bigint: true });
      if (entryBefore.isSymbolicLink() || !entryBefore.isFile()) return false;
      descriptor = openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW);
      const opened = fstatSync(descriptor, { bigint: true });
      if (!sameFileVersion(entryBefore, opened)) return false;
      const content = readFileSync(descriptor);
      const afterRead = fstatSync(descriptor, { bigint: true });
      const entryAfter = lstatSync(name, { bigint: true });
      if (!sameFileVersion(opened, afterRead) || !sameFileVersion(afterRead, entryAfter) || BigInt(content.length) !== afterRead.size) {
        return false;
      }
      snapshot = {
        dev: afterRead.dev,
        ino: afterRead.ino,
        nlink: Number(afterRead.nlink),
        size: content.length,
        mtimeNs: afterRead.mtimeNs,
        ctimeNs: afterRead.ctimeNs,
        content,
        hash: createHash("sha256").update(content).digest("hex"),
      };
      return true;
    } catch {
      return false;
    } finally {
      if (descriptor !== null) closeSync(descriptor);
    }
  });
  return didRead ? snapshot : null;
}

function fileMatchesSnapshotAtPath(name: string, descriptor: number, snapshot: ProjectFileSnapshot): boolean {
  try {
    const beforeRead = fstatSync(descriptor, { bigint: true });
    if (!matchesProjectFile(beforeRead, snapshot)) return false;
    const content = Buffer.alloc(snapshot.size);
    let bytesRead = 0;
    while (bytesRead < content.length) {
      const count = readSync(descriptor, content, bytesRead, content.length - bytesRead, bytesRead);
      if (count === 0) return false;
      bytesRead += count;
    }
    const afterRead = fstatSync(descriptor, { bigint: true });
    const currentEntry = lstatSync(name, { bigint: true });
    return content.equals(snapshot.content)
      && matchesProjectFile(afterRead, snapshot)
      && sameFileVersion(beforeRead, afterRead)
      && sameFileVersion(afterRead, currentEntry);
  } catch {
    return false;
  }
}

function openMatchingProjectFile(name: string, snapshot: ProjectFileSnapshot, flags: number): number | null {
  let descriptor: number | null = null;
  let isValid = false;
  try {
    const entryBefore = lstatSync(name, { bigint: true });
    if (!matchesProjectFile(entryBefore, snapshot)) return null;
    descriptor = openSync(name, flags | constants.O_NOFOLLOW);
    const opened = fstatSync(descriptor, { bigint: true });
    if (!sameFileVersion(entryBefore, opened) || !fileMatchesSnapshotAtPath(name, descriptor, snapshot)) return null;
    isValid = true;
    return descriptor;
  } catch {
    return null;
  } finally {
    if (descriptor !== null && !isValid) closeSync(descriptor);
  }
}

export function unlinkProjectPath(root: string, absolute: string, snapshot: ProjectFileSnapshot, bindParent: ParentBinding = withSafeProjectParent): boolean {
  return bindParent(root, absolute, (name) => {
    const descriptor = openMatchingProjectFile(name, snapshot, constants.O_RDONLY);
    if (descriptor === null) return false;
    try {
      if (!fileMatchesSnapshotAtPath(name, descriptor, snapshot)) return false;
      unlinkSync(name);
      return true;
    } finally {
      closeSync(descriptor);
    }
  });
}

export function writeProjectFile(root: string, absolute: string, snapshot: ProjectFileSnapshot, contents: string): boolean {
  return withSafeProjectParent(root, absolute, (name) => {
    const descriptor = openMatchingProjectFile(name, snapshot, constants.O_RDWR);
    if (descriptor === null) return false;
    try {
      // A second name (a hard link from the user's home) would receive the rewrite too.
      if (fstatSync(descriptor, { bigint: true }).nlink !== 1n || !fileMatchesSnapshotAtPath(name, descriptor, snapshot)) return false;
      const bytes = Buffer.from(contents);
      try {
        ftruncateSync(descriptor, 0);
        writeAll(descriptor, bytes);
        return true;
      } catch (error) {
        // Refused midway (ENOSPC, EIO): put the bytes that were read back, so the file is
        // never left half-written. The refusal still reaches the caller as `false`.
        try {
          ftruncateSync(descriptor, 0);
          writeAll(descriptor, snapshot.content);
        } catch {
          /* nothing more this run can do; the caller keeps the path and names it */
        }
        throw error;
      }
    } finally {
      closeSync(descriptor);
    }
  });
}

function writeAll(descriptor: number, bytes: Buffer): void {
  let written = 0;
  while (written < bytes.length) {
    const count = writeSync(descriptor, bytes, written, bytes.length - written, written);
    if (count === 0) throw Object.assign(new Error("short write"), { code: "EIO" });
    written += count;
  }
}

/** True when candidate is root itself or descends from it (relative() comparison is case-conformant per OS). */
export function pathIsWithin(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return pathFromRoot === "" || (
    pathFromRoot !== ".." && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot)
  );
}

/** rmdir bound to the checked parent: a parent swapped for a link cannot redirect it. */
export function pruneEmptyDirectoryWithin(root: string, directory: string): boolean {
  try {
    return withSafeProjectParent(root, directory, (name) => {
      rmdirSync(name);
      return true;
    });
  } catch {
    return false;
  }
}

/** Whether the open below refuses a link on its own. libuv defines O_NOFOLLOW for POSIX only:
 *  on Windows the constant is absent (and reads as 0), so the flag disappears from the OR and
 *  the open follows the link quietly instead of failing. */
const hasOpenNoFollow = (constants.O_NOFOLLOW ?? 0) !== 0;

function refusesLinkAtOpen(platform: NodeJS.Platform): boolean {
  return hasOpenNoFollow && platform !== "win32";
}

/** Refuse a link on the platforms whose open cannot: lstat is Windows' own link test. Throws
 *  the ELOOP an O_NOFOLLOW open throws on POSIX, so one attack has one answer for every caller.
 *  `platform` is a seam: it lets the Windows shape be tested from any host. */
function refuseSymlink(path: string, platform: NodeJS.Platform): void {
  if (refusesLinkAtOpen(platform)) return;
  let isLink = false;
  try {
    isLink = lstatSync(path).isSymbolicLink();
  } catch (error) {
    // Absent: the open below decides, exactly as it does when the flag is present.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (isLink) throw Object.assign(new Error(`ELOOP: too many levels of symbolic links, openSync '${path}'`), { code: "ELOOP", path });
}

/** A regular file's text, refusing a symlink: a link planted on state the guards keep
 *  would otherwise be followed into whatever the session points it at. Null when absent. */
export function readNoFollowFile(path: string, platform: NodeJS.Platform = process.platform): string | null {
  let descriptor: number;
  try {
    refuseSymlink(path, platform);
    descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    return readFileSync(descriptor, "utf8");
  } finally {
    closeSync(descriptor);
  }
}

/** Replace a file's text, owner-only, refusing to write through a symlink. */
export function writeNoFollowFile(path: string, content: string, platform: NodeJS.Platform = process.platform): void {
  refuseSymlink(path, platform);
  const descriptor = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    writeAll(descriptor, Buffer.from(content, "utf8"));
  } finally {
    closeSync(descriptor);
  }
}
