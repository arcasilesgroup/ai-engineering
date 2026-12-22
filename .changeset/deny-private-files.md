---
"ai-engineering": patch
---

The `spoken-secret` guard now refuses reading a private key in `~/.ssh` or `~/.gnupg`, a gpg secret-key export, or a `.env` file that holds values, from the read tool and the shell, symbolic links included; configuration files, public keys and example `.env` files without secrets stay readable.
