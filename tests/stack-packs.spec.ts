// Intent: V2-04 of docs/v6/design.md (25.4), "one planted defect per stack fails the push,
// and a clean copy passes". The push starts the generated pipeline, so each pack's step is
// read from the gate `ai-eng init` writes and run by bash in a repository of that stack. The
// tools are stand-ins that record their arguments: whether a real compiler or linter finds a
// given defect is that tool's fact, and what this gate owns is which command it runs and
// that a failing one fails the step.
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { gateOf, parsedJobs, type Provider } from "./fixtures/a11y-floor-step.ts";

const PROVIDERS: readonly Provider[] = ["github-actions", "azure-pipelines"];
const scratchRoots: string[] = [];

afterAll(() => {
  for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  scratchRoots.push(root);
  return root;
}

/** A repository whose files git tracks, the way a checkout in the pipeline has them. */
function repository(files: Record<string, string>): string {
  const root = scratch("stack-pack-");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  for (const args of [["init", "-q"], ["add", "-A"]]) {
    expect(spawnSync("git", args, { cwd: root }).status).toBe(0);
  }
  return root;
}

function standIn(path: string, log: string, status: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const name = path.slice(path.lastIndexOf("/") + 1);
  writeFileSync(path, `#!/bin/sh\nprintf '%s %s\\n' "${name}" "$*" >> "${log.replaceAll("\\", "/")}"\nexit ${status}\n`);
  chmodSync(path, 0o755);
}

function stepScript(provider: Provider, root: string, pack: string): string {
  const steps = parsedJobs(gateOf(provider, root)).flatMap((job) => job.steps ?? []);
  const step = steps.find((candidate) => `${candidate.name ?? ""}${candidate.displayName ?? ""}`.startsWith(pack));
  if (step === undefined) throw new Error(`the ${provider} gate declares no ${pack} step`);
  return step.run ?? step.bash ?? "";
}

type PackRun = { readonly status: number | null; readonly ran: readonly string[] };

/** Run one pack's step with `tools` on PATH (and, for JavaScript, the repository's own
 *  binaries), every one of them exiting `status`; the `refused` ones exit 1. */
function runPack(
  provider: Provider,
  root: string,
  pack: string,
  tools: readonly string[],
  status: number,
  refused: readonly string[] = [],
): PackRun {
  const bin = scratch("stack-pack-bin-");
  const log = join(bin, "calls.log");
  for (const tool of tools) {
    standIn(tool.startsWith("node_modules/") ? `${root.replaceAll("\\", "/")}/${tool}` : `${bin.replaceAll("\\", "/")}/${tool}`, log, status);
  }
  for (const tool of refused) standIn(`${bin.replaceAll("\\", "/")}/${tool}`, log, 1);
  const run = spawnSync("bash", ["-c", stepScript(provider, root, pack)], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}` },
  });
  return { status: run.status, ran: existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [] };
}

type Pack = {
  readonly pack: string;
  readonly files: Record<string, string>;
  readonly tools: readonly string[];
  readonly commands: readonly string[];
};

const manifest = (devDependencies: Record<string, string>): string => `${JSON.stringify({ devDependencies })}\n`;

const PACKS: readonly Pack[] = [
  {
    pack: "JavaScript pack",
    files: { "package.json": manifest({ typescript: "6.0.0" }), "tsconfig.json": '{ "compilerOptions": { "strict": true } }\n' },
    tools: ["node_modules/.bin/tsc"],
    commands: ["tsc --noEmit --pretty false"],
  },
  {
    pack: "JavaScript pack",
    files: { "package.json": manifest({ eslint: "10.0.0", "eslint-plugin-react-hooks": "7.0.0" }) },
    tools: ["node_modules/.bin/eslint"],
    commands: ["eslint --max-warnings 0 ."],
  },
  {
    pack: "JavaScript pack",
    files: { "package.json": manifest({ svelte: "6.0.0", "svelte-check": "5.0.0" }) },
    tools: ["node_modules/.bin/svelte-check"],
    commands: ["svelte-check --fail-on-warnings"],
  },
  {
    pack: ".NET pack",
    files: { "Shop.slnx": "<Solution />\n", "src/Shop/Shop.csproj": "<Project />\n" },
    tools: ["dotnet"],
    commands: ["dotnet build Shop.slnx --nologo -warnaserror", "dotnet test Shop.slnx --nologo --no-build"],
  },
  {
    pack: "Rust pack",
    files: { "Cargo.toml": '[package]\nname = "shop"\nversion = "0.1.0"\n' },
    tools: ["cargo"],
    commands: ["cargo clippy --workspace --all-targets --all-features -- -D warnings", "cargo test --workspace --all-features"],
  },
  {
    pack: "Bash pack",
    files: { "scripts/release.sh": "#!/bin/sh\necho $1\n" },
    tools: ["shellcheck"],
    commands: ["shellcheck -- scripts/release.sh"],
  },
];

describe("each stack pack in the generated pipelines", () => {
  for (const provider of PROVIDERS) {
    for (const { pack, files, tools, commands } of PACKS) {
      test(`${provider}: ${commands[0]} passes a clean copy and fails on the tool's finding`, () => {
        const clean = runPack(provider, repository(files), pack, tools, 0);
        expect(clean).toEqual({ status: 0, ran: [...commands] });
        const planted = runPack(provider, repository(files), pack, tools, 1);
        expect(planted.status).not.toBe(0);
        expect(planted.ran).toEqual([commands[0] ?? ""]);
      });
    }

    test(`${provider}: a repository with none of these stacks runs no stack tool and passes`, () => {
      const root = repository({ "README.md": "# Shop\n" });
      for (const pack of ["JavaScript pack", ".NET pack", "Rust pack", "Workflow pack", "Bash pack"]) {
        expect(runPack(provider, root, pack, ["dotnet", "cargo", "shellcheck", "curl"], 1)).toEqual({ status: 0, ran: [] });
      }
    });

    test(`${provider}: a declared svelte project without svelte-check does not pass`, () => {
      const root = repository({ "package.json": manifest({ svelte: "6.0.0" }) });
      expect(runPack(provider, root, "JavaScript pack", [], 0).status).not.toBe(0);
    });

    // Each case is a gate that would stay green, or fail to install, on a real project.
    test(`${provider}: a declared TypeScript project with no compiler installed does not pass`, () => {
      const root = repository({ "package.json": manifest({ typescript: "6.0.0" }), "tsconfig.json": "{}\n" });
      expect(runPack(provider, root, "JavaScript pack", [], 0).status).not.toBe(0);
    });

    test(`${provider}: a Yarn project runs its tools through Yarn, with or without node_modules`, () => {
      const root = repository({ "package.json": manifest({ eslint: "10.0.0" }), "yarn.lock": "" });
      expect(runPack(provider, root, "JavaScript pack", ["corepack"], 0)).toEqual({
        status: 0,
        ran: ["corepack yarn run eslint --max-warnings 0 ."],
      });
    });

    test(`${provider}: a Yarn 1 lockfile, marked below its first line, installs with Yarn 1's flag`, () => {
      // The header Yarn 1 writes.
      const lockfile = "# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n# yarn lockfile v1\n\n";
      const root = repository({ "package.json": manifest({}), "yarn.lock": lockfile });
      expect(runPack(provider, root, "Dependencies", ["corepack"], 0).ran).toEqual(["corepack yarn install --frozen-lockfile"]);
    });

    test(`${provider}: a workflow is linted only by an actionlint whose checksum matches`, () => {
      const root = repository({ ".github/workflows/ci.yml": "on: push\njobs: {}\n" });
      // The download succeeds and the checksum is refused: nothing unverified may run.
      const run = runPack(provider, root, "Workflow pack", ["curl", "tar"], 0, ["sha256sum"]);
      expect(run.status).not.toBe(0);
      expect(run.ran.map((call) => call.split(" ")[0])).toEqual(["curl", "sha256sum"]);
      expect(run.ran[0]).toContain("/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz");
    });
  }
});
