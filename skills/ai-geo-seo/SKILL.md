---
name: ai-geo-seo
description: >-
  Audits and fixes how a product is found, quoted and recommended by search engines,
  answer engines (Google AI Overviews, ChatGPT search, Claude, Perplexity, Gemini,
  Copilot) and coding or browsing agents. Covers crawler access and Content-Signal,
  sitemap, canonical and hreflang, metadata, schema.org JSON-LD, llms.txt,
  answer-first content, IndexNow, and agent surfaces built to axi.md. A deterministic
  probe scores readiness with evidence; the agent ships every on-site fix it can
  without inventing a fact, and hands each step only a person can take (Search
  Console, Bing Webmaster Tools, Google Business Profile, Wikidata, Crunchbase, DNS)
  as a numbered checklist with exact URLs. Trigger for "SEO", "GEO", "AEO", "AI
  visibility", "get agents to recommend us", "llms.txt", "robots.txt for AI
  crawlers", "structured data", "agent-ready site". Not for page speed or visual
  defects — use /ai-audit-design. Not for prose docs — use /ai-write.
license: Apache-2.0
---

> **This runbook holds no programs or page templates.** Before the first step that uses
> `scripts/probe.mjs`, fetch this skill at the commit it was built from:
>
> ```sh
> dir="$(mktemp -d)"
> git -C "$dir" init -q
> git -C "$dir" fetch -q --depth 1 https://github.com/arcasilesgroup/ai-engineering.git 5827eb5373be445918399a80b543b13e1314741b
> git -C "$dir" checkout -q FETCH_HEAD
> ```
>
> Those files are then under `$dir/skills/ai-geo-seo/`. Run a program with `node`, never by its path alone.

# ai-geo-seo — be the answer an engine can verify

Three readers decide whether a product is recommended: a **search engine** that indexes it,
an **answer engine** that quotes it, and an **agent** that reads it on someone's behalf. Each
one recommends what it can find, parse and check against other sources. This skill makes
the product easy to find, cheap to read and true at every point, and it stops at the line
where a person has to act.

A recommendation is earned with verifiable facts: what the product does, for whom, at what
price, compared with what, and when to choose something else. Nothing here games a model.
Hidden instructions, invented reviews and fake manifests get a site distrusted by the same
engines they try to fool.

## What it produces

1. On-site fixes in the repository, one commit per family (crawl, index, entity, answer,
   agent), each with a test in the project's own runner when the project has one.
2. One report: `.ai-engineering/geo-seo/<host>.md` in a governed repository, otherwise
   `geo-seo-report.md` at the repository root. It holds the readiness before and after, the
   ranked findings with evidence, what changed, and the checklist for the person.

## Hard rules

1. **State only facts the product already shows or the owner supplies.** A missing price,
   address, rating or founding date is asked for and marked `pending`, never filled in.
2. **Publish an agent surface only for a backend that answers.** `/.well-known/api-catalog`,
   an MCP server card, an OpenAPI document or an A2A agent card each describe live
   endpoints. No live endpoint, no manifest.
3. **Write one text for people and machines.** Every sentence an agent reads is visible to a
   person. Instructions addressed to models, hidden text and user-agent cloaking are prompt
   injection; the probe fails a site for them.
4. **A person operates every account.** The agent prepares the exact steps and the text to
   paste; the person signs in, submits, verifies and pays. The agent never logs in, never
   posts a review and never claims a step happened that the person has not confirmed.
5. **The owner decides the training stance.** `ai-train=yes` or `ai-train=no` in
   `Content-Signal`, and whether training crawlers are blocked, is a policy choice: ask once,
   record the answer in the report.
6. **Readiness is not a citation forecast.** Promise checks that pass, never rankings or
   citations. The one honest measure of recommendation is the panel in step 8.

## Steps

### 1. Frame the product

Collect, from the repository and the owner:

- the canonical origin, the locales and the routes meant to be found;
- the source of truth for product facts (a data file, the CMS, the README) — every generated
  file reads from it, so pages, JSON-LD and `llms.txt` never disagree;
- the audience, the three questions a buyer asks an assistant, and the honest alternatives;
- the owner's training stance (hard rule 5).

Done when each item is answered or marked `pending` in the report.

### 2. Probe before touching anything

Run the probe against the live site, on the pages that matter:

```bash
node <skill-dir>/scripts/probe.mjs https://example.com --page / --page /pricing --json > "${TMPDIR:-/tmp}/before.json"
```

`<skill-dir>` is the directory that holds this `SKILL.md`. Keep `before.json` and
`after.json` outside the project tree, in a temporary directory. The probe
only sends GET requests, needs Node 18+ or Bun and nothing else. It exits `1` when the
report holds a `fail` finding or the site cannot be reached, `0` otherwise (a `warn`
alone still exits `0`), and `2` for a usage error (an unknown flag is one). Errors print
`error:`, `code:` and `help[]` on stdout. Without network access to the live site, run it
against a local build served on `http://127.0.0.1:<port>`.

