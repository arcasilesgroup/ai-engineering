---
name: web-page-check
description: Measures the web pages a change reaches, before and after it, and lists only the faults the change brings. Open after the last commit and before the merge card when a change touches what a web page shows.
license: Apache-2.0
---

# Web page check

This is advice: the merge card goes up whatever it finds. If it cannot start or finish within
ten minutes, waiting included, stop it, say so in the report and go on.

1. Build the base commit and your version, each into its own folder in your temporary folder,
   and serve both on `127.0.0.1`. Never measure a hot-reload server.
2. Pick the pages your change reaches, five at most. When a shared style reaches more, take one
   page of each layout.
3. Measure those pages on both, from an empty folder, into `before.json` and `after.json`:

   ```sh
   npx --yes @arcasiles/web-quality@1.4.0 --base http://127.0.0.1:<port> --routes <page> <page> --json before.json --quiet
   ```

4. List the faults your change brings. Older faults do not count:

   ```sh
   node -e '
   const [before, after] = process.argv.slice(1).map((file) =>
     JSON.parse(require("fs").readFileSync(file, "utf8")).findings.filter((fault) => fault.severity !== "warning"));
   // Numbers, positions, ports and quoted text move with any edit, so they do not make a fault new.
   const nameOf = ({ check, page, width, message }) => {
     const placed = message.replace(/https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/g, "").replace(/:nth-[a-z-]+\(\d+\)/g, "");
     // The quoted address is what tells one broken link from another.
     const steady = check === "links" ? placed : placed.replace(/"[^"]*"/g, "").replace(/\d+(\.\d+)?/g, "#");
     return [check, page, width, steady].join("|");
   };
   const known = before.map(nameOf);
   const brought = after.filter((fault) => {
     const index = known.indexOf(nameOf(fault));
     if (index >= 0) known.splice(index, 1);
     return index < 0;
   });
   for (const { page, width, check, message } of brought) console.log(`${page} @${width}px [${check}] ${message}`);
   console.log(`${brought.length} new faults`);
   ' before.json after.json
   ```

5. Fix a real fault your change brought when the fix is small, and name the others.
6. Put one line in your report, with the time from step 1 to here, waiting included:
   `Page check: 3 pages, 2 new faults (1 fixed, 1 false alarm), 4 min.` or
   `Page check: did not run, <why>, 10 min.`
