# Contributing to ai-engineering

Thanks for helping build ai-engineering. This document covers the rules
that are NOT deducible from the code; everything else, the code and
[AGENTS.md](AGENTS.md) teach.

## Ground rules

- **Never bypass a git hook or a check**: no `--no-verify`, no `-n` on commit,
  no `HUSKY=0`.
- **Never silence a linter**: no `noqa`, `@ts-ignore`, `eslint-disable`, `nosec`.
- **No secrets, no personal data, no machine-specific absolute paths** in any file.
- **Green gate before "done"**: show the output of the check that proves it.
- **A change is read against [VISION.md](VISION.md)**: it says why v6 exists, what it refuses and when a change fits.
- Every PR that changes user-visible behavior (CLI, guards, skills, templates)
  ships with a [changeset](.changeset/README.md). Docs-only and test-only PRs
  do not need one.

## Setup

```bash
bun install          # dependencies
bun run build        # compile dist/ai-eng (skills/templates embedded)
bun test             # unit + adversarial + gates + arch
bun run lint         # oxlint (warnings fail the run)
bun run typecheck    # oxlint --type-aware --type-check (warnings fail the run)
```

The binary is the payload: `skills/`, `agents/` and `templates/` travel inside it as
they are, so an edit there ships with the next build. One thing to regenerate: some skills
carry a copy of a page template or a shared reference, so the folder works on its own.
Edit the source, then run `bun scripts/brand.ts gen` to refresh every copy; the test suite
fails while one is stale. [brand/README.md](brand/README.md#what-gen-writes) lists the
sources. The command also rewrites the landing site's files in `../ai-engineering-web`.

To test the CLI against real repos: `bun link`, then run `ai-eng` anywhere.

## How to work

- Add or update tests for the code you change, even if nobody asked.
- After moving files or changing imports, re-run lint and typecheck.
- Match the existing architecture: `src/cli.ts` dispatches to command entry
  points; implementation lives in `src/{chain,floor,guards,git,surfaces,workflow,wrap}/`.
  The source and its tests define behavior; `docs/history/` keeps the early design
  records. Update the user-facing docs and tests when behavior changes.
- When a feature needs synchronization, use native `git rebase <detected base>`
  from the selected feature checkout after its implementation checkpoints and
  behavior and review gates pass (a UI gate may be `n/a`). The CLI does not run
  rebases. Resolve conflicts in that checkout or abort with `git rebase --abort`.
  If the base moves during the rebase, synchronize again and rerun affected gates.
- Run `ai-eng worktree merge <slug>` only after human app review. The checkpoint
  must be `ready-to-merge`, have every planned gate complete, and record the
  approved review against the exact `reviewed_base` and `reviewed_feature` commit
  IDs. The command creates a normal hook-running merge in a temporary detached
  worktree. It publishes to the detected local base only if that ref still equals
  `reviewed_base`, then refreshes any matching base checkout and verifies the
  exact merge parents and ancestry. The feature worktree and branch remain in
  place after publication; remove them later with `ai-eng worktree rm <slug>`.
- A conflicting merge stays in the temporary detached worktree, not the
  feature. The command attempts to abort and remove that temporary transaction
  and returns an error; the reviewed feature remains available. If temporary
  cleanup cannot be verified, follow the path and state in the error. A refusal
  or pre-publication hook failure also leaves the feature available. If the base
  moved before publication and no matching merge was already published,
  synchronize again, rerun affected gates, and obtain renewed app review. If a
  commit hook fails, fix its reported cause before retrying; rerun affected
  checks and review if the feature or reviewed refs change. After publication,
  refresh or verification failures preserve the feature worktree; resolve the
  obstruction and retry `ai-eng worktree merge <slug>`, which recognizes its
  already-published reviewed merge. Before removing a feature, use
  `ai-eng worktree list` to confirm its exact path and branch, then run
  `ai-eng worktree rm <slug>` when the checkout is safe to remove. A successful
  removal deletes the checkpoint with the worktree; no separate completion
  record or declaration manifest remains.

## Commit and PR conventions

- Conventional Commits, subject at most 50 characters with the detail in the body; both hooks
  (`commit-msg` and `pre-push`) enforce it. An `Assisted-by` trailer, when present in the final
  footer block, must read `Assisted-by: <harness>/<model>` with no spaces in the value.
  Commit messages must carry the `Receipt-Id` trailer
  when the git hooks require it (the hook enforces this).
- PR title: `<area>: <imperative summary>` (e.g. `chain: cache verdicts per tool_use_id`).
- No pull request needs a spec or a task file. A weekly run lists merged changes without a
  complete record in one issue and blocks nothing (design 0.10).
- Local flow: create a feature worktree with `ai-eng worktree new <branch>`,
  synchronize with native `git rebase <detected base>` when needed, publish the
  reviewed merge with `ai-eng worktree merge <slug>`, then remove the worktree
  explicitly when it is no longer needed.
- When the user requests a PR, `ai-pr` pushes and verifies the current branch
  from the current checkout or selected worktree before opening it. It does not
  create or switch branches, and it uses the selected base without assuming local `main`.
- A pull request waits for typecheck, lint, the layer test, build, one full Linux run
  of the suite and gitleaks (`check.yml`). When its changed lines name Windows or macOS,
  it also waits for that system's run (`platforms.yml`, check `systems`). Your commit must
  pass the jobs it will face there.
- Every system, the speed gates, the browser accessibility gate, semgrep, trivy,
  `bun audit`, SonarCloud and Snyk (the last two when their tokens are configured) run
  each night (`scheduled.yml`), and mutation on its own nightly (`mutation.yml`). A failed
  night opens one issue labelled `scheduled-failure`; further failures add to it, and it
  blocks no pull request.
- A risky guard change can be mutated before merge: dispatch `mutation.yml` on the branch
  with scope `changed`.

## Changesets and releases

- `bun run changeset` → pick bump (patch: fixes · minor: new verbs/flags/skills ·
  major: breaking CLI surface, a field removed from the event
  envelope schema since the base commit, or a new blocking rule — an advisory rule
  promoted to blocking counts — since the base commit) + one-sentence summary.
- Merge to `main` → `.github/workflows/version.yml` opens a Version PR that bumps
  `package.json` and `CHANGELOG.md`; it does not publish. The same PR carries the
  `AI_ENG_VERSION` pin in `templates/ci.yml.tpl` and `templates/azure-pipelines.yml.tpl`:
  `bun run version-packages` is `changeset version` followed by
  `scripts/sync-ci-template-pins.ts`, so the pin follows `package.json` without anyone
  remembering a step. The event envelope schema
  `tests/fixtures/release/envelope.schema.json` is not that pin. The copy lives in this
  repository; its source, `platform-contracts`, is retired at version 1.0.0. Its record
  `tests/fixtures/release/platform-contracts.pin.json` names the version and commit it
  was copied from and the SHA-256 of the copy, and a person who changes the copy updates
  that SHA-256.
  This repository's own gate, `.github/workflows/ai-eng-check.yml`,
  is the exception: nothing syncs it, so bump its `AI_ENG_VERSION` by hand once the
  version is public — a Version PR that pinned it would download a governor that does
  not exist yet.
- Dispatch `.github/workflows/release.yml` with a channel: `integration` ships a
  candidate (GitHub prerelease + npm `next`), `production` ships the real one
  (GitHub release marked latest + npm `latest`). It gates the dispatched SHA (lint,
  typecheck, full suite, build), runs `scheduled.yml` and the whole mutation campaign on
  it (hours when little is cached), builds the 8 binaries, packs one npm tarball —
  smoke-tested against its recorded digest and described by a runtime-only CycloneDX
  SBOM that names its sha256 — and publishes that
  exact tarball, checked against its digest, under OIDC trusted publishing.
- Before anything is built, the `policy` job runs `scripts/release-policy.ts`: the
  release tag (`v` + the `package.json` version) must already exist as an annotated tag
  SSH-signed by an allowlisted key on exactly the commit you dispatch (the job passes
  `--sha "$GITHUB_SHA"` and refuses a tag on any other commit), and every row of
  `NOTICE.md` must read `verified`.
  An owner sets two repository variables after verifying the signer:
  `RELEASE_ALLOWED_SIGNERS` (the key's `allowed_signers` line, `<principal> <public key>`)
  and `RELEASE_SIGNER_FINGERPRINTS` (its `SHA256:` fingerprint from
  `ssh-keygen -lf <key>.pub`; comma- or newline-separated). The release owner signs and
  pushes the tag on the commit it will dispatch, then dispatches that commit:
  `git -c gpg.format=ssh -c user.signingKey=<path to key>.pub tag -s vX.Y.Z -m "vX.Y.Z" <commit>`
  then `git push origin vX.Y.Z`. Never move or re-sign an existing tag; cut a new version.
  To check before dispatching: `bun scripts/release-policy.ts --tag vX.Y.Z --sha <commit>`.
- The policy lives in the workflow file, so a branch could ship a copy without it. Restrict
  the `release` environment's deployment branches to `main` (Settings → Environments →
  release → Deployment branches) so only `main`'s `release.yml` can reach the npm and
  GitHub publish steps.

## Reporting bugs and security issues

- Bugs: GitHub Issues with repro steps and `ai-eng doctor` output.
- Vulnerabilities: **never** a public issue — follow [SECURITY.md](SECURITY.md).
