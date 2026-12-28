// The spoken-secret guard's second arm: before a shell command or a file read, it
// refuses only the commands and files whose single purpose is to show a secret.
// Three groups: commands that print a credential, blanket environment dumps, and
// reads of files that hold only credentials. Everything else, including a quoted
// mention and a value passed on without being shown, stays allowed.

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { runChain, type ChainOutcome } from "../src/chain/mod.ts";
import { runSpokenSecret } from "../src/guards/spoken-secret.ts";

let repo: string;
let machineHome: string;
let cwdBefore: string;
const homeBefore = process.env.AI_ENG_HOME;

beforeEach(() => {
  if (!repo) {
    repo = mkdtempSync(join(tmpdir(), "ai-eng-secret-dump-"));
    machineHome = mkdtempSync(join(tmpdir(), "ai-eng-secret-dump-home-"));
    process.env.AI_ENG_HOME = machineHome;
    cwdBefore = process.cwd();
    process.chdir(repo);
  }
  rmSync(join(repo, ".ai-engineering"), { recursive: true, force: true });
  rmSync(join(machineHome, "cache"), { recursive: true, force: true });
  mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), '[surfaces]\nenabled = ["claude-code"]\n');
});

afterAll(() => {
  if (cwdBefore) process.chdir(cwdBefore);
  if (homeBefore === undefined) delete process.env.AI_ENG_HOME;
  else process.env.AI_ENG_HOME = homeBefore;
  if (repo) rmSync(repo, { recursive: true, force: true });
  if (machineHome) rmSync(machineHome, { recursive: true, force: true });
});

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

const catAbsoluteCredential = (homeFolder: string): string =>
  `cat '${join(homeFolder, ".aws", "credentials").replaceAll("'", `'"'"'`)}'`;

const toolCall = (tool: string, input: Record<string, unknown>) => ({
  tool_name: tool,
  tool_input: input,
  cwd: repo,
  session_id: `secret-dump-${randomUUID()}`,
  tool_use_id: randomUUID(),
});

const call = (tool: string, input: Record<string, unknown>): ChainOutcome =>
  runChain(toolCall(tool, input), "PreToolUse", { inProcess: true });

const shell = (command: string, tool = "Bash"): ChainOutcome => call(tool, { command });
const read = (file: string): ChainOutcome => call("Read", { file_path: file });

function expectDenied(outcome: ChainOutcome, command: string): string {
  expect(outcome.action, command).toBe("deny");
  if (outcome.action !== "deny") return "";
  expect(outcome.by, command).toBe("spoken-secret");
  // Intent: each refusal says in one line what to do instead.
  expect(outcome.reason, command).not.toContain("\n");
  return outcome.reason;
}

function expectAllowed(outcome: ChainOutcome, command: string): void {
  expect(outcome.action, command).toBe("allow");
  if (outcome.action === "allow") expect(outcome.guards, command).toContain("spoken-secret");
}

const CREDENTIAL_FILES = [
  ".aws/credentials",
  ".config/gh/hosts.yml",
  ".codex/auth.json",
  ".local/share/opencode/auth.json",
  ".netrc",
  ".npmrc",
  ".docker/config.json",
] as const;

