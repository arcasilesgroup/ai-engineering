# The web floor

The web floor is the deterministic measurement engine behind the `ai-audit-design` skill: a
rendered page in a real browser, measured against the standards that already exist, with
numbers a person can argue with. The engine is Arcasiles Web Quality, published to npm from
[its own repository](https://github.com/arcasilesgroup/web-quality) as `@arcasiles/web-quality`,
whose two binaries are `web-quality` and `web-floor`. That repository's readme is the reference
for its passes and flags. When the project has no script of its own, the generated `a11y` job runs
`@arcasiles/web-quality@1.3.0` with its design pass on, which reports warnings and stops no merge.

```bash
bunx @arcasiles/web-quality@1.3.0 --dir dist     # every .html below a folder
bunx @arcasiles/web-quality@1.3.0 --base http://127.0.0.1:4399 --routes / /about --json before.json
bunx @arcasiles/web-quality@1.3.0 --dir dist --tokens tokens.json   # the optional DTCG colour check
```

## The job switches on by detection, with no file to write

`ai-eng init` writes the `a11y` job into a generated gate when the tree has something the job
can open: an `index.html` at the root, a built `.html` page git tracks in `dist`, `build`, `out`,
`public` or `_site`, the project's own `a11y`, `web:floor` or `web-floor` script, a server
framework in `package.json` (`next`, `@remix-run/react`, `gatsby`) together with the `start`
script the job serves it through, a site generator (`astro`, `@11ty/eleventy`, `@angular/core`,
`@docusaurus/core`) whose own `build` script writes the pages into one of those folders, a base
URL in `web-floor.config.json` that the runner can reach, or a floor config module (`.js`,
`.mjs`, `.ts`) the job loads. A framework name alone is not a page: a server framework without
`start`, or a generator without `build`, renders nothing the job could measure, so it gets no
job — and a `start` script alone is no page either, because a repository whose only signal is
`"start": "node server.js"` renders nothing the job could measure. A build a person ran locally
and git ignores decides nothing, so one commit gets the same gate on every machine. `public` counts only for a
site with no `package.json` at all, the way Hugo builds into it: an app keeps its static assets
there, such as Next's `public/google….html` verification page or Rails' `public/404.html`, and
those are not its pages. A UI library (`react`, `react-dom`, `vue`, `svelte`, `lit`, `preact`,
`solid-js`) or a bundler (`vite`) is no evidence on its own, because CLIs, component libraries
and library-mode builds carry them too; those apps are detected by the entry page or the built
page they really have. Two kinds of tree are left alone on purpose: a stack whose presets leave
no page the job can open, and a site that only its own generator's config names (`hugo.toml`,
`_config.yml`, a `config.toml` beside `content/`) — the job can run no generator there and no
script it instructs a person to declare would survive the next detection. A red job on every
push teaches a project to ignore the gate. That fact is the evidence `webFloorStanding` reads
from the tree, and it is the only switch. A project that renders nothing keeps the gate it
already had, byte for byte.

A file nobody writes is a switch nobody flips. So `web-floor.config.*` is no longer the opt-in:
it is an optional override of what the run measures — the base URL, the routes, the widths, an
optional `storageState` path to the project's own Playwright storage-state file, the `design`
switch for the design checks, and `exceptions`, one per design check, place and reason (an entry
with no reason stops the run; floors take no exception) — and only a base URL the runner can
reach, or a config module the job loads, makes that same file a way in.
The engine reads it on every run, and a command-line flag overrides only the field it names:
its storage state always applies, its base URL and route list when no target is named, and its
widths unless `--widths` is given.

The engine never logs in and never stores credentials: the storage state holds the session
cookies a signed-in browser would carry, so it must be gitignored and never committed —
`ai-eng doctor` warns when the `web-floor.config.json` it reads the name from points at a file
git tracks, and a name a module config sets is not read, because doctor does not run project
code. The link check probes from its own anonymous context: it never carries that session, so a
link such as `/logout` cannot act as the reader, and a protected link answering 401 or 403
counts as existing.

## What the generated job runs

One step, three outcomes, and the project's own script always wins:

1. **The project's script**, when it declares `a11y`, `web:floor` or `web-floor` — the same
   seam as `typecheck`, `lint`, `test` and `arch`.
