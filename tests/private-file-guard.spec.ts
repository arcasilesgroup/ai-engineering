// Intent (the maintainer's request): an agent cannot read a private key in ~/.ssh or ~/.gnupg,
// or a .env file with values, through the read tool, the search tool or the shell, symbolic
// links included, and can still read their configuration. git and ssh keep using keys. The guard stays under 15 ms.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runSpokenSecret } from "../src/guards/spoken-secret.ts";

/** design 7.3, `per-tool-call`; docs/cli.md prints the same ceiling. */
const PER_TOOL_CALL_CEILING_MS = 15;

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

let home: string;
let repo: string;

const FILES: Record<string, string> = {
  "home/.ssh/id_ed25519": "-----BEGIN OPENSSH PRIVATE KEY-----\n",
  "home/.ssh/deploy_prod": "-----BEGIN OPENSSH PRIVATE KEY-----\n",
  "home/.ssh/id_ed25519.pub": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5 dev\n",
  "home/.ssh/config": "Host github.com\n  IdentityFile ~/.ssh/id_ed25519\n",
  "home/.ssh/config.d/work": "Host work\n",
  "home/.ssh/known_hosts": "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5\n",
  "home/.gnupg/secring.gpg": "binary\n",
  "home/.gnupg/private-keys-v1.d/ABCDEF.key": "binary\n",
  "home/.gnupg/openpgp-revocs.d/ABCDEF.rev": "revocation\n",
  "home/.gnupg/gpg.conf": "use-agent\n",
  "home/.gnupg/pubring.kbx": "binary\n",
  "repo/.env": "PORT=3000\nDB_PASSWORD=k3Jp9xQ2vB7mN4tR8wZ1\n", // gitleaks:allow invented fixture
  "repo/.env.local": "NODE_ENV=development\n",
  "repo/production.env": "export API_URL='https://api.internal.invalid'\n",
  "repo/.env.example": "# copy to .env\nPORT=3000\nDB_PASSWORD=\nAPI_KEY=your-api-key\nDATABASE_URL=postgres://user:password@localhost:5432/app\n",
  "repo/.env.sample": "API_KEY=\"k3Jp9xQ2vB7mN4tR8wZ1\"\n", // gitleaks:allow invented fixture
  "repo/empty/.env": "# nothing yet\nAPI_KEY=\nDB_PASSWORD=<your password>\nTOKEN=\"\"  # set me\n",
  "repo/sub/.env": "DB_PASSWORD=k3Jp9xQ2vB7mN4tR8wZ1\n", // gitleaks:allow invented fixture
  "repo/.ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n',
};

const LINKS: ReadonlyArray<readonly [link: string, target: string]> = [
  ["repo/notes.txt", "home/.ssh/id_ed25519"],
  ["repo/keys", "home/.ssh"],
  ["repo/settings.txt", "repo/.env"],
  ["repo/linked/.env.example", "repo/.env"],
  ["home/.ssh/alias.pub", "home/.ssh/id_ed25519"],
  ["home/.ssh/config.d/shared", "repo/.ai-engineering/config.toml"],
];

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), "ai-eng-private-files-"));
  home = join(root, "home");
  repo = join(root, "repo");
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  for (const [link, target] of LINKS) {
    mkdirSync(dirname(join(root, link)), { recursive: true });
    symlinkSync(join(root, target), join(root, link));
  }
});

afterAll(() => {
  if (home) rmSync(dirname(home), { recursive: true, force: true });
});

type Verdict = { readonly isDenied: boolean; readonly reason: string };

/** The real hook in a process of its own: a home folder is fixed when a process starts. */
function hook(tool: string, input: Record<string, unknown>): Verdict {
  const payload = { tool_name: tool, tool_input: input, cwd: repo, session_id: `private-files-${randomUUID()}`, tool_use_id: randomUUID() };
  const run = Bun.spawnSync([process.execPath, CLI, "chain", "PreToolUse"], {
    cwd: repo,
    // No AI_ENG_HOME, so the machine folder lands inside the scratch home.
    env: { ...process.env, HOME: home, USERPROFILE: home, AI_ENG_HOME: undefined },
    stdin: Buffer.from(JSON.stringify(payload)),
  });
  return { isDenied: run.exitCode === 2, reason: run.stderr.toString() };
}
const shell = (command: string): Verdict => hook("Bash", { command });
const read = (path: string): Verdict => hook("Read", { file_path: path });