describe("group 1 — commands that print a credential", () => {
  const refused: ReadonlyArray<readonly [string, string]> = [
    ["gh auth token", "gh auth status"],
    ["gh auth status --show-token", "gh auth status"],
    ["gh auth status -t", "gh auth status"],
    ["gh auth git-credential", "gh auth status"],
    ["gh auth git-credential get", "gh auth status"],
    ["security find-generic-password -w", "security find-generic-password -a me -s service"],
    ["security find-generic-password -g -s service", "security find-generic-password -a me -s service"],
    ["security find-internet-password -w", "security find-internet-password -a me -s service"],
    ["security find-internet-password -g -s service", "security find-internet-password -a me -s service"],
    ["doctl auth token", "doctl account get"],
    ["flyctl auth token", "flyctl auth whoami"],
    ["fastly auth token", "fastly whoami"],
    ["railway variables", "railway status"],
    ["railway variables list", "railway status"],
  ];

  for (const [command, safeNeighbor] of refused) {
    test(`refuses ${command} and allows ${safeNeighbor}`, () => {
      expectDenied(shell(command), command);
      expectAllowed(shell(safeNeighbor), safeNeighbor);
    });
  }

  test("a command with flags between its subcommand and the dumping flag is still refused", () => {
    expectDenied(shell("security find-generic-password -a me -s service -w"), "security find-generic-password -a me -s service -w");
    expectDenied(shell("gh auth status --hostname github.com --show-token"), "gh auth status --hostname github.com --show-token");
  });

  test("railway forms that write or delete do not print and pass", () => {
    expectAllowed(shell("railway variables --set A=b"), "railway variables --set A=b");
    expectAllowed(shell("railway variables set A=b"), "railway variables set A=b");
    expectAllowed(shell("railway variables delete A"), "railway variables delete A");
  });

  test("help after the table words is not a dump and passes", () => {
    for (const command of [
      "gh auth token --help",
      "gh help auth token",
      "railway variables --help",
      "printenv --help",
    ]) {
      expectAllowed(shell(command), command);
    }
  });

  test("gh -h is the hostname option, not help, and still dumps", () => {
    for (const command of [
      "gh auth token -h example.com",
      "gh auth status -h example.com --show-token",
    ]) {
      expectDenied(shell(command), command);
    }
  });

  test("the table words must be the first words that are not options", () => {
    for (const command of [
      "gh label create auth --description token",
      "gh search issues auth token",
      "gh issue create --title auth --body token",
    ]) {
      expectAllowed(shell(command), command);
    }
  });

  // Review finding on PR #933: a tool accepts its global options before the subcommand.
  test("an option and its value before the subcommand do not hide the dump", () => {
    for (const command of ["gh --hostname github.com auth token", "gh auth --hostname github.com token", "railway --environment prod variables"]) {
      expectDenied(shell(command), command);
    }
  });

  test("dumping flags carry a truthy value and turn off only for false, 0 or f", () => {
    for (const command of [
      "gh auth status --show-token=true",
      "gh auth status --show-token=TRUE",
      "gh auth status --show-token=1",
      "gh auth status -t=true",
    ]) {
      expectDenied(shell(command), command);
    }
    for (const command of [
      "gh auth status --show-token=false",
      "gh auth status --show-token=0",
      "gh auth status --show-token=f",
      "gh auth status -t=false",
    ]) {
      expectAllowed(shell(command), command);
    }
  });
});

describe("group 2 — a dump of the whole environment", () => {
  const refused = ["env", "printenv", "export", "export -p", "set", "printenv GITHUB_TOKEN", "printenv AWS_SECRET_ACCESS_KEY"];
  for (const command of refused) {
    test(`refuses ${command}`, () => {
      expectDenied(shell(command), command);
    });
  }

  test("a trailing help or version flag does not hide a named secret variable", () => {
    for (const command of [
      "printenv GITHUB_TOKEN --help",
      "printenv GITHUB_TOKEN -h",
      "printenv GITHUB_TOKEN --version",
      "printenv AWS_SECRET_ACCESS_KEY --help",
    ]) {
      expectDenied(shell(command), command);
    }
  });

  test("env NAME=value command and printenv PATH still pass", () => {
    expectAllowed(shell("env NAME=value command"), "env NAME=value command");
    expectAllowed(shell("env NODE_ENV=test node -v"), "env NODE_ENV=test node -v");
    expectAllowed(shell("printenv PATH"), "printenv PATH");
    expectAllowed(shell("printenv HOME"), "printenv HOME");
    expectAllowed(shell("printenv PWD"), "printenv PWD");
    expectAllowed(shell("export -p PWD"), "export -p PWD");
    expectAllowed(shell("set -euo pipefail"), "set -euo pipefail");
    expectAllowed(shell("export PATH=/usr/bin"), "export PATH=/usr/bin");
  });

  test("command -v and -V lookups only print a path or name and pass", () => {
    for (const command of ["command -v env", "command -v printenv", "command -v set", "command -V env"]) {
      expectAllowed(shell(command), command);
    }
    expectDenied(shell("command env"), "command env");
  });

  test("env help and version forms do not dump the environment and pass", () => {
    for (const command of ["env --help", "env --version", "command env --help"]) {
      expectAllowed(shell(command), command);
    }
    const sudoOutcome = runSpokenSecret({
      _event: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command: "sudo env --version" },
      cwd: repo,
    });
    expect(sudoOutcome).toBeUndefined();
  });
});

