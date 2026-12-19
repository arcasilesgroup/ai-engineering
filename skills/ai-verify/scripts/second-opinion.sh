#!/usr/bin/env bash
# Spawn an independent, read-only reviewer (a fresh agent session) to review a change.
#
# Usage: second-opinion.sh <packet-path> [--model <model>]
#
# Prints the reviewer's report to stdout and also writes it next to the packet
# as <packet-basename>.review.md so it survives for later reference.
#
# The reviewer gets Read/Grep/Glob only. It cannot edit, run commands, or reach
# MCP servers, so bypassing its permission prompts is safe -- there is nothing
# destructive in its toolset. This matters: a review that stops halfway to ask
# for permission just hangs the parent session.

set -uo pipefail

PROG="second-opinion.sh"

usage() {
  cat <<'EOF'
usage: second-opinion.sh <packet-path> [--model <model>]
Spawn an independent read-only reviewer and print its report.
flags:
  --model MODEL  pass --model MODEL to the reviewer
  -h, --help     print this help
exit codes: 0 ok, 1 findings or failure, 2 usage error
EOF
}

usage_error() {
  local message="$1" code="$2" hint="${3:-Run \`second-opinion.sh --help\` for flags and exit codes}"
  printf 'error: %s\ncode: %s\nhelp[1]:\n  %s\n' "$message" "$code" "$hint"
  exit 2
}

run_error() {
  local message="$1" code="$2" hint="$3"
  printf 'error: %s\ncode: %s\nhelp[1]:\n  %s\n' "$message" "$code" "$hint"
  exit 1
}

PACKET=""
MODEL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --model)
      if [[ $# -lt 2 || -z "$2" ]]; then
        usage_error "--model needs a value" "MISSING_ARGUMENT" "Run \`second-opinion.sh <packet-path> --model <model>\`"
      fi
      MODEL="$2"
      shift 2
      ;;
    -*)
      usage_error "unknown flag $1" "UNKNOWN_FLAG" "Run \`second-opinion.sh --help\` for flags and exit codes"
      ;;
    *)
      if [[ -n "$PACKET" ]]; then
        usage_error "unexpected argument $1" "INVALID_ARGUMENT" "Pass one packet path: \`second-opinion.sh <packet-path>\`"
      fi
      PACKET="$1"
      shift
      ;;
  esac
done

if [[ -z "$PACKET" ]]; then
  usage_error "no packet path given" "MISSING_ARGUMENT" "Run \`second-opinion.sh <packet-path>\`"
fi

if [[ ! -f "$PACKET" ]]; then
  usage_error "packet not found: $PACKET" "PACKET_NOT_FOUND" "Write the packet first or pass its path: \`second-opinion.sh <packet-path>\`"
fi

if ! command -v claude >/dev/null 2>&1; then
  run_error "'claude' is not on PATH; cannot spawn a reviewer." "MISSING_DEPENDENCY" "Install Claude Code or put \`claude\` on PATH, then rerun."
fi

# Resolve to an absolute path so the reviewer reads exactly this file rather
# than globbing for something with a similar name.
PACKET="$(cd "$(dirname "$PACKET")" && pwd)/$(basename "$PACKET")"
OUT="${PACKET%.md}.review.md"

CLAUDE_COMMAND=(
  claude -p "Read $PACKET and follow its instructions exactly."
  --tools "Read,Grep,Glob"
  --permission-mode bypassPermissions
  --strict-mcp-config
  --no-session-persistence
)
if [[ -n "$MODEL" ]]; then
  CLAUDE_COMMAND+=(--model "$MODEL")
fi
"${CLAUDE_COMMAND[@]}" < /dev/null > "$OUT" 2>&1
STATUS=$?

if [[ $STATUS -ne 0 ]]; then
  printf 'error: %s\ncode: %s\nhelp[1]:\n  %s\n' \
    "reviewer exited with status $STATUS; its output is in ${OUT##*/}" \
    "REVIEWER_FAILED" \
    "Read the saved \`.review.md\` file beside the packet, then rerun."
  tail -n 10 "$OUT"
  exit 1
fi

# An empty report means the reviewer failed silently rather than finding
# nothing -- a real "no bugs" verdict still produces prose. Surface the
# difference instead of letting it read as a clean bill of health.
if [[ ! -s "$OUT" ]]; then
  run_error "reviewer produced no output. Treat this as a failed review, not a clean one." "EMPTY_RESULT" "Rerun with a larger timeout or inspect the packet's \`.review.md\` file."
fi

cat "$OUT"
printf '\nhelp[2]:\n  Triage every finding against the code with `Read` before changing anything\n  Rerun with `%s <packet> --model <model>` to ask a different model\n' "$PROG"
