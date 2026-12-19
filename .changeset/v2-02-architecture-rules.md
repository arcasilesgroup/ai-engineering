---
"ai-engineering": minor
---

Layer rules now run natively per stack (design 9.4, D-014): one function finds a project's rules in the configuration of its own tool, doctor reports the file, init adds the Rust and .NET architecture runs to both CI templates only when those rules exist, and the Stop hook runs dependency-cruiser or cargo-deny inside its budget when the turn changed a file of that stack. A violation is refused as one line naming the file or crate, the layer it must not use, the rule's reason and the fix; a missing tool or an expired budget is reported as not run, and the .NET architecture test, which needs a build, is recorded as not run at Stop until V2-03. The rule files themselves — dependency-cruiser config, deny.toml bans and ArchUnitNET assertions and references — join the protected settings table, and `/ai-refresh-project` names the Rust and .NET tools when it proposes rules.
