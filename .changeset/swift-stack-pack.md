---
"ai-engineering": minor
---

Swift stack pack in `ai-eng init`. A repository with a `Package.swift`, an `*.xcodeproj` or an XcodeGen `project.yml` now receives Swift's real commands in `AGENTS.md` (`swift build -Xswiftc -warnings-as-errors`, `swift format lint --strict`, `swiftlint --strict`, `swift test`, plus where warnings become errors) and a `swift` job on `macos-26` in the generated gate, with SwiftLint 0.65.1 installed from its release archive against a pinned sha256. The Linux `check` and `security` jobs and every other stack's contract stay byte for byte what they were.
