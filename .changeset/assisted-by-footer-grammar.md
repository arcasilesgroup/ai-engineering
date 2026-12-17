---
"ai-engineering": patch
---

The `commit-msg` hook now validates an `Assisted-by` trailer in the final Conventional Commits footer block: the value must be `<harness>/<model>` with no spaces, the key is case-insensitive, the space after the colon is optional, and `BREAKING CHANGE:`, `token #value`, git comment lines and the scissors/diff section are handled without spawning a child process.
