// A tool result that carries a credential of a known shape. The chain entry is
// `ai-eng chain PostToolUse`: the agent gets one line naming the kind, and no
// part of the value, on stdout, stderr or the receipt.
//
// Values are written in pieces so this file is not a secret-scanner finding.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_BYTES } from "../src/guards/injection.ts";
import { TABLE, runChain } from "../src/chain/mod.ts";

const cli = join(import.meta.dir, "..", "src", "cli.ts");
const repos: string[] = [];

const PEM_BODY = ["MIIE", "owIB", "AAKC", "AQEA", "7x9k", "Lm4Q", "p2sV", "n8Ht"].join("");
const TOKEN_BODY = ["A1b2", "C3d4", "E5f6", "G7h8", "I9j0", "K1l2", "M3n4", "O5p6"].join("");
const URL_PASSWORD = ["correct", "horse", "battery", "staple"].join("-");
const JWT_HEADER = ["eyJ", "hbGciOiJIUzI1NiJ9"].join("");
const JWT_PAYLOAD = ["eyJ", "zdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSJ9"].join("");
const JWT_SIGNATURE = ["SflK", "xwRJ", "SMeK", "KF2Q", "T4fw", "pMeJ", "f36P", "Ok6y", "JV_adQssw5c"].join("");

function privateKey(): string {
  const header = ["-----", "BEGIN RSA PRIVATE KEY", "-----"].join("");
  const footer = ["-----", "END RSA PRIVATE KEY", "-----"].join("");
  return `${header}\n${PEM_BODY}\n${footer}\n`;
}

function providerToken(): string {
  return ["ghp", TOKEN_BODY].join("_");
}

function placeholderToken(): string {
  return ["ghp", "x".repeat(24)].join("_");
}

function credentialUrl(): string {
  return `https://deploy:${URL_PASSWORD}@git.example.test/app.git`;
}

function jsonWebToken(): string {
  return [JWT_HEADER, JWT_PAYLOAD, JWT_SIGNATURE].join(".");
}

function govern(extra = ""): string {
  const repo = mkdtempSync(join(tmpdir(), "ai-eng-secret-result-"));
  repos.push(repo);
  mkdirSync(join(repo, ".ai-engineering"), { recursive: true });
  writeFileSync(join(repo, ".ai-engineering", "config.toml"), `[surfaces]\nenabled = ["claude-code"]\n${extra}`);
  return repo;
}

const REVIEW_MARKER = "agentc-review-marker";
const REVIEW_RULE =
  `[[guards.local_rules]]\nid = "r-review"\nname = "Review marker"\nenabled = true\nscope = "all_text"\nmatch = "contains"\npattern = "${REVIEW_MARKER}"\naction = "review"\nrisk = 0.4\n`;

