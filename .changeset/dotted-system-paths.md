---
"ai-engineering": patch
---

The guard now judges a system path the same however it is spelled, so `//etc/hosts` and `/./etc/hosts` are refused like `/etc/hosts`. A `//server/share` path still counts as external.
