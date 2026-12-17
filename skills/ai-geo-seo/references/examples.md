# Examples — two Arcasiles products through the skill

Read this before the first fix on a new product. Both products are public; the probe lines
are from a run on 2026-12-17 and will change as the sites do. Re-run the probe before quoting
them.

## arcasiles.com — a bilingual company site (Next.js, Payload CMS)

**Shape.** Spanish and English routes under `/es` and `/en`, three divisions (events, tech,
community), events synced from Luma, a blog, fourteen lead forms. Repository:
https://github.com/arcasilesgroup/arcasiles.com.

**What shipped** (pull request 68, "per-host robots, richer llms.txt, JSON-LD and IndexNow"):

| Recipe | File in that repository |
|---|---|
| Robots: one group for every crawler and `*`, `Content-Signal: search=yes, ai-input=yes, ai-train=yes` (the owner chose training), a closed policy on the admin host | `src/shared/robots.ts` |
| `llms.txt` and `llms-full.txt` built from the pages' own content, with a question-and-answer helper | `src/shared/seo/llms.ts`, `src/app/llms.txt/route.ts`, `src/app/llms-full.txt/route.ts` |
| One entity graph: `Organization` with `@id`, three `subOrganization` divisions, founder, `knowsAbout`, `sameAs`; `Event` that refuses a dateless event; `BlogPosting` with a `Person` author | `src/shared/seo/jsonld.ts` |
| Canonical, `hreflang` and Open Graph from one helper every page calls | `src/shared/seo/metadata.ts` |
| IndexNow: key at `/<key>.txt`, a ping that never throws, nothing sent without a key | `src/shared/seo/indexnow.ts` |

**Probe today.** `40/42` checks pass, none failing. The two warnings are `page.weight`: `/es`
is about 275 KB of HTML (about 69,000 tokens) and `/en/events` about 260 KB.

**What is left, by tier.**

- Tier 4: Markdown siblings (`/es.md`, `/es/events.md`, …) advertised with
  `rel="alternate" type="text/markdown"`, as sibling routes because `Vary: Accept` would poison
  Next.js's path-keyed cache.
- Tier 5: a read-only `/api/v1` with an OpenAPI 3.1 document and `/.well-known/api-catalog`;
  a stateless MCP server with its server card; write intents that a person confirms; an AXI
  CLI. Each waits for its backend, as hard rule 2 requires.
- Person: Bing Webmaster Tools and Search Console verification and sitemaps, Google Business
  Profile for the Madrid office, Crunchbase and LinkedIn profiles into `sameAs`, Wikidata once
  independent coverage exists, Cloudflare in front of the site with verified bots allowed.

**Lesson.** `src/shared/robots.ts` records why every crawler shares one group: under RFC 9309
a separate group for the AI crawlers would silently drop their `/admin` exclusion. That is now
the recipe.

## Spacebar — a launch site for a macOS app (Astro, static, Cloudflare Pages)

**Shape.** One product page plus security and privacy pages at
https://spacebar.arcasiles.com; the app ships through Homebrew. Repository:
https://github.com/arcasilesgroup/spacebar, site under `site/`.

**What it already does well.**

- Product facts live in `site/src/data/product.ts` and `site/src/data/site.ts`; the page and
  `site/src/pages/llms.txt.ts` both read them, so they cannot disagree.
- `site/src/layouts/Base.astro` emits `Organization` (with the **same** `@id` as
  arcasiles.com, `https://arcasiles.com/#organization`, so engines join the product to its
  maker), `WebSite`, and `SoftwareApplication` with `operatingSystem`, `applicationCategory`,
  `softwareVersion`, `downloadUrl`, licence, and a real price: free.
- `site/public/robots.txt` exists on purpose: the host answers unknown paths with
  `index.html`, so without the file `robots.txt` would be served as HTML — the probe's
  `robots.html` failure.

**Probe today.** `27/29` checks pass, none failing. Two warnings:

| Finding | Fix |
|---|---|
| `robots.content-signal` | add `Content-Signal: search=yes, ai-input=yes, ai-train=<owner's choice>` to `site/public/robots.txt` |
| `sitemap.lastmod` | emit `<lastmod>` in `site/src/pages/sitemap.xml.ts` from each page's real change date |

**What is left beyond the probe.** A "Spacebar vs Quick Look plugins" comparison and a "when
to use something else" section (tier 4); Product Hunt and Homebrew listing text aligned with
the site; Apple Developer Program enrollment for the notarized 1.0 build (person).

## Applying the pattern to the next product

1. Find the source of truth first; if facts are typed into templates, move them into one data
   file before adding any generated surface.
2. Reuse the maker's `Organization` `@id` from arcasiles.com in every Arcasiles product, and
   give each product its own node that points at it.
3. Copy the robots, JSON-LD and IndexNow shapes from arcasiles.com, then let the probe confirm
   them on the new host.

Done when the new product's report names which of these steps applied and links its probe run.
