#!/bin/sh
# scripts/proof-installed-ci.sh — the pipeline WE INSTALL, exercised end to end on the
# code of the current commit: the machine side, the workflow, the fail-closed gate,
# and the pinning rules. It exists because the installed workflow cannot be trusted
# untested: the npm package it installs does not exist, the trivy ref it names does
# not exist, and three of its steps can never fail.
#
# AI_ENG_BIN lets CI point at the compiled binary while a developer gets the source:
#   AI_ENG_BIN="bun dist/ai-eng" sh scripts/proof-installed-ci.sh
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
# What P2 compares against is what init installs, and init installs the template embedded
# in the binary — so this is the shipped file or nothing. A project with no Swift tree, no
# web floor and no layer rules receives the gate without those optional sections: the a11y
# and swift jobs and the Rust and .NET architecture steps; nothing else in it moves.
TEMPLATE="$REPO/templates/ci.yml.tpl"
without_optional_jobs() {
  sed '/^# ai-eng:a11y-start$/,/^# ai-eng:a11y-end$/d; /^# ai-eng:swift-start$/,/^# ai-eng:swift-end$/d; /^# ai-eng:rust-arch-start$/,/^# ai-eng:rust-arch-end$/d; /^# ai-eng:dotnet-arch-start$/,/^# ai-eng:dotnet-arch-end$/d' "$1"
}
AI_ENG_BIN="${AI_ENG_BIN:-bun run $REPO/src/cli.ts}"
# This script changes directory, so a relative binary path silently points at nothing
# (and `bun dist/ai-eng` asks Bun to interpret a compiled binary as a script).
case "$AI_ENG_BIN" in
  /*|"bun run "*) ;;
  *) echo "proof-installed-ci: AI_ENG_BIN must be an absolute path or 'bun run <file>' (got: $AI_ENG_BIN)" >&2; exit 2 ;;
esac
export AI_ENG_HOME="$(mktemp -d)/ai-eng-home"
export CI=true
export NO_COLOR=1
export AI_ENG_NO_UPDATE_NOTICES=1
FAILED=0
say() { printf '%s\n' "$*"; }
die() { printf 'PROOF FAIL: %s\n' "$*" >&2; FAILED=1; }

# ── P1: the machine side installs with no repo in sight (the template's own step) ──
P1DIR="$(mktemp -d)"; cd "$P1DIR" || exit 1
$AI_ENG_BIN init --global --yes >/dev/null 2>&1 || die "P1: init --global exited non-zero"
[ -f "$AI_ENG_HOME/skills/ai-orchestrator/SKILL.md" ] || die "P1: the installed canon is missing ai-orchestrator"
[ ! -d "$P1DIR/.ai-engineering" ] || die "P1: init --global wrote into the cwd"
say "P1 evidence: canon installed under AI_ENG_HOME, cwd untouched"

# ── P2: a fresh repo receives the workflow, byte-identical to the template ──
P2DIR="$(mktemp -d)"; cd "$P2DIR" || exit 1; git init -q .
$AI_ENG_BIN init --yes --surface claude-code >/dev/null 2>&1 || die "P2: init exited non-zero"
INSTALLED="$P2DIR/.github/workflows/ai-eng-check.yml"
[ -f "$INSTALLED" ] || die "P2: the workflow was not installed"
without_optional_jobs "$TEMPLATE" > "$P2DIR/expected.yml"
cmp -s "$INSTALLED" "$P2DIR/expected.yml" || die "P2: the installed workflow differs from $TEMPLATE"
say "P2 evidence: workflow installed, byte-identical to the non-frontend render of $TEMPLATE"

# ── P3: --ci azure-pipelines installs the Azure gate instead, byte-identical too ──
AZURE_TEMPLATE="$REPO/templates/azure-pipelines.yml.tpl"
P3DIR="$(mktemp -d)"; cd "$P3DIR" || exit 1; git init -q .
$AI_ENG_BIN init --yes --surface claude-code --ci azure-pipelines >/dev/null 2>&1 || die "P3: init --ci azure-pipelines exited non-zero"
without_optional_jobs "$AZURE_TEMPLATE" > "$P3DIR/expected.yml"
cmp -s "$P3DIR/.azure-pipelines/ai-eng-check.yml" "$P3DIR/expected.yml" || die "P3: the installed pipeline differs from $AZURE_TEMPLATE"
[ ! -e "$P3DIR/.github/workflows/ai-eng-check.yml" ] || die "P3: an Azure project also received the GitHub workflow"
say "P3 evidence: Azure pipeline installed, byte-identical to the non-frontend render of $AZURE_TEMPLATE, no GitHub workflow"

# The template's own rules (no fail-open, nothing from npm, every action SHA-pinned,
# one declared version) are asserted in tests/installed-ci.spec.ts, against the same
# bytes P2 proved identical to what init installs. Re-checking them here would be the
# same fact in two places, free to drift, and the asset probe that follows cannot fail.

if [ "$FAILED" = "0" ]; then say "installed-ci: all proofs passed"; else say "installed-ci: FAILED"; fi
exit $FAILED
