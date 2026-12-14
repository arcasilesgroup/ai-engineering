#!/bin/sh
# scripts/toolchain.sh — the CI toolchain, installed the only way this repository is
# allowed to install it. The repository's action policy is `selected`: GitHub-owned
# actions plus nine org patterns. A workflow that names anything outside that list
# never starts at all — startup_failure, no logs, no jobs — so every action a workflow
# uses has to be inside it.
#
# So every tool here is a download whose bytes are checked against the publisher's own
# checksum file: the version says which release we asked for, the sha256 says the bytes
# we got are that release. Version and checksum live here, once, for every workflow.
#
# bun is NOT here: it comes from `oven-sh/setup-bun`, which runs on every OS the build
# matrix needs and is maintained upstream. This script exists for the tools the
# org's pattern list does not cover.
#
# ShellCheck is here for what actionlint does with it: actionlint runs shellcheck over
# every workflow `run:` block only when shellcheck is on PATH, so a runner whose image
# carries an old shellcheck checks those blocks against old rules and says nothing.
# The runner image lags the release that knows a new rule (SC2337 among them), so the
# pin is what makes the rule run in CI at all.
#
# Usage: sh scripts/toolchain.sh trivy gitleaks actionlint shellcheck
set -eu

TRIVY_VERSION=0.74.0
TRIVY_SHA256=2ae6fe3ee734b7fdf11335663e18c75ea12dccc76062f09f164a3b0f8be4371a
GITLEAKS_VERSION=8.30.0
GITLEAKS_SHA256=79a3ab579b53f71efd634f3aaf7e04a0fa0cf206b7ed434638d1547a2470a66e
ACTIONLINT_VERSION=1.7.12
ACTIONLINT_SHA256=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
SHELLCHECK_VERSION=0.12.0
SHELLCHECK_SHA256=11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e

if [ "$#" = "0" ]; then
  echo "usage: sh scripts/toolchain.sh trivy|gitleaks|actionlint|shellcheck [...]" >&2
  exit 2
fi

bin="${HOME}/.local/bin"
mkdir -p "$bin"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fetch() { # url sha256 outfile
  curl -sSfL -o "$3" "$1"
  echo "$2  $3" | sha256sum -c - >/dev/null || {
    echo "toolchain: sha256 mismatch for $1 — refusing to install it" >&2
    exit 1
  }
  echo "  ✓ $(basename "$3") — sha256 verified"
}

install_trivy() {
  fetch "https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz" "$TRIVY_SHA256" "$tmp/trivy.tgz"
  tar -xzf "$tmp/trivy.tgz" -C "$tmp" trivy
  install -m 0755 "$tmp/trivy" "$bin/trivy"
  echo "  ✓ trivy ${TRIVY_VERSION} → ${bin}/trivy"
}

install_actionlint() {
  fetch "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz" "$ACTIONLINT_SHA256" "$tmp/actionlint.tgz"
  tar -xzf "$tmp/actionlint.tgz" -C "$tmp" actionlint
  install -m 0755 "$tmp/actionlint" "$bin/actionlint"
  echo "  ✓ actionlint ${ACTIONLINT_VERSION} → ${bin}/actionlint"
}

install_shellcheck() {
  # The release is an archive of a versioned directory, not a bare binary.
  fetch "https://github.com/koalaman/shellcheck/releases/download/v${SHELLCHECK_VERSION}/shellcheck-v${SHELLCHECK_VERSION}.linux.x86_64.tar.gz" "$SHELLCHECK_SHA256" "$tmp/shellcheck.tgz"
  tar -xzf "$tmp/shellcheck.tgz" -C "$tmp" "shellcheck-v${SHELLCHECK_VERSION}/shellcheck"
  install -m 0755 "$tmp/shellcheck-v${SHELLCHECK_VERSION}/shellcheck" "$bin/shellcheck"
  echo "  ✓ shellcheck ${SHELLCHECK_VERSION} → ${bin}/shellcheck"
}

install_gitleaks() {
  fetch "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" "$GITLEAKS_SHA256" "$tmp/gitleaks.tgz"
  tar -xzf "$tmp/gitleaks.tgz" -C "$tmp" gitleaks
  install -m 0755 "$tmp/gitleaks" "$bin/gitleaks"
  echo "  ✓ gitleaks ${GITLEAKS_VERSION} → ${bin}/gitleaks"
}

for tool in "$@"; do
  case "$tool" in
    trivy | gitleaks | actionlint | shellcheck) "install_${tool}" ;;
    *) echo "toolchain: '${tool}' is not one of trivy, gitleaks, actionlint, shellcheck" >&2; exit 2 ;;
  esac
done

# Later steps find them: GitHub reads this file after the step finishes.
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$bin" >> "$GITHUB_PATH"
  echo "  ✓ ${bin} appended to \$GITHUB_PATH"
fi
