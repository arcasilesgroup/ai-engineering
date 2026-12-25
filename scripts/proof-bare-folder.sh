#!/bin/sh
# scripts/proof-bare-folder.sh — the compiled binary of this checkout on a folder nothing
# governs: init, doctor, uninstall (§18 H2). check.yml runs it on Linux, platforms.yml on
# macOS and Windows. It writes the machine carriers under HOME, so CI runs it, on a
# throwaway runner.
set -eu
REPO="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$REPO/dist/ai-eng"

# Outside the checkout: a folder inside it inherits this repository's policy, and `init`,
# which runs `git init` first, would make a repository nested inside the CI checkout.
mkdir "$RUNNER_TEMP/demo"
cd "$RUNNER_TEMP/demo"
"$BIN" init --yes --surface claude-code
test -f AGENTS.md
test -f .ai-engineering/ai-eng.lock
# Claude Code's carrier is machine-scope: it reads the user file, and a repo copy would be
# a path the host never loads (docs/global-carriers.md).
test -f "$HOME/.claude/settings.json"
"$BIN" doctor
echo "" | "$BIN" uninstall
test -f AGENTS.md
test -f DECISIONS.md
echo "uninstall left the contract files in place"
