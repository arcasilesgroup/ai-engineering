# Agent surfaces — making the product usable, not only findable

Read this in step 5. An agent recommends what it can try. A product an agent can query in
one call, with output it can parse and errors it can act on, gets chosen over one it has to
scrape. This file covers the three surfaces an agent uses — a CLI, an HTTP API and an MCP
server — the principles they share, the line between reading and acting, and the manifests
that announce them.

## Build only what has a backend

Every surface here describes something that answers. Order of work:

1. The read surface first: what the product is, its catalogue, its docs, its status.
2. A dry-run for every write: validate the input and show what would happen.
3. Writes that need a person go through a confirmation the person completes (below).
4. The manifest last, generated from the code that serves the surface, so it cannot drift.

## The ten AXI principles

AXI (agent experience interface, https://axi.md/, MIT, © 2026 Kun Chen) defines ten
principles for tools agents use. The names below are AXI's; the "applied" column is how this
skill uses each one on a CLI, an HTTP API or an MCP tool.

| # | AXI principle | Applied |
|---|---|---|
| 1 | Token-efficient output | CLI prints TOON-style rows (https://toonformat.dev/) by default and JSON with `--json`. HTTP and MCP answer JSON: TOON has no registered media type. |
| 2 | Minimal default schemas | A list item carries 3–4 fields (`id`, `title`, `date`, `url`); detail lives behind the item's own call. Never return a raw CMS record. |
| 3 | Content truncation | Long text is cut with its full size stated and a way to get it all (`--full`, `?include=body`, a cursor). Cap every response (for example 32 KB). |
| 4 | Pre-computed aggregates | Include the counts and statuses an agent would otherwise ask for again: `total`, `upcoming`, `failing`. |
| 5 | Definitive empty states | Say `events: 0` or `{"items": [], "total": 0}`; never answer with nothing. |
| 6 | Structured errors and exit codes | One error shape everywhere: `{ "error": { "code", "message", "field", "hint", "retryable" } }`; CLI exit codes 0 / 1 / 2; no interactive prompt; an unknown flag fails loudly. Mutations are idempotent (an `Idempotency-Key` on HTTP). |
| 7 | Ambient context | Offer the integration an agent installs once (an MCP server entry, a skill), then the on-demand help. |
| 8 | Content first | The no-argument call returns live content — what the product is, the next three things, the primary actions — not a help screen. For an HTTP API: `GET /api/v1/overview`. |
| 9 | Contextual disclosure | Every response ends with the next calls that make sense (`help`, `next`). |
| 10 | Consistent way to get help | `--help` on every subcommand, an OpenAPI description on every operation, a description on every MCP tool and parameter, each one short. |

Test: a contract test calls each surface with no arguments, with an empty result, with an
invalid argument and with an oversized result, and asserts the behaviour each principle
names.

## Reading and acting

| Capability | An agent alone | An agent, then a person confirms | A person only |
|---|---|---|---|
| Read public content, catalogue, docs, prices, schedules | yes | — | — |
| Validate a request (`dryRun: true`) | yes | — | — |
| Prepare a draft (a quote, an application, a signup) | yes, returns a confirmation link | — | — |
| Submit a form, subscribe an address, register for an event | no | yes, on a page the person opens | — |
| Read anyone's personal data, internal notes or admin records | no | no | yes |
| Pay, sign, change an account | no | no | yes |

The confirmation link is single-use, expires (for example in 30 minutes), opens a page that
says the draft was prepared by an AI assistant, and changes state only on a POST with a CSRF
token: a mail scanner that prefetches the link changes nothing. No personal data is stored
before the person confirms.

## Text the product did not write

Event descriptions, reviews and other third-party text reach agents through the product.
Return them in an envelope that says so — `{ "trust": "untrusted", "source": "luma", "text": "…" }` —
strip control characters and `javascript:` links, and give write tools narrow names
(`prepare_event_quote`, never `submit_form(formId, payload)`), so injected text cannot steer an
agent into a different action.

## Manifests

| File | Says | Generate it from |
|---|---|---|
| `/openapi.json` (or `/api/v1/openapi.json`) | every HTTP operation, its input and output schemas | the validation schemas the handlers already use |
| `/.well-known/api-catalog` (RFC 9727, `application/linkset+json`) | where the APIs and their descriptions are | the list of live APIs |
| MCP server card, MCP Registry entry | the MCP endpoint, transport, protocol versions, tools | the tool registry the server serves |
| `llms.txt` `## Agent access` section | the same pointers in prose | the same list |

An MCP server on the open web validates `Origin`, never answers
`Access-Control-Allow-Origin: *`, caps its responses, and is read-only until the confirmation
flow above exists.

Done when each surface answers, its manifest is generated from its code, a contract test
covers the ten principles and the capability table, and the probe reports the manifest as
published and valid.
