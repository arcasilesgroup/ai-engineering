// The agy hook contract in one place, read by two consumers: tests/surfaces.test.ts (which
// renders it and compares) and scripts/agy-hook-proof.ts (which executes it on a Windows
// runner). Keeping both on these helpers is what stops the line the suite blesses from
// drifting away from the line CI actually runs.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The hand-written hook lines a rendered agy carrier must carry, per shell, in event
 *  order. Written by hand from each shell's rules, never read back from the renderer. */
export function goldenAgyHooks(shell: "posix" | "windows"): string[] {
  const fixture = join(import.meta.dir, "fixtures", "agy-hook", `${shell}.hooks.txt`);
  return readFileSync(fixture, "utf8").split("\n").filter((line) => line !== "");
}

/** The hook commands a rendered agy carrier carries, in event order: what the template
 *  artifact becomes once the launcher for the host's shell is substituted in. */
export function agyCommands(rendered: string): string[] {
  const settings = JSON.parse(rendered) as Record<string, Record<string, { hooks: { command: string }[] }[]>>;
  return Object.values(settings["ai-eng-guard"]!)
    .flatMap((entries) => entries.flatMap((entry) => entry.hooks.map((hook) => hook.command)));
}
