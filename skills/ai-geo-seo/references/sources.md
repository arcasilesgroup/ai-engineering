# Sources — what this skill took, what it left, and why

Read this before trusting a number from a GEO tool, or before extending the probe. This skill
copies no code and no text from the projects below; it adopts ideas and cites them. Reviewed
on 2026-12-17.

## Projects reviewed

| Project | Licence | What it is |
|---|---|---|
| geo-seo-claude — https://github.com/zubair-trabzada/geo-seo-claude | MIT | an orchestrator skill with 13 sub-skills (audit, citability, crawlers, llms.txt, brand mentions, platform, schema, technical, content, reports, prospecting, proposals), Python scorers and JSON-LD templates |
| geo-optimizer-skill — https://github.com/Auriti-Labs/geo-optimizer-skill | MIT; the "GeoReady" and "GEO Optimizer" names are trademarks | a Python CLI (`geo`, on PyPI), an MCP server and a GitHub Action, with a published 100-point rubric |
| GeoReady — https://geoready.dev | hosted service | the hosted front end of the geo-optimizer engine, with free audits and paid monitoring |
| AXI — https://axi.md/, https://github.com/kunchenguid/axi | MIT | ten design principles for agent-ergonomic CLIs, a catalogue and benchmarks |
| GEO: Generative Engine Optimization — https://arxiv.org/abs/2311.09735 | paper | the study that named the field: adding citations, quotations and statistics to a source raised its visibility in generative answers in the authors' experiments |

## Adopted

- **Categories over a single number** (geo-seo-claude, geo-optimizer): crawl access,
  indexing, entity, answer extractability, agent access, safety. The probe's six categories
  follow this split.
- **Search crawlers and training crawlers are different decisions** (geo-optimizer, and the
  engines' own docs in [standards.md](standards.md)).
- **Passage extractability** (geo-seo-claude's citability idea, the GEO paper): answer first,
  self-contained passages, numbers with sources, question headings. Adopted as writing rules in
  [on-site.md](on-site.md), not as a score.
- **Entity corroboration**: `sameAs` and off-site profiles, as checklist items for a person.
- **Prompt-injection detection on served text** (geo-optimizer): the probe fails hidden
  instructions to models.
- **Fixes preview before they write** (geo-optimizer's `fix` without `--apply`): the skill
  changes code through commits and tests, never by rewriting a live site.
- **AXI's ten principles**, by name and with attribution, in
  [agent-surfaces.md](agent-surfaces.md) and in the probe's own output.

## Left out, and why

| Claim or feature | Source | Why it is left out |
|---|---|---|
| Category weights (citability 25%, brand 20%, E-E-A-T 20%, technical 15%, schema 10%, platform 10%) | geo-seo-claude scoring methodology | no derivation is given; the probe counts checks equally instead |
| A "citability" score from regular expressions (an "optimal" 134–167-word passage) | geo-seo-claude `citability_scorer.py` | an invented heuristic with no validation against citations |
| Market and traffic figures in the README (a market size, "+527% AI traffic", conversion multipliers) and platform correlations in the sub-skills | geo-seo-claude | no source given; not reproducible |
| "GPTBot powers ChatGPT search", "ClaudeBot fetches for web search" | geo-seo-claude crawler skill | contradicted by OpenAI's and Anthropic's own docs: those are training crawlers |
| llms.txt as an "early adopter advantage" for search | geo-seo-claude, several blogs | Google states it does not need or use such files for Search; kept only as an agent convenience |
| A 100-point rubric as a measure of being cited | geo-optimizer, GeoReady | the project's own pre-registered study found no detectable relationship between its score and Perplexity citations (odds ratio 0.96 per 10 points, 95% CI 0.78–1.18, one engine, one date): https://github.com/Auriti-Labs/geo-optimizer-skill/blob/main/research/calibration-2026-10/README.md |
| Twenty commands (drift, fidelity, perception, alignment…) | geo-optimizer | beyond what an agent needs to fix a site; the external CLI stays an optional second opinion |
| Prospecting, proposals and PDF sales reports | geo-seo-claude | agency tooling, not product work |

## What earns trust instead

1. The engines' own documentation, cited per crawler and per feature ([standards.md](standards.md)).
2. Deterministic checks a test can repeat (the probe and the project tests).
3. Measured recommendations, from the panel in [verification.md](verification.md).

When a new GEO claim appears, it enters this skill only with a primary source or a
reproducible measurement, and the date it was checked.

## Earlier Arcasiles work this skill generalises

The agent-native plan for arcasiles.com (December 2026) researched the same ground, adopted the
robots, `Content-Signal`, `llms.txt`, JSON-LD and IndexNow recipes shipped in
arcasilesgroup/arcasiles.com pull request 68, and planned Markdown siblings, a read API, an MCP
server and confirmed write intents as later tasks. That plan listed AXI's principles as ten
applications to an HTTP API; [agent-surfaces.md](agent-surfaces.md) uses AXI's own ten names
and maps each to a CLI, an API and an MCP tool.
