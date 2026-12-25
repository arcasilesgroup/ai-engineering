#!/bin/sh
# scripts/report-scheduled-failure.sh — one open issue for failed scheduled runs, with the
# log of each. report-failure.yml passes RUN_ID, RUN_NAME and RUN_URL; `gh` reads GH_TOKEN
# and, inside a checkout, the repository.
set -eu
LABEL=scheduled-failure
body="$(mktemp)"
log="$(mktemp)"
trap 'rm -f "$body" "$log"' EXIT

# A run that never started has no log, and the failure is still worth an issue.
gh run view "$RUN_ID" --log-failed >"$log" 2>&1 || true
{
  printf 'The scheduled %s run failed: %s\n\n' "$RUN_NAME" "$RUN_URL"
  printf 'End of the failed steps log:\n\n````text\n'
  # An issue body holds 65,536 characters.
  tail -c 60000 "$log"
  printf '\n````\n'
} >"$body"

gh label create "$LABEL" --force --color B60205 --description "A scheduled run failed" >/dev/null
open="$(gh issue list --state open --label "$LABEL" --json number --jq '.[0].number // empty')"
if [ -n "$open" ]; then
  gh issue comment "$open" --body-file "$body"
else
  gh issue create --title "Scheduled checks failed" --label "$LABEL" --body-file "$body"
fi
