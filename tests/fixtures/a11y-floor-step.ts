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

const stepTitle = (step: GateStep): string => `${step.name ?? ""}${step.displayName ?? ""}`;

/** A step of the a11y job, exactly as the gate declares it. */
function a11yStepCommand(gate: string, title: string): string {
  const a11yJob = parsedJobs(gate).find((job) => (job.steps ?? []).some((step) => stepTitle(step).includes("web floor")));
  const step = a11yJob?.steps?.find((candidate) => stepTitle(candidate).includes(title));
  if (step === undefined) throw new Error(`the a11y job declares no ${title} step`);
  return step.run ?? step.bash ?? "";
}

/** Run the a11y job's Dependencies step with stand-ins for every package manager it may call,
 *  and return the commands it ran, one per line. */
export function runDependenciesStep(provider: Provider, root: string, scratch: string[]): string {
  const stub = mkdtempSync(join(tmpdir(), "a11y-install-"));
  scratch.push(stub);
  const log = join(stub, "install.log");
  for (const manager of ["bun", "npm", "corepack"]) {
    writeFileSync(join(stub, manager), `#!/bin/sh\nprintf '%s %s\\n' "${manager}" "$*" >> "${log}"\n`);
    chmodSync(join(stub, manager), 0o755);
  }
  const result = spawnSync("bash", ["-c", a11yStepCommand(gateOf(provider, root), "Dependencies")], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${stub}${delimiter}${process.env.PATH ?? ""}` },
  });
  if (result.status !== 0) throw new Error(`the Dependencies step failed: ${result.stderr}`);
  return existsSync(log) ? readFileSync(log, "utf8") : "";
}

const DEFAULT_SERVE_CALL = 'serve_and_measure 4399 --base "http://127.0.0.1:4399/"';

/** Ask the OS for an unused loopback port so parallel test runs and local servers cannot collide. */
export function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  if (port === undefined) throw new Error("failed to allocate a free loopback port");
  return port;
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
  /** The free loopback port substituted for the template's default 4399 in this run. */
  port: number;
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
  const port = freePort();
  const stepCommand = a11yStepCommand(gateOf(provider, root), "web floor");
  if (!stepCommand.includes(DEFAULT_SERVE_CALL)) {
    throw new Error(`the floor step no longer declares ${DEFAULT_SERVE_CALL}`);
  }
  const isolatedCommand = stepCommand.replace(
    DEFAULT_SERVE_CALL,
    `serve_and_measure ${port} --base "http://127.0.0.1:${port}/"`,
  );
  const staging = join(stub, "staging");
  mkdirSync(staging);
  const result = spawnSync("bash", ["-c", isolatedCommand], {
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
    port,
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
