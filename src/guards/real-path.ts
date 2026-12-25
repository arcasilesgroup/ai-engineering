// Where a path really lands. `realpathSync` cannot answer this for a guard: it fails on a
// link to a file that is not there yet, which a write creates, and it folds `link/..` before
// following the link, while the filesystem follows the link first.

import { readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, posix, sep } from "node:path";

/** The same limit the kernel puts on one lookup, so a link cycle ends. */
const MAX_LINK_HOPS = 40;

/** On Windows `//host/share` — the tail of every URL — resolves to a UNC path, and opening
 *  one connects to that host over SMB: seconds per name, and the machine's NTLM credentials
 *  offered to whoever answers. A network path is judged by its text alone. A device path
 *  (`\\?\`, `\\.\`, `\??\`) is local only when it names a drive letter. */
export function isNetworkPath(path: string, isWindows = sep === "\\"): boolean {
  if (!isWindows) return false;
  const native = path.replaceAll("/", "\\");
  const device = /^(?:\\\\[?.]|\\\?\?)\\/.exec(native);
  if (device !== null) return !/^[A-Za-z]:(?:\\|$)/.test(native.slice(device[0].length));
  return native.startsWith("\\\\");
}

function linkTarget(path: string): string | undefined {
  try {
    return readlinkSync(path);
  } catch {
    return undefined;
  }
}

function split(path: string): { root: string; names: string[] } {
  const { root } = parse(path);
  return { root, names: path.slice(root.length).split(sep === "\\" ? /[\\/]/ : "/") };
}

/** The file a write to the absolute `path` lands on. */
export function realDestination(path: string): string {
  if (isNetworkPath(path)) return path;
  const { root, names } = split(path);
  let current = root;
  let hops = 0;
  while (names.length > 0) {
    const name = names.shift()!;
    if (name === "" || name === ".") continue;
    if (name === "..") {
      current = dirname(current);
      continue;
    }
    const next = join(current, name);
    const target = linkTarget(next);
    if (target === undefined || hops >= MAX_LINK_HOPS || isNetworkPath(target)) {
      current = next;
      continue;
    }
    hops += 1;
    // Concatenated, not joined: joining would fold a `..` in the target too early.
    const followed = split(isAbsolute(target) ? target : `${current}${sep}${target}`);
    current = followed.root;
    names.unshift(...followed.names);
  }
  return current;
}

const WINDOWS_ROOT = /^[a-z]:\/|^\/\//i;

/** A path with its `..` segments followed, in the `/` form: `/tmp/../etc` is `/etc`. `~/`
 *  resolves against the home directory and is written back as `~/…`, and with no absolute cwd
 *  to resolve against the path stays as written. A win32 drive cwd (`c:/repo`) joins the same way. */
export function resolveParentSegments(path: string, cwd: string, homeDirectory = homedir()): string {
  if (path === "~" || path.startsWith("~/")) {
    // Git Bash spells the Windows home `C:\Users\<user>` as `/c/users/<user>`; left as written, a
    // `..` detour (`~/x/../.ssh/id_rsa`) would never be read back as `~/.ssh`.
    const home = homeDirectory.toLowerCase().replaceAll("\\", "/").replace(/^([a-z]):/, "/$1");
    if (!home.startsWith("/")) return path;
    const landed = posix.resolve(home, path.slice(2));
    return landed === home || landed.startsWith(`${home}/`) ? `~${landed.slice(home.length)}` : landed;
  }
  if (path.startsWith("/") || WINDOWS_ROOT.test(path)) return posix.normalize(path);
  if (path.startsWith("~") || !(cwd.startsWith("/") || WINDOWS_ROOT.test(cwd))) return path;
  if (WINDOWS_ROOT.test(cwd) && !cwd.startsWith("/")) return posix.normalize(`${cwd}/${path}`);
  return posix.resolve(cwd, path);
}