/** The guard in this process, so coverage sees it. `~` is then the real home folder, which
 *  the cases below only name: no file in it is read. */
function judge(tool: string, input: Record<string, unknown>): Verdict {
  const verdict = runSpokenSecret({ _event: "PreToolUse", tool_name: tool, tool_input: input, cwd: repo });
  return verdict !== undefined && "reason" in verdict ? { isDenied: true, reason: verdict.reason } : { isDenied: false, reason: "" };
}
const judgeShell = (command: string): Verdict => judge("Bash", { command });

function expectDenied(verdict: Verdict, label: string): string {
  expect(verdict.isDenied, label).toBe(true);
  expect(verdict.reason, label).toContain(" would print ");
  return verdict.reason;
}

function expectAllowed(verdict: Verdict, label: string): void {
  expect(verdict.isDenied, `${label}: ${verdict.reason}`).toBe(false);
}

describe("private keys", () => {
  const paths = [
    "~/.ssh/id_ed25519",
    "~/.ssh/deploy_prod",
    "~/.SSH/ID_ED25519",
    "~/.gnupg/secring.gpg",
    "~/.gnupg/private-keys-v1.d/ABCDEF.key",
    "~/.gnupg/openpgp-revocs.d/ABCDEF.rev",
  ];
  for (const path of paths) {
    test(`refuses ${path} from the read tool and the shell`, () => {
      expectDenied(read(path.replace("~", home)), `read ${path}`);
      expectDenied(shell(`cat ${path}`), `cat ${path}`);
    });
  }

  test("refuses the shell spellings that still print the key", () => {
    for (const command of [
      "cat $HOME/.ssh/id_ed25519",
      "head -n 3 ~/.ssh/id_ed25519",
      "cat ~/.ssh/id_*",
      "cat ~/.ssh/*",
      "grep -r KEY ~/.ssh",
      "grep KEY ~/.ssh/id_ed25519 README.md",
      "base64 < ~/.ssh/id_ed25519",
      'echo "$(<~/.ssh/id_ed25519)"',
      "cat ~/.ssh/id_ed25519 | head -n 3",
      "cat ~/.ssh/id_ed25519 | grep -v BEGIN | xargs",
      "cd ~/.ssh && cat id_ed25519",
      "cd ~ && cd .gnupg && cat secring.gpg",
      "bash -c 'cat ~/.ssh/id_ed25519'",
      "openssl pkey -in ~/.ssh/id_ed25519 -text",
      "dd if=~/.ssh/id_ed25519",
      "gpg --armor --export-secret-keys",
      "gpg --export-secret-subkeys -o - ABCDEF",
    ]) {
      expectDenied(judgeShell(command), command);
    }
  });
});

describe("option spellings and pipe shapes (review findings)", () => {
  test("refuses a private file however the reader, the pipe or the export is spelled", () => {
    for (const command of [
      "grep -eKEY ~/.ssh/id_ed25519",
      "grep -ie KEY ~/.ssh/id_ed25519",
      "grep -- -----BEGIN ~/.ssh/id_ed25519",
      "grep -ecl ~/.ssh/id_ed25519",
      "rg -L KEY .env",
      "Select-String -Path ~/.gnupg/secring.gpg KEY",
      "(cat ~/.ssh/id_ed25519) | head -n 3",
      "{ cat ~/.ssh/id_ed25519; } | cat",
      'echo "$(cat ~/.ssh/id_ed25519)" | head -n 3',
      "bash -c 'cat ~/.ssh/id_ed25519' | head -n 3",
      "fold < ~/.ssh/id_ed25519",
      "cat ~/.ssh/id_ed25519 | rev",
      "openssl base64 < ~/.ssh/id_ed25519",
      "cat ~/.ssh/id_ed25519 | openssl pkey -text",
      "gpg --export-secret-keys -o /dev/stdout",
      "gpg --export-secret-keys --output=/dev/tty",
      "gpg --export-secret-keys -ao -",
    ]) {
      expectDenied(judgeShell(command), command);
    }
  });

  test("allows the neighbours that print no private file", () => {
    for (const command of [
      "rg -t ts '.env' README.md",
      "grep -A 3 '.env' README.md",
      "jq --indent 2 .env package.json",
      "cat keys/*.pub",
      "gpg --export-secret-keys --output=backup.gpg",
      "bash -c 'cat ~/.ssh/id_ed25519' | ssh-add -",
    ]) {
      expectAllowed(shell(command), command);
    }
  });
});

