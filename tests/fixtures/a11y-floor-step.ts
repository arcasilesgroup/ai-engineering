import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { ciEntries } from "../../src/commands/init-shared.ts";

export type Provider = "github-actions" | "azure-pipelines";

type GateStep = { name?: string; displayName?: string; uses?: string; run?: string; bash?: string };
type GateJob = { steps?: GateStep[] };

/** The gate `ai-eng init` writes for this tree. */
export function gateOf(provider: Provider, root: string): string {
  return ciEntries(provider, root)[0]?.ours ?? "";
}

/** The jobs a YAML gate declares, read through a parser. */
export function parsedJobs(gate: string): GateJob[] {
  const parsed = Bun.YAML.parse(gate) as { jobs?: Record<string, GateJob> | GateJob[] };
  const jobs = parsed.jobs ?? {};
  return Array.isArray(jobs) ? jobs : Object.values(jobs);
}

/** The floor step a generated gate runs, exactly as the gate declares it. */
function floorCommand(gate: string): string {
  const steps = parsedJobs(gate).flatMap((job) => job.steps ?? []);
  const step = steps.find((candidate) => `${candidate.name ?? ""}${candidate.displayName ?? ""}`.includes("web floor"));
  if (step === undefined) throw new Error("the gate declares no floor step");
  return step.run ?? step.bash ?? "";
}

export type FloorStepRun = {
  status: number | null;
  stdout: string;
  stderr: string;
  /** The arguments `bunx` received, with a copied folder outside the project written as `<copy>`. */
  bunx: string;
  /** Every `.html` the engine would have found under its `--dir`. */
  pages: string[];
  /** What the engine's `--base` URL answered while the engine ran. */
  served: string;
};

/** Run the floor step of the gate this tree gets, with a stand-in for `bunx` so a registry
 *  fetch would show. Every scratch folder it makes is pushed onto `scratch` for the caller to
 *  remove. */
export function runFloorStep(provider: Provider, root: string, scratch: string[]): FloorStepRun {
  const stub = mkdtempSync(join(tmpdir(), "a11y-bunx-"));
  scratch.push(stub);
  const log = join(stub, "bunx.log");
  const pagesLog = join(stub, "pages.log");
  const servedLog = join(stub, "served.log");
  writeFileSync(
    join(stub, "bunx"),
    [
      "#!/bin/sh",
      `printf '%s\\n' "$*" >> "${log}"`,
      "while [ $# -gt 0 ]; do",
      `  if [ "$1" = "--dir" ]; then (cd "$2" && find . -name '*.html' | sort) >> "${pagesLog}"; fi`,
      `  if [ "$1" = "--base" ]; then curl -s "$2" >> "${servedLog}"; fi`,
      "  shift",
      "done",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(stub, "bunx"), 0o755);
  const staging = join(stub, "staging");
  mkdirSync(staging);
  const result = spawnSync("bash", ["-c", floorCommand(gateOf(provider, root))], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      TMPDIR: staging,
      PATH: `${stub}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
    },
  });
  const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    bunx: read(log).replace(/--dir \/\S+/g, "--dir <copy>"),
    pages: read(pagesLog).split("\n").filter(Boolean),
    served: read(servedLog),
  };
}

/** A minimal server-rendered app: no static page, and a `start` script that serves one on
 *  the `PORT` it is given, the way `next start` does. */
export const SERVED_APP: Readonly<Record<string, string>> = {
  "server.ts": [
    "Bun.serve({",
    '  hostname: "127.0.0.1",',
    "  port: Number(process.env.PORT),",
    '  fetch: () => new Response("<!doctype html><title>served by start</title>", { headers: { "content-type": "text/html" } }),',
    "});",
    "",
  ].join("\n"),
};
