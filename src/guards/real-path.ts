// Where a path really lands. `realpathSync` cannot answer this for a guard: it fails on a
// link to a file that is not there yet, which a write creates, and it folds `link/..` before
// following the link, while the filesystem follows the link first.

import { readlinkSync } from "node:fs";
import { dirname, isAbsolute, join, parse, sep } from "node:path";

/** Links a command creates before it writes: where each sits, and what it points at. */
export type PlannedLinks = ReadonlyMap<string, string>;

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

export type Landing = {
  readonly lands: string;
  /** False when no link was on the way, so `lands` only respells `path`. */
  readonly isThroughLink: boolean;
};

/** The file a write to the absolute `path` lands on. `followsLast` is false for a verb that
 *  acts on a link itself, such as `rm` or `mv` of the link. */
export function followLinks(path: string, links: PlannedLinks = new Map(), followsLast = true): Landing {
  if (isNetworkPath(path)) return { lands: path, isThroughLink: false };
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
    const isFollowed = followsLast || names.length > 0;
    const target = isFollowed ? (links.get(next) ?? linkTarget(next)) : undefined;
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
  return { lands: current, isThroughLink: hops > 0 };
}

export function realDestination(path: string, links: PlannedLinks = new Map(), followsLast = true): string {
  return followLinks(path, links, followsLast).lands;
}
