# The web floor

`@arcasiles/web-floor` is the deterministic measurement engine behind the `ai-audit-design`
skill: a rendered page in a real browser, measured against the standards that already exist,
with numbers a person can argue with. It lives in this repository at `packages/web-floor` and
is **not published** — publishing is a decision for the owner, not a step in the build.

The package's own page is the reference: [packages/web-floor/README.md](../packages/web-floor/README.md).

```bash
bun run web-floor -- --dir dist                  # every .html below a folder
bun run web-floor -- --base http://127.0.0.1:4399 --routes / /about --json before.json
bun run web-floor -- --dir dist --tokens tokens.json   # the optional DTCG 2025.10 colour check
bun run web-floor:test                           # the fixture suite, in real Chrome
```

A project declares what it measures in `web-floor.config.json` (or `.js`, `.mjs`, `.ts`): the
base URL, the route list, the widths, and an optional `storageState` path to the project's own
Playwright storage-state file. The engine reads the config on every run, and a command-line
flag overrides only the field it names: its storage state always applies, its base URL and
route list when no target is named, and its widths unless `--widths` is given. The engine never
logs in and never stores credentials: the storage state holds the session cookies a signed-in
browser would carry, so it must be gitignored and never committed — `ai-eng doctor` warns when
it is tracked. The link check probes from its own anonymous context: it never carries that
session, so a link such as `/logout` cannot act as the reader, and a protected link answering
401 or 403 counts as existing.

The `touch-target` pass applies WCAG 2.5.8's two exemptions and no others — a target inline in
a sentence, and an undersized target whose 24px circle reaches no other target. A native form
control under 24px is a warning to confirm, not an error: the browser may have set a size the
author never changed.

## What it is not

It does not run in `bun test`, in `ai-eng chain` or in a git hook. It opens Chrome, so it costs
seconds rather than the chain's milliseconds; it belongs in CI and on the branch point, never in
a path that every tool call pays for. `bun test` must keep passing on a machine with no browser,
which is why the fixture suite is its own command.

It does not go inside the `ai-eng` binary either: the CLI carries two runtime dependencies and a
p95 under three milliseconds, and folding a browser engine into it would charge every Go, Rust
and Python repository for a check about the web.

## Where it runs

- Locally, before a change that touches UI, through the `ai-audit-design` skill.
- In CI, through the `a11y` job in `.github/workflows/check.yml`, which drives the Chrome the
  hosted runner already has.
- In a governed project, through the script the project declares in its `package.json` — the
  same seam as `typecheck`, `lint`, `test` and `arch`. The floor is opt-in: `ai-eng init`
  writes an `a11y` job into the generated gate only when the project declares a
  `web-floor.config.*`, and every other project's CI stays byte for byte what it was. That
  job runs the project's declared `a11y`, `web:floor` or `web-floor` script and fails with a
  message naming the missing script when none is declared — never green on nothing, and never
  installing a package from a registry to find one.
  `ai-eng doctor` names the opt-in when a project looks like a frontend (a rendering
  dependency or a static site's config) and has no `web-floor.config.*` yet, and warns when
  the config exists but no `a11y`, `web:floor` or `web-floor` script runs it.
