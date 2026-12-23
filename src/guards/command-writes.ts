// The files a shell line writes, and where each one lands once every link is followed —
// links that already exist and links the same line creates before it writes. The line is
// read in order, so a `cd` or an `ln` changes what the commands after it mean.

import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { statSync } from "node:fs";
import { machineBase } from "../env.ts";
import { followLinks, realDestination } from "./real-path.ts";
import { inlineShellPrograms, readCommands, type ShellCommand } from "./shell.ts";

export type ShellStep = {
  readonly command: ShellCommand;
  /** The program's name without its folder or `.exe`, lowercased. */
  readonly name: string;
  readonly args: readonly string[];
  /** Every folder the line may be in when this command runs, the latest `cd` last. */
  readonly folders: readonly string[];
};

export type LinkedWrite = {
  /** The path as the line spells it. */
  readonly spelled: string;
  /** The file it really writes. */
  readonly lands: string;
};

const MAX_PROGRAM_DEPTH = 3;

function expandHome(path: string): string {
  return path.replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|\/)/, machineBase());
}

function absolute(folder: string, path: string): string {
  const expanded = expandHome(path);
  // Concatenated, not resolved: `link/..` must reach the walk that follows the link first.
  return isAbsolute(expanded) ? expanded : `${folder}/${expanded}`;
}

