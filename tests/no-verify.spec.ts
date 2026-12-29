// Intent: the guard's first stop, a commit or push that skips the project's checks. What it
// recognises is refused, what it cannot read runs with a note, and a line that only mentions a
// skip runs without a word (approved plan for the small guard, question 1: "it runs, and the
// task notes it").
//
// The silencer literals are assembled by concatenation and the test labels
// avoid contiguous silencer bytes: this file is itself judged by the guard it
// tests when it is written.
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkBash,
  checkContent,
  hooksPathElsewhere,
  runNoVerify,
} from "../src/guards/no-verify.ts";
import type { GuardResult } from "../src/guards/result.ts";
import type { Payload } from "../src/payload.ts";

/** The whole refusal: what skips the hooks, and in the same line what to do instead. */
const refused = (skip: string): GuardResult => ({ deny: true, reason: `${skip} skips the git hooks, which every commit here goes through. Run the command without it and fix what the hooks report.` });
const notedAs = (unread: string): GuardResult => ({
  review: true,
  deny: false,
  reason: `this command ran with ${unread}, so nothing here can say whether it skips the git hooks.`,
  rule: { id: "unreadable-command", name: "unreadable command", risk: 0.3 },
});
const NO_VERIFY = "`--no-verify`";
const COMMIT_N = "`git commit -n`";
const RUN_TIME_OPTION = "an option that is only known at run time";
const OTHER_SETTINGS = "git settings from another place";

const LINE_DISABLE = "// eslint-" + "disable";
const BLOCK_DISABLE = "/* eslint-" + "disable */";
const TS_IGNORE = "@ts-ig" + "nore";
const TS_EXPECT = "@ts-expect-" + "error";
const TS_NOCHECK = "@ts-no" + "check";
const NOQA = "# no" + "qa";
const NOSEC = "# no" + "sec";
const NOLINT = "NOLINT" + "NEXTLINE";
const ALLOW_LIST = '"$allow-' + 'list": {';

const payload = (tool_name: string, tool_input: Record<string, unknown>): Payload => ({
  tool_name,
  tool_input,
});

// Fixture root for the floor/no-floor arms: FX is the repo's own .git/hooks (the only
// accepted hooksPath); EMPTY and LOOKALIKE exist but are not it.
const FX = join(".git", "hooks");
const EMPTY = "noverify-empty-dir";
const LOOKALIKE = "noverify-lookalike-hooks";
let root = "";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "noverify-"));
  mkdirSync(join(root, FX), { recursive: true });
  mkdirSync(join(root, EMPTY));
  mkdirSync(join(root, LOOKALIKE));
  writeFileSync(join(root, LOOKALIKE, "pre-commit"), "#!/bin/sh\n# ai-eng git floor shim\nexit 0\n");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("a git command that moves core.hooksPath", () => {
  test.each([
    ["inline -c, quoted value", "git -c core.hooksPath='/tmp/evil' commit"],
    ["inline -c, bare value", "git -c core.hooksPath=/tmp/evil commit"],
    ["inline -c, attached", "git -ccore.hooksPath=/tmp/evil commit -m x"],
    ["multiple inner spaces", "git  config  core.hooksPath  /tmp/evil"],
    ["uppercase key", "git config CORE.HOOKSPATH /tmp/evil"],
    ["main attack", "git config core.hooksPath /tmp/evil"],
    ["-C before the subcommand", "git -C sub config core.hooksPath /tmp/evil"],
    ["--unset only as a suffix", "git config x--unset core.hooksPath /tmp/evil"],
    ["single-quoted value", "git config core.hooksPath '/tmp/evil'"],
    ["double-quoted value", 'git config core.hooksPath "/tmp/evil"'],
    ["an unclosed quote inside the value", "git config core.hooksPath /tmp/ev'il"],
    ["a later command than the one that unsets it", "git config --unset core.hooksPath; git config core.hooksPath /tmp/evil"],
    ["a later command than an ordinary setting", "git config user.name x; git config core.hooksPath /tmp/evil"],
    ["a command that may be an alias for commit", "git -c core.hooksPath=/tmp/evil ci -m x"],
  ])("%s is refused, naming where it points", (_name, command) => {
    expect(checkBash(command, root)).toEqual(refused("pointing core.hooksPath at /tmp/evil"));
  });

  test.each([
    ["no hooksPath key", "git config /tmp/evil"],
    ["no config verb", "cat core.hooksPath /tmp/x"],
    ["--get", "git config --get core.hooksPath /tmp/evil"],
    ["--get-all", "git config --get-all core.hooksPath /tmp/evil"],
    ["--list", "git config --list core.hooksPath /tmp/evil"],
    ["only flags after the key", "git config core.hooksPath --global"],
    ["unset, which restores git's own .git/hooks", "git config --unset core.hooksPath"],
    ["unset, lowercase key", "git config --unset core.hookspath"],
    // Spelled as a shell reads it: a backslash in an unquoted word is an escape, not a separator.
    ["this repository's own hooks folder", "git config core.hooksPath .git/hooks"],
    // One of the wrong refusals the replay of recorded calls showed.
    ["an empty value for a command that runs no hook", "git -c core.hooksPath= log --oneline -5"],
  ])("%s runs", (_name, command) => {
    expect(checkBash(command, root)).toBeUndefined();
  });
});

