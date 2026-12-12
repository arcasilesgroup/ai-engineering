# The stack packs

`ai-eng init` writes the commands a repository actually runs, and a CI gate that runs them.
Which commands depends on one question — what builds the product here — and the answer is
read from the tree, never asked. It lands in `AGENTS.md` under **Build and test commands**,
where a coding agent reads it before its first edit.

## What detection reads

| Stack | The file that says so | The line `AGENTS.md` receives |
|---|---|---|
| Swift | `Package.swift`, an XcodeGen `project.yml`, `*.xcodeproj` | the build, `swift format lint --strict --recursive .`, `swiftlint --strict`, the tests (see below) |
| JavaScript | `package.json` | `tsc --noEmit`, `oxlint`, `bun test` |
| Rust | `Cargo.toml` | `cargo check`, `clippy`, `cargo test` |
| Go | `go.mod` | `go vet`, `golangci-lint`, `go test` |
| Python | `pyproject.toml` | `mypy`, `ruff`, `pytest` |

The first match wins, and Swift is asked first on purpose: an Xcode repository often carries
a `package.json` for its scripts or its documentation site, and the Swift manifest is the
file that says what the product is. A `project.yml` counts only when it is XcodeGen's: a
`name` and a `targets` map whose entries declare a `platform` or a `type`. Other tools use
the same file name (a spaCy project does), so a Python repository with a spaCy
`project.yml` keeps `mypy · ruff · pytest`. Nothing else about the order changed, so no
repository that was not Swift receives a different line than it did before.

Which Swift build depends on the file that defines it, in this order:

| The tree has | Build | Test |
|---|---|---|
| `Package.swift` | `swift build -Xswiftc -warnings-as-errors` | `swift test` |
| an XcodeGen `project.yml` named `App` | `xcodegen generate`, then `xcodebuild -project App.xcodeproj -scheme App SWIFT_TREAT_WARNINGS_AS_ERRORS=YES build` | the same `xcodebuild` line ending in `test` |
| `App.xcodeproj` | `xcodebuild -project App.xcodeproj -scheme App SWIFT_TREAT_WARNINGS_AS_ERRORS=YES build` | the same `xcodebuild` line ending in `test` |

The scheme is the project's name: the XcodeGen `name`, or the `.xcodeproj` file name. A
project whose app scheme carries another name overrides the line (see below).

A tree with none of those files gets `typecheck: (detect your language here) · test: (your
runner)`, a placeholder that says a person has to fill it in.

## The Swift pack

A Swift tree needs more than a line of text, because its build runs on a toolchain no Linux
runner carries. Three pieces arrive together, and only for a Swift tree:

- **The commands above**, plus the reason they hold. A warning that only warns never fails a
  build, so the generated contract says where it becomes an error: `.treatAllWarnings(as:
  .error)` in each target's `swiftSettings` (SE-0480) for a package, and
  `SWIFT_TREAT_WARNINGS_AS_ERRORS = YES` for an Xcode target. The build command carries
  the setting as well (`-Xswiftc -warnings-as-errors` or `SWIFT_TREAT_WARNINGS_AS_ERRORS=YES`),
  so a project that has not declared it yet still fails on a warning.
- **A `swift` job in the generated gate**, on `macos-26`. The image is named rather than
  `macos-latest`, because a moving image would change the compiler under a build that
  stayed green. The job installs SwiftLint 0.65.1 from its own release archive and compares
  the bytes against a sha256 before using them — the runner image's copy drifts, and a lint
  rule that changes with the image changes the gate. An XcodeGen tree also receives
  XcodeGen 2.49.1 the same way, version and sha256 pinned, and the job runs
  `xcodegen generate` before it lints or builds. `swift format` needs no install: it ships
  inside the toolchain.
- **Lint before build, on purpose.** `swift format lint --strict --recursive .` rejects a
  formatting finding, and both linters run `--strict` because a finding that only warns
  never fails a gate. Running it after the build would lint `.build`, which is a toolchain's
  own output that the project never wrote.

The `check` and `security` jobs are unchanged: `check` still installs the governor and runs
a JavaScript project's declared scripts, `security` still runs gitleaks, semgrep and trivy on
`ubuntu-latest`. Every action the gate declares stays pinned by commit SHA.

## What it is not

- Only GitHub Actions receives the macOS job. An Azure Pipelines project gets the pipeline it
  always did, Swift or not.
- It adds no rule and changes no rule's level. These are the commands the existing checks
  run on a new stack.
- It installs no tool on your machine. `Xcode` cannot be installed unattended, so the job
  uses the one the runner ships; a later `doctor` check will name the exact command when a
  local toolchain is missing.
- Layer rules for Swift are not wired yet: `.ai-engineering/arch.rules.json` still expects
  the dependency tool of the languages listed above.
- When a generated line does not fit a repository, the override lives in
  `.ai-engineering/overrides.toml` with a reason and an expiry date — never a hand-edited
  gate.
