# Verification — prove it, then measure it

Read this in steps 8 and 9. Verification has three layers, cheapest first: the probe and the
project's own tests (deterministic, every change), external validators (authoritative for one
engine, once per release), and the recommendation panel (the only measure of the goal,
monthly).

## 1. Deterministic

1. Run the project's test suite: each recipe in [on-site.md](on-site.md) names the test it
   adds.
2. Run the probe on the same pages as step 2 into a temporary `after.json`, then compare:

   ```bash
   node <skill-dir>/scripts/probe.mjs https://example.com --page / --page /pricing --json > "${TMPDIR:-/tmp}/after.json"
   node <skill-dir>/scripts/probe.mjs compare "${TMPDIR:-/tmp}/before.json" "${TMPDIR:-/tmp}/after.json"
   ```

   `compare` prints the readiness before and after, the findings fixed and the findings
   added, and exits `1` when a non-info finding (`fail` or `warn`) was added, `0` otherwise,
   and `2` when either report cannot be read or is not a probe report.

3. Run it against the deployed site, not only the local build: the CDN, the host's fallback
   routes and the environment variables (an IndexNow key, a site origin) only exist there.

Pass: no `fail` row, no new finding, and every `warn` left has a reason in the report.

## 2. External validators

| Validator | Checks | Open |
|---|---|---|
| Rich Results Test | Google's reading of the JSON-LD on one URL | https://search.google.com/test/rich-results |
| Schema Markup Validator | schema.org validity, any type | https://validator.schema.org/ |
| Search Console URL Inspection | indexed or not, and why; the canonical Google chose | https://search.google.com/search-console |
| Bing Webmaster Tools URL Inspection | the same for Bing | https://www.bing.com/webmasters |

These four need a browser and, for the consoles, the person's account: they go in the
checklist when the agent cannot open them.

An optional second opinion, never a gate: the open-source `geo-optimizer-skill` CLI (MIT)
audits the same ground with its own rubric.

```bash
uvx --from geo-optimizer-skill geo audit --url https://example.com --format json
```

Read its score as one tool's opinion: its own authors measured no relationship between the
score and Perplexity citations ([sources.md](sources.md)). Use its findings, not its number.
https://geoready.dev runs the same engine as a hosted page.

## 3. The recommendation panel

The goal is to be recommended, so measure recommendations.

1. Write 8–12 prompts a buyer would type, in each language the product sells in: the
   category question ("best tool for X"), the comparison ("X vs Y"), the task ("how do I do
   Z on macOS"), and the brand question ("what is Example, and how much does it cost?").
2. Run each prompt, in a clean session with no memory, on ChatGPT (search on), Claude (web
   search on), Perplexity, Gemini and Copilot. Record the date and the engine.
3. Score four numbers per run:
   - **cited**: the product is named or linked (% of prompts);
   - **accurate**: every fact stated about it is true (% of answers that cite it);
   - **actionable**: the answer gives a working link, install command or next step;
   - **sources**: which pages the engine cited — the pages that earn citations show what to
     write more of.
4. Repeat monthly with the same prompts. Change one prompt only when the product changes.

The panel is the person's or a scheduled job's work: it needs those products' accounts.
A wrong fact in an answer is a tier 2 finding — fix the page the engine cited.

## Report

```markdown
# GEO and SEO report — <host> — <YYYY-MM-DD>

Readiness: <passed>/<total> before → <passed>/<total> after (readiness, not a citation forecast)
Waiting for a person: <n> checklist items, first: <item>

## For the person
<the numbered checklist from human-actions.md>

## What changed
| Tier | Finding | Fix | Commit | Test |

## What is left
| Tier | Finding | Owner | Why it is left |

## Facts pending from the owner
<every fact marked pending in step 1>

## Evidence
- Probe before and after: <scores, fixed and new finding ids>
- Validators: <Rich Results Test and Schema Markup Validator results per URL>
- Panel: <date, engines, cited / accurate / actionable>, or "not run yet"
```

Done when the report exists with every section filled or stated empty, and each claim in it
points at a probe row, a test, a commit or a validator result.
