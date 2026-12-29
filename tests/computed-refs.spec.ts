// A branch, commit or range that a command computes is ordinary git, and passes without a
// word. A computed word that could reach git as `--no-verify` runs with a note: the guard
// recognised nothing. The flag is assembled so this file passes the guard.
import { describe, expect, test } from "bun:test";
import { checkBash } from "../src/guards/no-verify.ts";

const NV = "--no-" + "verify";
const isAllowed = (command: string) => expect(checkBash(command, null), command).toBeUndefined();
const isNoted = (command: string) => expect(checkBash(command, null), command).toMatchObject({ deny: false, rule: { id: "unreadable-command" } });

describe("a computed branch, commit or range", () => {
  test("passes where it names what git works on", () => {
    for (const command of [
      "git merge $branch", 'git merge "$branch"', "git merge --no-ff ${branch}", 'git rebase "$base"',
      'git rebase --onto "$base" "$old"', 'git push origin "$branch"', 'git push -u origin "$branch"',
      'git pull origin "$branch"', 'git merge "origin/$branch"', 'git rebase "HEAD~$count"', 'git merge "$base..$head"',
      'git cherry-pick "$sha"', 'git cherry-pick -x "$sha"', "git cherry-pick $first..$last", 'git cherry-pick -- "$sha"',
      'git revert "$sha"', "git cherry-pick $(cat picks.txt)", 'git commit -m "test: ok" -- "$path"', 'git merge -- "$branch"',
      'base=$(git merge-base main HEAD); git rebase "$base"', 'git rebase "$(git merge-base main HEAD)"',
      'branch=feat/a; git push origin "$branch"', 'for branch in feat/a feat/b; do git merge "$branch"; done',
      'sha=$(git rev-parse HEAD) && git cherry-pick "$sha"', 'for b in $(git branch --format="%(refname:short)"); do git merge "$b"; done',
      'git rebase -x "bun test" "$base"', 'git commit --all -m "test: ok" -- "$path"', 'git commit --all -- "$path"',
      `x=a; x+=${NV}; git merge $x`, 'git am --signoff -- "$patch"', 'git merge "$(git rev-parse --verify HEAD 2>/dev/null)"',
    ]) isAllowed(command);
  });

  test("is refused where the line itself spells the value", () => {
    for (const command of [
      `x=${NV}; git merge $x`, `x="${NV}"; git rebase "$x" main`, `export x=${NV}; git push origin "$x"`,
      `x=$(printf -- ${NV}); git merge "$x"`, `printf -v x -- ${NV}; git merge "$x"`, `printf -vx -- ${NV}; git merge "$x"`,
      'git push -o -- "$x" --no-veri' + "fy",
    ]) expect(checkBash(command, null), command).toMatchObject({ deny: true });
  });

  test("runs with a note where it could be an option that skips the hooks", () => {
    for (const command of [
      `for x in main ${NV}; do git merge $x; done`, `x=(${NV}); git merge $x`, `x=; git merge \${x:=${NV}}`,
      `echo \${x:=${NV}}; git merge $x`, `set -- ${NV}; git merge "$@"`, `set -- ${NV}; git push $1`,
      `x="main ${NV}"; git merge $x`, `read x <<< ${NV}; git merge "$x"`, `IFS=,; git merge $x`,
      `x=$(git rev-parse ${NV}); git merge "$x"`, `git commit $(git rev-parse ${NV}) -m x`, "git commit $(git rev-parse -n) -m x",
      "git merge --$flag main", "git merge -$flag main", "git merge ${x}--no-ver" + "ify main", "git push origin main$extra*",
      "git merge {a,$b}", "git merge $(cat flags)", 'git merge "${flags[@]}"', "git push --repo=$repo",
      "git commit $flag -m x", "git commit -m x $path", "git am $patch",
      'git cherry-pick "$sha" && git commit $flag', 'git commit -m -- "$x"',
      `for a in b; do for x in ${NV}; do git merge $x; done; done`, `while read x; do git merge $x; done < flags`,
      `x[0]=${NV}; git merge $x`,
      `git merge $(git branch --format=${NV})`, `git merge $(git rev-parse --default=${NV})`,
      `git merge $(git branch --show-current | sed s/main/${NV}/)`, `b=$(git rev-parse HEAD; echo ${NV}); git merge "$b"`,
      'git rebase -x "$command" main', 'git rebase --exec "$command" main',
    ]) isNoted(command);
  });

  test("the note says what could not be read", () => {
    expect(checkBash("git merge $(cat branch.txt)", null)).toMatchObject({
      reason: "this command ran with an option that is only known at run time, so nothing here can say whether it skips the git hooks.",
    });
  });
});
