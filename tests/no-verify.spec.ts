// Kills the survivors of src/guards/no-verify.ts: every branch of the
// hooksPath parser (exact arrays), the elsewhere resolution against a real
// fixture root, both deny reasons verbatim, and the runNoVerify routing and
// crash guards.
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
  hooksPathTargets,
  runNoVerify,
} from "../src/guards/no-verify.ts";
import type { Payload } from "../src/payload.ts";

const hookReason = (target: string) => `this points core.hooksPath at ${target || "nothing"} instead`;
const skipReason = (label: string) => `${label} skips the git hooks`;
const silenceReason = "this silences a check";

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

describe("hooksPathTargets", () => {
  test.each([
    ["inline -c, quoted value", "git -c core.hooksPath='/tmp/evil' commit", ["/tmp/evil"]],
    ["inline -c, bare value", "git -c core.hooksPath=/tmp/evil commit", ["/tmp/evil"]],
    ["multiple inner spaces", "git  config  core.hooksPath  /tmp/evil", ["/tmp/evil"]],
    ["uppercase key", "git config CORE.HOOKSPATH /tmp/evil", ["/tmp/evil"]],
    ["main attack", "git config core.hooksPath /tmp/evil", ["/tmp/evil"]],
    ["-C before the subcommand", "git -C sub config core.hooksPath /tmp/evil", ["/tmp/evil"]],
    ["inline -c, interior quote survives", "git -c core.hooksPath=/tmp/ev'il commit", ["/tmp/ev'il"]],
    ["unset, the safe direction", "git config --unset core.hooksPath", []],
    ["--unset only as a suffix", "git config x--unset core.hooksPath /tmp/evil", ["/tmp/evil"]],
    ["single-quoted value", "git config core.hooksPath '/tmp/evil'", ["/tmp/evil"]],
    ["double-quoted value", 'git config core.hooksPath "/tmp/evil"', ["/tmp/evil"]],
    ["interior quote survives", "git config core.hooksPath /tmp/ev'il", ["/tmp/ev'il"]],
  ])("%s", (_name, command, expected) => {
    expect(hooksPathTargets(command)).toEqual(expected);
  });

  test.each([
    ["no hooksPath key", "git config /tmp/evil"],
    ["no config verb", "cat core.hooksPath /tmp/x"],
    ["--get", "git config --get core.hooksPath /tmp/evil"],
    ["--get-all", "git config --get-all core.hooksPath /tmp/evil"],
    ["--list", "git config --list core.hooksPath /tmp/evil"],
    ["only flags after the key", "git config core.hooksPath --global"],
  ])("%s → no target", (_name, command) => {
    expect(hooksPathTargets(command)).toEqual([]);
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
    expect(checkBash("git commit --no-veri -m x", root)?.deny).toBe(true);
    expect(checkBash("git commit --no-ver''ify -m x", root)?.deny).toBe(true);
    expect(checkBash("GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x", root)?.deny).toBe(true);
    for (const command of [
      "x=--no-verify; git commit $x -m y", "git commit -m x $(echo --no-ver)ify", "git commit -m x --no-ver?fy",
      "git commit -m x --no-ver{ify,}", 'git commit -m "$(printf a)" --no-verify', "GIT_CONFIG_GLOBAL=h.cfg git commit -m x",
      "git -c include.path=h.cfg commit -m x", "git config include.path ../h.cfg", "git pull --no-verify",
      "git -ccore.hooksPath=/x commit -m x", "git -c core.hooksPath commit -m x", "git -c alias.c='commit --no-verify' c -m x",
      "git config alias.c 'commit --no-verify'", "git -c alias.x='!git commit -n' x", "GIT_DIR=x git commit -m x",
      "HOME=. git commit -m x", "git --git-dir=x commit -m x",
    ]) {
      expect(checkBash(command, root)?.deny, command).toBe(true);
    }
    for (const command of [
      'git commit -m "fix: handle -n flag"', "git commit -m 'docs: never use --no-verify'",
      "git commit -m \"$(cat <<'EOF'\nfeat: x\n\nUse -n carefully\nEOF\n)\"", 'git push origin "$(git branch --show-current)"',
      "git log -n 5", 'git commit -m "fix: $(date)"',
    ]) {
      expect(checkBash(command, root), command).toBeUndefined();
    }
  });

  test("relative path resolves against repoRoot, not cwd", () => {
    expect(hooksPathElsewhere(FX, root)).toBe(false);
    expect(hooksPathElsewhere(FX, join(root, EMPTY))).toBe(true);
  });
});

