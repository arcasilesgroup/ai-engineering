# Security Policy

The product is security: `ai-engineering` installs guardrails under AI coding
agents, so attacks on those guardrails are vulnerabilities of the product.

## Reporting a vulnerability

Email: **security@arcasiles.group** (PGP key on the group site).

You can also report privately through GitHub: open the repository's Security tab and choose Report a vulnerability.

Do **not** open a public issue for exploitable findings.

- Acknowledgement within 72 hours; triage verdict within 7 days.
- The reporter validates the fix — the one who validates is never the one who found.
- Please include the affected command, hook or surface, reproduction steps, and
  `ai-eng doctor` output where relevant.

## Supported versions

| Version | Supported |
|---|---|
| 5.x | yes |
| 4.x and earlier | no |

Only the current major line receives security fixes. Older lines are archived
and unsupported: upgrade to 5.x to get fixes.

## Scope

- **Bypass of a stop** — critical. The chain refuses three things before they run:
  - `spoken-secret`: a command, a file read or a content search that shows a secret. It
    knows a short list of credential-printing commands, environment dumps, credential-only
    files, private SSH and GnuPG keys and `.env` files that hold values. On surfaces with a
    prompt hook it also refuses a prompt that carries a likely credential.
  - `no-verify`: a commit or a push that skips the project's checks.
  - `main-branch`: a force push that overwrites the main branch.
- A failed check at the end of a turn that `stop-checks` does not give back to the agent — high.
- Lockfile/canon tampering that survives without a `doctor` FAIL — high.
- Receipt forgery that survives `Receipt-Id` correlation — high.
- An `ai-eng` command that fetches install assets from the network — critical.
  `init` and `update` materialize assets shipped in the installed package. The
  optional version notice reads registry metadata only; it does not fetch assets.

Out of scope: the ways past listed in [What this misses](docs/what-this-misses.md), social
engineering of human approvals, and vulnerabilities in the surfaces ai-engineering governs
(Claude Code, OpenCode, …) — report those upstream.

## Hardening notes

- Overrides require an allow-listed guard key, a `reason` and an `until` at most 30 days out; an expired or refused entry excuses nothing, and the guard is live again.
- gitleaks missing, or older than 8.19.1, under a governed repo is a HARD FAIL, never silent degradation.
- `update` reinstalls packaged assets locally. The optional registry notice is
  separate from installation.
- `injection` labels text that reads like instructions to the model, and `no-verify` notes a
  silenced linter or a weakened warning setting. Neither stops the call.
- A guard that is missing, slow or broken, and a call the chain cannot read, stop nothing: the
  action runs, and the receipt and the note to the agent say it ran unchecked.
- The chain is not a lock. It does not protect system folders, its own settings, or the hooks
  on disk. Use the operating system, a container or a VM for that, and protect the main branch
  on the forge.

## Disclosure policy

Coordinated disclosure: we confirm the report, ship a patch release, and credit
the reporter (unless anonymity is requested) once the fix is published.
