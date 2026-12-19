---
"ai-engineering": patch
---

`ai-eng check run skills.lint --json` now prints an `arcasiles.check-result/v1` record, the shape `conformance.traceability` already writes, instead of a document of its own; the skill and passing counts stay in the human summary. The old JSON shape was never a released contract, so it is replaced outright with no second format, flag or fallback. `skills.lint` also reads the repository licence from `Cargo.toml` (`[package]` or `[workspace.package]`) when `package.json` declares none, and the copied DESIGN.md specification now names its source, version and Apache-2.0 licence.
