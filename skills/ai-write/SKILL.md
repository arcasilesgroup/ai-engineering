---
name: ai-write
description: "Writes technical documentation: a README, a wiki page, product documentation, API docs or a technical post. Applies the framework's single writing standard (`references/documentation-writer.md`) and verifies every document against the tree. Edits or reviews a draft so it reads like its writer and not like AI, in any language. Also writes and rewrites interface text on screens: buttons, labels, error messages, empty states and tooltips. Trigger for \"write the README\", \"update the wiki\", \"document this API\", \"write a technical post about\", \"refresh the docs\", \"humanize this\", \"this sounds like AI\", \"edit this draft\", \"rename this button\", \"rewrite this error\", \"write the empty state\", \"shorten this tooltip\". Not for the changelog. Not for a feature plan — use /ai-orchestrator. Not for a finding — use /ai-note. Not for an issue or incident report — use /ai-issue-report."
license: Apache-2.0
---

# Write and rewrite documents and screen text

## What it produces

One document — a README, a wiki page, product documentation, API docs or a technical post —
written against the framework's single standard and verified against the tree: every named
file `exists`, nothing restates what the environment already says, and each section ends on
a checkable completion criterion. A document that cannot be verified exits `not-covered: <reason>`.
Or an edit of an existing draft that sounds like its writer and keeps what it said.

## Steps

1. Read the voice: [references/voice.md](references/voice.md). The reply to the
   person, and the opening of the document, follow it. If it is missing, stop and
   say `INCOMPLETE: writing standard absent`.
   - **Screen text** — a button, a label, an error message, an empty state or a
     tooltip: read [references/interface-text.md](references/interface-text.md)
     only for that work and follow it in place of steps 2 to 5. If either file
     is missing, stop and say `INCOMPLETE: writing standard absent`.
   - **A draft to edit or review** (an email, a post, a message, a page already
     written): read [references/rewrite.md](references/rewrite.md) and follow it
     in place of steps 2 to 5. Its table sets what to return; the voice shapes
     only the words you add around it, never the draft. If it is missing, stop
     and say `INCOMPLETE: writing standard absent`.
   - **A document**: read the writing standard
     [references/documentation-writer.md](references/documentation-writer.md).
     If either file is missing, stop and say `INCOMPLETE: writing standard absent`.
     Then read the reference for the artifact at hand: [references/readme-writer.md](references/readme-writer.md)
     for a README, [references/contributing-writer.md](references/contributing-writer.md) for
     CONTRIBUTING, a code of conduct or a release flow, and
     [references/security-md-writer.md](references/security-md-writer.md) for SECURITY.md.
2. Read the tree the document is about. Not from memory, not `--help`. The README names
   commands that exist. The API doc names endpoints in the code. The wiki names
   directories on disk. Every claim traces to a file or a command.
3. Write and keep it a document, not a cache. Never restate the environment (config, CLI
   output, directory layout). Never repeat the spec or the ADR it points at. One idea per
   sentence. One meaning per word. Every section ends on a checkable criterion ("the
   command in section 2 runs", never "the reader understands").
4. Verify before done. Walk every named file and command. A missing file or a command that
   does not run is a finding against the document. A passage that could not be verified
   exits `not-covered: <reason>`. Never invent to make a section pass. Check the prose
   against the patterns in [references/rewrite.md](references/rewrite.md).
5. Write only into the homes the user named (README.md, docs/, a wiki dir). The change
   lands through the normal review. This skill never approves its own document.

## What this is not

Not the changelog; not a feature plan (/ai-orchestrator); not a finding (/ai-note); not an issue
or incident report (/ai-issue-report); not the screen's layout or look (/ai-audit-design).
And it is not a licence to repeat the environment: a document that restates `--help` or the
config is a cache, and a cache earns its load only when the lookup is expensive.

- "The reader will understand it from context" — a completion criterion is not a feeling:
  if a section cannot be checked against a file or a command, it gets a `not-covered`
  reason, and a doc that claims to be verified when it is not is the false-green this
  framework exists to stop.

## Done when

A rewrite is done when the closing check in [references/rewrite.md](references/rewrite.md)
passes. A document is done when every named file exists and every named command
runs, no passage restates the environment,
every section ends on a checkable criterion, anything unverifiable carries a `not-covered:
<reason>` exit, and the user's named home was the only place written. The doc is a claim;
the tree is the evidence.

## The ai-engineering seam

1. Four references, four jobs. [references/voice.md](references/voice.md) is how a reply
   or a handoff is shaped. [references/documentation-writer.md](references/documentation-writer.md)
   is the prose standard for every surface that writes for humans: incident
   reports (/ai-issue-report), AGENTS.md authoring (/ai-refresh-project), and any README the
   framework installs. [references/interface-text.md](references/interface-text.md) holds
   the rules for words on a screen and is read only for that work.
   [references/rewrite.md](references/rewrite.md) holds how to edit a draft and the
   patterns that make prose read as written by AI. Voice does not relax a
   checkable completion criterion.
2. ai-write never writes into `.ai-engineering/` — governance artifacts are not product
   docs. Its home is the tree the user names: README.md, docs/, a wiki directory,
   or the component or copy file holding screen text.
3. The verdict on whether a draft is good belongs to the `decide` tier; the mechanical
   checks (every named file exists, every named command runs) belong to `verify`
   (`.ai-engineering/config.toml` pin).

## Lifecycle

Lane: standard, full
Trigger: public-interface
Trigger kind: judgment
Trigger when: the diff changes a public interface, a documented behaviour or a command a README shows
Writes: README.md, docs/, component or copy file holding screen text
Read by: humans and the surfaces
Dies: when the code it documents dies
Next: none
