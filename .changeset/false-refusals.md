---
"ai-engineering": patch
---

`no-verify` no longer refuses a search for the hook-skipping flag. It matched the flag anywhere on the line, so `grep -n 'HUSKY=0' AGENTS.md` was refused as if it set the flag, and a wrong refusal costs a whole agent turn.

The flag is still judged on the line's own text, exactly as before, so nothing a comment, a continuation or a quoting trick hides can slip past it; one shape is now read as the search it is. A line passes when it is one plain `grep` whose pattern names the flag: read options only (`-n`, `-i`, `-r`, `-e`, `-A 3` and the like), the flag in the pattern slot, and nothing on the line that a shell can execute. Only letters, digits, spaces and `_ . / ' " = : @ , % + ~ * ? [ ] ^ -` may appear, so the grep cannot chain a second command, open a subexpression or hand its pattern onward through bash's `$_`. Everything else that names the flag stays refused: `rg` (including `--pre`), `git grep`, `git log -S`, a commit message, `HUSKY=0 git commit`, `env HUSKY=0 …`, `export SKIP_HOOKS`, `$env:SKIP_HOOKS = 1`, `$env:HUSKY=0`, `grep -r -e SKIP_HOOKS=1; export "$_"; git push`, `echo 'export HUSKY=0' >> ~/.config/husky/init.sh`, `cat notes.md | grep HUSKY=0`, `grep … | bat --pager=sh`, `./grep HUSKY=0`.

`self-protect` keeps every deny it has, unchanged from this release's base. Reading a governed file through a one-line interpreter program, such as `python3 -c "import json; json.load(open('~/.claude/settings.json'))"`, is still refused, because matching program text cannot prove that the program only reads. That read is deferred to V2, where it is measured on the real-case corpus before a narrower matcher is considered, and it is recorded as M-15 in `docs/what-this-misses.md`; `cat` and `jq` read the same file today.