describe("checkBash", () => {
  test("denies an absolute hooksPath target, and the reason names it", () => {
    const result = checkBash("git config core.hooksPath /tmp/evil", root);
    expect(result?.deny).toBe(true);
    if (result?.deny) expect(result.reason).toInclude(hookReason("/tmp/evil"));
  });

  test("allows the safe direction: --unset restores git's default .git/hooks, where the floor lives", () => {
    expect(checkBash("git config --unset core.hooksPath", root)).toBeUndefined();
    expect(checkBash("git config --unset core.hookspath", root)).toBeUndefined();
  });

  test("still denies the set-or-change direction on the same command line", () => {
    const result = checkBash("git config --unset core.hooksPath; git config core.hooksPath /tmp/evil", root);
    expect(result?.deny).toBe(true);
  });

  test("denies an inline -c target", () => {
    const result = checkBash("git -c core.hooksPath=/tmp/evil commit", null);
    expect(result?.deny).toBe(true);
    if (result?.deny) expect(result.reason).toInclude(hookReason("/tmp/evil"));
  });

  test("allows a target that exists under repoRoot", () => {
    // Spelled as a shell reads it: a backslash in an unquoted word is an escape, not a separator.
    expect(checkBash("git config core.hooksPath .git/hooks", root)).toBeUndefined();
  });

  test("a silence is denied only when a write puts it in a file this repository governs", () => {
    const scratch = join(tmpdir(), "noverify-report.txt");
    // The bytes a redirect or tee lands are the command's output; naming a token is not writing it.
    for (const command of [
      `git log --oneline -S "${TS_IGNORE}" > ${scratch}`,
      `rg ${NOLINT} src/ > ${scratch}`,
      `gh pr create --body "explains ${TS_IGNORE}" > ${scratch}`,
      `git commit -m "docs: explain ${TS_IGNORE}" 2>&1 | tee commit.log`,
      `rg '${TS_IGNORE}' src/ > notes.txt`,
    ]) {
      expect(checkBash(command, root), command).toBeUndefined();
    }
    // Writing the token itself into a source file is still the silenced check.
    for (const command of [
      `echo '// ${NOLINT}' > src/a.ts`,
      `printf '%s\\n' '// ${TS_IGNORE}' >> src/a.ts`,
      `printf '%s%s\\n' '@ts-' 'ignore' > src/a.ts`,
      `printf '%s-%s\\n' '@ts' 'ignore' > src/a.ts`,
      `cat <<< '// ${TS_IGNORE}' > src/a.ts`,
      `tee src/a.ts <<< '// ${TS_IGNORE}'`,
      `sed -i 's/x/${TS_IGNORE}/' src/a.ts`,
      `sed -i.bak 's/x/${TS_IGNORE}/' src/a.ts`,
      `perl -pi -e 's/x/${TS_IGNORE}/' src/a.ts`,
      `awk -i inplace '{print "// ${TS_IGNORE}"}' src/a.ts`,
      `echo '// ${TS_IGNORE}' | tee src/a.ts`,
      `echo '// ${TS_IGNORE}' | cat > src/a.ts`,
      `printf '%s\\n' '// ${TS_IGNORE}' | sed s/x/y/ > src/a.ts`,
      `echo '// ${TS_IGNORE}' | tee /tmp/noverify-tee.txt > src/a.ts`,
      `echo '// ${TS_IGNORE}' > a.ts`,
    ]) {
      expect(checkBash(command, root)?.deny, command).toBe(true);
    }
    // A rewrite that puts nothing new in the file, or writes elsewhere, still passes.
    for (const command of [
      `sed -i 's/x/y/' src/a.ts`,
      `sed -i 's/x/${TS_IGNORE}/' ${scratch}`,
      `cat <<< '// ${TS_IGNORE}' > ${scratch}`,
      `echo '// ${TS_IGNORE}' | cat`,
      `echo '// ${TS_IGNORE}' | cat > ${scratch}`,
      `echo '// ${TS_IGNORE}'; cat > src/a.ts`,
    ]) {
      expect(checkBash(command, root), command).toBeUndefined();
    }
  });

  // The same rule, spelled for Windows, where the shell's own escaping eats the separators of
  // `C:\dir\file` and a drive letter joined onto the repository makes a temp write look
  // governed. Both sides: the silence inside this repository is still denied.
  test("a Windows root is judged by its drive, not by joining the target onto it", () => {
    const winRoot = "C:\\Users\\runner\\AppData\\Local\\Temp\\noverify-win";
    const winScratch = "C:\\Users\\runner\\AppData\\Local\\Temp\\noverify-report.txt";
    for (const target of [
      "src/a.ts",
      "src\\a.ts",
      `${winRoot}\\src\\a.ts`,
      `"${winRoot}\\src\\a.ts"`,
    ]) {
      expect(checkBash(`sed -i 's/x/${TS_IGNORE}/' ${target}`, winRoot)?.deny, target).toBe(true);
    }
    for (const target of [
      winScratch,
      `"${winScratch}"`,
      "C:\\Users\\runner\\source\\repos\\other\\src\\a.ts",
      "D:\\other\\repo\\src\\a.ts",
    ]) {
      expect(checkBash(`sed -i 's/x/${TS_IGNORE}/' ${target}`, winRoot), target).toBeUndefined();
    }
  });

  test.each([
    ["--no-verify commit", "git commit --no-verify -m x", "--no-verify"],
    ["--no-verify push", "git push --no-verify", "--no-verify"],
    ["--no-verify merge", "git merge --no-verify other", "--no-verify"],
    ["--no-verify rebase", "git rebase --no-verify main", "--no-verify"],
    ["--no-verify am", "git am --no-verify patch.diff", "--no-verify"],
    ["git commit -n", "git commit -n -m x", "git commit -n"],
    ["HUSKY=0", "HUSKY=0 git commit -m x", "an environment flag"],
    ["PRE_COMMIT_ALLOW_NO_VERIFY", "PRE_COMMIT_ALLOW_NO_VERIFY=1 git commit -m x", "an environment flag"],
    ["SKIP_HOOKS", "SKIP_HOOKS=1 git push", "an environment flag"],
    ["rm .git/hooks", "rm -rf .git/hooks", "deleting .git/hooks"],
  ])("denies %s, reason verbatim", (_name, command, label) => {
    expect(checkBash(command, null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason(label)) });
  });

  test.each([
    ["an escaped space before # (-n)", "echo a\\ #; git commit -n -m x", "git commit -n"],
    ["an escaped space before # (--no-verify)", "echo a\\ #; git commit --no-verify -m x", "--no-verify"],
    ["a brace group", "{ git commit -n -m x; }", "git commit -n"],
    ["a negation", "! git commit -n -m x", "git commit -n"],
    ["an if condition", "if git commit -n -m x; then :; fi", "git commit -n"],
    ["a for body", "for i in 1; do git commit -n -m x; done", "git commit -n"],
    ["a while body", "while true; do git commit -n; done", "git commit -n"],
    ["command -p", "command -p git commit -n -m x", "git commit -n"],
    ["env -i", "env -i git commit -n -m x", "git commit -n"],
    ["env -u NAME", "env -u FOO BAR=1 git commit -n -m x", "git commit -n"],
    ["nice -n 5", "nice -n 5 git commit -m x --no-verify", "--no-verify"],
    ["time", "time git commit -n", "git commit -n"],
    ["time -p", "time -p git push --no-verify", "--no-verify"],
    ["xargs", "xargs git commit -n", "git commit -n"],
    ["xargs -n 1", "xargs -n 1 git commit -n", "git commit -n"],
    ["sudo -u", "sudo -u x git commit -n", "git commit -n"],
    ["timeout DURATION", "timeout 5 git commit -n", "git commit -n"],
    ["stdbuf", "stdbuf -o L git push --no-verify", "--no-verify"],
    ["an unknown wrapper", "chronic git commit -n -m x", "git commit -n"],
    ["an unknown wrapper with global options", "ionice -c3 git -C . push --no-verify", "--no-verify"],
    ["a single-quoted heredoc delimiter glued to #", "cat <<'EOF'#; git commit --no-verify -m x\nbody\nEOF#", "--no-verify"],
    ["a double-quoted heredoc delimiter glued to #", "cat <<\"EOF\"#; git commit --no-verify -m x\nbody\nEOF#", "--no-verify"],
    ["an unquoted heredoc delimiter glued to #", "cat <<EOF#; git commit --no-verify -m x\nbody\nEOF#", "--no-verify"],
    ["a heredoc delimiter glued to # (-n)", "cat <<'EOF'#; git commit -n -m x\nbody\nEOF#", "git commit -n"],
  ])("denies %s, reason verbatim", (_name, command, label) => {
    expect(checkBash(command, null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason(label)) });
  });

  // bash, sh and zsh end a comment at its newline even after a backslash: `bash -c $'echo a #\\\necho b'`
  // prints a and b. The line after `#\` runs, so it is judged for the environment flags; a `--no-verify`
  // there stays a known gap (M-16). Outside a comment the backslash still joins.
  test.each([
    ["husky's flag", "true #\\\nHUSKY=0 git commit -m x", "an environment flag"],
    ["an exported flag", "true #\\\nexport SKIP_HOOKS=1", "an environment flag"],
    ["the pre-commit flag", "true #\\\nPRE_COMMIT_ALLOW_NO_VERIFY=1 pre-commit run", "an environment flag"],
    ["husky's own init file", "true #\\\necho export HUSKY=0 >> ~/.config/husky/init.sh", "an environment flag"],
    ["a grep that only seems whole", "grep -n HUSKY=0 f #\\\nHUSKY=0 git commit -m x", "an environment flag"],
    ["husky's flag after a comment ending in `>`", "true # >\\\nHUSKY=0 git commit -m x", "an environment flag"],
    ["a flag after a grep ending in an escaped backslash", "grep HUSKY=0 f \\\\\nHUSKY=0 git commit", "an environment flag"],
    ["a push after a grep ending in an escaped backslash", "grep HUSKY=0 f \\\\\nHUSKY=0 git push origin feat", "an environment flag"],
    ["--no-verify after a heredoc whose closing line is continued", "cat <<EOF\nx\nE\\\nOF\ngit commit --no-verify -m x\nEOF", "--no-verify"],
    ["a continued line outside a comment", "git commit -m x \\\n--no-verify", "--no-verify"],
  ])("judges the line a backslash continues or a comment ends: %s", (_name, command, label) => {
    expect(checkBash(command, null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason(label)) });
  });

  // Known gaps, open on base too and recorded as M-16 in docs/what-this-misses.md. Each row asserts
  // the deny as an expected failure, so the row turns red the day its gap closes.
  for (const [name, command] of [
    ["--no-verify after a comment's continuation", "true #\\\ngit commit --no-verify -m x"],
    ["--no-verify after a CRLF continuation in a comment", "true #\\\r\ngit commit --no-verify -m x"],
    ["--no-verify after a comment ending in `>`", "true # >\\\ngit commit --no-verify -m x"],
    ["--no-verify after a comment ending in `2>`", "true # 2>\\\ngit commit --no-verify -m x"],
    ["--no-verify after a comment ending in `&>`", "true # &>\\\ngit commit --no-verify -m x"],
  ]) {
    test.failing(`known gap M-16, denies: ${name}`, () => {
      expect(checkBash(command!, null)).toMatchObject({ deny: true });
    });
  }

  // xargs completes argv from stdin, from -I{}, or from a process substitution.
  // A hooked git command hides --no-verify there. wc and a non-hooked git
  // subcommand do not: those rows stay allowed so a later change cannot ban xargs outright.
  test.each([
    ["a pipe into xargs git commit", "printf %s --no-verify | xargs git commit -m sneaky"],
    ["xargs -I{}", "xargs -I{} git commit -m {}"],
    ["xargs -I {}", "xargs -I {} git commit -m {}"],
    ["stdin from a process substitution", "xargs git commit -m sneaky < <(printf %s --no-verify)"],
    ["xargs -a fed by a process substitution", "xargs -a <(printf %s --no-verify) git commit -m sneaky"],
    ["the subcommand itself on stdin", "printf %s commit | xargs git"],
    ["xargs -I{} supplying the subcommand", "xargs -I{} git {}"],
  ])("denies %s when xargs can supply the arguments", (_name, command) => {
    expect(checkBash(command, null)).toMatchObject({
      deny: true,
      reason: expect.stringContaining(skipReason("xargs completing git arguments from stdin")),
    });
  });

  test.each([
    ["git ls-files piped to xargs wc", "git ls-files | xargs wc -l"],
    ["xargs git status", "printf %s -- | xargs git status"],
    ["xargs git log -n", "xargs git log -n 5"],
  ])("allows benign xargs: %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });

  test.each([
    ["clean commit", "git commit -m ok"],
    ["HUSKY=1", "HUSKY=1 git commit -m ok"],
    ["a quoted #", "echo \"a # b\"; git status"],
    ["a # inside a word", "echo a#b"],
    ["a message with a colon", "git commit -m \"feat: x\""],
    ["an if over a read", "if git diff --quiet; then echo ok; fi"],
    ["env before a test run", "env FOO=1 bun test 2>&1 | tail -3"],
    ["nice before a test run", "nice -n 5 bun test 2>&1 | tail -3"],
    ["a for loop", "for f in *.ts; do echo $f; done"],
    ["git log -n", "git log -n 5"],
    ["a commit message naming -n", "git commit -m \"git commit -n is denied\""],
    ["a commit after a closed heredoc", "cat <<'EOF'\nbody\nEOF\ngit commit -m \"x\""],
    ["a heredoc body naming the skip flag", "git commit -F - <<'EOF'\n# not a comment\nnever pass --no-verify\nEOF"],
    ["a comment after a word", "echo a # comment; git commit -n"],
  ])("allows %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });
});

