---
"ai-engineering": minor
---

`ai-eng doctor --json` prints one JSON document (`urn:ai-eng:doctor:1`) on stdout instead of the human frame, carrying the checks and this machine's p50 and p95 latency for each gate class (per tool call, session start, session end, Stop, commit and push), with a class that has no receipts reporting nulls; the human `ai-eng doctor` output and exit codes are unchanged.
