---
"ai-engineering": patch
---

`ai-eng chain` now canonicalizes `--surface` the way `init` and `config` already do, so `--surface copilot`, `--surface copilot-vscode` and `--surface vscode` answer in the copilot dialect — the `permissionDecision` JSON on stdout with exit 0 — instead of falling back to the claude one, where a denial exited 2 and said nothing on stdout, which a host that reads the JSON accepts as permission to proceed.
