# The git floor on every commit route

A commit message is judged by the `commit-msg` hook, and that hook runs wherever a commit goes
through `git commit` — a person at a keyboard, an agent, or the pipeline's own CI repair. Some
commits are not: the validation pipeline makes its own fix commits and can assign a subject
after the commit already exists. Those subjects used to reach the branch unjudged. The rule
now runs again at the push, the door every route leaving this clone crosses, and the two
bypasses that cross no door are named below.

## The rule

One predicate, asked by two hooks, over the shape of a subject and its length, and a trailer
grammar the `commit-msg` hook asks on its own:

| What | Where |
|---|---|
| the eleven accepted types and the `type(scope): description` shape | [`src/floor/index.ts:177`](../src/floor/index.ts#L177) |
| the 50-character limit on the subject, from `AGENTS.md` | [`src/floor/index.ts:182`](../src/floor/index.ts#L182) |
| the verdict both hooks share: the cause, and the fix it prints | [`src/floor/index.ts:197`](../src/floor/index.ts#L197) |
| the subjects `ai-eng` writes for the commits it makes itself, cut to the same limit | [`src/floor/index.ts:225`](../src/floor/index.ts#L225) |
| the `Assisted-by: <harness>/<model>` trailer grammar | [`src/floor/index.ts:258`](../src/floor/index.ts#L258) |
| which trailing lines form the final footer block and which are comments or diff | [`src/floor/index.ts:265`](../src/floor/index.ts#L265) |
| asked when a commit message is written | [`src/floor/index.ts:348`](../src/floor/index.ts#L348) |
| asked again over the commits a push introduces | [`src/floor/index.ts:446`](../src/floor/index.ts#L446) |

The push asks about the commits that push introduces: the new tips, minus what the remote
already has, minus the base the branch inherits, merge commits excepted. Judging the
inherited history would refuse a push over commits the pusher did not write and cannot
rewrite.

### The length

`AGENTS.md` states the rule: "Commit messages: subject ≤ 50 chars; body explains WHY when it is
not obvious." A rule a person has to remember is a rule half the history breaks — 77 of the 168
non-merge subjects written since 2026-11-13 were longer than 50 — so it is code now, at both
doors. A refusal names the length it measured, the rule, and the fix:

```
the message has a 51-character subject and the rule allows 50: "feat(floor): yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"
Keep the subject to 50 characters or fewer, with the detail in the body
```

At the push the same cause follows the sha, and the push adds its own note —
`Keep the subject to 50 characters or fewer, with the detail in the body — rewrite that commit's
subject before pushing.` Only the first line is judged: a body may be as long as the change
needs. Characters are counted as a person reads them, not as UTF-16 units, so an accented or
emoji subject is measured the way its author counts it. The line is measured after the
whitespace git itself drops: `commit-msg` sees the editor's raw bytes, before git's cleanup,
so a trailing space, a tab or the carriage return a CRLF editor adds at the end is removed
first — an invisible character never turns a legal subject into a refusal, and the two doors
keep measuring the same string.

`ai-eng` writes commits too, and the rule holds those: the landing merge commit, the review
invalidation commit and the requested-changes commit take their subject from one table of
bounded subjects, so a branch name long enough to overflow the limit is cut rather than the
refusal landing on the tooling. `tests/floor-gates.spec.ts` renders every entry of that table
for a branch name that would not fit and asks both hooks.

### The Assisted-by trailer

An `Assisted-by` trailer in the final Conventional Commits footer block must read
`Assisted-by: <harness>/<model>`: the value has no spaces and both halves of the slash are
present. The key is case-insensitive, the space after the colon is optional, and the footer
variants Conventional Commits 1.0.0 allows — `BREAKING CHANGE:` and `token #value` — are
recognised as part of the same block. A refusal prints the malformed line and the format:

```
the message has a malformed Assisted-by trailer: "Assisted-by: claude-code/claude opus-5-5"
Format: Assisted-by: <harness>/<model> (no spaces in the value)
```

Only the final footer block is judged: it follows the header or body one blank line down and
opens with a footer, and it takes every contiguous trailing paragraph that opens with a footer,
so an `Assisted-by` in its own paragraph above the `Receipt-Id:` the hook stamps is judged too.
Prose, a quoted line or a code example in the body passes even when it spells a malformed
trailer. Git comment lines (starting with `#`) and the scissors
section with the diff below it are ignored before the check. The default `#` comment
character is read without spawning `git config` or any other child process on the commit hot
path. `pre-push` reads only each commit's subject, so the trailer is judged when the message
is written and not again at the push. `tests/commit-msg-fixtures.spec.ts` covers the quote in
the body, the malformed footer, comment lines, the scissors and diff, `BREAKING CHANGE:`,
`token #value`, the final line without a space after the colon, the lowercase key and the
valid trailer.

The shims that carry the hooks into a repository are
[`templates/git-commit-msg.tpl:10`](../templates/git-commit-msg.tpl#L10) and its pre-push
sibling; `ai-eng` installs all three from one list in
[`src/floor/hooks.ts:7`](../src/floor/hooks.ts#L7). `commit-msg` is also the hook that
stamps the `Governance-Override:` trailer; which uses it collects belongs to the exception
contract, spelled once in [Exceptions](configuration.md#exceptions).

## The routes, and which ones run the rule

| Route | Who writes the commit | `commit-msg` runs? | Judged by |
|---|---|---|---|
| A person or an agent commits in a checkout | `git commit` | yes | the `commit-msg` hook |
| A pipeline fix commit (`review`, `test`, `document`, `lint`, …) | the pipeline itself | no — it writes the commit, no hook is offered a say | `pre-push` |
| A pipeline subject rewrite | the pipeline, after the commit exists | no — the subject is assigned afterwards | `pre-push` |
| The evidence branch | the pipeline | no | `pre-push`, and only when this repository enables `test.evidence.store_in_repo` |
| A landing merge commit (`ai-eng worktree merge <slug>`) | `ai-eng`, in a temporary worktree of the same repository | yes — the installed hooks run there | the `commit-msg` hook, and the push skips it as a merge |
| Review invalidation (`chore: invalidate review <branch>`) | `ai-eng`, in the transaction worktree | yes | the `commit-msg` hook, and `pre-push` again, because it is a single-parent commit |
| Requested changes (`chore: request changes <slug>`) | `ai-eng`, in the transaction worktree | yes | the `commit-msg` hook, and `pre-push` again |
| A CI repair commit (`ci`) | the pipeline, through a plain `git commit` in the run worktree | yes | the `commit-msg` hook |
| Syncing the base into a branch (`git merge origin/main`, or a rebase onto it) | the base's own authors, and `git` for the merge commit | for a merge made here, yes | `pre-push`, over the commits the push introduces: the base's history is out of range, and merge commits are a bypass (below) |

The `ci` row is the odd one out, and it is why the rule looked like it ran on some routes and
not others: the CI repair is the only pipeline route that hands the commit to `git` instead of
assembling it. Everything else went around the hook.

## The evidence

Recorded run of [PR #823](https://github.com/arcasilesgroup/ai-engineering/pull/823)
(`fm/aie-filter-annotate`, run `01M84H2Y4395R8PP1894PFCE0M`), read back from the pipeline's own
step logs under `$NM_HOME/logs/01M84H2Y4395R8PP1894PFCE0M/`:

- `ci.log:115`, `ci.log:243`, `ci.log:351`, `ci.log:473` — the CI repair route tried
  `git commit -m no-mistakes(ci): …` and the hook answered
  `the message does not follow the Conventional Commits convention`. Four attempts, four
  refusals, one per fix round.
- `review.log:241`, `review.log:359`, `document.log:172` — `committed agent fixes:
  no-mistakes(review): …` and `… no-mistakes(document): …`: three commits with the same
  invalid type, no hook, no refusal. They are `017588d4`, `95518e0c` and `e9071e43` on `main`.
- `ci.log:557` — `applied commit settings to 1 agent commit(s)`: the rewrite route, which
  replaced the subject of a commit the agent had already made.

Reproduced outside the pipeline with the shims installed: a `git commit --no-verify -m
"no-mistakes(review): …"` followed by `git push` exited 0 before this change, and the push is
refused after it. `tests/floor-gates.spec.ts` drives both, over a published base and a
feature branch, and asserts the exact refusal.

## What a refusal looks like now

```
pre-push: e82dcfa702a5 does not follow the Conventional Commits convention: "no-mistakes(review): fix findings counts"
Format: type(scope): description — rewrite that commit's subject before pushing.
```

The commit is not lost and nothing is rewritten for you: `git commit --amend` on the tip, or an
interactive rebase for a commit further back, then push again.

Rewriting only works for a commit you made. On the pipeline routes — the fix commit and the
subject rewrite — the pipeline writes the subject, so an amend does not stick: pin
`commit.fix_message` in `.no-mistakes.yaml` to a subject the floor accepts, replacing the
pipeline default `no-mistakes({{.Step}}): {{.Summary}}`. This repository pins
`chore({{.Step}}): apply what the step found`, and `tests/pipeline-commit-routes.spec.ts` holds
every route it turns on to that pin, per step.

That pin is what took the verification log out of the subject. The template used to carry
`{{.Summary}}`, so a pipeline fix commit arrived with a whole verification log as its subject —
`4b85ff81` is 2,874 characters, `1345b58a` 1,582, `769f0b5f` 1,022. Moving the summary into the
body is not available through that key: the pipeline documents `commit.fix_message` as its
"Auto-fix commit subject template", whose variables are `{{.Step}}`, `{{.Summary}}` and
`{{.Branch}}` — a subject, with no body field to put the summary in. So the log stays in the
pipeline's own step logs under `$NM_HOME/logs/<run>/` and in the PR body, and the subject
carries the step that wrote the commit.

## No route is exempt

A route that cannot be hooked is not excused from the rule, it is judged later. The only route
this repository does not turn on is the evidence branch, and turning it on requires pinning
`test.evidence.commit_message` to a subject the floor accepts; until then it is not a route
here at all. Whichever route is added next, its commits reach the push and are asked the
question there — merge commits aside, for the reason below.

Syncing the base into a branch is where judging later has a limit, and the limit is ownership:
a `git merge origin/main` pulls the base's commits into the branch, the pusher did not write
them, and rewriting them would rewrite published history that belongs to the base. So the push
judges the commits it introduces — the pusher's own — and keeps the base's history out of
range.

Merge commits are a wider exemption, and it is a bypass rather than coverage. The push skips
every merge commit, whoever wrote its subject, because git writes that subject in the ordinary
flow. A merge subject is judged only by `commit-msg`, and only when the merge is made in this
clone with the hooks installed: a merge made elsewhere, or with `--no-verify`, reaches the
branch with no judgement at all. That is a hole in this rule, and it is named here so it
cannot be mistaken for a covered route.

A bad subject is refused while the commit is still the pusher's own. Once it lands on the base
it is inherited history and falls out of range — which is why the three `no-mistakes(review):`
and `no-mistakes(document):` commits in the record above, now on `main`, are no longer caught:
the gate stops a bad subject on its first push, it does not clean up history that is already
published.

Two bypasses sit outside every route this table maps, and no local hook can see them. The first
runs the push without the hook: `git push --no-verify`, `git -c core.hooksPath=/dev/null push`,
or a push from a clone where the shims were never installed. The push gate does not run then, so
what it would have caught is judged only if `commit-msg` saw it, and a clone without the shims
judges nothing at all. The second never crosses a local push: a commit written on the forge —
a web edit, a squash-merge that rewrites the PR title, a release bot's `Version Packages`.
Branch protection and review are what cover both, not this floor.

Two tests hold that:

- [`tests/floor-gates.spec.ts`](../tests/floor-gates.spec.ts) — a commit whose subject the
  `commit-msg` hook would reject cannot be pushed even when no hook saw it, a conventional
  subject at exactly 50 characters passes while one character more is refused at both hooks,
  every subject `ai-eng` generates for itself is accepted by the hook and by the push for a
  branch name too long to fit, a conventional subject on the same push still passes, a push
  whose outgoing commits cannot be read is refused instead of waved through, and a branch that
  merges an advanced base whose own commits break the convention is pushed once the pusher's
  own commits keep it.
- [`tests/pipeline-commit-routes.spec.ts`](../tests/pipeline-commit-routes.spec.ts) — every
  route this repository's `.no-mistakes.yaml` turns on renders a subject the floor accepts, for
  every pipeline step, the pinned fix template renders a subject that drops the step summary and
  its whole verification log, and any subject template declared under a message-named key (the
  collector takes keys matching `/message/i`, such as `commit.fix_message` or `test.evidence.commit_message`) that the suite
  cannot render fails it. A subject a route declares under a key that does not name a message
  is not collected there; the pre-push gate still holds it.
