# The web floor

`@arcasiles/web-floor` is the deterministic measurement engine behind the `ai-audit-design`
skill: a rendered page in a real browser, measured against the standards that already exist,
with numbers a person can argue with. It lives in this repository at `packages/web-floor` and
is **not published** — publishing is a decision for the owner, not a step in the build.

The package's own page is the reference: [packages/web-floor/README.md](../packages/web-floor/README.md).

```bash
bun run web-floor -- --dir dist                  # every .html below a folder
bun run web-floor -- --base http://127.0.0.1:4399 --routes / /about --json before.json
bun run web-floor:test                           # the fixture suite, in real Chrome
```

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
- In a governed project, through a `web-floor` script the project declares in its
  `package.json` — the same seam as `typecheck`, `lint`, `test` and `arch`.
