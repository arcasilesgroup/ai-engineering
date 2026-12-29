// The commit-subject rule, asked by the guard, both hooks and the GitHub check.
// It lives apart from the floor entry so a guard can ask it without a cycle through the chain.

/** The eleven Conventional Commit types this repository's history is held to. */
const CONVENTIONAL_SUBJECT = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: \S/;

/** `<area>: <summary>`, the title format AGENTS.md states. The area is one lowercase word. */
const AREA_SUBJECT = /^[a-z][a-z0-9-]*: \S/;

/** The longest subject a commit may carry, from AGENTS.md. Past it, the door warns. */
const MAX_SUBJECT_CHARS = 50;

/** What a subject broke, and what to do about it. `cause` completes "the message …"
 *  at commit-msg and "pre-push: <sha> …" at the push, so every door reports one rule
 *  in the same words. */
export type SubjectProblem = { cause: string; fix: string };

/** A line as a warning shows it: at most 72 characters, so a long subject cannot fill
 *  the terminal. Code points, so a surrogate pair is never cut in half. */
export function shownLine(line: string): string {
  return Array.from(line).slice(0, 72).join("");
}

/** Why a commit subject breaks the rule, or null when it keeps it. A subject keeps it when
 *  it matches AGENTS.md's `<area>: <summary>` or Conventional Commits, and is short enough. */
export function subjectProblem(subject: string): SubjectProblem | null {
  if (!CONVENTIONAL_SUBJECT.test(subject) && !AREA_SUBJECT.test(subject)) {
    return {
      cause: `does not follow the title format: "${shownLine(subject)}"`,
      fix: "Format: <area>: <summary> or type(scope): description",
    };
  }
  // Counted as characters a person reads, not UTF-16 units: an accented or emoji subject is
  // measured the way its author counts it.
  const length = Array.from(subject).length;
  if (length > MAX_SUBJECT_CHARS) {
    return {
      cause: `has a ${length}-character subject and the rule allows ${MAX_SUBJECT_CHARS}: "${shownLine(subject)}"`,
      fix: `Keep the subject to ${MAX_SUBJECT_CHARS} characters or fewer, with the detail in the body`,
    };
  }
  return null;
}
