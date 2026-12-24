---
"ai-engineering": patch
---

The guard no longer reads a device or a named pipe that a command names. `head -c 16 /dev/urandom` made it read without end, using gigabytes of memory until the host gave up.
