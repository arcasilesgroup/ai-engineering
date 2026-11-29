# .ai-engineering/overrides.toml — the ONLY mechanism to turn a guard off.
# One entry per guard: `name` is the guard's key (self-protect, no-verify, no-stash,
# policy, injection, loop, spoken-secret, checkpoint, lease), never a wildcard. Every
# entry needs a reason and an until date at most 30 days away, or the chain ignores it.
# A call it lets through names it in its receipt, the next commit carries a
# Governance-Override: trailer, and doctor shows it as WARN until it expires.

# [[guard.off]]
# name   = "loop"
# reason = "batch migration: 400 identical failures expected this week"
# until  = "2026-09-05"
