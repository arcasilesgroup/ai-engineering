---
"ai-engineering": minor
---

Add the `skills.lint` check (`ai-eng check run skills.lint [--json]`): it validates every `skills/*/SKILL.md` frontmatter, name grammar and 64-character limit, description presence and 1,024-character limit, missing `SKILL.md` files, the 10,000-token body budget and the licence header against the repository's Apache-2.0. Reconcile the 11 skill headers that declared `license: MIT` to `license: Apache-2.0`; third-party attribution in `NOTICE.md` and `THIRD-PARTY-NOTICES.md` is unchanged.
