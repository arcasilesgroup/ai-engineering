// tests/cli-identity.spec.ts — every binary answers `--version` with its full product
// name and `--help --json` with its whole command tree (design 1.2). Both answers are
// read by programs — the documentation site renders the tree, and a rule's checked-by
// command must resolve in it — so the gate is the spawned binary, not the data alone.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_VERBS, HUMAN_VERBS, MACHINE_VERBS, renderHelpJson } from "../src/shared-verbs.ts";
import { versionLine } from "../src/version.ts";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const PACKAGE_VERSION = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;

type Run = { status: number | null; stdout: string; stderr: string };
type TreeFlag = { name: string; description: string };
type TreeCommand = {
  name: string;
  usage: string;
  description: string;
  audience: string;
  subcommands: string[];
  flags: TreeFlag[];
  note?: string;
};
type CommandTree = { product: string; binaries: string[]; version: string; flags: TreeFlag[]; commands: TreeCommand[] };

let home: string;
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "ai-eng-cli-identity-"));
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

function eng(args: string[]): Run {
  const run = spawnSync(process.execPath, [CLI, ...args], {
    cwd: home,
    encoding: "utf8",
    env: { ...process.env, AI_ENG_HOME: home, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
    input: "",
    timeout: 20_000,
  });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

describe("ai-eng --version", () => {
  test("prints the full product name and the package.json version", () => {
    expect(eng(["--version"])).toEqual({ status: 0, stdout: `Arcasiles AI Engineering ${PACKAGE_VERSION}\n`, stderr: "" });
  });
});

describe("ai-eng --help --json", () => {
  function tree(args: string[]): CommandTree {
    const run = eng(args);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    return JSON.parse(run.stdout) as CommandTree;
  }

  test("prints one JSON document naming the product, binary and version, and no banner", () => {
    const run = eng(["--help", "--json"]);
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("e n g i n e e r i n g");
    const parsed = JSON.parse(run.stdout) as CommandTree;
    expect(parsed.product).toBe("Arcasiles AI Engineering");
    expect(parsed.binaries).toEqual(["ai-eng"]);
    expect(parsed.version).toBe(PACKAGE_VERSION);
    expect(parsed.flags.map((flag) => flag.name)).toEqual(["--version", "--help"]);
  });

  test("the flag order does not matter", () => {
    expect(tree(["--json", "--help"])).toEqual(tree(["--help", "--json"]));
  });

  test("lists every verb the binary answers to, in help order, with the registry's usage, flags and note", () => {
    const parsed = tree(["--help", "--json"]);
    expect(parsed.commands.map((command) => command.name)).toEqual([...ALL_VERBS]);
    const audiences = [
      ...HUMAN_VERBS.map((entry) => ({ entry, audience: "human" })),
      ...MACHINE_VERBS.map((entry) => ({ entry, audience: "machine" })),
    ];
    for (const [index, { entry, audience }] of audiences.entries()) {
      const command = parsed.commands[index]!;
      expect(command.usage).toBe(entry.usage);
      expect(command.description).toBe(entry.description);
      expect(command.audience).toBe(audience);
      expect(command.flags).toEqual(entry.flags.map(({ flag, helps }) => ({ name: flag, description: helps })));
      expect(command.subcommands).toEqual([...(entry.subcommands ?? [])]);
      expect(command.note).toBe(entry.note);
    }
  });

  test("names the subcommands each verb dispatches", () => {
    const subcommands = Object.fromEntries(tree(["--help", "--json"]).commands.map((command) => [command.name, command.subcommands]));
    expect(subcommands).toEqual({
      init: [],
      doctor: [],
      config: [],
      update: [],
      work: ["tidy", "park", "resume", "drop", "release"],
      contract: ["suggest"],
      infinitary: ["add", "remove"],
      uninstall: [],
      rules: ["explain", "infinitary"],
      chain: [],
      git: ["pre-commit", "commit-msg", "pre-push"],
      wrap: ["test"],
      worktree: ["new", "list", "merge", "request-changes", "rm"],
      check: ["run"],
      detect: [],
    });
  });

  test("every declared subcommand appears in its verb's usage line", () => {
    for (const command of tree(["--help", "--json"]).commands) {
      for (const subcommand of command.subcommands) expect(command.usage).toMatch(new RegExp(`(?:^|[\\s<|])${subcommand}(?:$|[\\s>|])`));
    }
  });
});

describe("what the identity flags leave unchanged", () => {
  test("`ai-eng --help` still prints the human menu", () => {
    const run = eng(["--help"]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("e n g i n e e r i n g");
    expect(run.stdout).toContain("For people:");
  });

  test("`ai-eng <verb> --help --json` still answers with that verb's help", () => {
    const run = eng(["doctor", "--help", "--json"]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("usage: ai-eng doctor");
  });

  test("an unknown flag with no verb still prints the menu and exits 2", () => {
    const run = eng(["--bogus"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toContain("For people:");
  });

  test("an unknown verb with --help --json still fails as an unknown verb", () => {
    expect(eng(["bogus", "--help", "--json"])).toEqual({
      status: 2,
      stdout: "",
      stderr: "unknown verb: bogus\nrun `ai-eng --help` for the human verbs and the machine ones.\n",
    });
  });
});

describe("the renderers the binary prints", () => {
  test("versionLine uses the full product name and package.json version", () => {
    expect(versionLine()).toBe(`Arcasiles AI Engineering ${PACKAGE_VERSION}`);
  });

  test("renderHelpJson answers the documented tree the binary prints", () => {
    const direct = JSON.parse(renderHelpJson()) as CommandTree;
    expect(direct.product).toBe("Arcasiles AI Engineering");
    expect(direct.binaries).toEqual(["ai-eng"]);
    expect(direct.version).toBe(PACKAGE_VERSION);
    expect(direct.flags.map((flag) => flag.name)).toEqual(["--version", "--help"]);
    expect(direct.commands.map((command) => command.name)).toEqual([...ALL_VERBS]);
    expect(direct).toEqual(treeFromBinary());
  });
});

function treeFromBinary(): CommandTree {
  const run = eng(["--help", "--json"]);
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout) as CommandTree;
}
