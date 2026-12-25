---
"ai-engineering": patch
---

The suppression check now knows the markers of every stack named in design 10.10 (TypeScript, Python, C++, Rust, Go, C#, Kotlin, Java, Swift, Shell and the existing allow-list key) through one shared table: an edit that adds one gets a note, and the commit hook and a new `ai-eng check run hygiene.diff --base <ref>` CI check refuse added suppression markers and machine-specific home paths one line per finding. Documents are not judged for markers, the Linux home rule judges only the committing person's own home at commit, an active `no-verify` exception in `overrides.toml` turns findings into warnings, and the repository's existing machine paths are replaced with neutral examples.
