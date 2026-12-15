---
"ai-engineering": minor
---

The traceability gate `ai-eng check run conformance.traceability` now enforces all seven refusals of design 26.3 (missing test, unknown id, unrecorded skip, missing design source, uncovered changed file, undeclared command/flag/schema, unallowed growth) plus the design-lock SHA-256 check that fails closed on a missing lock or document. It emits a `platform-contracts` `arcasiles.check-result/v1` record and a `conformance.json` artefact, takes `--task`, `--base` and `--out`, and runs in `check.yml` on every push and pull request.
