// Intent: the commit's secret scan refuses an AWS key; writing one into a file runs with a note,
// because it is none of the guard's three stops (approved plan for the small guard).

import { describe, expect, test } from "bun:test";
import { awsKeyWriteNote } from "../src/guards/aws-key-write.ts";
import type { GuardResult } from "../src/guards/result.ts";

/** Joined here so no scanner reads this file as holding a key. */
const AWS_KEY = ["AKIA", "Q3EGSJRN7WQ2KXLM"].join("");

const NOTE = {
  review: true,
  deny: false,
  reason: "this writes an AWS access key into a file, where it outlives the session. Use a named AWS profile or a secret store and refer to it by name. If the key is real, ask the person to rotate it.",
  rule: { id: "aws-key-write", name: "aws key write", risk: 0.3 },
} as const;

const judge = (tool_name: string, tool_input: Record<string, unknown>): GuardResult =>
  awsKeyWriteNote({ _event: "PreToolUse", tool_name, tool_input }, "/work/shop");

describe("an AWS access key", () => {
  test.each([
    ["Write", "Write", { file_path: "src/aws.ts", content: `const key = "${AWS_KEY}";\n` }],
    ["Edit", "Edit", { file_path: "src/app.ts", old_string: "3000", new_string: `"${AWS_KEY}"` }],
    ["a redirect", "Bash", { command: `echo "aws_access_key_id=${AWS_KEY}" > credentials.txt` }],
    ["a heredoc", "Bash", { command: `cat > src/aws.ts <<'EOF'\nconst key = "${AWS_KEY}";\nEOF` }],
    ["aws configure", "Bash", { command: `aws configure set aws_access_key_id ${AWS_KEY}` }],
    ["aws with options first", "Bash", { command: `aws --profile prod configure set aws_access_key_id ${AWS_KEY}` }],
    ["a PowerShell writer", "PowerShell", { command: `Set-Content aws.txt -Value ${AWS_KEY}` }],
  ])("written into a file by %s is noted", (_name, tool, input) => {
    expect(judge(tool, input)).toEqual(NOTE);
  });

  test.each([
    ["a search", "Bash", { command: `grep -r ${AWS_KEY} . 2>/dev/null` }],
    ["a history search", "Bash", { command: `git log -S ${AWS_KEY} --oneline` }],
    ["an edit around a key already there", "Edit", { file_path: "config/aws.ts", old_string: `key = "${AWS_KEY}"`, new_string: `id = "${AWS_KEY}"` }],
    ["AWS's own documentation key", "Write", { file_path: "docs/aws.md", content: "AKIAIOSFODNN7EXAMPLE\n" }],
  ])("in %s is not", (_name, tool, input) => {
    expect(judge(tool, input)).toBeUndefined();
  });
});
