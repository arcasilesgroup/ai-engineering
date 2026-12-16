---
"ai-engineering": minor
---

`ai-eng --version` prints the full product name and version, `Arcasiles AI Engineering <version>`, instead of `ai-eng <version>`; a script that matched the old line should match the version number alone. `ai-eng --help --json` prints the whole command tree as one JSON document, in the same shape as `aorc --help --json`: `product`, `binaries`, `version`, the global `flags`, and one entry per command with its `name`, `usage`, `description`, `audience` (`human` or `machine`), `subcommands`, `flags` and `note`. The tree is read from the same entries as `ai-eng --help` and `ai-eng <command> --help`, so the three cannot disagree. `ai-eng --help` without `--json` still prints the menu.
