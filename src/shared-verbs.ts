// src/shared-verbs.ts — the verb name is the first thing a human gets wrong, and
// `unknown verb: chian` is not an answer. No ai-eng output ends on an
// error without the line of action that follows it.
//
// It lives here rather than in cli.ts because cli.ts runs main() on import and so
// cannot be a pure seam — and the suggestion is the part worth testing.

import { CI_PROVIDERS } from "./env.ts";

/** One flag a verb answers to, with the answer it gives. */
export type VerbFlag = { readonly flag: string; readonly helps: string };

/** A verb as every surface needs it: one line for the menu, and the usage, flags and
 *  note that `ai-eng <verb> --help` prints. The two live together so a verb cannot be
 *  listed without being explainable. */
export type VerbEntry = {
  readonly verb: string;
  readonly description: string;
  /** One line after `usage: `, arguments and optional flags included. */
  readonly usage: string;
  readonly flags: readonly VerbFlag[];
  /** One paragraph under the flags: what the flags cannot say in a column. */
  readonly note?: string;
};

/** The verbs a person types, in help order, each with its one-line --help answer. */
export const HUMAN_VERBS: readonly VerbEntry[] = [
  {
    verb: "init",
    description: "install the contract in this repo (--global = this machine)",
    usage: "ai-eng init [--yes] [--global] [--surface <host,host>] [--ci <provider>]",
    flags: [
      { flag: "--yes", helps: "take every default instead of asking" },
      { flag: "--global", helps: "repair this machine's canon and stop; the repo is untouched" },
      { flag: "--surface", helps: "govern on these hosts: they start ticked in the picker, and --yes takes them as given — an advisory host is refused" },
      { flag: "--ci", helps: `write the CI template for one of ${CI_PROVIDERS.join(", ")} — a first install only; on a governed repo, \`ai-eng config --ci <provider>\`` },
    ],
    note: "The host picker starts with the hosts detected in this repo ticked, or the --surface ones. On a governed repo, --surface naming other hosts goes straight to the surface picker (with --yes, it becomes the declared set), refused when this folder is not the root of the repo that governs it; `ai-eng config --add` adds one host, and `ai-eng config --ci <provider>` changes the CI provider — init writes it on a first install only.",
  },
  {
    verb: "doctor",
    description: "verify hooks, canon, and one live deny",
    usage: "ai-eng doctor [--gc] [--verbose] [--json]",
    flags: [
      { flag: "--gc", helps: "delete receipts and artifacts past their retention window" },
      { flag: "--verbose", helps: "print each host's full caveat under its surface row" },
      { flag: "--json", helps: "print one JSON document on stdout: the checks and this machine's p50/p95 latency per gate class (ms), schema urn:ai-eng:doctor:1" },
    ],
    note: "It sends a real attack payload through the guard: a doctor that only reads files is not evidence. Exit 2 means a check failed. With --json the output is one JSON document (docs/cli.md) and the exit code still reports health.",
  },
  {
    verb: "config",
    description: "change surfaces or the CI provider",
    usage: "ai-eng config [--add <host>] [--remove <host>] [--ci <provider>]",
    flags: [
      { flag: "--add", helps: "start governing this host too" },
      { flag: "--remove", helps: "stop governing this host" },
      { flag: "--ci", helps: `switch the CI template to one of ${CI_PROVIDERS.join(", ")}` },
    ],
    note: "With none of the three it asks, one question at a time.",
  },
  {
    verb: "update",
    description: "install a newer binary, then sync this repo",
    usage: "ai-eng update [--yes]",
    flags: [{ flag: "--yes", helps: "answer every question: the binary install and the repo sync" }],
    note: "It asks the registry for a newer release, installs it, then syncs this machine and this repo to the files that binary carries.",
  },
  {
    verb: "work",
    description: "list lanes; park, resume, tidy, or drop",
    usage: "ai-eng work [--json] | tidy | park <branch> <reason> [--until <YYYY-MM-DD>] | resume <branch> | drop <branch> | release",
    flags: [
      { flag: "--json", helps: "the lane board as JSON, for a program" },
      { flag: "--until", helps: "on park: the date the lane is expected back" },
    ],
    note: "Bare `work` prints the board. tidy closes the lanes that have landed and drop archives one; park keeps a lane for later and resume reopens it; release frees this folder's session lease.",
  },
  {
    verb: "contract",
    description: "suggest AGENTS.md lines from what the guards refused",
    usage: "ai-eng contract suggest",
    flags: [],
    note: "Reads this repo's receipts and prints at most 5 lines to add to AGENTS.md, each backed by the same refusal in at least 2 sessions and naming the receipts that show it. A suggestion prints no verbatim quote on purpose: a receipt holds the guard and the tool, never the command or the prompt, so the ledger stores no PII and no secrets — the receipt ids it names are the evidence. It writes nothing: adding a line is your edit.",
  },
  {
    verb: "uninstall",
    description: "remove ai-eng here; keep your files",
    usage: "ai-eng uninstall",
    flags: [],
    note: "Removes the files init installed in this repo; the extra scope takes it off this machine too. Your own files and your own hooks stay.",
  },
];

