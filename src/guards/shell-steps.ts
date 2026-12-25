// The commands of a shell line in the order they run, each with what the line already said
// about it: the folder it runs in, the values its variables hold, and the programs the line
// hands to another shell. A guard judges these commands, never the raw text, so a message or
// a file that only mentions a command is not mistaken for one.

import { basename, resolve } from "node:path";
import { machineBase } from "../env.ts";
import {
  applySegmentAssignments,
  applySegmentMutations,
  commandOf,
  createVariableScope,
  expandVariables,
  inlineProgramOf,
  INLINE_SHELLS,
  readCommandsLenient,
  shellSegments,
  staticOutput,
  SUBSTITUTION,
  variablesForSegment,
  type ShellCommand,
  type ShellSegment,
} from "./shell.ts";

export type ShellStep = {
  readonly command: ShellCommand;
  /** The program's name without its folder or `.exe`, lowercased. */
  readonly name: string;
  readonly args: readonly string[];
  /** Where the command acts, `git -C` included, or null when the line does not show it. */
  readonly folder: string | null;
};

export type ShellReading = {
  readonly steps: readonly ShellStep[];
  /** False when quoting or nesting hid part of the line: the steps are then what could be seen. */
  readonly isWhole: boolean;
};

const MAX_PROGRAM_DEPTH = 3;
/** git's own options, before the subcommand, that take the next word as their value. */
export const GIT_VALUE_OPTIONS: ReadonlySet<string> = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"]);
/** The substitutions that spell "the branch I am on". git reads `HEAD` as the same branch. */
const CURRENT_BRANCH_QUERY = /^git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+(?:-q\s+)?--short\s+HEAD)$/;

/** What a `$(…)` prints when the line alone says so; otherwise its placeholder stays. */
function substitutionOutput(query: string): string {
  return CURRENT_BRANCH_QUERY.test(query.trim()) ? "HEAD" : (staticOutput(query) ?? SUBSTITUTION);
}

function withKnownSubstitutions({ text, substitutions }: ShellSegment): string {
  let ordinal = 0;
  return text.replace(/\$__SUB__/g, () => substitutionOutput(substitutions[ordinal++] ?? ""));
}

/** `path` from `folder`, or null when the line only computes either of them. */
export function pathFrom(folder: string | null, path: string): string | null {
  const spelled = path.replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|\/)/, machineBase());
  return folder === null || /[$`]/.test(spelled) ? null : resolve(folder, spelled);
}

function folderAfterCd(args: readonly string[], folder: string | null): string | null {
  const target = args.find((arg) => !arg.startsWith("-") || arg === "-") ?? "~";
  return target === "-" ? null : pathFrom(folder, target);
}

/** The folder git acts in: each `-C` in front of the subcommand moves from the last one. */
function gitFolder(args: readonly string[], start: string | null): string | null {
  let folder = start;
  for (let at = 0; args[at]?.startsWith("-"); at += GIT_VALUE_OPTIONS.has(args[at]!) ? 2 : 1) {
    if (args[at] === "-C") folder = pathFrom(folder, args[at + 1] ?? "");
  }
  return folder;
}

/** The program one command hands to another shell: `bash -c "…"`, `eval …`, `bash <<EOF`. */
export function programsOf(command: ShellCommand, name: string): string[] {
  const inline = inlineProgramOf(command);
  if (inline !== null) return [inline];
  return INLINE_SHELLS.has(name) ? command.segment.heredocs.map((heredoc) => heredoc.body) : [];
}

/** Every command of the line, and of each program it hands to a shell, in order. A name the
 *  line set before a command is replaced by its value, and the last value written counts even
 *  inside an `&&` list, because what follows it only runs once it was written. A name whose
 *  value the line cannot show stays as `$name`. */
export function readSteps(line: string, cwd: string | null, depth = 0): ShellReading {
  const segments = shellSegments(line);
  const scopes = createVariableScope();
  // The shell keeps its folder in `PWD`, and a subshell's `cd` ends with it, as its variables do.
  scopes.get(0)!.set("PWD", cwd);
  const steps: ShellStep[] = [];
  let isWhole = segments !== null;
  for (const segment of segments ?? readCommandsLenient(line).map((command) => command.segment)) {
    const variables = variablesForSegment(scopes, segment);
    const text = withKnownSubstitutions(segment);
    const command = commandOf(segment, expandVariables(text, variables));
    const word = command.plain[command.verbIndex]?.value ?? "";
    const name = basename(word.replaceAll("\\", "/")).replace(/\.exe$/i, "").toLowerCase();
    const args = command.args.map((arg) => arg.value);
    const folder = variables.get("PWD") ?? null;
    steps.push({ command, name, args, folder: name === "git" ? gitFolder(args, folder) : folder });
    applySegmentAssignments(text, variables, true);
    applySegmentMutations(text, variables, true);
    if (name === "cd" || name === "pushd") variables.set("PWD", folderAfterCd(args, folder));
    if (name === "popd") variables.set("PWD", null);
    for (const program of programsOf(command, name)) {
      if (depth >= MAX_PROGRAM_DEPTH) {
        isWhole = false;
        continue;
      }
      const inner = readSteps(program, folder, depth + 1);
      steps.push(...inner.steps);
      isWhole &&= inner.isWhole;
    }
  }
  return { steps, isWhole };
}
