---
"ai-engineering": patch
---

`ai-eng` now redacts recognized secrets before it repeats a refused command in the `policy` guard's message or prints and saves `ai-eng wrap test` output. Provider tokens, PEM private key blocks, three-part `eyJ` JWTs, credential flag and header values (including `curl -u` passwords while keeping the user), URL passwords and `NAME=value` assignments whose name says it is a secret become `<redacted>`, with only the secret value replaced so the surrounding text stays readable.