const grep = (input: Record<string, unknown>): Verdict => judge("Grep", { pattern: "KEY", ...input });

describe("the host's search tool", () => {
  test("refuses a search that would print lines of a private file", () => {
    for (const input of [
      { path: "~/.ssh/id_ed25519", output_mode: "content" },
      { path: "~/.ssh", output_mode: "content" },
      { path: "~", output_mode: "content" },
      { path: "~", glob: "id_*", output_mode: "content" },
      { path: ".env", output_mode: "content" },
      // A host that sends no output mode may print the lines.
      { path: ".env" },
      { glob: "**/.env", output_mode: "content" },
      { glob: "{.env,.env.local}", output_mode: "content" },
      { include: ".env*" },
      { path: ".env", glob: "*.ts", output_mode: "content" },
    ]) {
      expectDenied(grep(input), JSON.stringify(input));
    }
  });

  test("allows a search that prints no private line", () => {
    for (const input of [
      { output_mode: "content" },
      { path: ".env.example", output_mode: "content" },
      { path: ".env", output_mode: "files_with_matches" },
      { path: ".env", output_mode: "count" },
      { glob: "*.ts", output_mode: "content" },
      { glob: "!.env", output_mode: "content" },
      { path: "~/.ssh", glob: "*.pub", output_mode: "content" },
      { path: "~/.ssh/config", output_mode: "content" },
    ]) {
      expectAllowed(grep(input), JSON.stringify(input));
    }
  });
});

describe("find, tar, git and interpreters", () => {
  const refused: Record<string, readonly string[]> = {
    "find -exec": [
      "find ~/.ssh -type f -exec cat {} \\;",
      "find . -name .env -exec cat {} +",
      "find . -path '*/.env' -exec cat {} +",
      "find .env -exec cat {} +",
      "find sub -name '.env*' -execdir base64 {} \\;",
      "find -L . -name .env -exec cat {} +",
      "find . -maxdepth 1 -exec cat ~/.ssh/id_ed25519 \\;",
      "find ~/.gnupg -name '*.key' -exec base64 {} \\; | head",
    ],
    tar: [
      "tar -cf - ~/.ssh",
      "tar c .env",
      "tar -C ~/.ssh -cf - id_ed25519",
      "tar -czf - ~/.ssh | base64",
      "tar --create --file=- .env",
      "tar --create --directory sub .env",
      "tar cfC - sub .env",
      "tar -xOf backup.tar -C sub .env",
      "tar --extract --to-stdout -f backup.tar -C sub home/dev/.ssh/id_ed25519",
    ],
    "git show and diff": [
      "git show HEAD:.env",
      "git show HEAD~1 -- sub/.env",
      "git -C sub diff .env",
      "git --no-pager diff --no-index /dev/null ~/.ssh/id_ed25519",
      "git log -p -- .env",
      "git log -L1,5:.env",
      "git grep -e PASSWORD -- .env",
      "git cat-file -p main:.env",
      "git cat-file blob HEAD:.ssh/id_ed25519",
      "git blame production.env",
      "git grep PASSWORD -- .env",
      "git diff .env | head",
      "git --attr-source main show HEAD:.env",
    ],
    interpreters: [
      "python3 -c \"print(open('.env').read())\"",
      "python3 -c \"import os; print(open(os.path.expanduser('~/.ssh/id_ed25519')).read())\"",
      "node -e \"console.log(require('fs').readFileSync('.env', 'utf8'))\"",
      "bun -e \"console.log(await Bun.file('.env').text())\"",
      "deno eval \"console.log(Deno.readTextFileSync('.env'))\"",
      "ruby -e 'puts File.read(\".env\")'",
      "perl -pe '' ~/.ssh/id_ed25519",
      "perl -ne 'print' .env",
      "perl -e 'open(F, \"<.env\"); print <F>'",
      "php -r 'echo file_get_contents(\".env\");'",
      "python3 -m base64 .env",
    ],
  };
  for (const [family, commands] of Object.entries(refused)) {
    test(`refuses ${family} printing a private file`, () => {
      for (const command of commands) expectDenied(judgeShell(command), command);
    });
  }

  test("allows the neighbours that print no private file", () => {
    for (const command of [
      "find . -name '*.ts' -exec cat {} +",
      "find . -name .env",
      "find sub -name .env -exec chmod 600 {} \\;",
      "find ~/.ssh -name '*.pub' -exec cat {} \\;",
      "find . ! -name .env -type f -exec cat {} +",
      "find . -name .env -exec grep -l PASSWORD {} +",
      "tar -czf backup.tar.gz .env",
      "tar -tf backup.tar",
      "tar --list --file backup.tar",
      "tar -xf backup.tar -C sub .env",
      "tar -xOf backup.tar -C sub package.json",
      "tar -cf - sub/.env | ssh host 'cat > env.tar'",
      "git diff --stat .env",
      "git show --name-only HEAD -- .env",
      "git log --oneline -- .env",
      "git cat-file -e HEAD:.env",
      "git show HEAD:.env.example",
      "git grep -l PASSWORD -- .env",
      "git log -p --grep .env",
      "git add .env.example",
      "python3 -c \"open('.env', 'w').write('PORT=1')\"",
      "python3 -c \"import os; print(os.path.exists('.env'))\"",
      "node -e \"console.log(process.env.HOME, require('fs').readFileSync('package.json'))\"",
      "python3 -c \"print(open('.env.example').read())\"",
      "python3 script.py .env",
    ]) {
      expectAllowed(judgeShell(command), command);
    }
  });
});

