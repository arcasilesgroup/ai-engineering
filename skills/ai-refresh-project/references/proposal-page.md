# The governance proposal page

Load this in phase (e), before you write `.ai-engineering/config-proposal.html`.

The session may not write `.ai-engineering/config.toml`, `.ai-engineering/overrides.toml`, `.ai-engineering/ai-eng.lock`, the receipts, or the manifest line that runs the layer tool. The layer-rules config is writable only while a person's `self-protect` entry in `overrides.toml` is live; without one, the session fence denies it too. The page is how those changes reach the person, who applies them outside the governed session.

## What the page shows

- One section per file, each with the exact diff and, in plain words, what changes and why.
- The evidence behind every layer rule: the imports found, the guideline cited, the decision quoted.
- The install line for the layer tool, and the command that proves the rules pass today.
- Every `[[guard.off]]` block in its own section, marked as the dangerous one.

Each change can be refused on its own. The page is a proposal, not a payload: no hash, no machine-readable block, nothing a tool applies by itself.

## Overrides

Every `[[guard.off]]` block in the proposal names one guard in `name`, carries a `reason` with the work it covers, and an `until` (a date) within 30 days. A block without an `until`, or dated further out, is not proposed at all: the chain refuses it and the denial it would have excused names why.

## The shell

The page uses the artifact design system in [ai-brainstorm › references/artifact-design.md](../../ai-brainstorm/references/artifact-design.md). Copy `templates/research.html.tpl` and fill its sections; write no CSS and no script. The template already carries the brand styles and the scroll-spy. Do not invent a second style.

## After the yes

The person applies the approved changes outside the governed session, installs the layer tool, and runs its command once to see it pass. Never pass `--no-verify` to land them.