function post(
  repo: string,
  tool: string,
  response: unknown,
  surface = "claude-code",
): { status: number; stdout: string; stderr: string } {
  const payload = {
    tool_name: tool,
    tool_input: tool === "Bash" ? { command: "printf ok" } : {},
    tool_response: response,
    cwd: repo,
    session_id: randomUUID(),
    tool_use_id: randomUUID(),
  };
  const result = spawnSync(process.execPath, [cli, "chain", "PostToolUse", "--surface", surface], {
    cwd: repo,
    encoding: "utf8",
    input: JSON.stringify(payload),
    env: { ...process.env, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function expectCredentialLine(
  result: { status: number; stdout: string; stderr: string },
  kind: string,
  secret: string,
  fileNote: "sent" | "withheld" = "sent",
): void {
  expect(result.status).toBe(0);
  expect(result.stderr).toContain(`the result has a credential (${kind})`);
  expect(result.stderr).toContain("Do not repeat it, write it or send it; tell the person to rotate it if it is real");
  if (fileNote === "sent") {
    expect(result.stderr).toContain("shown as <redacted>");
    expect(result.stderr).toContain("stay as it is on disk");
  } else {
    expect(result.stderr).not.toContain("shown as");
  }
  expect(result.stderr).not.toContain(secret);
  expect(result.stdout).not.toContain(secret);
}

function expectQuiet(result: { status: number; stdout: string; stderr: string }): void {
  expect(result.status).toBe(0);
  expect(result.stderr).not.toContain("credential");
  expect(result.stdout).not.toContain("credential");
}

describe("spoken-secret on a tool result", () => {
  test("a PEM private key in a shell result is named and not shown", () => {
    const secret = privateKey();
    const result = post(govern(), "Bash", secret);
    expectCredentialLine(result, "private key", PEM_BODY);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(body.hookSpecificOutput?.updatedToolOutput).not.toContain(PEM_BODY);
    expect(body.hookSpecificOutput?.updatedToolOutput).toContain("<redacted>");
  });

  test("a provider token in a file read is named and not shown", () => {
    const secret = providerToken();
    const result = post(govern(), "Read", `export const key = "${secret}";\n`);
    expectCredentialLine(result, "provider token", TOKEN_BODY);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(body.hookSpecificOutput?.updatedToolOutput).not.toContain(TOKEN_BODY);
  });

  test("a URL password in a web fetch is named and not shown", () => {
    const result = post(govern(), "WebFetch", `clone ${credentialUrl()} then build\n`);
    expectCredentialLine(result, "url password", URL_PASSWORD);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(body.hookSpecificOutput?.updatedToolOutput).not.toContain(URL_PASSWORD);
    expect(body.hookSpecificOutput?.updatedToolOutput).toContain("<redacted>");
  });

  test("a three-part JWT in an MCP result is named and not shown", () => {
    const secret = jsonWebToken();
    const result = post(govern(), "mcp__vault__read", { text: `session ${secret}` });
    expectCredentialLine(result, "jwt", JWT_SIGNATURE);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: { text?: string } } };
    expect(body.hookSpecificOutput?.updatedToolOutput?.text).not.toContain(JWT_SIGNATURE);
  });

  test("a placeholder token stays quiet", () => {
    expectQuiet(post(govern(), "Bash", placeholderToken()));
  });

  test("an ordinary source file that only mentions token and password stays quiet", () => {
    const source = [
      "export function login(token: string, password: string) {",
      "  return token.length > 0 && password.length > 0;",
      "}",
      'const TOKEN = "password";',
      "Authorization: Bearer not-a-token",
      "API_TOKEN=local-dev",
    ].join("\n");
    expectQuiet(post(govern(), "Read", source));
  });

  test("a result over the scan size is annotated and not replaced", () => {
    const secret = providerToken();
    const result = post(govern(), "Bash", `${"a".repeat(MAX_BYTES)}\n${secret}`);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("larger than the credential scan can cover");
    expect(result.stderr).toContain("was not checked for credentials");
    expect(result.stderr).not.toContain("rotate");
    expect(result.stderr).not.toContain("shown as");
    expect(result.stderr).not.toContain(TOKEN_BODY);
    expect(result.stdout).not.toContain(TOKEN_BODY);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: unknown } };
    expect(body.hookSpecificOutput?.updatedToolOutput).toBeUndefined();
  });

  test("the receipt of a result that carried a token does not contain the token", () => {
    const repo = govern();
    const secret = providerToken();
    const result = post(repo, "Bash", secret);
    expectCredentialLine(result, "provider token", TOKEN_BODY);
    const dir = join(repo, ".ai-engineering", "receipts");
    const names = readdirSync(dir);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const text = readFileSync(join(dir, name), "utf8");
      expect(text).not.toContain(TOKEN_BODY);
      expect(text).not.toContain(secret);
    }
  });

  test("Claude replaces a shell result in the same shape the tool returned", () => {
    const secret = providerToken();
    const result = post(govern(), "Bash", { stdout: secret, stderr: "", interrupted: false, isImage: false });
    expectCredentialLine(result, "provider token", TOKEN_BODY);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: { stdout?: string; stderr?: string } } };
    expect(body.hookSpecificOutput?.updatedToolOutput?.stdout).not.toContain(TOKEN_BODY);
    expect(body.hookSpecificOutput?.updatedToolOutput?.stdout).toContain("<redacted>");
    expect(body.hookSpecificOutput?.updatedToolOutput?.stderr).toBe("");
  });

  test("Copilot replaces the text the model reads and does not send a permission decision", () => {
    const secret = providerToken();
    const result = post(govern(), "Bash", secret, "copilot-cli");
    expectCredentialLine(result, "provider token", TOKEN_BODY);
    const body = JSON.parse(result.stdout) as { permissionDecision?: string; modifiedResult?: { textResultForLlm?: string }; additionalContext?: string };
    expect(body.permissionDecision).toBeUndefined();
    expect(body.modifiedResult?.textResultForLlm).not.toContain(TOKEN_BODY);
    expect(body.modifiedResult?.textResultForLlm).toContain("<redacted>");
    expect(body.additionalContext).toContain("provider token");
  });

  test("Cursor annotates a shell result and does not claim to replace it", () => {
    const secret = providerToken();
    const result = post(govern(), "Bash", secret, "cursor");
    expectCredentialLine(result, "provider token", TOKEN_BODY, "withheld");
    const body = JSON.parse(result.stdout) as { permission?: string; updated_mcp_tool_output?: unknown };
    expect(body.permission).toBe("allow");
    expect(body.updated_mcp_tool_output).toBeUndefined();
  });

  test("Cursor replaces an MCP result", () => {
    const secret = providerToken();
    const result = post(govern(), "mcp__vault__read", secret, "cursor");
    expectCredentialLine(result, "provider token", TOKEN_BODY);
    const body = JSON.parse(result.stdout) as { permission?: string; updated_mcp_tool_output?: string };
    expect(body.permission).toBe("allow");
    expect(body.updated_mcp_tool_output).not.toContain(TOKEN_BODY);
    expect(body.updated_mcp_tool_output).toContain("<redacted>");
  });

  test("an in-process review carries the redacted text and not the token", () => {
    const repo = govern();
    const secret = providerToken();
    const outcome = runChain(
      {
        tool_name: "Bash",
        tool_input: { command: "printf ok" },
        tool_response: secret,
        cwd: repo,
        session_id: randomUUID(),
        tool_use_id: randomUUID(),
      },
      "PostToolUse",
      { inProcess: true, surface: "pi" },
    );
    expect(outcome.action).toBe("review");
    if (outcome.action !== "review") return;
    expect(outcome.replacement?.text).not.toContain(TOKEN_BODY);
    expect(JSON.stringify(outcome.replacement?.value)).not.toContain(TOKEN_BODY);
    expect(outcome.reason).not.toContain(TOKEN_BODY);
  });

  test("a BEGIN line without a key body does not cut the rest of the file", () => {
    const begin = ["-----", "BEGIN PRIVATE KEY", "-----"].join("");
    const end = ["-----", "END PRIVATE KEY", "-----"].join("");
    const tail = 'export const untouched = "the rest of the file stays";\n';
    const mention = post(govern(), "Read", `return text.includes("${begin}");\n${tail}`);
    expect(mention.status).toBe(0);
    expect(mention.stderr).not.toContain("private key");
    expect(mention.stdout).not.toContain("<redacted>");
    expect(mention.stdout).not.toContain("updatedToolOutput");

    const partial = post(govern(), "Read", `${begin}\n${PEM_BODY}\n${tail}`);
    expectCredentialLine(partial, "private key", PEM_BODY);
    const replaced = JSON.parse(partial.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(replaced.hookSpecificOutput?.updatedToolOutput).toContain(begin);
    expect(replaced.hookSpecificOutput?.updatedToolOutput).toContain(tail.trim());
    expect(replaced.hookSpecificOutput?.updatedToolOutput).not.toContain(PEM_BODY);

    const escaped = `${begin}\\n${PEM_BODY}\\n${end}`;
    const whole = post(govern(), "Read", `const key = "${escaped}";\n${tail}`);
    expectCredentialLine(whole, "private key", PEM_BODY);
    const block = JSON.parse(whole.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(block.hookSpecificOutput?.updatedToolOutput).toContain(tail.trim());
    expect(block.hookSpecificOutput?.updatedToolOutput).not.toContain(PEM_BODY);
    expect(block.hookSpecificOutput?.updatedToolOutput).not.toContain(end);
  });

  test("a host that filters PostToolUse by tool name still delivers every tool the result arm names", () => {
    const rows = TABLE["PostToolUse"];
    if (rows === undefined) throw new Error("PostToolUse has no rows");
    const row = rows.find((entry) => entry.name === "spoken-secret");
    if (row === undefined) throw new Error("spoken-secret has no PostToolUse row");
    const body = row.matcher.source.replace(/^\^/, "").replace(/\$$/, "");
    const group = body.startsWith("(") && body.endsWith(")") ? body.slice(1, -1) : body;
    const samples = group.split("|").map((part) => (part.endsWith(".*") ? `${part.slice(0, -2)}vault__read` : part));
    expect(samples).toContain("Read");
    const settingsDir = join(import.meta.dir, "..", "templates");
    const hosts = readdirSync(settingsDir).filter((name) => name.startsWith("settings.") && name.endsWith(".json.tpl"));
    const restricting: string[] = [];
    for (const host of hosts) {
      const parsed = JSON.parse(readFileSync(join(settingsDir, host), "utf8")) as { hooks?: Record<string, Array<{ matcher?: string }>> };
      const hooks = parsed.hooks?.PostToolUse ?? parsed.hooks?.postToolUse ?? [];
      for (const hook of hooks) {
        if (hook.matcher === undefined || hook.matcher === "*" || hook.matcher.length === 0) continue;
        restricting.push(host);
        const matcher = new RegExp(`^(?:${hook.matcher})$`);
        for (const sample of samples) {
          expect(row.matcher.test(sample)).toBe(true);
          expect(matcher.test(sample)).toBe(true);
        }
      }
    }
    expect(restricting).toContain("settings.claude.json.tpl");
  });

  test("an injection review on the same result keeps the credential line and the replacement", () => {
    const result = post(govern(REVIEW_RULE), "WebFetch", `${REVIEW_MARKER}\nclone ${credentialUrl()}\n`);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('local rule "Review marker"');
    expect(result.stderr).toContain("the result has a credential (url password)");
    expect(result.stderr).not.toContain(URL_PASSWORD);
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(body.hookSpecificOutput?.updatedToolOutput).toContain("<redacted>");
    expect(body.hookSpecificOutput?.updatedToolOutput).not.toContain(URL_PASSWORD);
  });

  test("Codex annotates and does not send a tool-output replacement", () => {
    const secret = providerToken();
    const result = post(govern(), "Bash", secret, "codex");
    expectCredentialLine(result, "provider token", TOKEN_BODY, "withheld");
    const body = JSON.parse(result.stdout) as { hookSpecificOutput?: { additionalContext?: string; updatedMCPToolOutput?: unknown } };
    expect(body.hookSpecificOutput?.additionalContext).toContain("provider token");
    expect(body.hookSpecificOutput?.updatedMCPToolOutput).toBeUndefined();
  });
});

process.on("exit", () => {
  for (const repo of repos) rmSync(repo, { recursive: true, force: true });
});