/** Every command of the line, and of each program it hands to a shell, in order. */
export function shellSteps(line: string, cwd: string, depth = 0): ShellStep[] {
  const steps: ShellStep[] = [];
  const folders = [cwd];
  for (const command of readCommands(line) ?? []) {
    const word = command.plain[command.verbIndex]?.value ?? "";
    const name = basename(word.replaceAll("\\", "/")).replace(/\.exe$/i, "").toLowerCase();
    const args = command.args.map((arg) => arg.value);
    steps.push({ command, name, args, folders: [...folders] });
    if (name === "cd" || name === "pushd") {
      const target = args.find((arg) => !arg.startsWith("-"));
      if (target !== undefined && !/[$`]/.test(expandHome(target))) folders.push(resolve(folders.at(-1)!, expandHome(target)));
    }
    if (depth >= MAX_PROGRAM_DEPTH) continue;
    for (const program of inlineShellPrograms(command.segment.text)) {
      steps.push(...shellSteps(program, folders.at(-1)!, depth + 1));
    }
  }
  return steps;
}

type Target = { readonly path: string; readonly followsLast: boolean };

const follow = (path: string): Target => ({ path, followsLast: true });
const itself = (path: string): Target => ({ path, followsLast: path.endsWith("/") });

/** `-t dir` and `--target-directory=dir` name the destination before the sources. */
function sourcesAndDestination(args: readonly string[]): { sources: string[]; destination: string | undefined } {
  const operands: string[] = [];
  let destination: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "-t") destination = args[++index];
    else if (arg.startsWith("--target-directory=")) destination = arg.slice(arg.indexOf("=") + 1);
    else if (!arg.startsWith("-")) operands.push(arg);
  }
  if (destination !== undefined) return { sources: operands, destination };
  return operands.length < 2 ? { sources: operands, destination: undefined } : { sources: operands.slice(0, -1), destination: operands.at(-1) };
}

/** The paths one command writes: its redirects, then what its program changes. */
function writeTargets({ command, name, args }: ShellStep): Target[] {
  const targets = command.writes.map((word) => follow(word.value));
  const operands = args.filter((arg) => !arg.startsWith("-"));
  const { sources, destination } = sourcesAndDestination(args);
  if (["tee", "truncate", "touch", "chmod", "chown", "chgrp"].includes(name)) targets.push(...operands.map(follow));
  if (name === "sed" && args.some((arg) => /^-[A-Za-z]*i|^--in-place/.test(arg))) targets.push(...operands.map(follow));
  if (["cp", "install", "rsync", "copy-item"].includes(name) && destination !== undefined) targets.push(follow(destination));
  if (name === "mv" || name === "move-item") {
    targets.push(...sources.map(itself), ...(destination === undefined ? [] : [follow(destination)]));
  }
  if (["rm", "rmdir", "unlink", "mkdir", "remove-item"].includes(name)) targets.push(...operands.map(itself));
  if (name === "dd") targets.push(...args.filter((arg) => arg.startsWith("of=")).map((arg) => follow(arg.slice(3))));
  return targets.filter((target) => target.path.length > 0);
}

/** `name` is what the link is called when `at` is a folder it goes into. */
type Link = { readonly pointsAt: string; readonly at: string; readonly name: string; readonly isSymbolic: boolean };

function powerShellLink(args: readonly string[]): Link | undefined {
  const valueOf = (option: string): string | undefined => {
    const index = args.findIndex((arg) => arg.toLowerCase() === option);
    return index < 0 ? undefined : args[index + 1];
  };
  const pointsAt = valueOf("-target") ?? valueOf("-value");
  const path = valueOf("-path");
  const name = valueOf("-name");
  // `-Name` is the link's name inside `-Path`, which alone names the link itself.
  const at = name === undefined ? path : `${path ?? "."}/${name}`;
  return pointsAt === undefined || at === undefined ? undefined : { pointsAt, at, name: basename(at), isSymbolic: true };
}

/** The links one command creates. `mv` of a link is one too: the link now sits elsewhere. */
function createdLinks({ name, args, folders }: ShellStep, links: ReadonlyMap<string, string>): Link[] {
  if (name === "new-item" || name === "ni") {
    const link = powerShellLink(args);
    return link === undefined ? [] : [link];
  }
  const { sources, destination } = sourcesAndDestination(args);
  const isSymbolic = name === "cp" ? args.some((arg) => /^-[A-Za-z]*s|^--symbolic-link$/.test(arg)) : args.some((arg) => /^-[A-Za-z]*s|^--symbolic$/.test(arg));
  if (name === "mv" || name === "move-item") {
    return sources.flatMap((source) => {
      const from = realDestination(absolute(folders.at(-1)!, source), links, false);
      const pointsAt = links.get(from) ?? (realDestination(from, links) === from ? undefined : realDestination(from, links));
      return pointsAt === undefined || destination === undefined ? [] : [{ pointsAt, at: destination, name: basename(source), isSymbolic: true }];
    });
  }
  if (name !== "ln" && !(name === "cp" && isSymbolic)) return [];
  // `ln target` alone puts a link of the same name in the current folder.
  const at = destination ?? ".";
  return sources.map((pointsAt) => ({ pointsAt, at, name: basename(pointsAt), isSymbolic }));
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Where each path the line deletes or moves away really sits. */
export function removedPaths(line: string, cwd: string): string[] {
  return shellSteps(line, cwd).flatMap(({ command, name, args, folders }) => {
    const isMove = name === "mv" || name === "move-item";
    if (!isMove && !["rm", "rmdir", "unlink", "remove-item"].includes(name)) return [];
    const operands = isMove ? sourcesAndDestination(args).sources : writeTargets({ command, name, args, folders }).map((target) => target.path);
    return folders.flatMap((folder) => operands.map((path) => realDestination(absolute(folder, path), new Map(), path.endsWith("/"))));
  });
}

/** Every path the line writes through a link to somewhere other than where it is spelled. */
export function writesThroughLinks(line: string, cwd: string): LinkedWrite[] {
  const links = new Map<string, string>();
  const found: LinkedWrite[] = [];
  for (const step of shellSteps(line, cwd)) {
    for (const { path, followsLast } of writeTargets(step)) {
      if (/[$`]/.test(expandHome(path))) continue;
      for (const folder of step.folders) {
        const { lands, isThroughLink } = followLinks(absolute(folder, path), links, followsLast);
        if (isThroughLink && lands !== resolve(folder, expandHome(path))) found.push({ spelled: path, lands });
      }
    }
    const folder = step.folders.at(-1)!;
    for (const { pointsAt, at, name, isSymbolic } of createdLinks(step, links)) {
      const place = realDestination(absolute(folder, at), links);
      const isInside = at.endsWith("/") || at === "." || isFolder(place);
      const link = isInside ? join(place, name) : realDestination(absolute(folder, at), links, false);
      // A symbolic link's relative target starts at the link; a hard link's at the folder.
      links.set(link, isSymbolic ? expandHome(pointsAt) : absolute(isAbsolute(pointsAt) ? dirname(link) : folder, pointsAt));
    }
  }
  return found;
}
