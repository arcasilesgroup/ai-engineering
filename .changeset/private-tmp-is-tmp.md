---
"ai-engineering": patch
---

The guard now judges a path under `/private/tmp` the same as the same path under `/tmp`, which macOS treats as one folder. It no longer refuses `mkdir -p /private/tmp/secret-demo` as a system or sensitive path.
