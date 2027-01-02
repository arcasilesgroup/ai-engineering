---
"ai-engineering": patch
---

The main-branch guard now reads git's abbreviated push options, so a force push to main spelled `--force-w` or `--mirr` is refused like the full spelling, and a cancelled force runs.
