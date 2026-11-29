---
"ai-engineering": minor
---

`.ai-engineering/overrides.toml` is now the one exception mechanism for every guard that can deny — `self-protect`, `no-verify`, `no-stash`, `policy`, `injection`, `loop`, `spoken-secret`, `checkpoint` and `lease` — not just the loop guard. An entry names one guard by its key, carries a reason, and ends on an `until` date at most 30 days away; an entry without a reason or date, dated further out, naming no guard, or using a wildcard is refused and named by `ai-eng doctor`. A call an exception lets through records `override: [{key, reason, until}]` in its receipt, and the next commit carries a `Governance-Override:` trailer for each exception used since the last commit. A `self-protect` exception never reaches `config.toml`, `overrides.toml`, the git hooks, the surface settings, the machine canon or the secrets gate's files. An entry with no `until` used to keep the loop guard off forever; it is now refused.
