---
"ai-engineering": minor
---

Swift stack pack in `ai-eng init`. A repository with a `Package.swift`, an `*.xcodeproj` or an XcodeGen `project.yml` now receives Swift's real commands in `AGENTS.md` and a `swift` job on `macos-26` in the generated gate that runs them: `swift build -Xswiftc -warnings-as-errors` and `swift test` for a package, `xcodebuild` with the project and scheme the tree names and `SWIFT_TREAT_WARNINGS_AS_ERRORS=YES` for an Xcode project (after `xcodegen generate` for an XcodeGen tree), and `swift format lint --strict --recursive .` and `swiftlint --strict` for all of them. SwiftLint 0.65.1 and XcodeGen 2.49.1 are installed from their release archives against a pinned sha256. A `project.yml` that is not XcodeGen's (a spaCy project, for example) selects nothing. The Linux `check` and `security` jobs and every other stack's contract stay byte for byte what they were.
