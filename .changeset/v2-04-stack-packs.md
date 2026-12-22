---
"ai-engineering": minor
---

The wave-1 stack packs: both generated pipelines now check TypeScript and JavaScript (with React and Svelte), .NET, Rust, GitHub workflows and shell scripts, installing from a Bun, npm, pnpm or yarn lockfile, so a warning that passed the gate before can fail it. The Stop stage also runs the tests of the changed packages inside its 20 s budget, and a failing test keeps the turn from ending.
