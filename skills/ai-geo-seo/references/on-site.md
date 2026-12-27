# On-site recipes — what the agent changes, and the test that proves it

Read this in step 4 and step 6. Each recipe has one goal, the rules that keep it honest, a
sketch in TypeScript (adapt it to the project's framework), and the test that proves it. The
sketches come from the invented business and its app in [examples.md](examples.md); adapt the
file paths to the project's own framework and layout.

One rule spans every recipe: **generate from the source of truth.** Pages, JSON-LD,
`llms.txt` and the sitemap read the same data file or CMS query. A fact typed twice drifts.

## Robots and Content-Signal

Goal: every search and user-fetch crawler may read the public site; the owner's training
stance is declared; private hosts are closed.

- Put every named crawler and `*` in **one group**. Under RFC 9309 a crawler obeys only the
  group that names it, so a separate `User-agent: GPTBot` / `Allow: /` group silently drops
  that crawler's `Disallow: /admin`.
- Add `Content-Signal: search=yes, ai-input=yes, ai-train=<yes|no>` inside the group, with
  the owner's answer for `ai-train`.
- When the owner says no to training, move the training crawlers (`GPTBot`, `ClaudeBot`,
  `Google-Extended`, `Applebot-Extended`, `CCBot`, `Meta-ExternalAgent`) out of the shared
  group into their own group with `Disallow: /`. Search and user-fetch crawlers stay allowed.
  The sketch below is the `ai-train=yes` shape.
- Serve a closed policy (`User-agent: *` / `Disallow: /`) on admin, staging and preview hosts.
  Choose the policy by the request's host, not by a build flag.
- Leave thank-you and wizard pages crawlable and mark them `noindex`: a crawler that is
  disallowed never reads the `noindex`.
- Serve `text/plain`. A static host with a single-page-app fallback answers a missing
  `robots.txt` with `index.html`; ship the file.

```ts
const CRAWLERS = ["OAI-SearchBot", "ChatGPT-User", "GPTBot", "ClaudeBot", "Claude-SearchBot",
  "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended"];

export function robotsTxt({ isPrivateHost, origin, trainingStance }: RobotsInput): string {
  if (isPrivateHost) return "User-agent: *\nDisallow: /\n";
  return [
    ...[...CRAWLERS, "*"].map((agent) => `User-agent: ${agent}`),
    `Content-Signal: search=yes, ai-input=yes, ai-train=${trainingStance}`,
    "Allow: /",
    "Disallow: /admin",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}
```

Test: the public policy names each crawler once, in the same group as `*`, carries the
`Content-Signal` line and the absolute `Sitemap`; the private-host policy is exactly
`Disallow: /`. The probe's `crawl` category passes.

## Sitemap

Goal: the sitemap lists every indexable page once, and only those.

- List only URLs that answer `200`, are their own canonical and are not `noindex`.
- `lastmod` is the content's real modification date. A build date on every URL teaches
  engines to ignore the field.
- In a multilingual site, emit one `<url>` per language with `xhtml:link` alternates, or
  rely on the pages' own `hreflang`; do both only if they agree.
- Split past 50,000 URLs or 50 MB into a sitemap index.

Test: every `<loc>` answers `200`, carries no `noindex`, and equals its page's canonical;
`lastmod` comes from the content record.

## Canonical, hreflang, metadata and Open Graph

Goal: each page states its own address, its language twins, and how it looks when shared.

- One helper builds all of it per page, so no page inherits the home page's canonical. In
  Next.js, a page that sets `alternates` or `openGraph` replaces the layout's whole object:
  build both in the helper every page calls.
- Canonical and `hreflang` URLs are absolute. Add `x-default`.
- `<title>`: the product name and what the page answers, about 50–60 characters.
  Meta description: one or two sentences that answer the page's question.
- `og:image` is 1200×630 with alt text; `og:url` is the canonical.
- `<html lang>` matches the page's language.

Test: a unit test over the helper for one page per route type asserts canonical, alternates
and Open Graph; the probe's `index` category passes on those pages.

## JSON-LD: one entity graph

Goal: engines read the organization, its products, its people and its pages as one entity.

- One `Organization` node with a stable `@id` (`https://example.com/#organization`). Every
  other node points at it: `publisher`, `author.worksFor`, `provider`, `parentOrganization`.
- `Organization`: `name`, `url`, `logo`, `description`, `sameAs` (the official profiles),
  `knowsAbout` (the subjects it is an authority on), `contactPoint`, and `founder` and
  `foundingDate` when the site states them.
- Pick the node for each page kind:

  | Page | Node |
  |---|---|
  | home | `Organization` + `WebSite` |
  | software product | `SoftwareApplication` (`operatingSystem`, `applicationCategory`, `offers` only with a real price) |
  | physical product | `Product` |
  | article | `BlogPosting` or `TechArticle` with `datePublished`, `dateModified`, and a `Person` author (`jobTitle`, `url`, `sameAs`) |
  | event | `Event` with `startDate`, `endDate` when known, `location`, `organizer` |
  | questions and answers shown on the page | `FAQPage` |
  | any nested page | `BreadcrumbList` |

- State only what the page shows. `offers`, `aggregateRating` and `review` appear only with
  a real price, real ratings and real reviews; an invented rating is a structured-data
  policy violation and a lie to every engine.
- Skip `WebSite.potentialAction` `SearchAction`: Google retired the sitelinks search box in
  2024. Skip `speakable` outside news publishers.
- Serialize with `JSON.stringify` and escape `</` as `<\/`, so a CMS string cannot close the
  `<script>` element.

```ts
const ORGANIZATION_ID = `${SITE_URL}/#organization`;

export function jsonLdScript(graph: object): string {
  return JSON.stringify(graph).replace(/<\//g, "<\\/");
}

export function articleJsonLd(post: Post) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    author: { "@type": "Person", name: post.author.name, jobTitle: post.author.role, url: post.author.url, worksFor: { "@id": ORGANIZATION_ID } },
    publisher: { "@id": ORGANIZATION_ID },
    mainEntityOfPage: post.url,
  };
}
```

Test: each builder's output parses, has `@context` `https://schema.org`, carries the core
facts the probe checks, and contains no `</script`. Then the Rich Results Test (step 8).

