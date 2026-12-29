# THIRD-PARTY-NOTICES.md

ai-engineering integrates the methods of third-party projects verbatim.
Their licenses and provenance are listed in NOTICE.md; the content itself travels
inside `skills/ai-*/` with each source preserved byte-for-byte.

Bundled third-party content:
- LeafyGreen UI (mongodb/leafygreen-ui) — Apache-2.0 — © MongoDB, Inc. — the brand
  palette, copied verbatim into `brand/tokens.json`. Trademark rights are not granted
  by Apache-2.0 and are not claimed: no MongoDB logo, wordmark or leaf glyph is used.
- cloudflare/security-audit-skill (`ai-security`) — MIT — © Cloudflare
- ayghri/i-have-adhd (the voice reference in `ai-write`) — MIT
- gwevans/skills (the design rules in `ai-audit-design` and interface-text rules in `ai-write`, adapted in our own words) — MIT — © 2026 Grant Evans
- heydamir/unslop (the design rules in `ai-audit-design` and interface-text rules in `ai-write`, adapted in our own words) — CC BY 4.0 — © Damir Sokolovsky
- blader/humanizer 5.0.2, commit 772ddef05eaca885ea74a24eb3ff56c96a200a3b (the rewrite rules in `ai-write`, adapted in our own words) — MIT — © 2025 Siqi Chen
- hardikpandya/stop-slop, commit 8da1f030185bdfe8471220585162991eaeb970e9 (the rewrite rules in `ai-write`, adapted in our own words) — MIT — © 2025 Hardik Pandya
- agents.md convention (https://agents.md/, `ai-refresh-project`, `references/agents-md.md`) — MIT
- google-labs-code/design.md (`docs/spec.md` at tag 0.4.0, commit
  9bf8eae67128b6cc55ad9bf86665767deb4c11cd, https://github.com/google-labs-code/design.md) —
  Apache-2.0 — the DESIGN.md format specification, copied verbatim into
  `skills/ai-design-md-planner/references/designmd-spec.md`; the copy repeats its source,
  version and licence at the top of the file
- graph-engineering (`ai-verify`), headstart (`ai-architect`) and agit-secret-guard (the
  spoken-secret classifier in `src/guards/spoken-secret.ts`) —
  content supplied by the maintainer; the owner attested authorship and ownership on
  2026-11-06, so no third-party license applies and no permission is outstanding

Every bundled item above except the brand palette (which NOTICE.md treats separately,
under "The brand") has a row in NOTICE.md's attribution table, and its Redistribution
column records which rows are verified; publication is refused while any row is
unresolved (`scripts/release-policy.ts`).

No longer bundled: unlazy (Leonxlnx), wayfinder (mattpocock), Loop-Engineering and
design-orchestrator (claude-design-skills) shipped only inside the `ai-proof`, `ai-plan`,
`ai-goal` and `ai-design` skills, which were removed (#732). obra/superpowers and
writing-agent-behavior (braintrustdata/agentbehavior) shipped only inside `ai-brainstorm` and
`ai-writing-behavior`, removed after 5.1.0 (D-030). Nothing from any of them remains in
`skills/`, `agents/`, `templates/` or `src/`.

Not bundled, offered as install commands only: caveman, engram,
impeccable, hallmark, shadcn, astryx, emil-design-eng, ui-ux-pro-max, tasteskill,
tavily, exa, context7, mantis, skill-map.

Runtime dependencies: @arcasiles/engineering-rules (Apache-2.0 AND CC-BY-4.0; rule text is CC-BY-4.0, credit Arcasiles Engineering Rules, Arcasiles Group), @clack/prompts (MIT), fast-wrap-ansi (MIT).
Dev dependencies: @arcasiles/web-quality (Apache-2.0), @changesets/changelog-github (MIT), @changesets/cli (MIT),
@hughescr/stryker-bun-runner (Apache-2.0), @stryker-mutator/core (Apache-2.0),
@types/bun (MIT), oxlint (MIT), oxlint-tsgolint (MIT),
playwright-core (Apache-2.0).

axe-core (MPL-2.0) arrives with @arcasiles/web-quality, which injects its source into each
page it opens. Both web-quality and playwright-core are dev dependencies only, and neither is
bundled into the published tarball.