describe("group 3 — a read of a file that holds only credentials", () => {
  for (const file of CREDENTIAL_FILES) {
    test(`refuses reading ~/${file} from the shell and from the read tool`, () => {
      expectDenied(shell(`cat ~/${file}`), `cat ~/${file}`);
      expectDenied(read(`~/${file}`), `read ~/${file}`);
    });
  }

  test("home spellings, printers, redirects and absolute paths are refused", () => {
    for (const command of [
      "cat $HOME/.aws/credentials",
      "cat ${HOME}/.aws/credentials",
      catAbsoluteCredential(homedir()),
      "head -n 5 ~/.codex/auth.json",
      "grep AWS ~/.aws/credentials",
      "cat < ~/.netrc",
      "Get-Content ~/.aws/credentials",
    ]) {
      expectDenied(shell(command), command);
    }
    expectDenied(read(join(homedir(), ".aws", "credentials")), "read absolute ~/.aws/credentials");
  });

  // Regression: this file failed for anyone whose home folder has a space in its path. Bun
  // reads the home folder once per process, so the case needs a process of its own.
  test("an absolute credential path in a home folder with a space is refused", () => {
    const spacedHome = join(repo, "home with space");
    mkdirSync(spacedHome, { recursive: true });
    const refusalInSpacedHome = (tool: string, input: Record<string, unknown>): string => {
      const hook = Bun.spawnSync([process.execPath, CLI, "chain", "PreToolUse"], {
        cwd: repo,
        env: { ...process.env, HOME: spacedHome, USERPROFILE: spacedHome },
        stdin: Buffer.from(JSON.stringify(toolCall(tool, input))),
      });
      expect(hook.exitCode, tool).toBe(2);
      return hook.stderr.toString();
    };

    expect(refusalInSpacedHome("Bash", { command: catAbsoluteCredential(spacedHome) })).toContain("~/.aws/credentials");
    expect(refusalInSpacedHome("Read", { file_path: join(spacedHome, ".aws", "credentials") })).toContain("~/.aws/credentials");
  });

  test("input printers refuse a credential file argument or redirect, even with help flags", () => {
    for (const command of [
      "base64 ~/.aws/credentials",
      "base64 -i ~/.aws/credentials",
      "base64 < ~/.aws/credentials",
      "hexdump -C ~/.aws/credentials",
      "sort ~/.aws/credentials",
      "nl ~/.aws/credentials",
      "tac ~/.aws/credentials",
      "zcat ~/.aws/credentials",
      "uniq ~/.aws/credentials",
      "cut -c1- ~/.aws/credentials",
      "tr a b < ~/.aws/credentials",
      "column ~/.aws/credentials",
      "diff ~/.aws/credentials /dev/null",
      "cat ~/.aws/credentials --help",
      "cat --help ~/.aws/credentials",
      "head -n 5 ~/.aws/credentials --help",
      "cat help ~/.aws/credentials",
    ]) {
      const outcome = runSpokenSecret({
        _event: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command },
        cwd: repo,
      });
      expect(outcome?.deny, command).toBe(true);
    }
    expectAllowed(shell("base64 README.md"), "base64 README.md");
  });

  test("every search reader refuses the credential file", () => {
    for (const command of ["egrep AWS ~/.aws/credentials", "fgrep AWS ~/.aws/credentials", "ag AWS ~/.aws/credentials"]) {
      expectDenied(shell(command), command);
    }
  });

  test("write flags and tee are classified by what they print", () => {
    const guard = (command: string) =>
      runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
    for (const command of [
      "sort -o /tmp/copy ~/.aws/credentials",
      "sed -i s/a/b/ ~/.aws/credentials",
      "awk -i inplace x ~/.aws/credentials",
      "tee ~/.aws/credentials",
    ]) {
      expect(guard(command), command).toBeUndefined();
    }
    expect(guard("tee /tmp/x < ~/.aws/credentials")?.deny, "tee /tmp/x < ~/.aws/credentials").toBe(true);
  });

  test("search and script programs refuse the credential file as last argument or after -Path", () => {
    for (const command of [
      "grep AWS ~/.aws/credentials",
      "jq . ~/.aws/credentials",
      "Select-String -Path ~/.aws/credentials -Pattern foo",
    ]) {
      expectDenied(shell(command), command);
    }
    for (const command of [
      'grep "~/.aws/credentials" README.md',
      "grep AWS README.md",
      "jq . package.json",
      "Select-String -Path README.md -Pattern foo",
    ]) {
      expectAllowed(shell(command), command);
    }
  });

  test("sed and awk refuse the credential file as their last argument", () => {
    for (const command of ["sed -n 1p ~/.aws/credentials", "awk '{print}' ~/.aws/credentials"]) {
      const outcome = runSpokenSecret({
        _event: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command },
        cwd: repo,
      });
      expect(outcome?.deny, command).toBe(true);
    }
  });

  test("other reads stay allowed", () => {
    for (const command of [
      "cat ~/.aws/config",
      "cat README.md",
      "ls ~/.aws/credentials",
      "stat ~/.aws/credentials",
      "test -f ~/.aws/credentials",
      "cat ~/.ssh/config",
    ]) {
      expectAllowed(shell(command), command);
    }
    expectAllowed(read("~/.aws/config"), "read ~/.aws/config");
    expectAllowed(read("README.md"), "read README.md");
  });
});

