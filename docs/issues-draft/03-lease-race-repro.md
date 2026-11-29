# Lease: show that two sessions can both take the folder

Labels: `good first issue`, `tests`

## What is wrong

The lane lease says one folder has one writer. It checks and then writes in two separate steps: `runLease` reads the lease and finds no holder (`src/guards/lease.ts:331-334`), then writes its own (`src/guards/lease.ts:335`), and `writeLease` is a plain `writeFileSync` that ignores a failed write (`src/guards/lease.ts:59-69`). Two sessions that interleave between those steps would both be let in. Nobody has shown it, and nobody has shown it cannot happen.

## What to do

1. In `tests/lease.spec.ts`, make the second session read the folder before the first session's write can be seen, and let the guard itself decide. `runLease` reads and writes inside one call (`src/guards/lease.ts:331-335`), so the interleaving has to come from the filesystem: add `import * as fs from "node:fs"` and `spyOn(fs, "readFileSync")`, answering with `"{}"` — which `readLease` reads as no lease — only while a flag you set around the second `runLease` call is on. The suite already spies on that namespace at `tests/adversarial/lock-security.spec.ts:197`, and on `process.stdout` at line 303 of this file, so the shape is there to copy. Then call `runLease(edit(dir, "session-a"), dir, NOW)`, flip the flag, call `runLease(edit(dir, "session-b"), dir, NOW)`, put the spy back, and check who holds the folder.
2. If the second call came back allowed, the guard trusted a read that was already stale: the second session was let in, and row `M-14` stays open. Record whose lease is on disk next to that result, because it says what the write did and does not change the verdict: while it is session A's, the guard's write refused a second writer and the call was let through anyway. Say in a comment that the test records a known gap and that its second read is mocked, and point row `M-14` in [What this misses](../what-this-misses.md) at your test.
3. If the second call is refused, say what stopped it, and we close row `M-14`.

Do not fix the race in the same pull request. A fix changes how the guard behaves for everyone, so it is a separate, reviewed change.

## Done when

`bun test tests/lease.spec.ts` passes with your test, and the pull request says whether the second session got in.

## Where to look

`src/guards/lease.ts`, `tests/lease.spec.ts:53` (the existing suite), `docs/lanes.md`.
