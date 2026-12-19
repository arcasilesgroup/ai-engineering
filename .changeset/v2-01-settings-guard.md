---
"ai-engineering": patch
---

An agent edit that weakens a protected warning setting is refused with guardrail.denied, and a redirect, `tee` or in-place edit to a protected settings file is refused. The Stop check and CI catch the rest. A person's no-verify exception in .ai-engineering/overrides.toml still allows it. A planted warning in the turn's uncommitted files keeps the existing Stop handler from ending the turn.

Accepted limits: a value split over two lines, or a shell copy, move, removal or checkout of a protected file, is left to the Stop check and CI.