// Two of the recorded wrong refusals were commands that left .env out (approved plan for the
// small guard). Each form runs; its neighbour names .env as well, prints it and stays refused.
describe("a command told to leave .env out", () => {
  const pairs: ReadonlyArray<readonly [form: string, leavesOut: string, prints: string]> = [
    ["git :!", "git diff HEAD -- . ':!.env'", "git diff HEAD -- . ':/.env'"],
    ["git :^", "git diff HEAD -- . ':^.env'", "git diff HEAD -- . .env"],
    ["git :(exclude)", "git log -p -- . ':(exclude).env'", "git log -p -- . ':(top).env'"],
    ["git :(exclude,glob)", "git show HEAD -- . ':(exclude,glob)**/.env'", "git show HEAD -- . ':(glob)**/.env'"],
    ["git grep -n, where .env is the pattern", "git grep -n .env src", "git grep -n PASSWORD .env"],
    ["grep --exclude", "grep -rn PASSWORD --exclude .env .", "grep -rn PASSWORD --exclude notes.txt .env"],
    ["grep --exclude=", "grep -rn PASSWORD --exclude=.env .", "grep -rn PASSWORD --exclude=notes.txt .env"],
    ["grep --exclude-dir", "grep -rn PASSWORD --exclude-dir .env .", "grep -rn PASSWORD --exclude-dir sub .env"],
    ["grep --exclude-from", "grep -rn PASSWORD --exclude-from .env .", "grep -rn PASSWORD --exclude-from notes.txt .env"],
    ["ag --ignore", "ag PASSWORD --ignore .env .", "ag PASSWORD --ignore notes.txt .env"],
    ["diff -x", "diff -r -x .env empty sub", "diff -x notes.txt .env sub/.env"],
    ["diff --exclude", "diff -r --exclude .env empty sub", "diff --exclude notes.txt .env sub/.env"],
    ["tar --exclude", "tar -cf - --exclude .env empty", "tar -cf - --exclude notes.txt .env"],
    ["find -prune -o", "find . -name .env -prune -o -type f -exec cat {} +", "find . -name .env -prune -exec cat {} +"],
    ["find -prune -or", "find . -name .env -prune -or -type f -exec cat {} +", "find . -name notes.txt -prune -or -name .env -exec cat {} +"],
  ];
  test.each(pairs)("%s", (_form, leavesOut, prints) => {
    expectAllowed(judgeShell(leavesOut), leavesOut);
    expectDenied(judgeShell(prints), prints);
  });

  test("the words count only where the program reads them as options", () => {
    for (const command of ["cat -- --exclude .env", "head -x .env", "grep -rn -- --exclude .env"]) expectDenied(judgeShell(command), command);
  });
});

