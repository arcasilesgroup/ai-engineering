# The stack packs

`ai-eng init` writes the commands a repository actually runs, and a CI gate that runs them.
Which commands depends on one question — what builds the product here — and the answer is
read from the tree, never asked. It lands in `AGENTS.md` under **Build and test commands**,
where a coding agent reads it before its first edit.

## What detection reads

| Stack | The file that says so | The line `AGENTS.md` receives |
|---|---|---|
| Swift | `Package.swift`, `*.xcodeproj`, `project.yml` | `swift build -Xswiftc -warnings-as-errors`, then `swift format lint --strict`, `swiftlint --strict`, `swift test` |
| JavaScript | `package.json` | `tsc --noEmit`, `oxlint`, `bun test` |
| Rust | `Cargo.toml` | `cargo check`, `clippy`, `cargo test` |
| Go | `go.mod` | `go vet`, `golangci-lint`, `go test` |
| Python | `pyproject.toml` | `mypy`, `ruff`, `pytest` |

The first match wins, and Swift is asked first on purpose: an Xcode repository often carries
a `package.json` for its scripts or its documentation site, and the Swift manifest is the
file that says what the product is. Nothing else about the order changed, so no repository
that was not Swift receives a different line than it did before.

A tree with none of those files gets `typecheck: (detect your language here) · test: (your
runner)`, a placeholder that says a person has to fill it in.

## The Swift pack

A Swift tree needs more than a line of text, because its build runs on a toolchain no Linux
runner carries. Three pieces arrive together, and only for a Swift tree:

- **The commands above**, plus the reason they hold. A warning that only warns never fails a
  build, so the generated contract says where it becomes an error: `.treatAllWarnings(as:
  .error)` in each target's `swiftSettings` (SE-0480) for a package, and
  `SWIFT_TREAT_WARNINGS_AS_ERRORS = YES` for an Xcode target. The build command carries
  `-Xswiftc -warnings-as-errors` as well, so a manifest that has not declared the setting
  yet still fails on a warning.
- **A `swift` job in the generated gate**, on `macos-26`. The image is named rather than
  `macos-latest`, because a moving image would change the compiler under a build that
  stayed green. The job installs SwiftLint 0.65.1 from its own release archive and compares
  the bytes against a sha256 before using them — the runner image's copy drifts, and a lint
  rule that changes with the image changes the gate. `swift format` needs no install: it
  ships inside the toolchain.
- **Lint before build, on purpose.** `swift format lint --strict --recursive .` rejects a
  formatting finding, and both linters run `--strict` because a finding that only warns
  never fails a gate. Running it after the build would lint `.build`, which is a toolchain's
  own output that the project never wrote.

The `check` and `security` jobs are unchanged: `check` still installs the governor and runs
a JavaScript project's declared scripts, `security` still runs gitleaks, semgrep and trivy on
`ubuntu-latest`. Every action the gate declares stays pinned by commit SHA.

A tree that carries an Xcode project and no `Package.swift` gets the job and a red run that
names what to add: this job builds a package, and a scheme name is the project's to know.
An empty job is never green.

## What it is not

- Only GitHub Actions receives the macOS job. An Azure Pipelines project gets the pipeline it
  always did, Swift or not.
- It adds no rule and changes no rule's level. These are the commands the existing checks
  run on a new stack.
- It installs no tool on your machine. `Xcode` cannot be installed unattended, so the job
  uses the one the runner ships; a later `doctor` check will name the exact command when a
  local toolchain is missing.
- Layer rules for Swift are not wired yet: `.ai-engineering/arch.rules.json` still expects
  the dependency tool of the languages listed above. `ai-eng doctor` now reads a package's
  manifest as code, so a Swift repository is told where its layer rules come from rather
  than being called empty.
- When a generated line does not fit a repository, the override lives in
  `.ai-engineering/overrides.toml` with a reason and an expiry date — never a hand-edited
  gate.
