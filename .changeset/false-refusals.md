---
"ai-engineering": patch
---

`no-verify` no longer refuses a search for the hook-skipping flag. It matched the flag anywhere on the line, so `grep -n 'HUSKY=0' AGENTS.md` was refused as if it set the flag. A plain `grep` may now name the flag as the pattern it searches for, when it is the whole line: read options only (`-n`, `-i`, `-r`, `-e`, `-A 3` and the like), no pipe, no redirect, no substitution. Every other program, pipe, redirect and assignment that names the flag stays refused: `rg`, `git grep`, `git log -S`, a commit message, `HUSKY=0 git commit`, `export SKIP_HOOKS`, `$env:SKIP_HOOKS = 1`, `echo 'export HUSKY=0' >> ~/.config/husky/init.sh`, `cat notes.md | grep HUSKY=0`, and `grep … | bat --pager=sh`. A line whose shell cannot be read keeps the old pattern.

`self-protect` keeps every deny it had. Reading a governed file through a one-line interpreter program, such as `python3 -c "import json; json.load(open('~/.claude/settings.json'))"`, is still refused, because matching program text cannot prove that the program only reads. That read is deferred to V2, where it is measured on the real-case corpus before a narrower matcher is considered, and is recorded as M-15 in `docs/what-this-misses.md`; `cat` and `jq` read the same file today.