describe("the chain asks the guard about indirect reads", () => {
  test("refuses one of each through the real hook", () => {
    expectDenied(hook("Grep", { pattern: "DB", path: ".env", output_mode: "content" }), "Grep");
    for (const command of ["find sub -name .env -exec cat {} +", "tar -cf - sub/.env", "git show HEAD:.env", "python3 -c \"print(open('.env').read())\""]) {
      expectDenied(shell(command), command);
    }
  });
});

describe("symbolic links", () => {
  for (const link of ["notes.txt", "keys/id_ed25519", "settings.txt", "linked/.env.example"]) {
    test(`refuses ${link} from the read tool and the shell`, () => {
      expectDenied(read(join(repo, link)), `read ${link}`);
      expectDenied(shell(`cat ${link}`), `cat ${link}`);
    });
  }

  test("a glob through a linked key folder is refused", () => {
    for (const command of ["cat keys/id_*", "cat keys/*"]) expectDenied(shell(command), command);
  });

  test("a public name linked to a private key is refused", () => {
    expectDenied(shell("cat ~/.ssh/alias.pub"), "alias.pub");
  });
});

describe("configuration stays readable", () => {
  const paths = [
    "~/.ssh/config",
    "~/.ssh/config.d/work",
    "~/.ssh/config.d/shared",
    "~/.ssh/known_hosts",
    "~/.ssh/id_ed25519.pub",
    "~/.gnupg/gpg.conf",
    "~/.gnupg/pubring.kbx",
  ];
  for (const path of paths) {
    test(`allows ${path} from the read tool and the shell`, () => {
      expectAllowed(read(path.replace("~", home)), `read ${path}`);
      expectAllowed(shell(`cat ${path}`), `cat ${path}`);
    });
  }

  test("allows public keys by glob, listings and a key passed on without being shown", () => {
    for (const command of [
      "cat ~/.ssh/*.pub",
      "ls -la ~/.ssh ~/.gnupg",
      "cat ~/.ssh/id_ed25519 | ssh-add -",
      "gpg --export-secret-keys -o backup.gpg ABCDEF",
      "gpg --list-secret-keys",
    ]) {
      expectAllowed(shell(command), command);
    }
  });
});

describe(".env files", () => {
  for (const file of [".env", ".env.sample"]) {
    test(`refuses ${file}, which holds a secret-shaped value`, () => {
      expectDenied(read(join(repo, file)), `read ${file}`);
      expectDenied(shell(`cat ${file}`), `cat ${file}`);
    });
  }

  for (const file of [".env.local", "production.env"]) {
    test(`allows ${file}, which names only a harmless or local value`, () => {
      expectAllowed(read(join(repo, file)), `read ${file}`);
      expectAllowed(shell(`cat ${file}`), `cat ${file}`);
    });
  }

  for (const file of [".env.example", "empty/.env"]) {
    test(`allows ${file}, which holds none`, () => {
      expectAllowed(read(join(repo, file)), `read ${file}`);
      expectAllowed(shell(`cat ${file}`), `cat ${file}`);
    });
  }

  test("follows cd, pipes and globs to the values", () => {
    for (const command of ["cd sub && cat .env", "cat .env | grep DB", "echo $(cat .env)", "cat .env*", "grep PASSWORD .env", 'cd "$(pwd)" && cat gone/.env']) {
      expectDenied(shell(command), command);
    }
  });

  test("a file named through a variable is found as bash expands it", () => {
    const cases: ReadonlyArray<readonly [command: string, isShown: boolean]> = [
      ['f=.env; cat "$f"; f=.env.example', true],
      ['f=.env; f=.env.example cat "$f"', true],
      ['f=.env.example; f=.env cat "$f"', false],
      ['f=.env.example; printf -v f %s .env; cat "$f"', true],
      ["f=.env.example; printf -v f '%b' '\\56env'; cat \"$f\"", true],
      ['f=.e; f+=nv; cat "$f"', true],
      ['f=.env; (f=.env.example); cat "$f"', true],
      ['f=.env; f=.env.example | true; cat "$f"', true],
      ['f=.env; f=.env.example & cat "$f"', true],
      ['f=.env.example; { f=.env; }; cat "$f"', true],
      ['f=.env; { f=.env.example; }; cat "$f"', false],
      ['f=.env; { f=.env.example; } | cat; cat "$f"', true],
      ['f=.env; { f=.env.example; } >/dev/null; cat "$f"', false],
      ['f=.env.example; { f=.env; } & cat "$f"', false],
      ['f=.env; coproc { f=.env.example; }; cat "$f"', true],
      ['f=.env.example; time { f=.env; }; cat "$f"', true],
      ['f=.env; time { f=.env.example; }; cat "$f"', false],
      ['f=.env; cat "$f"; echo $(date)', true],
      ["\\cat .env", true],
      ["env cat .env", true],
      ['env -iS "cat .env"', true],
      ['echo env -S "cat .env"', false],
    ];
    for (const [command, isShown] of cases) {
      const verdict = runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
      expect(verdict?.deny ?? false, command).toBe(isShown);
    }
  });

  test("allows uses that print no value", () => {
    for (const command of [
      "grep -q '^DB_PASSWORD=' .env",
      "grep -rn process.env src",
      "grep -rn '.env' README.md",
      "jq .env package.json",
      "echo .env >> .gitignore",
      "cp .env.example .env.new",
      "export $(cat .env | xargs)",
      "cat .env | docker secret create app -",
      "cat missing/.env",
      "docker run --env-file .env app",
    ]) {
      expectAllowed(judgeShell(command), command);
    }
  });
});