describe("checkContent", () => {
  test.each([
    ["line disable", LINE_DISABLE],
    ["block disable", BLOCK_DISABLE],
    ["ts ignore", TS_IGNORE],
    ["ts expect error", TS_EXPECT],
    ["ts nocheck", TS_NOCHECK],
    ["noqa", NOQA],
    ["nosec", NOSEC],
    ["nolint next line", NOLINT],
    ["allow-list key", ALLOW_LIST],
  ])("silences %s, reason verbatim", (_name, content) => {
    expect(checkContent(content)).toMatchObject({ deny: true, reason: expect.stringContaining(silenceReason) });
  });

  test("never prints the override recipe, nor claims none exists: a person grants exceptions, not the model", () => {
    const result = checkContent(LINE_DISABLE);
    expect(result?.deny).toBe(true);
    if (result?.deny) {
      expect(result.reason).not.toContain("No override");
      expect(result.reason).not.toContain("overrides.toml");
    }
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

  // PowerShell runs whatever follows the `#>` of a `<# … #>` block comment; bash rejects `<#`
  // as a syntax error, so the line is judged by its raw text, not as a comment.
  test.each([
    ["a flag after a block comment", "<# n #> $env:HUSKY=0; git commit -m x", "an environment flag"],
    ["a flag after a command and a block comment", "git status <# n #>; $env:HUSKY=0; git commit -m x", "an environment flag"],
  ])("PowerShell: denies %s", (_name, command, label) => {
    expect(runNoVerify(payload("PowerShell", { command }), null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason(label)) });
  });

  // Known gap, open on base too and recorded as M-16: an expected failure that turns red once closed.
  test.failing("known gap M-16, PowerShell denies --no-verify after a block comment", () => {
    expect(runNoVerify(payload("PowerShell", { command: "<# n #> git commit --no-verify -m x" }), null)).toMatchObject({ deny: true });
  });

  test.each([
    ["array command", { command: [42] }],
    ["empty command", { command: "" }],
    ["non-string command", { command: 42 }],
  ])("Bash %s → undefined", (_name, input) => {
    expect(runNoVerify(payload("Bash", input), null)).toBeUndefined();
  });

  test("Edit new_string deny", () => {
    expect(runNoVerify(payload("Edit", { new_string: LINE_DISABLE }), null)).toMatchObject({ deny: true });
  });

  test("Write content fallback deny", () => {
    expect(runNoVerify(payload("Write", { content: TS_IGNORE }), null)).toMatchObject({ deny: true });
  });

  test("NotebookEdit content deny", () => {
    expect(runNoVerify(payload("NotebookEdit", { content: NOQA }), null)).toMatchObject({ deny: true });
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

// A plain grep whose pattern names a flag searches for the text; it sets nothing. Judged as a
// use, that read costs the agent a whole turn. Every other program that names a flag stays a
// use, because rg, git and a shell can each run or write what they are handed.
describe("an environment flag named by a plain grep is a search", () => {
  test.each([
    ["grep for the flag", "grep -n 'HUSKY=0' AGENTS.md"],
    ["a grep over several files with read flags", "grep -rn 'SKIP_HOOKS' src/"],
    ["a quoted phrase that ends in the flag", "grep -rn \"export HUSKY=0\" docs/"],
    ["a quoted phrase that names the flag second", "grep -n 'set SKIP_HOOKS' README.md"],
    ["a quoted command line that ends in the flag", "grep -rn 'git commit HUSKY=0' docs"],
    ["a grep whose pattern is attached to -e", "grep -eHUSKY=0 AGENTS.md"],
    ["a grep whose pattern follows --regexp", "grep --regexp 'HUSKY=0' AGENTS.md"],
    ["a grep whose pattern is attached to --regexp", "grep --regexp=HUSKY=0 f"],
    ["a grep that stops after a count, long spelling", "grep --max-count=2 HUSKY=0 f"],
    ["a grep that stops after a count, short spelling", "grep -m 2 HUSKY=0 f"],
    ["a grep that prints context lines, long spelling", "grep --after-context 3 HUSKY=0 f"],
    ["a grep whose path carries a Spanish letter", "grep -n HUSKY=0 año.md"],
    ["a recursive grep into a Spanish folder", "grep -rn SKIP_HOOKS src/año/"],
    ["a grep whose path carries an inverted exclamation", "grep -n HUSKY=0 nota¡.md"],
    ["a grep whose pattern ends in an exclamation", "grep -n 'HUSKY=0!' f"],
    ["a grep whose arguments are tab separated", "grep -n HUSKY=0 f\tg"],
    ["a grep whose line ends with a newline", "grep -n HUSKY=0 AGENTS.md\n"],
    ["a grep whose line ends with a CRLF", "grep -rn 'SKIP_HOOKS' src/\r\n"],
  ])("allows it: %s", (_name, command) => {
    expect(checkBash(command, null)).toBeUndefined();
  });

  test.each([
    ["ripgrep for the flag", "rg -n 'HUSKY=0' src/"],
    ["ripgrep running a preprocessor", "rg --pre 'env HUSKY=0 git commit -m x' HUSKY ."],
    ["ripgrep running a joined preprocessor", "rg --pre='env SKIP_HOOKS=1 git push' x"],
    ["git log -S", "git log -S 'PRE_COMMIT_ALLOW_NO_VERIFY' --oneline"],
    ["git log --grep", "git log --grep 'HUSKY=0'"],
    ["git log writing a file", "git log -1 --format='export HUSKY=0' --output=init.sh"],
    ["a commit message naming it", "git commit -m 'docs: never set HUSKY=0'"],
    ["grep with the flag outside its pattern", "grep -e x HUSKY=0"],
    ["grep continuing into a second command on a newline", "grep -n HUSKY=0 AGENTS.md\nHUSKY=0 git commit"],
    ["grep reading its patterns from a file", "grep --file=patterns HUSKY=0 f"],
    ["grep reading its patterns from a file by short flag", "grep -f patterns.txt HUSKY=0"],
    ["grep with an option outside the read flags", "grep --include='*.md' HUSKY=0 ."],
    ["grep inverting the match", "grep -v HUSKY=0 f"],
    ["grep forcing a color", "grep -rn --color=never HUSKY=0 ."],
    ["grep labelling its output", "grep --label=x -H HUSKY=0 f"],
    ["grep writing its matches to a file", "grep -h HUSKY=0 AGENTS.md > .env"],
    ["grep piped into a shell", "grep -h HUSKY=0 AGENTS.md | sh"],
    ["grep piped into a writer", "grep -h HUSKY=0 AGENTS.md | tee .env"],
    ["grep piped into a reader whose pager is a shell", "grep 'HUSKY=0 git commit -m x' notes.txt | bat --style=plain --paging=always --pager=sh"],
    ["grep piped into a reader with a pager", "grep 'HUSKY=0 git commit -m x' notes.txt | bat --pager=sh"],
    ["grep at the end of a pipe", "cat docs/troubleshooting.md | grep HUSKY=0"],
    ["a program named grep in the working folder", "./grep HUSKY=0"],
    ["a program named grep at another path", "/tmp/x/grep -n HUSKY=0 f"],
    ["an upper-case spelling of grep", "GREP HUSKY=0 f"],
    ["grep inside a substitution", "env $(grep -o HUSKY=0 AGENTS.md) git commit -m x"],
    ["a grep whose last argument an export reuses", "grep -r -e SKIP_HOOKS=1; export \"$_\"; git push origin feat"],
    ["a grep whose last argument a list reuses", "grep -r HUSKY=0 && export \"$_\" && git push"],
    ["a grep whose last argument eval runs", "grep -r -e 'SKIP_HOOKS=1 git push'; eval \"$_\""],
    ["a grep whose last argument bash -c runs", "grep -r -e 'SKIP_HOOKS=1 git push'; bash -c \"$_\""],
    ["a grep around a PowerShell call that sets the flag", "grep -e ([Environment]::SetEnvironmentVariable('SKIP_HOOKS','1')) (git push origin feat)"],
    ["a grep around a PowerShell subexpression", "grep SKIP_HOOKS (git push origin feat)"],
    ["a grep around a PowerShell array subexpression", "grep -e 'SKIP_HOOKS' @(git push origin feat)"],
    ["a grep whose pattern holds a regex group", "grep -E '(HUSKY=0|x)' AGENTS.md"],
    ["a grep whose file argument spells the flag in split quotes", "grep x 'HUSK''Y=0'"],
  ])("denies every other program that names it: %s", (_name, command) => {
    expect(checkBash(command, null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason("an environment flag")) });
  });

  // Known gap, open on base too and recorded as M-17: husky's disable value with spaces or quotes
  // around the `=`. Expected failures that turn red once the flag test sees these spellings.
  for (const command of ["$env:HUSKY = 0; git commit -m x", "$env:HUSKY = '0'; git commit -m x"]) {
    test.failing(`known gap M-17, denies: ${command}`, () => {
      expect(checkBash(command, null)).toMatchObject({ deny: true });
    });
  }

  test.each([
    ["a bare assignment", "HUSKY=0"],
    ["before git", "HUSKY=0 git commit -m x"],
    ["through env", "env HUSKY=0 git commit -m x"],
    ["through sudo", "sudo SKIP_HOOKS=1 git push"],
    ["the pre-commit flag", "PRE_COMMIT_ALLOW_NO_VERIFY=1 pre-commit run --all-files"],
    ["an exported flag", "export HUSKY=0; git commit -m x"],
    ["the powershell form", "$env:HUSKY=0; git commit -m x"],
    ["the spaced powershell form", "$env:SKIP_HOOKS = 1; git commit -m x"],
    ["the spaced powershell form with a quoted value", "$env:PRE_COMMIT_ALLOW_NO_VERIFY = '1'; git commit -m x"],
    ["a flag set by printf -v and exported bare", "printf -v SKIP_HOOKS 1; export SKIP_HOOKS; git push"],
    ["a flag set by read and exported bare", "read SKIP_HOOKS <<< 1; export SKIP_HOOKS; git push"],
    ["husky's own init file", "echo 'export HUSKY=0' >> ~/.config/husky/init.sh"],
    ["the init file through tee", "echo 'HUSKY=0' | tee -a ~/.config/husky/init.sh"],
    ["a shell startup file", "echo 'export SKIP_HOOKS=1' >> ~/.zshenv"],
    ["a dotenv the shell sources", "printf HUSKY=0 > .env; set -a; . ./.env; git commit -m x"],
    ["a flag fed through xargs to env", "echo HUSKY=0 | xargs -I{} env {} git commit -m x"],
    ["a here-string fed through xargs to env", "cat <<< HUSKY=0 | xargs -I{} env {} git commit -m x"],
    ["a flag exported bare", "export SKIP_HOOKS; git push"],
    ["a search with the flag in its own environment", "HUSKY=0 grep -n x AGENTS.md"],
    ["git grep running a pager command", "git grep -O'env HUSKY=0 git commit -m x' HUSKY"],
    ["git grep running a long-form pager command", "git grep --open-files-in-pager='env HUSKY=0 git push' x"],
    ["inside an inline shell program", "bash -c 'HUSKY=0 git commit -m x'"],
    ["a quoted assignment", "'HUSKY=0' git commit -m x"],
  ])("denies the flag where the shell sets it: %s", (_name, command) => {
    expect(checkBash(command, null)).toMatchObject({ deny: true, reason: expect.stringContaining(skipReason("an environment flag")) });
  });
});