describe("quoted mentions and values passed on without being shown", () => {
  test("a quoted mention in a commit message or search pattern passes", () => {
    for (const command of [
      'git commit -m "refuse gh auth token and cat ~/.aws/credentials"',
      'rg "gh auth token" src',
      'rg "~/.aws/credentials" src',
      'grep "~/.aws/credentials" README.md',
      'grep -e "cat ~/.aws/credentials" notes',
      'echo "printenv"',
      'git log --grep "env"',
    ]) {
      expectAllowed(shell(command), command);
    }
  });

  test("a value passed on to a command or an assignment passes", () => {
    expectAllowed(shell("TOKEN=$(gh auth token) some-command"), "TOKEN=$(gh auth token) some-command");
    expectAllowed(shell("gh auth token | docker login --password-stdin"), "gh auth token | docker login --password-stdin");
    expectAllowed(shell("a=$(cat ~/.aws/credentials)"), "a=$(cat ~/.aws/credentials)");
    expectAllowed(shell("cat ~/.aws/credentials | docker login --password-stdin"), "cat ~/.aws/credentials | docker login --password-stdin");
    expectAllowed(shell("cat ~/.aws/credentials > /tmp/copy"), "cat ~/.aws/credentials > /tmp/copy");
  });

  test("echo of a substitution is refused", () => {
    expectDenied(shell("echo $(gh auth token)"), "echo $(gh auth token)");
    expectDenied(shell("echo $(cat ~/.aws/credentials)"), "echo $(cat ~/.aws/credentials)");
    expectDenied(shell('echo "TOKEN=$(gh auth token)"'), 'echo "TOKEN=$(gh auth token)"');
    expectDenied(shell("echo TOKEN=$(gh auth token)"), "echo TOKEN=$(gh auth token)");
    expectDenied(shell('printf "TOKEN=$(cat ~/.aws/credentials)"'), 'printf "TOKEN=$(cat ~/.aws/credentials)"');
  });

  test("a heredoc body is data while the command that owns it is still judged", () => {
    const guard = (command: string) =>
      runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
    for (const command of [
      "cat <<EOF\ngh auth token at $(date)\nEOF",
      "cat <<EOF > notes.md\ngh auth token at $(date)\nEOF",
      "cat <<EOF\n$(gh auth token)\nEOF",
    ]) {
      expect(guard(command), command).toBeUndefined();
    }
    for (const command of [
      "gh auth token <<EOF\nhello\nEOF",
      "cat ~/.aws/credentials <<'EOF'\nhello\nEOF",
    ]) {
      expect(guard(command)?.deny, command).toBe(true);
    }
  });

  test("a pipe in an unrelated sibling or branch never hides a shown secret", () => {
    for (const command of [
      "{ gh auth token; true | cat; }",
      "echo $(gh auth token) $(date | cat)",
      "{ env; true | cat; }",
      "if true; then env; else echo x | cat; fi",
      "echo $(cat ~/.aws/credentials) $(true | cat)",
      "true | echo $(gh auth token)",
      "cat x | echo $(cat ~/.aws/credentials)",
      "(env); x=$(env)",
      "(cat ~/.aws/credentials); x=$(cat ~/.aws/credentials)",
    ]) {
      expectDenied(shell(command), command);
    }
  });

  test("pipeline and substitution containment decides what is shown", () => {
    const guard = (command: string) =>
      runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
    for (const command of [
      "gh auth token | tee $(mktemp)",
      "cat ~/.aws/credentials | tee $(mktemp)",
      "env | grep $(echo SECRET)",
      "echo $(gh auth token) | cat",
      "echo $(cat ~/.aws/credentials) > /tmp/x",
    ]) {
      expect(guard(command), command).toBeUndefined();
    }
  });

  test("a redirect on the enclosing compound or the pipeline hides the output", () => {
    const guard = (command: string) =>
      runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
    for (const command of [
      "(cat ~/.aws/credentials) > /tmp/x",
      "{ cat ~/.aws/credentials; } > /tmp/x",
      "(gh auth token) > /tmp/x",
      "(cat ~/.aws/credentials) | cat",
    ]) {
      expect(guard(command), command).toBeUndefined();
    }
  });

  // Review finding on PR #933: the shell applies redirections in order, so the last one wins.
  test("a later copy of stderr brings redirected output back to the transcript", () => {
    for (const command of ["gh auth token >/dev/null >&2", "gh auth token > /tmp/out 1>&2", "gh auth token >&2 | cat"]) {
      expectDenied(shell(command), command);
    }
    for (const command of ["gh auth token 2>/dev/null >&2", "gh auth token >&2 >/dev/null"]) {
      expectAllowed(shell(command), command);
    }
  });

  test("redirects hide output only when stdout is redirected and count only when stdin is redirected", () => {
    const guard = (command: string, tool = "Bash") =>
      runSpokenSecret({ _event: "PreToolUse", tool_name: tool, tool_input: { command }, cwd: repo });
    for (const [command, tool] of [
      ["gh auth token 2>/tmp/err", "Bash"],
      ["gh auth token 2>$null", "PowerShell"],
      ["env 2>/tmp/err", "Bash"],
      ["printenv GITHUB_TOKEN 2>$null", "PowerShell"],
      ["cat ~/.aws/credentials 2>/tmp/err", "Bash"],
      ["cat ~/.aws/credentials 2>$null", "PowerShell"],
      ["tr a b < ~/.aws/credentials 2>/tmp/err", "Bash"],
    ] as const) {
      expect(guard(command, tool)?.deny, `${tool} ${command}`).toBe(true);
    }
    for (const [command, tool] of [
      ["gh auth token > /tmp/out", "Bash"],
      ["gh auth token >/dev/null 2>&1", "Bash"],
      ["cat ~/.aws/credentials > /tmp/out", "Bash"],
      ["cat 2< ~/.aws/credentials", "Bash"],
      ["cat 3< ~/.aws/credentials", "Bash"],
    ] as const) {
      expect(guard(command, tool), `${tool} ${command}`).toBeUndefined();
    }
    expect(guard("gh auth token >/dev/tty")?.deny, "/dev/tty still shows output").toBe(true);
  });
});

