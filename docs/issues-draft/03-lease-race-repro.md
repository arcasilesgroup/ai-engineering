# Lease: show that two sessions can both take the folder

Labels: `good first issue`, `tests`

## What is wrong

The lane lease says one folder has one writer. It checks and then writes in two separate steps: `runLease` reads the lease and finds no holder (`src/guards/lease.ts:331-334`), then writes its own (`src/guards/lease.ts:335`), and `writeLease` is a plain `writeFileSync` that ignores a failed write (`src/guards/lease.ts:59-69`). Two sessions that interleave between those steps would both be let in. Nobody has shown it, and nobody has shown it cannot happen.

## What to do

1. In `tests/lease.spec.ts`, stage the interleaving by hand, because nothing exported splits the two steps: `runLease` reads and writes inside one call (`src/guards/lease.ts:331-335`) and `writeLease` stays private. Read the lease as session A would (`readLease(dir)`), read it again as session B would, then write A's lease and B's lease to `join(gitDirOf(dir)!, "ai-eng", "lease.json")` in that order — this suite already writes that file itself at `tests/lease.spec.ts:244` — and check who holds the folder afterwards.
2. If the second write replaces the first and nothing notices, both sessions were let in. Say in a comment that it records a known gap, and point row `M-14` in [What this misses](../what-this-misses.md) at your test.
3. If something in that sequence stops the second session, say what it was, and we close row `M-14`.

Do not fix the race in the same pull request. A fix changes how the guard behaves for everyone, so it is a separate, reviewed change.

## Done when

`bun test tests/lease.spec.ts` passes with your test, and the pull request says whether the second session got in.

## Where to look

`src/guards/lease.ts`, `tests/lease.spec.ts:53` (the existing suite), `docs/lanes.md`.
