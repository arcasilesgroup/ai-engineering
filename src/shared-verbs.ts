// src/shared-verbs.ts — the verb name is the first thing a human gets wrong, and
// `unknown verb: chian` is not an answer. No ai-eng output ends on an
// error without the line of action that follows it.
//
// It lives here rather than in cli.ts because cli.ts runs main() on import and so
// cannot be a pure seam — and the suggestion is the part worth testing.

import { CI_PROVIDERS } from "./env.ts";
import { PRODUCT_NAME, VERSION } from "./version.ts";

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
  /** The words the verb dispatches on as its first argument, as its usage line spells
   *  them. `--help --json` lists them, so a program can resolve `ai-eng check run`. */
  readonly subcommands?: readonly string[];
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
    subcommands: ["tidy", "park", "resume", "drop", "release"],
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
    subcommands: ["suggest"],
    flags: [],
    note: "Reads this repo's receipts and prints at most 5 lines to add to AGENTS.md, each backed by the same refusal in at least 2 sessions and naming the receipts that show it. A suggestion prints no verbatim quote on purpose: a receipt holds the guard and the tool, never the command or the prompt, so the ledger stores no PII and no secrets — the receipt ids it names are the evidence. It writes nothing: adding a line is your edit.",
  },
  {
    verb: "infinitary",
    description: "guard Infinitary's agents, or stop guarding them",
    usage: "ai-eng infinitary add | remove",
    subcommands: ["add", "remove"],
    flags: [],
    note: "Writes two hooks into ~/.claude/settings.json and keeps everything else in it; remove takes out only those two. Infinitary runs them on every model once you turn them on in Settings, General, Hooks. add then runs the hook itself and reports the time per action. It does not cover Infinitary's first mate, the app's own actions, ungoverned folders or Windows.",
  },
  {
    verb: "uninstall",
    description: "remove ai-eng here; keep your files",
    usage: "ai-eng uninstall",
    flags: [],
    note: "Removes the files init installed in this repo; the extra scope takes it off this machine too. Your own files and your own hooks stay.",
  },
  {
    verb: "rules",
    description: "list the engineering rules, explain one, or generate the Infinitary pack",
    usage: "ai-eng rules [--json] | explain <id> [--json] | infinitary [--out <dir>] [--json]",
    subcommands: ["explain", "infinitary"],
    flags: [
      { flag: "--json", helps: "print the list, the one record, or the Infinitary pack summary as JSON" },
      { flag: "--out", helps: "on infinitary: write the generated runbook, themes and token budget into this folder" },
    ],
    note: "Reads the pinned @arcasiles/engineering-rules catalogue, which is bundled into the binary so the command works offline. An unknown id exits 2 and names the closest ids. <url> and <file> in a checked-by command stand for the project's own values. `infinitary` generates the selective Infinitary runbook, Arcasiles Light/Dark themes and brief token budget directly from the catalogue.",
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
    subcommands: ["pre-commit", "commit-msg", "pre-push"],
    flags: [],
    note: "The hook entry points the installer wires into .git/hooks. The hook runs them; you rarely type this.",
  },
  {
    verb: "wrap",
    description: "run tests, print failures only",
    usage: "ai-eng wrap test --base64 <encoded test command>",
    subcommands: ["test"],
    flags: [],
    note: "The guard rewrites a test command to this shape. Run it by hand only to reproduce what that rewrite ran.",
  },
  {
    verb: "worktree",
    description: "new, list, merge, rm a lane checkout",
    usage: "ai-eng worktree new <branch> | list [<slug>] | merge <slug> | request-changes <slug> <sha> | rm <slug> [--force]",
    subcommands: ["new", "list", "merge", "request-changes", "rm"],
    flags: [{ flag: "--force", helps: "on rm: also permanently delete ignored files inside the checkout" }],
    note: "A lane is one branch in its own checkout. merge lands it; rm removes the checkout, never the branch.",
  },
  {
    verb: "check",
    description: "run a registered check or a pipeline stage: conformance.traceability, skills.lint, hygiene.diff or --stage stop",
    usage: "ai-eng check run [--json] [--task <id>] [--base <ref>] [--out <path>] <check-id> | ai-eng check run --stage stop [--json]",
    subcommands: ["run"],
    flags: [
      { flag: "--json", helps: "print one JSON document on stdout: the conformance report, or the arcasiles.check-result/v1 record for skills.lint, hygiene.diff or --stage stop" },
      { flag: "--task", helps: "the open task: its requirements must have tests, and changed files must be listed by its task record (a new record may arrive with its code)" },
      { flag: "--base", helps: "the git ref the change is measured against: uncovers changed files and new growth" },
      { flag: "--out", helps: "where conformance.json is written (default .ai-engineering/cache/conformance.json)" },
      { flag: "--stage", helps: "run a pipeline stage by hand: stop runs the turn-end checks inside 20 s, skips the checks whose inputs already passed, and prints one arcasiles.check-result/v1 record with --json" },
    ],
    note: "conformance.traceability reads spec/requirements.json, spec/tasks/, the test titles that cite a requirement id, spec/design.lock against the design document, spec/contracts.json against the code, and with --base the diff. It refuses a blocking requirement with no test, a test citing an unknown id, a citation skipped by .skip/.todo/skipIf/todoIf/if/runIf/onlyIf or the disabled xdescribe/xit/xtest forms on test or it or inside an enclosing describe/xdescribe, a test.failing or a citation marked unverified/not_applicable with no recorded reason, a requirement citing a missing design section or decision, a changed file no task record lists (a new task record may arrive with its code), a task record or requirement checked_by that widens its files against the base commit, an undeclared public command, flag or schema, an unallowed new core module or dependency, and a missing or mismatched design lock. It reports unverified requirements honestly without counting them as tested. skills.lint reads every skills/*/SKILL.md and exits 1 on a bad frontmatter, a malformed or over-long name, an empty or over-long description, a missing SKILL.md, a body over the token budget, or a licence header that disagrees with the repository's. hygiene.diff with --base <ref> refuses a linter-suppression marker (documents are not judged for markers) or a machine-specific home path on a line the change adds, naming file, line, rule and fix; an active no-verify exception in overrides.toml warns and exits 0. --stage stop runs the same Stop stage as the Stop hook: protected settings are compared with HEAD every time, each stack warning check and the architecture tool run only when the turn changed one of their inputs and no pass is remembered for that hash, and a changed configuration is a cache miss. Exit 0 means the check passed; exit 1 means it failed or stayed unverified; exit 2 means the command or the record file is wrong.",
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

/** `ai-eng --help --json`: the whole command tree for a program, read from the same
 *  entries the menu and each verb's --help print, so the three cannot disagree. The top
 *  keys follow `aorc --help --json` (binaries, version, commands); the rest says what a
 *  program cannot read from a usage line. */
export function renderHelpJson(): string {
  const describeFlags = (flags: readonly VerbFlag[]) => flags.map(({ flag, helps }) => ({ name: flag, description: helps }));
  const describe = (entry: VerbEntry, audience: "human" | "machine") => ({
    name: entry.verb,
    usage: entry.usage,
    description: entry.description,
    audience,
    subcommands: entry.subcommands ?? [],
    flags: describeFlags(entry.flags),
    ...(entry.note === undefined ? {} : { note: entry.note }),
  });
  const tree = {
    product: PRODUCT_NAME,
    binaries: ["ai-eng"],
    version: VERSION,
    flags: [
      { name: "--version", description: "print the product name and version" },
      { name: "--help", description: "print usage; add --json for this machine-readable command tree" },
    ],
    commands: [
      ...HUMAN_VERBS.map((entry) => describe(entry, "human")),
      ...MACHINE_VERBS.map((entry) => describe(entry, "machine")),
    ],
  };
  return `${JSON.stringify(tree, null, 2)}\n`;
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