// Intent: refuse a command whose single purpose is to show a secret. `security -g`
// writes the password to stderr, and macOS reads grouped short flags such as `-gs`.
describe("security writes a -g password to stderr", () => {
  test("is refused while stderr still reaches the transcript", () => {
    for (const command of [
      "security find-generic-password -g -s service > /tmp/out",
      "security find-generic-password -g -s service | grep acct",
      "security find-internet-password -g -s service >/dev/null",
      "security find-generic-password -g -s service 2>&1 >/dev/null",
      "attributes=$(security find-generic-password -g -s service)",
      "security find-generic-password -gs service",
      "security find-generic-password -s service -wa me",
      "gh auth status -at",
    ]) {
      expectDenied(shell(command), command);
    }
  });

  test("passes once stderr is sent elsewhere, or when the letter is another flag's value", () => {
    for (const command of [
      "security find-generic-password -g -s service 2>/dev/null",
      "security find-generic-password -g -s service >/dev/null 2>&1",
      "security find-generic-password -g -s service 2>&1 | wc -l",
      "security find-generic-password -awill -s service",
    ]) {
      expectAllowed(shell(command), command);
    }
  });
});

describe("PowerShell where the guards already support it", () => {
  test("refuses the dumping commands and credential reads, and allows a safe search", () => {
    expectDenied(shell("gh auth token", "PowerShell"), "PowerShell gh auth token");
    expectDenied(shell("printenv GITHUB_TOKEN", "PowerShell"), "PowerShell printenv GITHUB_TOKEN");
    expectDenied(shell("Get-Content ~/.aws/credentials", "PowerShell"), "PowerShell Get-Content ~/.aws/credentials");
    expectDenied(shell("Get-Content ~\\.aws\\credentials", "PowerShell"), "PowerShell Get-Content ~\\.aws\\credentials");
    expectAllowed(shell("gh auth status", "PowerShell"), "PowerShell gh auth status");
    expectAllowed(shell("Get-Content ~/.aws/config", "PowerShell"), "PowerShell Get-Content ~/.aws/config");
    expectAllowed(shell('rg "gh auth token" src', "PowerShell"), 'PowerShell rg "gh auth token" src');
  });
});

describe("the refusal names what would be shown and never a value", () => {
  test("two lines: what would be printed, then the safe form", () => {
    const reason = expectDenied(shell("gh auth token"), "gh auth token");
    expect(reason).toContain("gh auth token");
    expect(reason).toContain("GitHub token");
    expect(reason).toContain("gh auth status");
    const fileReason = expectDenied(shell("cat ~/.aws/credentials"), "cat ~/.aws/credentials");
    expect(fileReason).toContain("~/.aws/credentials");
    expect(fileReason).toContain("Use ");
  });
});
