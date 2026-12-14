---
"ai-engineering": minor
---

The npm package now carries the compiled release binary for the machine that packed it, in `prebuilt/`, with the build stamp beside it. `bin/ai-eng.js` runs that binary when the stamp names this package's version, and the TypeScript source under Bun otherwise, so a machine whose target is not the packed one runs slower and never wrong. A governed `ai-eng chain PreToolUse` drops from one Bun start plus the whole TypeScript module graph to one Bun start plus a compiled process: 37-42 ms became 26-33 ms per tool call through the npm entry, and about 20 ms when the binary is called directly, as the release installer does. The tarball grows to roughly 42 MB packed and 94 MB unpacked, with the ceilings stated in `scripts/packed-binary.ts` and checked before any release. `bun run bench` is now a gate, on CPU time over 200 calls, and it fails on a planted 20 ms delay instead of printing a number and exiting 0.
