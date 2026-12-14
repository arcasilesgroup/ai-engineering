---
"ai-engineering": minor
---

Accessibility switches on by detection, with no file to write. `ai-eng init` now writes the `a11y` job into a generated gate for every tree that renders a page — a rendering dependency in `package.json` (`next`, `astro`, `vite`, `svelte`, `vue`, `react-dom` and the rest), an `index.html` at a web root, or a static site's own config — and every tree that renders nothing keeps the gate it already had, byte for byte. A web project no longer needs a `web-floor.config.*` to be measured: that file is now only an optional override of the base URL, routes, widths and storage state the engine reads by itself.

The job asks the project's own `a11y`, `web:floor` or `web-floor` script first. With none declared it runs the published engine, `bunx --bun @arcasiles/web-quality@1.0.0`, against the routes the config names or every page the build left in `dist`, `build`, `out`, `public` or `_site`; with neither a script nor a built page it fails naming both, so nothing to run is never a green job and a browser is never downloaded.

`ai-eng doctor` reports the fact the gate was decided from: the evidence that the tree renders a page, and what the `a11y` job will run for it — the project's script, the published engine, or the override the project declared. A floor config in a tree that renders nothing is a warning, because detection selects the job and no job would read that file. `vite` joins the rendering dependencies, and a committed fixture (`packages/web-floor/tests/fixtures/web-ui`) proves a raw hex and an unlabeled button fail the run with no config file present.
