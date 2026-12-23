---
name: arcasiles-engineering-rules
description: Arcasiles Engineering Rules (1.0.0). Open to read the full text of a cited rule id, or the conditional rules of a scope that matches the current brief.
license: CC-BY-4.0
---

# Conditional Arcasiles Engineering Rules

Generated from `@arcasiles/engineering-rules` 1.0.0. Read only the section matching this project and brief.
Read any rule's full statement, legal/standard source, and check in `rules.md`, next to this file: search it for the rule id.

## ci.github-actions

- `supply-chain.ci-hardening` (advisory)

## project.has-ai-features

- `ai.declaration` (advisory)
- `ai.evals` (advisory)
- `ai.logging` (advisory)
- `ai.technical-file` (advisory)
- `ai.transparency` (advisory)

## project.has-api

- `api.authorisation-tests` (advisory)
- `api.contract-tests` (advisory)
- `api.openapi-lint` (advisory)

## project.has-containers

- `infra.container-checks` (advisory)

## project.has-database

- `data.migration-safety` (advisory)
- `data.schema-changes` (advisory)

## project.has-design-system

- `web.design-tokens-rendered` (advisory) — `web-quality measure <url> --checks tokens --tokens <file>`
- `web.design-tokens-source` (advisory)

## project.has-docs

- `docs.decision-records` (advisory)
- `docs.generated-reference` (advisory)
- `docs.links` (advisory)
- `docs.markdown-lint` (advisory)
- `docs.readme-and-runbook` (advisory)

## project.has-infrastructure

- `infra.code-checks` (advisory)

## project.has-server

- `pqc.hybrid-tls` (advisory)

## project.has-web-ui

- `web.accessibility-lint` (advisory)
- `web.accessibility-manual` (advisory)
- `web.accessibility-rendered` (blocking) — `web-quality measure <url> --checks axe`
- `web.accessibility-statement` (advisory)
- `web.accessible-name` (blocking) — `web-quality measure <url> --checks axe`
- `web.contrast-minimum` (blocking) — `web-quality measure <url> --checks contrast`
- `web.focus-visible` (advisory)
- `web.landmarks` (advisory)
- `web.layout-stability` (advisory) — `web-quality measure <url> --checks vitals`
- `web.page-language` (blocking) — `web-quality measure <url> --checks axe`
- `web.reduced-motion` (advisory)
- `web.reflow` (blocking) — `web-quality measure <url> --checks reflow`
- `web.target-size-minimum` (blocking) — `web-quality measure <url> --checks touch-target axe`
- `web.text-alternatives` (blocking) — `web-quality measure <url> --checks axe`
- `web.text-spacing` (blocking) — `web-quality measure <url> --checks reflow`