2. **The published engine**, when it declares none. The job installs the dependencies with the
   package manager the lockfile names — `bun install --frozen-lockfile` for `bun.lock` or
   `bun.lockb`, `npm ci` for `package-lock.json`, `pnpm install --frozen-lockfile` for
   `pnpm-lock.yaml`, and `corepack yarn install` for `yarn.lock`, with `--frozen-lockfile` when
   the lockfile names Yarn Classic and `--immutable` for Berry, so each gets the flag its
   format accepts (the last two go through `corepack`) — and runs `bun run build` when the
   project declares one.
   Then `bunx --bun @arcasiles/web-quality@1.3.0 --design` measures, in this order:
   - the routes of a `web-floor.config.*` whose `base` is a server the runner can reach — the
     config's routes win where it names one;
   - the same routes when the `base` is local (`localhost`, `127.0.0.1`), once the project's
     `start` script serves the app on that port;
   - otherwise the app the `start` script serves, whenever the project declares one: a
     server-rendered app whose build writes no page where the job looks (`next start`,
     `remix-serve`) is started in the background with `PORT=4399`, measured with `--base
     http://127.0.0.1:4399/` once it answers, and stopped. The script runs once, and one that
     does not answer within 120 seconds fails the job with its last output and the fix to make
     — make the script honour `PORT`, or declare the base URL in `web-floor.config.*`. It
     never falls back to a static page, so a green run always measured the app;
   - only with no `start` script, every page the build left in `dist`, `build`, `out` or
     `_site` — and in `public` when the project has no `package.json` — passed as `--dir`, and
     a config without a `base` still applies its widths and storage state;
   - otherwise a copy of the tree that holds the root `index.html`, so a plain static site with
     only a root `index.html` is measured too; a framework's or a bundler's `index.html` is its
     source, never the page the job opens. The copy leaves out `node_modules`,
     `bower_components`, `.git`, `coverage`, `playwright-report` and `test-results`, because
     the engine measures every `.html` below its `--dir` and an installed tool's own report
     pages are not the site.
3. **A failure that names the gap**, when there is neither a script, nor a config with a base
   URL, nor a built page, nor a start script, nor an entry page. Nothing to run is never a green
   job, and the message says which script to declare.

The engine checks colours against a palette only when it has one. When the root holds a DTCG
tokens file — a `tokens.json` or `*.tokens.json` that declares at least one colour as a `$value`
the engine reads: a hex string, a hex, or an `srgb` colour in numeric components — the job
passes it as `--tokens`, and a colour the file does not declare fails the run. A file in another
shape is not passed, such as a Style Dictionary export that uses `value`, a colour in a space
the engine does not read (`oklch`), or a hex it cannot parse: an empty palette would turn every
colour into a finding, and a colour space it refuses would fail the run before it measured
anything. Without a palette, the job runs every other
check — axe, contrast, touch targets, reflow, links, overlap, alignment, layout shift and the
nine design checks as warnings — and a raw hex is not a finding. The design checks are off without
`--design`, `--checks design` or `"design": true` in `web-floor.config.*`; the generated job
turns them on with `--design` because their findings only ever warn and stop no merge.

The first run downloads the Chromium build Playwright pins into Playwright's cache; without network access to download it the job stops.

`ai-eng doctor` reads the same facts the gate was decided from, once, and answers two
questions: what evidence a person can check, and whether the `a11y` job for this tree has a page
it can open — and from where. A page it can open is any one of these: a declared `a11y`,
`web:floor` or `web-floor` script; a `start` script alongside a framework or a page, which the
job serves; a base URL in `web-floor.config.json` the runner can reach; a built page git tracks
in `dist`, `build`, `out` or `_site`; a root `index.html` in a tree with no framework; or a site
generator whose own `build` script writes the pages into one of those folders. The green row
names both the evidence and the source, in the same order the job decides it — the routes a
config declares, or the app the `start` script serves, or the pages the build leaves, or the
root `index.html`. Two cases are warnings. A floor config in a tree that renders nothing,
because detection is what selects the job and no job would run that file once it is a
`web-floor.config.json` that names no reachable base. And a detected tree whose page doctor
cannot confirm: a server framework the job serves through a `start` script that is not there,
or a root `index.html` that only a framework or a bundler owns.

Doctor never runs project code, so a tree whose only floor config is a module (`.ts`, `.js` or
`.mjs`) still gets its job, and doctor warns that it cannot confirm the page — "cannot confirm
the job has a page to measure: a module config it does not run may set a base" — while a
`web-floor.config.json` keeps the exact check.

The `touch-target` pass applies WCAG 2.5.8's two exemptions and no others — a target inline in
a sentence, and an undersized target whose 24px circle reaches no other target. A native form
control under 24px is a warning to confirm, not an error: the browser may have set a size the
author never changed.

## What it is not

It does not run in `bun test`, in `ai-eng chain` or in a git hook. It opens Chrome, so it costs
seconds rather than the chain's milliseconds; it belongs in CI and on the branch point, never in
a path that every tool call pays for. `bun test` must keep passing on a machine with no browser,
which is why the fixture suite is its own command.

It does not go inside the `ai-eng` binary either: the CLI carries three runtime dependencies and a
p95 of a few milliseconds, and folding a browser engine into it would charge every Go, Rust
and Python repository for a check about the web.

## Where it runs

- Locally, before a change that touches UI, through the `ai-audit-design` skill.
- In this repository's own CI, through the `a11y` job in `.github/workflows/scheduled.yml` (each night and
  before every release), which runs the engine with its pinned Chromium.
- In a governed project, through the `a11y` job in its generated gate, which asks the project's
  script first and falls back to the published engine.
