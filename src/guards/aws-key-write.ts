// An AWS access key written into a file stays there: in the tree, in a build, in a copy.
// Reading or searching for one stays allowed, which is how a leaked key is tracked down.

import type { Payload } from "../payload.ts";
import { writtenChunks } from "./no-verify.ts";
import { shellSteps, type ShellStep } from "./command-writes.ts";

const AWS_ACCESS_KEY = /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/g;
/** AWS's own documentation keys end this way, and open nothing. */
const DOCUMENTATION_KEY = /EXAMPLE$/;

const POWERSHELL_WRITERS = new Set(["set-content", "add-content", "out-file"]);

const REASON =
  "BLOCKED: this writes an AWS access key into a file, where it outlives the session. Use a named AWS profile or your secret store and refer to it by name. If the key is real, ask the person to rotate it.";

function keysIn(text: string): string[] {
  return (text.match(AWS_ACCESS_KEY) ?? []).filter((key) => !DOCUMENTATION_KEY.test(key));
}

/** The text an edit replaces: a key already there is not one the edit brings in. */
function replacedChunks(input: Record<string, unknown>): string[] {
  const edits = Array.isArray(input["edits"]) ? (input["edits"] as unknown[]) : [];
  return [input, ...edits].flatMap((edit) => {
    const old = edit === null || typeof edit !== "object" ? undefined : (edit as Record<string, unknown>)["old_string"];
    return typeof old === "string" ? [old] : [];
  });
}

function writesAFile({ command, name, args }: ShellStep): boolean {
  // `2>/dev/null` on a search for a leaked key writes no file.
  if (command.writes.some((word) => !word.value.startsWith("/dev/")) || name === "apply_patch" || POWERSHELL_WRITERS.has(name)) return true;
  if (name === "tee") return args.some((arg) => !arg.startsWith("-") && !arg.startsWith("/dev/"));
  if (name === "sed") return args.some((arg) => /^-[A-Za-z]*i|^--in-place/.test(arg));
  // Global options such as `--profile x` may come first.
  return name === "aws" && args.some((arg, index) => arg === "configure" && args[index + 1] === "set");
}

/** Why this call may not run, or undefined when it writes no AWS access key. */
export function awsKeyWriteDenial(payload: Payload, cwd: string): string | undefined {
  const command = payload.tool_input["command"];
  if (typeof command === "string") {
    if (keysIn(command).length === 0) return undefined;
    return shellSteps(command, cwd).some(writesAFile) ? REASON : undefined;
  }
  const already = new Set(replacedChunks(payload.tool_input).flatMap(keysIn));
  return writtenChunks(payload.tool_input).flatMap(keysIn).some((key) => !already.has(key)) ? REASON : undefined;
}
