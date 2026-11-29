---
"ai-engineering": patch
---

The `Governance-Override:` trailer is now keyed on the commit, not the clock. A receipt that records an exception's use also records the commit HEAD stood at, and the next commit's trailer collects the uses written against its parent (HEAD for a new commit, HEAD~1 for an amend). A use in the same wall-clock second as the previous commit is counted once and on the right commit, and an amended commit keeps the trailer it was given. The key, reason and date still come from `overrides.toml`, a trailer in the message that the file does not grant and a receipt does not back is still removed, and a receipt that records no commit counts for none, so receipts written before this change no longer reach a trailer.
