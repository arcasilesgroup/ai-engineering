---
"ai-engineering": patch
---

When `.gitleaksrc.toml` cannot be read, the pre-push check now says the configuration cannot be read and how to fix or remove it, instead of reporting a secret in the unpushed history. `ai-eng doctor` now prints the same gitleaks install line as a refused commit when gitleaks is missing.
