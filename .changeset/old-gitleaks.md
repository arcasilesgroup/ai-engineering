---
"ai-engineering": patch
---

A gitleaks older than 8.19.1 is now named as too old by `ai-eng doctor` and by the refused commit or push, with how to update it. Before, doctor called it present and every commit was refused as if it held a secret. The Linux install hint no longer offers `apt install gitleaks`, because the version in Ubuntu 24.04, Ubuntu 26.04 and Debian 13 is too old.
