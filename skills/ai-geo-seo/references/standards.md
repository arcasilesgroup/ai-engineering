# Standards — what each surface follows, and how settled it is

Read this when locating surfaces (step 2) and before shipping one (steps 4 and 5). Every row
names its primary source. Status means: **standard** (an RFC, a W3C recommendation or an
engine's own documentation), **convention** (widely read, no standards body), **draft**
(still changing), **vendor** (one company's mechanism).

## Surfaces a site needs

| Surface | Status | Primary source | Ship when |
|---|---|---|---|
| `robots.txt` | standard (RFC 9309) | https://www.rfc-editor.org/rfc/rfc9309 | always |
| `Content-Signal` in robots.txt | vendor convention, CC0 | https://contentsignals.org and https://blog.cloudflare.com/content-signals-policy/ | always; the values are the owner's choice |
| AI usage preferences (AIPREF) | draft, IETF working group | https://datatracker.ietf.org/wg/aipref/about/ | monitor; adopt when it is an RFC |
| XML sitemap | standard (sitemaps.org) | https://www.sitemaps.org/protocol.html | always |
| Canonical URL | standard (engine docs) | https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls | every indexable page |
| `hreflang` alternates | standard (engine docs) | https://developers.google.com/search/docs/specialty/international/localized-versions | more than one language or region |
| Open Graph | convention | https://ogp.me/ | every shareable page |
| schema.org in JSON-LD | standard (W3C JSON-LD 1.1, schema.org) | https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data | every page that describes an entity, product, article or event |
| `llms.txt`, `llms-full.txt` | convention | https://llmstxt.org/ | cheap and read by coding agents and fetch tools; Google Search does not use it |
| Markdown sibling routes | convention | https://llmstxt.org/ (the `.md` suffix proposal) | pages agents read often, where HTML is heavy |
| IndexNow | standard among participating engines | https://www.indexnow.org/documentation | content changes often; Bing feeds ChatGPT search and Copilot |
| Google AI features guidance | engine docs | https://developers.google.com/search/docs/appearance/ai-features | read before promising anything about AI Overviews |

What Google says, verbatim, about AI features: optimizing for them is still SEO, and "You
don't need to create new machine readable files, AI text files, markup, or Markdown to appear
in Google Search". Ship `llms.txt` for agents, not for Google.

## Surfaces an agent-usable product adds

| Surface | Status | Primary source | Ship when |
|---|---|---|---|
| OpenAPI 3.1 document | standard (OpenAPI Initiative) | https://spec.openapis.org/oas/v3.1.1.html | a public HTTP API exists |
| `/.well-known/api-catalog` | standard (RFC 9727) | https://www.rfc-editor.org/rfc/rfc9727 | at least one public API exists; it links to its OpenAPI |
| MCP server | standard in practice (Linux Foundation project) | https://modelcontextprotocol.io/ | the product has actions or data an agent uses repeatedly |
| MCP server card, MCP Registry entry | ecosystem spec | https://modelcontextprotocol.io/ and https://registry.modelcontextprotocol.io/ | an MCP server answers in production |
| A2A agent card | ecosystem spec | https://a2a-protocol.org/ | a real A2A task server exists; otherwise never |
| AXI (agent experience interface) | design method | https://axi.md/ | every CLI, API response and MCP tool the product ships |

## Crawlers

Each crawler has one job; blocking it has one consequence. The probe checks all of them.

| Token | Owner | Role | Source |
|---|---|---|---|
| `Googlebot` | Google | search index | https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers |
| `Google-Extended` | Google | training control token; not a separate fetcher | same |
| `Bingbot` | Microsoft | search index (Bing, Copilot, and ChatGPT search through Bing) | https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0 |
| `OAI-SearchBot` | OpenAI | ChatGPT search results | https://developers.openai.com/api/docs/bots |
| `ChatGPT-User` | OpenAI | a fetch a person asked for; robots rules may not apply | same |
| `GPTBot` | OpenAI | training | same |
| `Claude-SearchBot` | Anthropic | search indexing | https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler |
| `Claude-User` | Anthropic | a fetch a person asked for | same |
| `ClaudeBot` | Anthropic | training | same |
| `PerplexityBot` | Perplexity | search results, not training | https://docs.perplexity.ai/guides/bots |
| `Perplexity-User` | Perplexity | a fetch a person asked for; generally ignores robots.txt | same |
| `Applebot` | Apple | Spotlight, Siri and Safari search | https://support.apple.com/en-us/119829 |
| `Applebot-Extended` | Apple | training opt-out; does not affect search | same |
| `CCBot` | Common Crawl | open crawl many models train on | https://commoncrawl.org/ccbot |
| `Meta-ExternalAgent` | Meta | training and indexing | https://developers.facebook.com/docs/sharing/webmasters/web-crawlers |

Two traps the table prevents. `GPTBot` and `ClaudeBot` are training crawlers: blocking them
does not remove a product from ChatGPT or Claude search, and allowing them does not add it.
A user-triggered fetcher (`ChatGPT-User`, `Claude-User`, `Perplexity-User`) acts for a person
and may not read robots.txt at all, so robots.txt is a statement of policy, not access control;
access control is the edge (Cloudflare AI Crawl Control, a WAF) and authentication.

Done when every surface the product needs is named with its source in the report, and no
shipped surface is a draft presented as a standard.