describe("hooksPathElsewhere", () => {
  test("empty value is elsewhere", () => {
    expect(hooksPathElsewhere("", root)).toBe(true);
  });

  test("absolute path that exists is ours", () => {
    expect(hooksPathElsewhere(join(root, FX), root)).toBe(false);
  });

  test("resolve crashing on a non-string root lands in the catch: elsewhere", () => {
    expect(hooksPathElsewhere(FX, 42 as unknown as string)).toBe(true);
  });

  test("absolute path that does not exist is elsewhere", () => {
    expect(hooksPathElsewhere(join(root, "no-such-dir"), root)).toBe(true);
  });

  test("a path that exists but is not this repo's .git/hooks, or sits outside the repo, is elsewhere", () => {
    expect(hooksPathElsewhere(EMPTY, root)).toBe(true);
    expect(hooksPathElsewhere(LOOKALIKE, root)).toBe(true);
    expect(hooksPathElsewhere("/dev/null", root)).toBe(true);
  });

  test("relative path resolves against repoRoot, not cwd", () => {
    expect(hooksPathElsewhere(FX, root)).toBe(false);
    expect(hooksPathElsewhere(FX, join(root, EMPTY))).toBe(true);
  });
});

describe("checkBash", () => {
  test.each([
    ["a prefix of the option", "git commit --no-veri -m x", NO_VERIFY],
    ["split quotes", "git commit --no-ver''ify -m x", NO_VERIFY],
    ["a variable the line sets", "x=--no-verify; git commit $x -m y", NO_VERIFY],
    ["what an echo in the line prints", "git commit -m x $(echo --no-ver)ify", NO_VERIFY],
    ["after a computed message", 'git commit -m "$(printf a)" --no-verify', NO_VERIFY],
    ["pull", "git pull --no-verify", NO_VERIFY],
    ["an alias used at once", "git -c alias.c='commit --no-verify' c -m x", NO_VERIFY],
    ["an alias kept for later", "git config alias.c 'commit --no-verify'", NO_VERIFY],
    ["an alias that runs a shell line", "git -c alias.x='!git commit -n' x", COMMIT_N],
    ["a git setting in the environment", "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x", "`GIT_CONFIG_KEY_0`"],
  ])("refuses %s", (_name, command, skip) => {
    expect(checkBash(command, root)).toEqual(refused(skip));
  });

  test.each([
    ["a glob", "git commit -m x --no-ver?fy", RUN_TIME_OPTION],
    ["a brace", "git commit -m x --no-ver{ify,}", RUN_TIME_OPTION],
    ["a variable the line does not set", "git commit $extra -m x", RUN_TIME_OPTION],
    ["another global config", "GIT_CONFIG_GLOBAL=h.cfg git commit -m x", OTHER_SETTINGS],
    ["an included config", "git -c include.path=h.cfg commit -m x", OTHER_SETTINGS],
    ["another git directory", "GIT_DIR=x git commit -m x", OTHER_SETTINGS],
    ["another home", "HOME=. git commit -m x", OTHER_SETTINGS],
    ["--git-dir", "git --git-dir=x commit -m x", OTHER_SETTINGS],
    ["an unclosed quote", "git commit -m 'x", "a command whose quoting or nesting cannot be read"],
  ])("runs with a note what it cannot read: %s", (_name, command, unread) => {
    expect(checkBash(command, root)).toEqual(notedAs(unread));
  });

  test.each([
    ["a message naming -n", 'git commit -m "fix: handle -n flag"'],
    ["a message naming the option", "git commit -m 'docs: never use --no-verify'"],
    ["a heredoc message", "git commit -m \"$(cat <<'EOF'\nfeat: x\n\nUse -n carefully\nEOF\n)\""],
    ["a push of the current branch", 'git push origin "$(git branch --show-current)"'],
    ["a date in the message", 'git commit -m "fix: $(date)"'],
  ])("runs %s without a word", (_name, command) => {
    expect(checkBash(command, root)).toBeUndefined();
  });

  test.each([
    ["--no-verify commit", "git commit --no-verify -m x", NO_VERIFY],
    ["--no-verify push", "git push --no-verify", NO_VERIFY],
    ["--no-verify merge", "git merge --no-verify other", NO_VERIFY],
    ["--no-verify rebase", "git rebase --no-verify main", NO_VERIFY],
    ["--no-verify am", "git am --no-verify patch.diff", NO_VERIFY],
    ["git commit -n", "git commit -n -m x", COMMIT_N],
    ["-n in a group", "git commit -anm x", COMMIT_N],
    ["--no-verify after a message that ends in an option letter", "git commit -mfirst --no-verify", NO_VERIFY],
    ["HUSKY=0", "HUSKY=0 git commit -m x", "`HUSKY`"],
    ["PRE_COMMIT_ALLOW_NO_VERIFY", "PRE_COMMIT_ALLOW_NO_VERIFY=1 git commit -m x", "`PRE_COMMIT_ALLOW_NO_VERIFY`"],
    ["SKIP_HOOKS", "SKIP_HOOKS=1 git push", "`SKIP_HOOKS`"],
    ["rm .git/hooks", "rm -rf .git/hooks", "deleting .git/hooks"],
  ])("refuses %s, naming it and what to do instead", (_name, command, skip) => {
    expect(checkBash(command, null)).toEqual(refused(skip));
  });

  test.each([
    ["an escaped space before # (-n)", "echo a\\ #; git commit -n -m x", COMMIT_N],
    ["an escaped space before # (--no-verify)", "echo a\\ #; git commit --no-verify -m x", NO_VERIFY],
    ["a brace group", "{ git commit -n -m x; }", COMMIT_N],
    ["a negation", "! git commit -n -m x", COMMIT_N],
    ["an if condition", "if git commit -n -m x; then :; fi", COMMIT_N],
    ["a for body", "for i in 1; do git commit -n -m x; done", COMMIT_N],
    ["a while body", "while true; do git commit -n; done", COMMIT_N],
    ["command -p", "command -p git commit -n -m x", COMMIT_N],
    ["env -i", "env -i git commit -n -m x", COMMIT_N],
    ["env -u NAME", "env -u FOO BAR=1 git commit -n -m x", COMMIT_N],
    ["nice -n 5", "nice -n 5 git commit -m x --no-verify", NO_VERIFY],
    ["time", "time git commit -n", COMMIT_N],
    ["time -p", "time -p git push --no-verify", NO_VERIFY],
    ["xargs", "xargs git commit -n", COMMIT_N],
    ["xargs -n 1", "xargs -n 1 git commit -n", COMMIT_N],
    ["sudo -u", "sudo -u x git commit -n", COMMIT_N],
    ["timeout DURATION", "timeout 5 git commit -n", COMMIT_N],
    ["stdbuf", "stdbuf -o L git push --no-verify", NO_VERIFY],
    ["an unknown wrapper", "chronic git commit -n -m x", COMMIT_N],
    ["an unknown wrapper with global options", "ionice -c3 git -C . push --no-verify", NO_VERIFY],
    ["a single-quoted heredoc delimiter glued to #", "cat <<'EOF'#; git commit --no-verify -m x\nbody\nEOF#", NO_VERIFY],
    ["a double-quoted heredoc delimiter glued to #", "cat <<\"EOF\"#; git commit --no-verify -m x\nbody\nEOF#", NO_VERIFY],
    ["an unquoted heredoc delimiter glued to #", "cat <<EOF#; git commit --no-verify -m x\nbody\nEOF#", NO_VERIFY],
    ["a heredoc delimiter glued to # (-n)", "cat <<'EOF'#; git commit -n -m x\nbody\nEOF#", COMMIT_N],
  ])("refuses %s, naming it and what to do instead", (_name, command, skip) => {
    expect(checkBash(command, null)).toEqual(refused(skip));
  });

  // bash, sh and zsh end a comment at its newline even after a backslash: `bash -c $'echo a #\\\necho b'`
  // prints a and b. Outside a comment a backslash joins the lines, unless it is itself escaped.
  test.each([
    ["husky's flag after a comment", "true #\\\nHUSKY=0 git commit -m x", "`HUSKY`"],
    ["an exported flag after a comment", "true #\\\nexport SKIP_HOOKS=1", "`SKIP_HOOKS`"],
    ["the pre-commit flag after a comment", "true #\\\nPRE_COMMIT_ALLOW_NO_VERIFY=1 git commit -m x", "`PRE_COMMIT_ALLOW_NO_VERIFY`"],
    ["a flag after a grep that names it and a comment", "grep -n HUSKY=0 f #\\\nHUSKY=0 git commit -m x", "`HUSKY`"],
    ["the option after a comment", "true #\\\ngit commit --no-verify -m x", NO_VERIFY],
    ["the option after a comment with a CRLF", "true #\\\r\ngit commit --no-verify -m x", NO_VERIFY],
    ["the option after a comment ending in `>`", "true # >\\\ngit commit --no-verify -m x", NO_VERIFY],
    ["a flag after an escaped backslash", "grep HUSKY=0 f \\\\\nHUSKY=0 git commit", "`HUSKY`"],
    ["the option after a heredoc whose closing line is continued", "cat <<EOF\nx\nE\\\nOF\ngit commit --no-verify -m x\nEOF", NO_VERIFY],
    ["a continued line outside a comment", "git commit -m x \\\n--no-verify", NO_VERIFY],
  ])("reads the lines as the shell joins them: %s", (_name, command, skip) => {
    expect(checkBash(command, null)).toEqual(refused(skip));
  });

  // xargs completes argv from stdin, from -I{}, or from a process substitution: a hooked git
  // command may get --no-verify there. wc and a git command without hooks may not.
  test.each([
    ["a pipe into xargs git commit", "printf %s --no-verify | xargs git commit -m sneaky", "git options that arrive through xargs"],
    ["xargs -I{}", "xargs -I{} git commit -m {}", "git options that arrive through xargs"],
    ["stdin from a process substitution", "xargs git commit -m sneaky < <(printf %s --no-verify)", "git options that arrive through xargs"],
    ["xargs -a fed by a process substitution", "xargs -a <(printf %s --no-verify) git commit -m sneaky", "git options that arrive through xargs"],
    ["the subcommand itself on stdin", "printf %s commit | xargs git", "a git command that is only known at run time"],
    ["xargs -I{} supplying the subcommand", "xargs -I{} git {}", "a git command that is only known at run time"],
  ])("runs with a note what xargs may complete: %s", (_name, command, unread) => {
    expect(checkBash(command, null)).toEqual(notedAs(unread));
  });

  test.each([
    ["git ls-files piped to xargs wc", "git ls-files | xargs wc -l"],
    ["xargs git status", "printf %s -- | xargs git status"],
    ["xargs git log -n", "xargs git log -n 5"],
  ])("allows benign xargs: %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });

  test.each([
    ["clean commit", "git commit -m 'test: ok'"],
    ["HUSKY=1", "HUSKY=1 git commit -m 'test: ok'"],
    ["an untracked-files mode that holds an n", "git commit -uno -m 'test: ok'"],
    ["a message attached to -m", "git commit -mnote"],
    ["a merge that skips signatures, not hooks", "git merge --no-verify-signatures topic"],
    ["a quoted #", "echo \"a # b\"; git status"],
    ["a # inside a word", "echo a#b"],
    ["a message with a colon", "git commit -m \"feat: x\""],
    ["an if over a read", "if git diff --quiet; then echo ok; fi"],
    ["env before a test run", "env FOO=1 bun test 2>&1 | tail -3"],
    ["nice before a test run", "nice -n 5 bun test 2>&1 | tail -3"],
    ["a for loop", "for f in *.ts; do echo $f; done"],
    ["git log -n", "git log -n 5"],
    ["a commit message naming -n", "git commit -m \"test: name the -n flag\""],
    ["a commit after a closed heredoc", "cat <<'EOF'\nbody\nEOF\ngit commit -m \"test: x\""],
    ["a heredoc body naming the skip flag", "git commit -F - <<'EOF'\n# not a comment\nnever pass --no-verify\nEOF"],
    ["a comment after a word", "echo a # comment; git commit -n"],
  ])("allows %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });
});

// The commit check still refuses a silenced linter (tests/hygiene.spec.ts); the edit only says so early.
describe("checkContent", () => {
  const silence = (stack: string): GuardResult => ({
    review: true,
    deny: false,
    reason: `integrity.no-suppression: this edit silences a check (${stack}), and the commit check will refuse it. Fix the finding instead.`,
    rule: { id: "linter-silence", name: "linter silence", risk: 0.3 },
  });

  test.each([
    ["line disable", LINE_DISABLE, "typescript"],
    ["block disable", BLOCK_DISABLE, "typescript"],
    ["ts ignore", TS_IGNORE, "typescript"],
    ["ts expect error", TS_EXPECT, "typescript"],
    ["ts nocheck", TS_NOCHECK, "typescript"],
    ["noqa", NOQA, "python"],
    ["nosec", NOSEC, "python"],
    ["nolint next line", NOLINT, "cpp"],
    ["allow-list key", ALLOW_LIST, "config"],
  ])("an edit that adds %s runs with a note", (_name, content, stack) => {
    expect(checkContent(content)).toEqual(silence(stack));
  });

  test("allows the prettier carve-out", () => {
    expect(checkContent("// eslint-disable-next-line prettier/prettier")).toBeUndefined();
  });
});

describe("runNoVerify", () => {
  test.each([
    ["Bash", { command: "git commit --no-verify" }],
    ["PowerShell", { command: "git commit --no-verify" }],
  ])("routes %s to checkBash", (tool, input) => {
    expect(runNoVerify(payload(tool, input), null)).toMatchObject({ deny: true });
  });

  // Known gap M-16 in docs/what-this-misses.md: PowerShell runs whatever follows the `#>` of a
  // `<# … #>` block comment, and this reader takes the rest of the line for a comment. An
  // expected failure that turns red once closed.
  test.failing("known gap M-16, PowerShell refuses --no-verify after a block comment", () => {
    expect(runNoVerify(payload("PowerShell", { command: "<# n #> git commit --no-verify -m x" }), null)).toMatchObject({ deny: true });
  });

  test.each([
    ["array command", { command: [42] }],
    ["empty command", { command: "" }],
    ["non-string command", { command: 42 }],
  ])("Bash %s → undefined", (_name, input) => {
    expect(runNoVerify(payload("Bash", input), null)).toBeUndefined();
  });

  test.each([
    ["Edit new_string", "Edit", { new_string: LINE_DISABLE }],
    ["Write content", "Write", { content: TS_IGNORE }],
    ["NotebookEdit content", "NotebookEdit", { content: NOQA }],
    ["the second of several edits", "MultiEdit", { edits: [{ new_string: "const port = 1;" }, { new_string: NOSEC }] }],
  ])("%s that silences a check is noted", (_name, tool, input) => {
    expect(runNoVerify(payload(tool, input), null)).toMatchObject({ deny: false, rule: { id: "linter-silence" } });
  });

  test.each([
    ["array new_string", { new_string: [LINE_DISABLE] }],
    ["empty new_string", { new_string: "" }],
    ["empty new_string with silencing content", { new_string: "", content: TS_IGNORE }],
    ["no content keys", {}],
  ])("Write %s → undefined", (_name, input) => {
    expect(runNoVerify(payload("Write", input), null)).toBeUndefined();
  });
});

// A command that names a flag sets nothing: most of the recorded wrong refusals were a search
// or a message about the hooks. Only the shell putting it in an environment is a skip.
describe("a flag that switches the hooks off", () => {
  test.each([
    ["grep for the flag", "grep -n 'HUSKY=0' AGENTS.md"],
    ["a quoted phrase that ends in the flag", "grep -rn \"export HUSKY=0\" docs/"],
    ["a grep whose pattern is attached to -e", "grep -eHUSKY=0 AGENTS.md"],
    ["a grep that stops after a count", "grep -m 2 HUSKY=0 f"],
    ["ripgrep for the flag", "rg -n 'HUSKY=0' src/"],
    ["grep at the end of a pipe", "cat docs/troubleshooting.md | grep HUSKY=0"],
    ["git log -S", "git log -S 'PRE_COMMIT_ALLOW_NO_VERIFY' --oneline"],
    ["git log --grep", "git log --grep 'HUSKY=0'"],
    ["a commit message naming it", "git commit -m 'docs: never set HUSKY=0'"],
    ["the flag's other value", "$env:HUSKY = 1; git commit -m 'test: ok'"],
  ])("is only named, and the command runs: %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });

  test.each([
    ["a bare assignment", "HUSKY=0", "`HUSKY`"],
    ["through env", "env HUSKY=0 git commit -m x", "`HUSKY`"],
    ["through sudo", "sudo SKIP_HOOKS=1 git push", "`SKIP_HOOKS`"],
    ["in front of a shell that commits", "HUSKY=0 bash -c 'git commit -m x'", "`HUSKY`"],
    ["in front of a shell that commits from a heredoc", "HUSKY=0 bash <<'EOF'\nnpx cross-env CI=1 git commit -m x\nEOF", "`HUSKY`"],
    ["in front of a wrapper that commits", "HUSKY=0 npx cross-env CI=1 git commit -m x", "`HUSKY`"],
    ["an exported flag", "export HUSKY=0; git commit -m x", "`HUSKY`"],
    ["an assignment exported later", "SKIP_HOOKS=1; export SKIP_HOOKS; git push", "`SKIP_HOOKS`"],
    ["the powershell form", "$env:HUSKY=0; git commit -m x", "`$env:HUSKY`"],
    ["the spaced powershell form", "$env:SKIP_HOOKS = 1; git commit -m x", "`$env:SKIP_HOOKS`"],
    ["the spaced powershell form with a quoted value", "$env:HUSKY = '0'; git commit -m x", "`$env:HUSKY`"],
    ["a second command after a grep on a newline", "grep -n HUSKY=0 AGENTS.md\nHUSKY=0 git commit", "`HUSKY`"],
    ["inside an inline shell program", "bash -c 'HUSKY=0 git commit -m x'", "`HUSKY`"],
    ["a quoted assignment", "'HUSKY=0' git commit -m x", "`HUSKY`"],
    ["through an unknown wrapper", "npx cross-env HUSKY=0 git commit -m x", "`HUSKY`"],
  ])("is refused where the shell sets it: %s", (_name, command, skip) => {
    expect(checkBash(command, null)).toEqual(refused(skip));
  });

  // The stop is a commit or push that skips the checks; an install commits nothing.
  test.each([
    ["an install", "HUSKY=0 npm ci", "`HUSKY` set for a program other than git"],
    ["an install through env", "env HUSKY=0 npm ci && git commit -m x", "`HUSKY` set for a program other than git"],
    ["the pre-commit runner itself", "PRE_COMMIT_ALLOW_NO_VERIFY=1 pre-commit run --all-files", "`PRE_COMMIT_ALLOW_NO_VERIFY` set for a program other than git"],
    ["a shell that does not commit", "HUSKY=0 bash -c 'npm ci'", "`HUSKY` set for a program other than git"],
  ])("runs with a note in front of a program that is not git: %s", (_name, command, unread) => {
    expect(checkBash(command, null)).toEqual(notedAs(unread));
  });
});
