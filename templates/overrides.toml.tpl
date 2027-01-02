# .ai-engineering/overrides.toml — the ONLY mechanism to turn a guard off.
# One entry per guard: `name` is the guard's key (no-verify, main-branch, spoken-secret,
# injection for your own block rules, stop-checks), never a wildcard. Every entry needs a
# reason and an until date at most 30 days away, or the chain ignores it.
# A call it lets through names it in its receipt, the next commit carries a
# Governance-Override: trailer, and doctor shows it as WARN until it expires.

# [[guard.off]]
# name   = "main-branch"
# reason = "main is rewritten once, to take a leaked file out of its history"
# until  = "2026-09-05"

# A delivery rule (`ai-eng check run delivery`) this project does not meet, on purpose:
# the rule's id, why, and the date the exception ends. A decision of the project's owner
# may carry `owner-decision`, the day it was taken, instead: it stands until they change it.

# [[delivery.except]]
# rule   = "release.way-back"
# reason = "the way back is being written"
# until  = "2026-09-05"
