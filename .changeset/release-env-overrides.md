---
"ai-engineering": patch
---

The compiled release ignores the test-only `AI_ENG_REGISTRY_URL` and `AI_ENG_OPENCODE_MAJOR` overrides, so neither the update check nor the OpenCode carrier can be steered through the environment. `AI_ENG_HOME` still works, and `ai-eng doctor` now shows one warning row with the active path and how to unset it.
