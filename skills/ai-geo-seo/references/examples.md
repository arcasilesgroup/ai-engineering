# Examples — an invented business and its app

Read this before the first fix on a new product. Both sites are invented to show the two
shapes this skill meets most often: a company site with a CMS and lead forms, and a static
launch site for an app. The probe outcomes below are illustrative; re-run the probe on the
real host before quoting them.

## Faro Ferries — a bilingual company site (Next.js, Payload CMS)

**Shape.** Spanish and English routes under `/es` and `/en`, three divisions (timetables,
group trips, port updates), sailings synced from a booking feed, a blog, fourteen lead
forms. Site: https://faroferries.example.

**What shipped** (a change titled "per-host robots, richer llms.txt, JSON-LD and IndexNow"):

| Recipe | File in that project |
|---|---|
| Robots: one group for every crawler and `*`, `Content-Signal: search=yes, ai-input=yes, ai-train=yes` (the owner chose training), a closed policy on the admin host | `src/shared/robots.ts` |
| `llms.txt` and `llms-full.txt` built from the pages' own content, with a question-and-answer helper | `src/shared/seo/llms.ts`, `src/app/llms.txt/route.ts`, `src/app/llms-full.txt/route.ts` |
| One entity graph: `Organization` with `@id`, three `subOrganization` divisions, founder, `knowsAbout`, `sameAs`; `Event` that refuses a dateless sailing; `BlogPosting` with a `Person` author | `src/shared/seo/jsonld.ts` |
| Canonical, `hreflang` and Open Graph from one helper every page calls | `src/shared/seo/metadata.ts` |
| IndexNow: key at `/<key>.txt`, a ping that never throws, nothing sent without a key | `src/shared/seo/indexnow.ts` |

**Probe shape.** No row fails. The one warning is `page.weight`: `/` is about 275 KB of
HTML (about 69,000 tokens).

**What is left, by tier.**

- Tier 4: Markdown siblings (`/es.md`, `/es/events.md`, …) advertised with
  `rel="alternate" type="text/markdown"`, as sibling routes because `Vary: Accept` would
  poison Next.js's path-keyed cache.
- Tier 5: a read-only `/api/v1` with an OpenAPI 3.1 document and `/.well-known/api-catalog`;
  a stateless MCP server with its server card; write intents that a person confirms; an AXI
  CLI. Each waits for its backend, as hard rule 2 requires.
- Person: Bing Webmaster Tools and Search Console verification and sitemaps, a business
  profile for the port office, directory listings into `sameAs`, Wikidata once independent
  coverage exists, a CDN in front of the site with verified bots allowed.

**Lesson.** `src/shared/robots.ts` records why every crawler shares one group: under RFC 9309
a separate group for the AI crawlers would silently drop their `/admin` exclusion. That is now
the recipe.

## Tideline — the company's macOS app launch site (Astro, static, Cloudflare Pages)

**Shape.** Faro Ferries' timer app: one product page plus security and privacy pages at
https://tideline.example; the app ships through Homebrew. Site under `site/`.

**What it already does well.**

- Product facts live in `site/src/data/product.ts` and `site/src/data/site.ts`; the page and
  `site/src/pages/llms.txt.ts` both read them, so they cannot disagree.
- `site/src/layouts/Base.astro` emits `Organization` (with the **same** `@id` as
  faroferries.example, `https://faroferries.example/#organization`, so engines join the
  product to its maker), `WebSite`, and `SoftwareApplication` with `operatingSystem`,
  `applicationCategory`, `softwareVersion`, `downloadUrl`, licence, and a real price: free.
- `site/public/robots.txt` exists on purpose: the host answers unknown paths with
  `index.html`, so without the file `robots.txt` would be served as HTML — the probe's
  `robots.html` failure.

**Probe shape.** No row fails. One warning:

| Finding | Fix |
|---|---|
| `sitemap.lastmod` | emit `<lastmod>` in `site/src/pages/sitemap.xml.ts` from each page's real change date |

**What is left beyond the probe.** A "Tideline vs built-in timers" comparison and a "when to
use something else" section (tier 4); directory listing text aligned with the site; Apple
Developer Program enrollment for the notarized 1.0 build (person).

## Applying the pattern to the next product

1. Find the source of truth first; if facts are typed into templates, move them into one data
   file before adding any generated surface.
2. Reuse the maker's `Organization` `@id` from the company site in every product, and give
   each product its own node that points at it.
3. Copy the robots, JSON-LD and IndexNow shapes from the company site, then let the probe
   confirm them on the new host.

Done when the new product's report names which of these steps applied and links its probe run.
