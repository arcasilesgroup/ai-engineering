// The GitHub check for commit wording. It asks the same predicate the guard and the
// hooks ask, and it warns. It never fails the job: a subject that misses the title
// format is not a reason to stop the change.

import { execFileSync } from "node:child_process";
import { subjectProblem } from "../src/floor/subject.ts";

function baseCommit(): string {
  const named = process.env.PR_BASE ?? process.env.PUSH_BEFORE ?? "";
  if (named.length > 0 && named !== "0000000000000000000000000000000000000000") return named;
  const fallback = process.env.DEFAULT_BRANCH ?? "main";
  try {
    return execFileSync("git", ["merge-base", `origin/${fallback}`, "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "HEAD~1";
  }
}

const range = `${baseCommit()}..HEAD`;
let log = "";
try {
  log = execFileSync("git", ["log", "--no-merges", "--format=%H%x09%s", range], { encoding: "utf8" });
} catch {
  process.stderr.write(`commit wording: cannot read ${range}\n`);
  process.exit(0);
}

for (const line of log.split("\n")) {
  if (line.length === 0) continue;
  const tab = line.indexOf("\t");
  const sha = tab === -1 ? line : line.slice(0, tab);
  const subject = tab === -1 ? "" : line.slice(tab + 1);
  const problem = subjectProblem(subject);
  if (problem === null) continue;
  process.stdout.write(`::warning::${sha.slice(0, 12)} ${problem.cause}\n`);
}
