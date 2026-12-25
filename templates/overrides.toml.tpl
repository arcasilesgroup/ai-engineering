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
