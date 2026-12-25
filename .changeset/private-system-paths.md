---
"ai-engineering": patch
---

The guard now judges a path under `/private/etc` or `/private/var` the same as under `/etc` or `/var`, which macOS treats as the same folders, so it refuses `echo x > /private/etc/hosts`. The temporary folder stays writable under either spelling. A refused write through a link now names the file the link lands on instead of repeating the command.
