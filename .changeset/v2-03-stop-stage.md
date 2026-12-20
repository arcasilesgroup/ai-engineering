---
"ai-engineering": minor
---

The Stop stage now lives in one place, called by the Stop hook and by `ai-eng check run --stage stop [--json]`. It compares protected settings with HEAD every time, runs only the stack warning checks and architecture tool whose files changed, and remembers each passing check by a hash of HEAD plus the bytes of its changed inputs and configuration and the names of its deleted ones in `.ai-engineering/cache/stop.json`; a failure, a missing tool or an expired budget is never remembered. The .NET architecture test runs `dotnet test` on the ArchUnitNET project after `dotnet build` inside the same 20 s budget, and `bun run bench --stage stop` prints the stage's `p95_ms` on a fixture.
