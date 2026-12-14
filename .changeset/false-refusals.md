---
"ai-engineering": patch
---

`no-verify` no longer refuses a search for the hook-skipping flag. It matched the flag anywhere on the line, so `grep -n 'HUSKY=0' AGENTS.md` was refused as if it set the flag, and a wrong refusal costs a whole agent turn.

A line passes when it is one plain `grep` whose pattern names the flag and whose only purpose is the search. The accepted options are exactly the read flags this guard models — `-n`, `-i`, `-E`, `-F`, `-w`, `-l`, `-c`, `-r`, `-R`, `-s`, `-q`, `-o`, `-H`, `-h`, and `-A`/`-B`/`-C` with a line count — with the flag in the pattern slot or in an `-e` value, and with no newline, backslash, `#`, `;`, `&`, `$`, `|`, `<`, `>`, backtick, `(`, `)` or braces anywhere on the line. A plain grep that carries an option outside that set (`-v`, `-x`, `--include`, `--color`) is still refused as a use: this change narrows one refusal, and V2 measures whether the rest may pass.

Every command the base guard refused is still refused, except that one plain-grep search: `rg` (including `--pre`), `git grep`, `git log -S`, a commit message, `HUSKY=0 git commit`, `env HUSKY=0 …`, `export SKIP_HOOKS`, `$env:SKIP_HOOKS = 1`, `echo 'export HUSKY=0' >> ~/.config/husky/init.sh`, `cat notes.md | grep HUSKY=0`, `grep … | bat --pager=sh`, `./grep HUSKY=0`. Three gaps are deferred and recorded in `docs/what-this-misses.md`: M-15 (a one-line interpreter reading a governed file stays refused), M-16 (`--no-verify` hidden behind a comment's continuation), and M-17 (`$env:HUSKY = '0'`, which base did not see either) — each pinned in `tests/` by a row that turns red the day its recorded behavior changes.

`self-protect` keeps every deny it has, unchanged from this release's base. Reading a governed file through a one-line interpreter program, such as `python3 -c "import json; json.load(open('~/.claude/settings.json'))"`, is still refused, because matching program text cannot prove that the program only reads. That read is deferred to V2, where it is measured on the real-case corpus before a narrower matcher is considered, and it is recorded as M-15 in `docs/what-this-misses.md`; `cat` and `jq` read the same file today.
