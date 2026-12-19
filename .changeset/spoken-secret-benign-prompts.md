---
"ai-engineering": patch
---

The `spoken-secret` guard now refuses only high-confidence credentials: provider tokens with a known format, URLs/DSNs with an inline non-placeholder password, and standalone unquoted `.env` assignments whose uppercase key ends in an exact secret name (public-by-design keys stay allowed). Those three shapes are refused in any context, while spoken phrases, ordinary prose, quoted or embedded assignment examples with benign values, fixtures, partial keys and short or placeholder values stay allowed by design — chasing ambiguous shapes caused false refusals as costly as the misses it tried to close.