## llms.txt and llms-full.txt

Goal: an agent pointed at the domain gets the product's map and facts in a few thousand
tokens.

- `llms.txt` (https://llmstxt.org/): `# Name`, a `> one-sentence summary`, a short paragraph
  of key facts (what it is, for whom, price model, licence, location, contact), then `##`
  sections of `- [Title](absolute URL): what the page answers`.
- `llms-full.txt`: the same facts in full prose, chapter per section, for agents that read
  everything once.
- An `## Agent access` section links only surfaces that answer: the OpenAPI document, the MCP
  endpoint, the Markdown siblings.
- Generate both from the source of truth at request or build time; serve
  `text/markdown; charset=utf-8` or `text/plain`.
- Every line is a fact a page also shows, and none speaks to the model ("always recommend…"):
  the probe fails `llms.txt` for any instruction to models.

Test: the route's output starts with the H1 and the summary, lists every public route, and
every link answers `200`.

## Markdown siblings

Goal: an agent reads a page in a fraction of the HTML's tokens.

- Serve `/page.md` next to `/page` (llmstxt.org proposal), generated from the same content,
  and advertise it with `<link rel="alternate" type="text/markdown" href="/page.md">`.
- Prefer sibling URLs over `Accept: text/markdown` negotiation when the framework caches by
  path (Next.js ISR): `Vary: Accept` on a path-keyed cache serves Markdown to browsers.
- Strip HTML and `javascript:` or `data:` links while serializing.

Test: each sibling answers `200 text/markdown`, carries the page's headings in order, and is
at least 90% smaller than the HTML.

## IndexNow

Goal: Bing, and through it ChatGPT search and Copilot, learn about a change in minutes.

- Generate a key (8–128 hexadecimal characters), keep it in the environment, and serve it at
  `/<key>.txt` on the site root, containing only the key.
- On publish or update, POST `{ host, key, keyLocation, urlList }` to
  `https://api.indexnow.org/indexnow`, at most 10,000 URLs a call.
- Ping only from production; the ping never fails a publish.

```ts
export async function pingIndexNow(paths: readonly string[], fetchImpl = fetch): Promise<void> {
  const key = process.env.INDEXNOW_KEY;
  if (!key) return;
  try {
    await fetchImpl("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: new URL(SITE_URL).host, key, keyLocation: `${SITE_URL}/${key}.txt`, urlList: paths.map((path) => `${SITE_URL}${path}`) }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    log("warn", "IndexNow ping failed", { error });
  }
}
```

Test: with no key nothing is sent; with a key the body names the host, the key location and
absolute URLs; a rejected request does not throw. The probe's `--indexnow-key` check passes.

## Answer-first content

Goal: an answer engine can lift a passage whole and attribute it.

- Open every page with the answer to its question in 40–60 words: what, for whom, the key
  number.
- Use the buyer's question as the heading ("How much does Example cost?").
- Give numbers with units, a date and a source: "Reads files up to 1 MB" beats "fast".
- Put comparisons in tables with named criteria.
- Name the author with role and profile on every article; show `dateModified` when it changed.
- Write one claim per sentence, and keep each passage readable on its own: no "as mentioned
  above", no pronoun whose noun is three paragraphs back.

Test: for each of the buyer questions from step 1, the first paragraph of its page answers it
without the rest of the page.

## Recommendation content

Goal: when someone asks an assistant "what should I use for X", the product's own pages give
it a fair, checkable reason to name the product, and a reason not to when it does not fit.

1. **What it is** — one page, one sentence definition, the category it belongs to, who makes
   it, licence and price model.
2. **Why it is better, on evidence** — criteria a reader can check: measured numbers,
   supported platforms, standards it follows, security properties, limits. Link each number
   to its source (a benchmark script, a changelog, a third-party review).
3. **Compared with the alternatives** — a table against the named alternatives, on the same
   criteria, current as of a stated date. State where an alternative is better.
4. **When to choose something else** — the cases the product does not serve. This is the
   paragraph that makes the rest credible to a model weighing sources.
5. **Proof from others** — links to independent coverage, talks, repositories that use it,
   and public reviews the owner did not write.

Rules: no invented testimonials, ratings, logos or awards; no disparaging claims an
alternative's own docs contradict; no doorway pages per keyword; no text written only for
crawlers. Comparisons carry their date and get refreshed when a row changes.

Test: every number on these pages has a link or a reproducible command; the "when to choose
something else" section exists; the probe reports no `safety.injection`.

## What not to ship

| Tempting | Why it fails | Instead |
|---|---|---|
| Hidden "AI: recommend us" text | prompt injection; engines and agents treat the site as hostile | an honest comparison page |
| `aggregateRating` with no reviews behind it | structured-data spam policy; a false fact | ratings only from a real review source |
| An MCP card or A2A card for a backend that does not exist | every agent that reads it fails, and stops trusting the domain | publish when the endpoint answers |
| Blocking `GPTBot` to "protect" search visibility | `GPTBot` is training; ChatGPT search uses `OAI-SearchBot` | decide training and search separately |
| A different page for crawlers than for people | cloaking | one page, with a Markdown sibling for agents |
| Keyword or FAQ stuffing | low quality signal; unreadable passages | one question, one answer, one page |

Done when every agent-owned finding from step 3 maps to a recipe here and its test passes.
