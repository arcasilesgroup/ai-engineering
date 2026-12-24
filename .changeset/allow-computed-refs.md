---
"ai-engineering": patch
---

The guard no longer refuses `git merge`, `git rebase`, `git push`, `git pull`, `git cherry-pick` or `git revert` because a branch, commit or range is in a variable. A variable the same command line fills with something that could reach git as `--no-verify` is still refused, and the message now says to write the value out. A variable filled before that line is taken as a ref.
