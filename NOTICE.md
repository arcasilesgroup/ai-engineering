# NOTICE.md — the only record of attribution: author, license SPDX, source URL and
# integrated version per skill. Each SKILL.md carries no metadata block; an upstream
# without a license enters with attribution here. The rights questions this file used
# to leave open are answered under Resolved rights questions.

Format: skill — source (integrated verbatim) — author — license — URL — redistribution.

| Skill | Source (integrated verbatim) | Author | License | URL | Redistribution |
|---|---|---|---|---|---|
| ai-brainstorm | handshake + brainstorming (obra/superpowers, merged) + spec-document-reviewer-prompt | obra | MIT | https://github.com/obra/superpowers | verified |
| ai-architect | headstart lineage (SKILL.md, agents/, references/), content supplied by the maintainer | ai-engineering | owner-supplied (rights attested 2026-11-06; no third-party license claimed) | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-verify | graph-engineering lineage (skills 1-standalone/2-embedded/3-chain, evals, guide), content supplied by the maintainer | ai-engineering | owner-supplied (rights attested 2026-11-06; no third-party license claimed) | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-security | cloudflare/security-audit-skill (SKILL.md, 8 attack-class MDs, validate-findings.cjs, report-schema.json) | Cloudflare | MIT | https://github.com/cloudflare/security-audit-skill | verified |
| ai-write | original; `references/voice.md` adapted from i-have-adhd; `references/interface-text.md` adapted from gwevans/skills and heydamir/unslop; `references/rewrite.md` adapted from blader/humanizer 5.0.2 and hardikpandya/stop-slop | ai-engineering; voice: ayghri (i-have-adhd); interface text: Grant Evans (gwevans/skills), Damir Sokolovsky (heydamir/unslop); rewrite: Siqi Chen (blader/humanizer), Hardik Pandya (hardikpandya/stop-slop) | Apache-2.0; voice MIT; interface text MIT and CC-BY-4.0; rewrite MIT | https://github.com/arcasilesgroup/ai-engineering · voice: https://github.com/ayghri/i-have-adhd · interface text: https://github.com/gwevans/skills · https://github.com/heydamir/unslop · rewrite: https://github.com/blader/humanizer · https://github.com/hardikpandya/stop-slop | verified |
| ai-explore | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-geo-seo | original; names the ten AXI principles of axi.md (MIT, © 2026 Kun Chen) with attribution and copies no text or code from the GEO projects it reviews | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering/tree/main/skills/ai-geo-seo | verified |
| ai-read-docs | read-the-damn-docs | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering/tree/main/skills/ai-read-docs | verified |
| ai-debug | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-note | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-issue-report | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-research | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-visual-recap | visual-recap | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering/tree/main/skills/ai-visual-recap | verified |
| ai-audit-design | original; the measurement engine it invokes is `@arcasiles/web-quality` | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-writing-behavior | writing-agent-behavior (agentbehavior) | Braintrust + Basis | Apache-2.0 | https://github.com/braintrustdata/agentbehavior | verified |
| ai-refresh-project | agents.md convention + published sample layouts (`references/agents-md.md`) | agents.md (OpenAI/Codex et al.) | MIT | https://agents.md/ · https://github.com/agentsmd/agents.md | verified |
| ai-stress-test | original | ai-engineering | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering | verified |
| ai-design-md-planner | original; `references/designmd-spec.md` is the DESIGN.md format specification (`docs/spec.md`, tag 0.4.0) | ai-engineering; specification: Google Labs | Apache-2.0 | https://github.com/arcasilesgroup/ai-engineering · https://github.com/google-labs-code/design.md | verified |
| src/guards/spoken-secret.ts | spoken-secret classifier, agit-secret-guard lineage (content supplied by the maintainer) | ai-engineering | owner-supplied (rights attested 2026-11-06; no third-party license claimed) | https://github.com/arcasilesgroup/ai-engineering | verified |

## The brand

The visual identity is neither a skill nor bundled content: it is a palette.
`brand/tokens.json` copies the colour families **verbatim** from
[LeafyGreen UI](https://github.com/mongodb/leafygreen-ui/blob/main/packages/palette/src/palette.ts)
(`packages/palette/src/palette.ts`) — © MongoDB, Inc., Apache-2.0.

What is adopted is the visual grammar: the palette, the type treatment, the geometry and
the component shapes. The identity is not. No MongoDB logo, wordmark, leaf glyph or
stylized name appears anywhere in this repository, and none may be added — those are
trademarks and Apache-2.0 §7 grants no rights to them. MongoDB's own typefaces (Euclid
Circular A, MongoDB Value Serif) are commercial and are not shipped; Archivo stands in
for them, and that substitution is named in the landing site's `DESIGN.md` rather than
left for a reader to discover.

## Resolved rights questions (rights held by the maintainer — owner attestation, 2026-11-06)
- graph-engineering (ai-verify), headstart (ai-architect) and agit-secret-guard (the
  classifier in `src/guards/spoken-secret.ts`) entered this repository as content supplied
  by the maintainer. On 2026-11-06 the owner attested
  that authorship and ownership of that supplied content sit with the maintainer, so
  no third-party license applies and no upstream permission is outstanding. The lineage
  column stays as attribution; the rights question is closed.

Publication is refused while any row above reads `unresolved`: `scripts/release-policy.ts` names each one, and the release workflow stops before anything is built or published.

Integration follows one rule: upstream content enters verbatim, the skill is
authored for the canon on top of it, and NOTICE.md plus this table are the
queryable attribution. Lineage is maintenance information — it never appears in
a skill's name or path.