/** Verbs typed by agents and hooks. One line each in --help, same column as the human verbs. */
export const MACHINE_VERBS: readonly VerbEntry[] = [
  {
    verb: "chain",
    description: "hook decision, JSON in, JSON out",
    usage: "ai-eng chain <event> [--surface <host>] < payload.json",
    flags: [{ flag: "--surface", helps: "the host whose payload dialect to read; a host that runs the chain in-process reads none (default claude-code). Aliases resolve like init and config: copilot, copilot-vscode and vscode all name copilot-cli" }],
    note:
      "Events: PreToolUse, Stop, PostToolUse, UserPromptSubmit, SessionStart, SessionEnd. Where the verdict lands depends on the host: claude-code reads the exit code, so a deny exits 2 and an allow says nothing; the hosts that read a dialect — cursor, codex and copilot-cli, for example — read the JSON on stdout and exit 0.",
  },
  {
    verb: "git",
    description: "pre-commit, commit-msg, pre-push",
    usage: "ai-eng git <pre-commit|commit-msg|pre-push> [msgfile]",
    flags: [],
    note: "The hook entry points the installer wires into .git/hooks. The hook runs them; you rarely type this.",
  },
  {
    verb: "wrap",
    description: "run tests, print failures only",
    usage: "ai-eng wrap test --base64 <encoded test command>",
    flags: [],
    note: "The guard rewrites a test command to this shape. Run it by hand only to reproduce what that rewrite ran.",
  },
  {
    verb: "worktree",
    description: "new, list, merge, rm a lane checkout",
    usage: "ai-eng worktree new <branch> | list [<slug>] | merge <slug> | request-changes <slug> <sha> | rm <slug> [--force]",
    flags: [{ flag: "--force", helps: "on rm: also permanently delete ignored files inside the checkout" }],
    note: "A lane is one branch in its own checkout. merge lands it; rm removes the checkout, never the branch.",
  },
  {
    verb: "check",
    description: "run a registered check: conformance.traceability or skills.lint",
    usage: "ai-eng check run [--json] [--task <id>] [--base <ref>] [--out <path>] <check-id>",
    flags: [
      { flag: "--json", helps: "print the check's report as JSON: the conformance report or the skills.lint report" },
      { flag: "--task", helps: "the open task: its requirements must have tests, and changed files must belong to it" },
      { flag: "--base", helps: "the git ref the change is measured against: uncovers changed files and new growth" },
      { flag: "--out", helps: "where conformance.json is written (default .ai-engineering/cache/conformance.json)" },
    ],
    note: "conformance.traceability reads spec/requirements.json, spec/tasks/, the test titles that cite a requirement id, spec/design.lock against the design document, spec/contracts.json against the code, and with --base the diff. It refuses a blocking requirement with no test, a test citing an unknown id, a citation skipped by .skip/.todo/skipIf/todoIf/if/runIf/onlyIf or the disabled xdescribe/xit/xtest forms on test or it or inside an enclosing describe/xdescribe, a test.failing or a citation marked unverified/not_applicable with no recorded reason, a requirement citing a missing design section or decision, a changed file the open task does not cover, a task record or requirement checked_by that widens its files against the base commit, an undeclared public command, flag or schema, an unallowed new core module or dependency, and a missing or mismatched design lock. It reports unverified requirements honestly without counting them as tested. skills.lint reads every skills/*/SKILL.md and exits 1 on a bad frontmatter, a malformed or over-long name, an empty or over-long description, a missing SKILL.md, a body over the token budget, or a licence header that disagrees with the repository's. Exit 0 means the check passed; exit 2 means the command or the record file is wrong.",
  },
  {
    verb: "detect",
    description: "the project's facts, each with the file that proves it",
    usage: "ai-eng detect [--json]",
    flags: [{ flag: "--json", helps: "print one JSON document on stdout: the project's facts, schema urn:ai-eng:detect:1" }],
    note: "Reads the tree at the repository root and prints only the facts a file proves: no configuration is needed, no project code runs and no network path is resolved. A fact with no file behind it is not printed. `.ai-engineering/config.toml` is read only for the two declarations design 8.3 puts there: `customer = \"<id>\"` and `[facts] \"project.has-bff\" = true`.",
  },
];