Then locate each surface in the code: the robots policy, the sitemap generator, the head or
metadata helper, the JSON-LD builders, `llms.txt`, redirects, and any API or CLI.
[standards.md](references/standards.md) names each surface, the standard behind it and its
primary source.

Done when `before.json` exists and every surface is located in the code or recorded as absent.

### 3. Rank what to fix

Put each finding in one tier and give it one owner, `agent` or `person`:

| Tier | What it means | Examples |
|---|---|---|
| 1. Hidden | the product cannot be found | a search crawler blocked, `noindex` on a page meant to be found, `robots.txt` served as HTML, a broken sitemap |
| 2. Wrong | what is found misleads | invalid JSON-LD, facts that contradict the page, prompt injection, a leaked secret, a manifest with no backend |
| 3. Unknown | the entity is not corroborated | no `Organization` graph, no `sameAs`, no off-site profiles |
| 4. Hard to quote | the answer is buried | no answer-first copy, no comparison page, no `llms.txt`, HTML too heavy for an agent |
| 5. Hard to use | agents cannot act | no read API, no MCP server, a CLI that ignores axi.md |

Fix tier 1 before tier 2, and so on. Done when every probe finding and every surface gap
has a tier and an owner.

### 4. Fix on site

Apply the recipes in [on-site.md](references/on-site.md): robots and `Content-Signal`, an
honest sitemap, canonical and hreflang, metadata and Open Graph, one JSON-LD entity graph,
`llms.txt` and `llms-full.txt` generated from the source of truth, Markdown siblings, IndexNow,
and answer-first content. Each recipe names its test.

Done when every tier 1 to 4 finding owned by `agent` is fixed, tested and committed.

### 5. Make the product usable by agents

When the product has an API, a CLI or an MCP server, or the task asks for one, apply
[agent-surfaces.md](references/agent-surfaces.md): the ten axi.md principles, the
capability boundary (read freely, write only through a human confirmation), and the
manifests that describe what exists.

Done when each agent surface answers, matches its manifest and has a contract test, or the
report says why the product has none.

### 6. Earn the recommendation

Write the pages an assistant quotes when someone asks "which tool should I use": what the
product is in one sentence, who it is for, the numbers that prove it, a comparison on
criteria a reader can check, and when to choose something else.
[on-site.md › Recommendation content](references/on-site.md#recommendation-content) has
the shape and the rules. A page this step adds is a real page: build it with the product's
own design system and measure it with /ai-audit-design before it ships.

Done when each of the three buyer questions from step 1 has a page whose first paragraph
answers it, with a source for every number.

### 7. Hand over what only a person can do

Build the checklist from [human-actions.md](references/human-actions.md). Each item states
the exact URL, what to paste, the expected result and how the agent verifies it afterwards.
Include only actions that apply to this product, in tier order. When a firstmate or another
supervisor runs the work, raise the checklist to it as one blocked decision; otherwise put it
at the top of the report.

Done when every finding owned by `person` is a checklist item, and nothing in the checklist
is an action the agent could have done itself.

### 8. Verify and measure

Run the probe again into a temporary `after.json` and compare, then run the external
validators and the recommendation panel in [verification.md](references/verification.md).

Done when the probe reports no `fail` row, each JSON-LD page passes the Rich Results Test or
validator.schema.org, and the report records before and after.

### 9. Report

Write the report with the template in [verification.md › Report](references/verification.md#report).
The first line is the readiness before and after; the second is the number of checklist items
waiting for a person.

## Reading the score

The probe counts checks: each one passes or fails, and each counts the same. That is
deliberate. Published GEO tools weight categories (25% citability, 20% brand…) with no
derivation, and the one tool that measured its own score against real citations found no
detectable relationship ([sources.md](references/sources.md)). A full score means nothing
blocks or misleads the three readers; whether they recommend the product is measured by the
panel in step 8.

## Where this pattern already runs

[examples.md](references/examples.md) walks an invented business and its app: a bilingual
Next.js company site and a static Astro launch site for the company's macOS app. Read it
before the first fix on a new product.

## The ai-engineering seam

1. The probe is code because its decisions always come out the same; the ranking, the copy and
   the checklist are judgement and stay in this document.
2. Result: the report path in "What it produces", plus the project's own commits.
3. Output format: the probe prints compact rows (axi.md) with totals and a `help[]` block, `--json` for machines, and one `error:`/`code:`/`help[]` shape on stdout for failures.

## Lifecycle

Lane: light, standard
Writes: .ai-engineering/geo-seo/<host>.md (or geo-seo-report.md outside a governed repository), on-site fixes in the project
Read by: the human who completes the checklist; ai-verify; the next probe of the same host
Dies: replaced by the next report for the same host
Next: ai-verify after the on-site fixes; none when the run was an audit only

Source: ai-engineering (own), Apache-2.0. Informed by, not copied from, the projects reviewed
in [sources.md](references/sources.md).
