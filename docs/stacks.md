# The stack packs

`ai-eng init` writes the commands a repository actually runs, and a CI gate that runs them.
Which commands depends on one question — what builds the product here — and the answer is
read from the tree, never asked. It lands in `AGENTS.md` under **Build and test commands**,
where a coding agent reads it before its first edit.

## What detection reads

| Stack | The file that says so | The line `AGENTS.md` receives |
|---|---|---|
| JavaScript | `package.json` | `tsc --noEmit`, `oxlint`, `bun test` |
| Rust | `Cargo.toml` | `cargo check`, `clippy`, `cargo test` |
| Go | `go.mod` | `go vet`, `golangci-lint`, `go test` |
| Python | `pyproject.toml` | `mypy`, `ruff`, `pytest` |
| Swift | `Package.swift`, an XcodeGen `project.yml`, `*.xcodeproj` | the build, `swift format lint --strict --recursive .`, `swiftlint --strict`, the tests (see below) |

The first match wins, and Swift is asked last: a tree carrying any of the other manifests
keeps the line it always had, even beside a Swift file. A Capacitor plugin, for example,
ships a root `Package.swift` next to its `package.json`, and stays a JavaScript project with
no `swift` job. A `project.yml` counts only when it is XcodeGen's: a `name` and a `targets`
map whose entries declare a `platform` or a `type`. Other tools use the same file name (a
spaCy project does), so no repository that was not Swift receives a different line than it
did before.

Which Swift build depends on the file that defines it, in this order:

| The tree has | Build | Test |
|---|---|---|
| `Package.swift` | `swift build` | `swift test` |
| an XcodeGen `project.yml` named `App` | `xcodegen generate`, then `xcodebuild -project App.xcodeproj -scheme <scheme> build` | the same `xcodebuild` line ending in `test` |
| `App.xcodeproj` | `xcodebuild -project App.xcodeproj -scheme <scheme> build` | the same `xcodebuild` line ending in `test` |

The scheme is read from the tree: for XcodeGen, the target whose `type` is `application`,
or the project `name` when there is none; for a committed `.xcodeproj`, its one shared
scheme under `xcshareddata/xcschemes`, or the project's file name when it shares none or
several. A project whose scheme carries another name has no supported way to change the
generated line yet; that is a follow-up.

A tree with none of those files gets `typecheck: (detect your language here) · test: (your
runner)`, a placeholder that says a person has to fill it in.

## The Swift pack

A Swift tree needs more than a line of text, because its build runs on a toolchain no Linux
runner carries. Three pieces arrive together, and only for a Swift tree:

- **The commands above**, plus the reason they hold. A warning that only warns never fails a
  build, so the generated contract says where the project declares it an error, target by
  target: `swiftSettings: [.treatAllWarnings(as: .error)]` (SE-0480) in `Package.swift`
  for a package, and `SWIFT_TREAT_WARNINGS_AS_ERRORS = YES` in each target's build
  settings for an Xcode or XcodeGen project. The build command passes no switch of its
  own: on the command line it would reach remote package dependencies too, which are built
  with `-suppress-warnings`, and the compiler rejects that pair.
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
- **One `.swiftlint.yml`, so the two linters agree.** At their defaults they contradict each
  other: swift format wants a trailing comma after the last element of a multi-line list,
  and SwiftLint's `trailing_comma` rule forbids it, so no such list (`swift package init`
  writes some) could pass both. `init` writes a `.swiftlint.yml` that disables
  `trailing_comma` and leaves the comma to swift format. Making SwiftLint require the comma
  (`mandatory_comma: true`) does not work either: swift format removes the comma from a
  one-element list, such as the `products:` list `swift package init` writes, and
  SwiftLint would then demand it back. It also excludes `.build`, because
  SwiftLint lints it by default and an agent running the AGENTS.md commands in order has
  built before it lints. A project that already has a `.swiftlint.yml` keeps its own.

The `check` job still installs the governor and runs a JavaScript project's declared scripts;
when the project declares layer rules for Rust or .NET it also carries that stack's
architecture step. With `[bans]` `wrappers` in `deny.toml` it downloads the cargo-deny 0.22.3
binary, checks its sha256 and runs `./cargo-deny check bans`; with an ArchUnitNET test project
it runs `dotnet test` on the project with the SDK the runner carries. A project with neither
rule source gets neither step. At Stop the same tools run inside the shared 20 s budget when the
turn changed a file of that stack, `dotnet test` after `dotnet build`. The `security` job is unchanged: gitleaks, semgrep and trivy on
`ubuntu-latest`. Every action the gate declares stays pinned by commit SHA.

## The wave-1 packs in the gate

Both generated pipelines carry one step per stack. Each step looks for its own stack in the
tree when it runs and says so where there is none, so a stack added later needs no new gate
file. A push starts the pipeline, and a finding fails it. The local `pre-push` hook does not run
these checks.

| Stack | Runs when | Commands in the gate | Tests at Stop |
|---|---|---|---|
| TypeScript, JavaScript | `package.json` at the root | install from the Bun, npm, pnpm or yarn lockfile; the declared `typecheck`, `lint`, `test` and `arch` scripts; `tsc --noEmit` when `typescript` is declared and there is a `tsconfig.json`; `eslint --max-warnings 0 .` when ESLint is declared; a declared tool that is not installed fails | `<package manager> run test` |
| React | ESLint declared | the same `eslint` line, with the rules the project's own config loads | the same |
| Svelte | `svelte` declared | `svelte-check --fail-on-warnings`; a project that declares Svelte without `svelte-check` fails | the same |
| .NET | a tracked solution or project | `dotnet build -warnaserror`, then `dotnet test` | `dotnet test` |
| Rust | `Cargo.toml` at the root | `cargo clippy --workspace --all-targets --all-features -- -D warnings`, then `cargo test --workspace --all-features` | `cargo test` |
| YAML | a tracked GitHub workflow | actionlint 1.7.12, checked against its sha256 | none: there is no test runner |
| Bash | a tracked `*.sh` or `*.bash` | `shellcheck` | none: there is no test runner |

A Yarn project runs these tools through `yarn run`. A React project is only as covered as its ESLint config: `ai-eng` installs no plugin. Coverage
reports, the release SBOM, `zizmor`, `shfmt` and the Azure Pipelines schema check from design
9.2 are not part of these steps yet.

## What it is not

- Only GitHub Actions receives the macOS job. An Azure Pipelines project gets the pipeline it
  always did, Swift or not.
- It adds no rule and changes no rule's level. These are the commands the existing checks
  run on a new stack.
- It installs no tool on your machine. `Xcode` cannot be installed unattended, so the job
  uses the one the runner ships; a later `doctor` check will name the exact command when a
  local toolchain is missing.
- Layer rules for Swift are not wired yet: `archRules` recognises dependency-cruiser,
  import-linter, depguard, cargo-deny `wrappers` and ArchUnitNET, and no Swift tool is among
  them.
- It does not cover a repository that mixes Swift with another stack, nor a Swift package
  that builds only for iOS and needs an iOS destination. Both are follow-ups.
