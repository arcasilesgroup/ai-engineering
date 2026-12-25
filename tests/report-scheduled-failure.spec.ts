// Intent (one suite run per pull request): "a scheduled failure opens one task with its
// log". `gh` is replaced by a recorder; what is asserted is what the script asks of it.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "..", "scripts", "report-scheduled-failure.sh");
const RUN_URL = "https://github.com/arcasilesgroup/ai-engineering/actions/runs/51739290705";
const LOG_LINE = "platforms / windows\tFull serial suite\t(fail) doctor > reports the floor";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function report(openIssue: string) {
  const root = mkdtempSync(join(tmpdir(), "scheduled-failure-"));
  roots.push(root);
  writeFileSync(
    join(root, "gh"),
    `#!/bin/sh
echo "$1 $2 $3" >>"${join(root, "calls")}"
case "$1 $2" in
  "run view") printf '%s\\n' "$LOG_LINE" ;;
  "issue list") echo "$OPEN_ISSUE" ;;
  "issue create" | "issue comment")
    while [ "$1" != "--body-file" ]; do shift; done
    cp "$2" "${join(root, "body")}" ;;
esac
`,
  );
  chmodSync(join(root, "gh"), 0o755);
  const env = {
    ...process.env,
    PATH: `${root}${delimiter}${process.env["PATH"]}`,
    RUN_ID: "51739290705",
    RUN_NAME: "scheduled",
    RUN_URL,
    LOG_LINE,
    OPEN_ISSUE: openIssue,
  };
  const result = spawnSync("sh", [SCRIPT], { env, encoding: "utf8" });
  return {
    status: result.status,
    calls: readFileSync(join(root, "calls"), "utf8"),
    body: readFileSync(join(root, "body"), "utf8"),
  };
}

describe.skipIf(process.platform === "win32")("a failed scheduled run", () => {
  test("opens one issue carrying the run and its log", () => {
    const { status, calls, body } = report("");
    expect(status).toBe(0);
    expect(calls.match(/^issue create/gm)).toHaveLength(1);
    expect(body).toContain(RUN_URL);
    expect(body).toContain(LOG_LINE);
  });

  test("adds to the open issue instead of opening a second one", () => {
    const { status, calls, body } = report("812");
    expect(status).toBe(0);
    expect(calls).toContain("issue comment 812");
    expect(calls).not.toContain("issue create");
    expect(body).toContain(LOG_LINE);
  });
});
