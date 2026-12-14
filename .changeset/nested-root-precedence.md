---
"ai-engineering": minor
---

A repository that declares itself is now its own root, even when it sits inside another governed repository: `ai-eng doctor`, the chain and the git floor judge the nearest `config.toml` instead of the outermost one, so a nested governed repository's own surfaces, receipts and hooks are the ones that apply. A checkout with a `.git` and no declaration is still governed by the nearest repository above it — the hole the old rule closed stays closed. `ai-eng init --surface` in a nested governed repository now changes that repository's declaration instead of refusing, and the host repository keeps its bytes. `.github/workflows/platforms.yml` still builds its demo outside the checkout, now because a folder inside the checkout already inherits this repository's policy before `init` writes a declaration of its own.
