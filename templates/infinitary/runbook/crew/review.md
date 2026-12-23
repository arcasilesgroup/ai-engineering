# Arcasiles Engineering Rules — review

Cite violations by rule id; each rule's full text is in `rules.md` of skill `arcasiles-engineering-rules`.

Blocking:
- `integrity.no-hook-bypass` — check: `ai-eng chain PreToolUse`
- `integrity.no-suppression` — check: `ai-eng chain PreToolUse`
- `secrets.none-in-files` — check: `ai-eng git pre-commit`

Review checks:
- conformance: `conformance.decisions`, `conformance.drift`, `conformance.traceability`
- privacy: `privacy.data-changes`, `privacy.no-machine-paths`, `privacy.no-personal-data-in-files`
- quality: `quality.static-analysis`, `quality.test-first`, `quality.tests`
- security: `security.secrets`
- style: `style.boolean-prefix`, `style.function-size`, `style.max-nesting`, `style.no-dead-code`, `style.no-duplication`, `style.no-generic-names`, `style.positive-conditions`

If the diff touches a conditional scope, open skill `arcasiles-engineering-rules`: `ci.github-actions` (1), `project.has-ai-features` (5), `project.has-api` (3), `project.has-containers` (1), `project.has-database` (2), `project.has-design-system` (2), `project.has-docs` (5), `project.has-infrastructure` (1), `project.has-server` (1), `project.has-web-ui` (15).