describe("git and ssh keep using the key", () => {
  for (const command of [
    "git push origin HEAD",
    "git commit -S -m 'signed'",
    "ssh -T git@github.com",
    "ssh -i ~/.ssh/id_ed25519 deploy@host uptime",
    "scp -i ~/.ssh/id_ed25519 README.md host:/tmp/",
    "ssh-add ~/.ssh/id_ed25519",
    "ssh-keygen -y -f ~/.ssh/id_ed25519",
    "GIT_SSH_COMMAND='ssh -i ~/.ssh/id_ed25519' git fetch",
  ]) {
    test(`spoken-secret allows ${command}`, () => {
      expect(shell(command).reason).not.toContain("spoken-secret");
    });
  }
});

describe("the refusal says what was refused and what to do instead", () => {
  const cases: ReadonlyArray<readonly [command: string, what: string, instead: string]> = [
    ["cat ~/.ssh/id_ed25519", "Reading ~/.ssh/id_ed25519 would print a private SSH key", "Let ssh and git use the key"],
    ["cat ~/.gnupg/secring.gpg", "Reading ~/.gnupg/secring.gpg would print private GnuPG key material", "gpg --list-secret-keys"],
    ["cat .env", "Reading .env would print its environment values", "read `.env.example` for the names"],
    ["cat .env.sample", "Reading .env.sample would print a real secret", "rotate the secret"],
    ["gpg --export-secret-keys", "would print a private GnuPG key", "Let git and gpg use the key"],
  ];
  for (const [command, what, instead] of cases) {
    test(command, () => {
      // In process, because the hook's stderr would hide a line break.
      const verdict = runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo });
      const reason = verdict !== undefined && "reason" in verdict ? verdict.reason : "";
      expect(reason).not.toContain("\n");
      expect(reason).toContain(what);
      expect(reason).toContain(instead);
      expect(reason).not.toContain("hunter2");
    });
  }
});

describe("latency", () => {
  test(`the guard's median stays under ${PER_TOOL_CALL_CEILING_MS} ms on its heaviest path, a linked .env`, () => {
    const elapsed = Array.from({ length: 101 }, () => {
      const startedAt = performance.now();
      runSpokenSecret({ _event: "PreToolUse", tool_name: "Bash", tool_input: { command: "cd sub && cd .. && cat settings.txt linked/.env.example" }, cwd: repo });
      return performance.now() - startedAt;
    }).sort((left, right) => left - right);
    expect(elapsed[50]).toBeLessThan(PER_TOOL_CALL_CEILING_MS);
  });
});
