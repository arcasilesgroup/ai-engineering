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

- **Bypass of a protection guard** — critical. The five protection guards are
  `self-protect`, `no-verify`, `policy`, `injection` and `loop`. The separate
  `wrap` rewrite filters test output to reduce context use; it is not a
  protection guard. The `spoken-secret` guard refuses, before a shell command, a
  file read or a content search, a short list of credential-printing commands, environment dumps,
  credential-only files, private SSH and GnuPG keys and `.env` files that hold values,
  refuses a write of an AWS access key into a file, and denies likely credential
  disclosures in a prompt on surfaces that support prompt hooks.
- **Checkpoint-gate bypass** that permits a workflow action before its required
  approval or gate — high.
- Lockfile/canon tampering that survives without a `doctor` FAIL — high.
- Receipt forgery that survives `Receipt-Id` correlation — high.
- An `ai-eng` command that fetches install assets from the network — critical.
  `init` and `update` materialize assets shipped in the installed package. The
  optional version notice reads registry metadata only; it does not fetch assets.

Out of scope: social engineering of human approvals, and vulnerabilities in
the surfaces ai-engineering governs (Claude Code, OpenCode, …) — report those
upstream.

## Hardening notes

- Overrides require an allow-listed guard key, a `reason` and an `until` at most 30 days out; an expired or refused entry excuses nothing, and the guard is live again.
- gitleaks missing under a governed repo is a HARD FAIL, never silent degradation.
- `update` reinstalls packaged assets locally. The optional registry notice is
  separate from installation.
- The checkpoint guard rejects workflow writes that violate the checkpoint
  phase, approval or gate contract.
- The chain dispatcher is fail-closed: any guard crash denies the tool call.

## Disclosure policy

Coordinated disclosure: we confirm the report, ship a patch release, and credit
the reporter (unless anonymity is requested) once the fix is published.
