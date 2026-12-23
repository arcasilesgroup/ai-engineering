// Which files hold private keys or environment values, told from the path alone.
//
// Inside ~/.ssh and ~/.gnupg the rule is closed: only the configuration and public files
// named here are readable, because a private key can have any file name. A path is judged
// both as written and as the file it lands on, so a symbolic link hides neither.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export type PrivateFileKind = "ssh-key" | "gnupg-key" | "env-file" | "env-example";

type KeyFolder = {
  readonly name: string;
  readonly kind: PrivateFileKind;
  /** The paths inside the folder, lowercased, that hold no private material. */
  readonly readable: RegExp;
};

const KEY_FOLDERS: readonly KeyFolder[] = [
  {
    name: ".ssh",
    kind: "ssh-key",
    readable: /^(?:config|config\.d\/.*|known_hosts[^/]*|authorized_keys2?|allowed_signers|.*\.pub)$/,
  },
  {
    name: ".gnupg",
    kind: "gnupg-key",
    readable: /^(?:[^/]*\.conf|sshcontrol|trustdb\.gpg|pubring\.(?:gpg|kbx)~?|.*\.pub)$/,
  },
];

/** `.env`, `.env.local`, `production.env`, and a glob such as `.env*` that can match them. */
const ENV_FILE_NAME = /^\.env(?:$|[.*?[])|.\.env$/;
const ENV_EXAMPLE_NAME = /(?:^|\.)(?:example|sample|template|dist)(?:\.|$)/;

function comparable(path: string): string {
  // macOS and Windows open `~/.SSH/ID_RSA` as the same file, so names compare in lowercase.
  return path.replaceAll("\\", "/").toLowerCase();
}

/** The file a path lands on. A missing file or a glob still follows the links of the folders
 *  above it, so `link/id_*` is judged inside the folder the link leads to. */
export function landingPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(landingPath(parent), basename(path));
  }
}

function keyFolderKind(path: string): PrivateFileKind | undefined {
  const target = comparable(path);
  for (const folder of KEY_FOLDERS) {
    const spelled = join(homedir(), folder.name);
    // The folder may itself be a link into a dotfiles checkout, so both of its names count.
    for (const root of [comparable(spelled), comparable(landingPath(spelled))]) {
      if (target === root) return folder.kind;
      if (target.startsWith(`${root}/`) && !folder.readable.test(target.slice(root.length + 1))) return folder.kind;
    }
  }
  return undefined;
}

function envKind(path: string): PrivateFileKind | undefined {
  const name = basename(comparable(path));
  if (!ENV_FILE_NAME.test(name)) return undefined;
  return ENV_EXAMPLE_NAME.test(name) ? "env-example" : "env-file";
}

/** What kind of private file one spelling of a path names, or undefined for any other file. */
export function privateFileKind(path: string): PrivateFileKind | undefined {
  return keyFolderKind(path) ?? envKind(path);
}

/** The path inside a key folder that `target` names, wherever that folder is. */
function pathInside(folder: KeyFolder, target: string): string | undefined {
  const segments = target.split("/");
  const at = segments.lastIndexOf(folder.name);
  return at === -1 ? undefined : segments.slice(at + 1).join("/");
}

/** The kind a name alone gives away, for a file read from history or an archive: an
 *  environment file, or anything private under a key folder. Example files are judged on
 *  disk, where their content is. */
export function namedFileKind(path: string): PrivateFileKind | undefined {
  const target = comparable(path);
  for (const folder of KEY_FOLDERS) {
    const inside = pathInside(folder, target);
    if (inside !== undefined && !folder.readable.test(inside)) return folder.kind;
  }
  const kind = envKind(path);
  return kind === "env-file" ? kind : undefined;
}

/** The key folders a whole-tree search or archive of `path` would reach. */
export function keyFoldersUnder(path: string): ReadonlyArray<{ readonly kind: PrivateFileKind; readonly path: string }> {
  const target = comparable(path);
  const root = target.endsWith("/") ? target : `${target}/`;
  return KEY_FOLDERS.map((folder) => ({ kind: folder.kind, path: join(homedir(), folder.name) })).filter((folder) =>
    comparable(folder.path).startsWith(root),
  );
}
