---
"ai-engineering": patch
---

The release check now compares the committed blocking-rule list with its copy at the base commit and fails a changeset below major when the release adds a blocking rule; a test keeps that list equal to the blocking ids of the pinned `@arcasiles/engineering-rules` package.
