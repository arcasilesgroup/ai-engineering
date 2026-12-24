// Which computed words of a git command cannot turn into a hook skip, so a branch, commit
// or range held in a variable is ordinary git.

import { argumentWords, commandIndex, normalizeRedirects, shellSegments, SUBSTITUTION, type ShellWord } from "./shell.ts";

/** git refuses `--no-verify` on these, so no word of theirs can skip a hook. */
export const SUBCOMMANDS_WITHOUT_SKIP: ReadonlySet<string> = new Set(["cherry-pick", "revert"]);

/** The hooked subcommands whose operands are refs. `commit` and `am` take paths, where
 *  `--` is how a computed one is passed. */
export const REF_SUBCOMMANDS: ReadonlySet<string> = new Set(["merge", "rebase", "push", "pull"]);

/** `$name` and `${name}` only: `$1`, `$@` and `${list[@]}` splat words this line cannot show. */
const REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g;

/** A value that stays one ref however it is expanded: no leading dash, space, glob or `$`. */
const PLAIN_REF = /^[\w./~^@][\w./~^@-]*$/;

/** Binders whose value is read from somewhere this guard does not follow. */
const OPAQUE_BINDERS = new Set(["read", "mapfile", "readarray", "getopts", "let"]);

/** The options that leave a query printing names or hashes. Any other may print text of the
 *  caller's choosing, as `git branch --format` and `git rev-parse --default=…` do. */
const QUERY_OPTION = /^(?:--show-current|--show-toplevel|--abbrev-ref|--short(?:=\d+)?|--abbrev(?:=\d+)?|--symbolic-full-name|--verify|--quiet|-q|--tags|--always|--long|--exact-match|--fork-point|--octopus|--format=%\(refname(?::short)?\))$/;

/** One read-only query that prints refs: a pipe or a second command can rewrite its output,
 *  and `git rev-parse` echoes a flag it does not know. */
export function isRefQuery(query: string, unsafeNames: ReadonlySet<string>): boolean {
  if (!/^git\s+(?:rev-parse|branch|symbolic-ref|describe|merge-base)\b/.test(query)) return false;
  if (shellSegments(normalizeRedirects(query))?.length !== 1) return false;
  return argumentWords(query).every(({ value }) =>
    !value.includes(SUBSTITUTION)
    && (!value.startsWith("-") || QUERY_OPTION.test(value))
    && ![...value.matchAll(REFERENCE)].some((match) => unsafeNames.has(match[1] ?? match[2]!)));
}

/** The names this line binds to something that may not be a plain ref. A name the line never
 *  binds got its value earlier, where no line-by-line guard can see it. */
export function unsafelyBoundNames(command: string): ReadonlySet<string> {
  const unsafeNames = new Set<string>();
  for (const segment of shellSegments(normalizeRedirects(command)) ?? []) {
    const words = argumentWords(segment.text).map((word) => word.value);
    const isPlain = (value: string): boolean =>
      PLAIN_REF.test(value) || (value === SUBSTITUTION && segment.substitutions.every((query) => isRefQuery(query, unsafeNames)));
    for (const word of words) {
      // An element or an append builds the value out of parts this line does not join.
      const assignment = /^([A-Za-z_]\w*)(\[[^\]]*\]|\+)?=(.*)$/s.exec(word);
      if (assignment && (assignment[2] !== undefined || !isPlain(assignment[3]!))) unsafeNames.add(assignment[1]!);
    }
    for (const match of segment.text.matchAll(/\$\{([A-Za-z_]\w*):?=/g)) unsafeNames.add(match[1]!);
    const at = commandIndex(words);
    const verb = words[at] ?? "";
    // Found anywhere, not only first: a nested loop's header follows `do`.
    const loopAt = words.findIndex((word) => word === "for" || word === "select");
    if (loopAt >= 0 && (words[loopAt + 2] !== "in" || !words.slice(loopAt + 3).every(isPlain))) unsafeNames.add(words[loopAt + 1] ?? "");
    if (OPAQUE_BINDERS.has(verb) || (verb === "printf" && words.some((word) => word.startsWith("-v")))) {
      // `printf -vname` joins the option and the name.
      for (const word of words.slice(at + 1)) unsafeNames.add(word.replace(/^-v/, ""));
    }
  }
  return unsafeNames;
}

/** Whether a computed word can only name a ref: literal text that opens no option, around
 *  variables this line did not fill with anything else. */
export function isComputedRef(word: ShellWord, unsafeNames: ReadonlySet<string>): boolean {
  // A new IFS splits an unquoted value anywhere, so no value stays one ref.
  if (word.value.includes(SUBSTITUTION) || unsafeNames.has("IFS")) return false;
  const literal = word.value.replace(REFERENCE, "");
  if (literal.startsWith("-") || /[$`]/.test(literal)) return false;
  if (/[*?[]|\{[^}]*,/.test(word.unquoted.replace(REFERENCE, ""))) return false;
  return ![...word.value.matchAll(REFERENCE)].some((match) => unsafeNames.has(match[1] ?? match[2]!));
}