/** Every verb, in help order: the menu, the help and the refusal all read this list. */
const ENTRIES: readonly VerbEntry[] = [...HUMAN_VERBS, ...MACHINE_VERBS];

/** Every verb the binary answers to. */
export const ALL_VERBS: readonly string[] = ENTRIES.map((entry) => entry.verb);

/** The `usage:` line a command prints when its arguments do not fit. It is the same
 *  string `--help` shows, so a renamed flag cannot be true in one place and stale in
 *  the other. */
export function verbUsage(verb: string): string {
  const entry = ENTRIES.find((candidate) => candidate.verb === verb);
  if (entry === undefined) throw new Error(`no usage line for ${verb}`);
  return `usage: ${entry.usage}`;
}

/** `ai-eng <verb> --help`, or null for a verb this binary does not have. The caller
 *  falls back to the global menu only when nothing was named: someone who asked about
 *  `worktree` is not asking what `ai-eng` is. */
export function renderVerbHelp(verb: string): string | null {
  const entry = ENTRIES.find((candidate) => candidate.verb === verb);
  if (entry === undefined) return null;
  const lines = [`ai-eng ${entry.verb} · ${entry.description}`, "", `usage: ${entry.usage}`];
  if (entry.flags.length > 0) {
    const flagWidth = Math.max(...entry.flags.map((item) => item.flag.length)) + 2;
    lines.push("");
    for (const { flag, helps } of entry.flags) lines.push(`  ${flag.padEnd(flagWidth)}${helps}`);
  }
  if (entry.note !== undefined) lines.push("", entry.note);
  lines.push("", "Run 'ai-eng --help' for every verb.");
  return `${lines.join("\n")}\n`;
}

/** Levenshtein, two rows. The inputs are short and there is no dependency to add. */
export function editDistance(a: string, b: string): number {
  let previous: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current: number[] = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitute = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(substitute, (previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1);
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** The nearest verb, when one is close enough to be worth naming. Two edits, never
 *  less — a transposition (`chian` → `chain`) costs two in plain Levenshtein and is
 *  the most common typo there is. The floor of 2 keeps `xyz` from becoming "git". */
export function suggestVerb(input: string, verbs: readonly string[] = ALL_VERBS): string | null {
  const typed = input.trim().toLowerCase();
  if (typed.length === 0) return null;
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const verb of verbs) {
    const distance = editDistance(typed, verb);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = verb;
    }
  }
  return best !== null && bestDistance <= Math.max(2, Math.floor(typed.length / 3)) ? best : null;
}
