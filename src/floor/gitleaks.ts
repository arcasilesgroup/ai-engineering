// Can the gitleaks on this machine's PATH do the floor's work? The commit check, the push
// check and doctor ask the same question here, so doctor never calls ready what a commit
// then refuses.

import { spawnSync } from "node:child_process";
import { compareVersions } from "../version.ts";

/** Why no scan can run: `cause` opens the refusal, and names the update when one is due. */
export type GitleaksProblem = { kind: "missing" | "too-old"; cause: string };

/** The install guidance every gitleaks message prints. brew and winget update an installed
 *  gitleaks with the same command, so it serves an update too. Each one works without
 *  administrator rights, because a managed PC may allow nothing above the user's own
 *  folders. */
export function gitleaksInstallHint(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    return "winget install --id Gitleaks.Gitleaks -e, or where winget is blocked, fetch gitleaks.exe with the curl and tar built into Windows into a folder on your user PATH (https://github.com/arcasilesgroup/ai-engineering/blob/main/docs/install.md, section Without administrator rights)";
  }
  if (platform === "darwin") return "brew install gitleaks";
  return "download the binary from https://github.com/gitleaks/gitleaks/releases into ~/.local/bin and put that folder first on your PATH (not with apt: the gitleaks in Ubuntu 24.04, Ubuntu 26.04 and Debian 13 is too old)";
}

/** The install line the refused commit and doctor share, so neither can drift from the other. */
export function gitleaksInstallLine(platform: NodeJS.Platform = process.platform): string {
  return `Install it: ${gitleaksInstallHint(platform)}`;
}

/** The first gitleaks that can do the floor's work: 8.19.0 added the `dir` and `git` scans
 *  the floor runs, and ends every one of them in "flag accessed but not defined: source". */
const MIN_GITLEAKS_VERSION = "8.19.1";

/** What stops the floor from scanning with the gitleaks on PATH, or null when nothing does.
 *  The one Debian and Ubuntu package prints "version is set by build process" for a version,
 *  in the releases that are too old and in the ones that work, so a gitleaks that names no
 *  number is asked for the `dir` command instead. */
export function gitleaksProblem(): GitleaksProblem | null {
  const version = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (version.status !== 0) return { kind: "missing", cause: "gitleaks is not installed" };
  const number = /^v?(\d+\.\d+\.\d+)/.exec(version.stdout.trim())?.[1];
  const canScan = number === undefined
    ? spawnSync("gitleaks", ["dir", "--help"]).status === 0
    : compareVersions(number, MIN_GITLEAKS_VERSION) >= 0;
  if (canScan) return null;
  const found = number === undefined ? "" : ` (${number})`;
  return { kind: "too-old", cause: `gitleaks is too old${found}: update it to ${MIN_GITLEAKS_VERSION} or newer` };
}
