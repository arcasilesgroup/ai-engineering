# Human actions — the steps only a person can take

Read this in step 7. These actions need an account, a legal identity, a payment, a DNS
change or a public statement in someone's name. The agent prepares each one so completely
that the person only signs in, pastes and confirms. The agent never signs in, never submits
on the person's behalf and never marks an item done until the person says so.

## The checklist item

Every item has the same seven parts, so a person can work down the list without asking:

```markdown
- [ ] 3. Submit the sitemap to Bing Webmaster Tools
  - Why: Bing's index serves Copilot and every agent that searches through Bing.
  - Open: https://www.bing.com/webmasters
  - Do: Sign in → Add site → "Import from Google Search Console" (or verify by DNS) → Sitemaps → Submit.
  - Paste: https://example.com/sitemap.xml
  - Expected: the sitemap shows "Success" and a discovered-URL count close to the sitemap's.
  - Then tell the agent: "done", with the URL count. The agent re-runs the probe and records it.
```

Number items in tier order (step 3 of the skill), and only include items that apply to the
product: a developer tool has no Google Business Profile, a local business has no MCP Registry
entry.

## Catalogue

### Search engines

| Action | Open | Paste or set | Expected |
|---|---|---|---|
| Verify the domain in Google Search Console | https://search.google.com/search-console | the DNS TXT record Search Console shows (a Domain property covers every subdomain and protocol) | "Ownership verified" |
| Submit the sitemap to Google | Search Console → Sitemaps | the absolute sitemap URL | status "Success" |
| Request indexing of the key pages | Search Console → URL Inspection | each page from step 1, one at a time | "URL is on Google" within days, or the reason it is not |
| Verify the site in Bing Webmaster Tools | https://www.bing.com/webmasters | import from Search Console, or the DNS record Bing shows | site listed as verified |
| Submit the sitemap to Bing | Bing Webmaster Tools → Sitemaps | the absolute sitemap URL | status "Success" |
| Confirm IndexNow is received | Bing Webmaster Tools → IndexNow (https://www.bing.com/indexnow) | nothing: the agent already serves the key and pings | recent URLs listed as received |

### Entity and profiles

| Action | Open | Paste or set | Expected |
|---|---|---|---|
| Create the LinkedIn company page | https://www.linkedin.com/company/setup/new/ | name, website, one-sentence description from the source of truth | page live; its URL goes into `Organization.sameAs` |
| Claim or create the Crunchbase profile | https://www.crunchbase.com | the same name, website, founding date and description | profile live; URL into `sameAs` |
| Claim the Google Business Profile (a business with a place or a service area only) | https://business.google.com | name, address and phone exactly as the site prints them | profile verified (by postcard, phone or video) |
| Claim Apple Business Connect (same condition) | https://businessconnect.apple.com | the same name, address and phone | place card live in Apple Maps |
| Create a Wikidata item (only once independent sources exist) | read https://www.wikidata.org/wiki/Wikidata:Notability, then https://www.wikidata.org/wiki/Special:NewItem | label, description, `instance of`, `official website` (P856), and the independent sources as references | item live; its `Q…` URL into `sameAs` |
| Wikipedia | read https://en.wikipedia.org/wiki/Wikipedia:Conflict_of_interest and the notability guideline first | nothing written by the company about itself; an independent editor writes it when coverage justifies it | — |

### Proof and distribution

| Action | Open | Paste or set | Expected |
|---|---|---|---|
| Launch on Product Hunt (consumer and developer products) | https://www.producthunt.com (blocks automated clients; open it in a browser) | the tagline and description from the "what it is" page, real screenshots | launch page live; link into `sameAs` if it stays maintained |
| Open a G2 or Capterra listing (B2B software) | https://www.g2.com (same browser note) | the product facts; then invite real customers to review | listing live; reviews only from real users, never incentivised |
| Answer in communities (Reddit, Hacker News, forums, Discord) | the community itself | a personal answer that discloses the affiliation | — |
| Pitch independent coverage, talks and podcasts | the outlet | the comparison page and the numbers with sources | third-party articles to cite from the site |

### Infrastructure and stores

| Action | Open | Paste or set | Expected |
|---|---|---|---|
| Check that the CDN does not override robots.txt | https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/ and https://developers.cloudflare.com/ai-crawl-control/ | in the dashboard: managed robots.txt and AI crawler blocking set to match the site's policy | the probe's crawler table is unchanged when run through the CDN |
| Allow verified search bots through the WAF | the CDN's bot settings | an allow rule for verified search and user-fetch bots | `OAI-SearchBot`, `Claude-SearchBot` and `PerplexityBot` receive 200, not a challenge |
| Align the App Store listing | https://appstoreconnect.apple.com | name, subtitle, description and support URL matching the site | listing consistent with the site |
| Align the Google Play listing | https://play.google.com/console | the same facts | listing consistent with the site |
| Publish the MCP server to the registry (a live MCP server only) | https://registry.modelcontextprotocol.io | the server's metadata; the person authenticates the namespace with GitHub or DNS | server listed |
| List the CLI in the AXI catalog (an AXI-conformant CLI only) | https://github.com/kunchenguid/axi (CONTRIBUTING.md) | a pull request adding the CLI to `catalog.yaml` | listed under Community AXIs |

## Raising it

When a supervisor (firstmate, a team lead) runs the work, raise the whole checklist once, as
one blocked item that names the file holding it, not item by item. When the person works
alone, put the checklist at the top of the report. In both cases state how many items wait
and which one comes first.

Done when every `person` finding from step 3 is an item with all seven parts, every URL in it
was opened by the agent and answered (or is marked as blocking automated clients), and nothing
in it is something the agent could have done.
