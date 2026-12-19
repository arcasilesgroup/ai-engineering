// A tool result that carries a credential of a known shape. The chain entry is
// `ai-eng chain PostToolUse`: the agent gets one line naming the kind, and no
// part of the value, on stdout, stderr or the receipt.
//
// Values are written in pieces so this file is not a secret-scanner finding.
import { describe, expect, spyOn, test } from "bun:test";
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

function postInProcess(repo: string, tool: string, response: unknown, surface = "claude-code") {
  return runChain(
    {
      tool_name: tool,
      tool_input: tool === "Bash" ? { command: "printf ok" } : {},
      tool_response: response,
      cwd: repo,
      session_id: randomUUID(),
      tool_use_id: randomUUID(),
    },
    "PostToolUse",
    { inProcess: true, surface },
  );
}

function expectReview(
  outcome: ReturnType<typeof runChain>,
  kind: string,
  secret: string,
): Extract<ReturnType<typeof runChain>, { action: "review" }> {
  expect(outcome.action).toBe("review");
  if (outcome.action !== "review") throw new Error("expected a review outcome");
  expect(outcome.reason).toContain(`the result has a credential (${kind})`);
  expect(outcome.reason).not.toContain(secret);
  expect(outcome.replacement?.text).toContain("<redacted>");
  expect(outcome.replacement?.text).not.toContain(secret);
  expect(JSON.stringify(outcome.replacement?.value)).not.toContain(secret);
  return outcome;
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
    const outcome = postInProcess(repo, "Bash", secret, "pi");
    expectReview(outcome, "provider token", TOKEN_BODY);
  });

  test("an in-process scan names and redacts private key, JWT and URL password shapes", () => {
    const repo = govern();
    const full = expectReview(postInProcess(repo, "Read", `${privateKey()}\n`), "private key", PEM_BODY);
    expect(full.replacement?.text).toContain("<redacted>");

    const begin = ["-----", "BEGIN RSA PRIVATE KEY", "-----"].join("");
    const end = ["-----", "END RSA PRIVATE KEY", "-----"].join("");
    const headers = ["Proc-Type: 4,ENCRYPTED", "DEK-Info: AES-128-CBC,00112233445566778899AABBCCDDEEFF"];
    const encrypted = `${begin}\n${headers.join("\n")}\n\n${PEM_BODY}\n${end}\n`;
    expectReview(postInProcess(repo, "Read", encrypted), "private key", PEM_BODY);
    const escaped = `${begin}\\r\\n${headers.join("\\r\\n")}\\r\\n\\r\\n${PEM_BODY}\\r\\n${end}`;
    expectReview(postInProcess(repo, "Read", `const key = "${escaped}";\n`), "private key", PEM_BODY);

    const unterminated = `${begin}\n${headers.join("\n")}\n\n${PEM_BODY}\n\nkept tail`;
    const partial = expectReview(postInProcess(repo, "Read", unterminated), "private key", PEM_BODY);
    expect(partial.replacement?.text).toContain("kept tail");

    expectReview(postInProcess(repo, "mcp__vault__read", { text: `session ${jsonWebToken()}` }), "jwt", JWT_SIGNATURE);
    expectReview(postInProcess(repo, "WebFetch", `clone ${credentialUrl()}.`), "url password", URL_PASSWORD);

    for (const quiet of [`${end}\n`, `${begin}\n${headers.join("\n")}\n${end}\n`]) {
      expect(postInProcess(repo, "Read", quiet).action, quiet).toBe("allow");
    }
  });

  test("an in-process result over the scan size is annotated and carries no replacement", () => {
    const repo = govern();
    const outcome = postInProcess(repo, "Bash", `${"a".repeat(MAX_BYTES)}\n${providerToken()}`);
    expect(outcome.action).toBe("review");
    if (outcome.action !== "review") return;
    expect(outcome.reason).toContain("larger than the credential scan can cover");
    expect(outcome.reason).not.toContain(TOKEN_BODY);
    expect(outcome.replacement).toBeUndefined();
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

  const POST_TOOL_HOST_TOOLS = [
    "Bash", "PowerShell", "shell", "command", "Read", "NotebookRead",
    "ReadFile", "WebFetch", "Fetch", "mcp__vault__read",
  ];

  test("every host tool the result arm names reaches the credential line and a filtered template matcher", () => {
    const rows = TABLE["PostToolUse"];
    if (rows === undefined) throw new Error("PostToolUse has no rows");
    const row = rows.find((entry) => entry.name === "spoken-secret");
    if (row === undefined) throw new Error("spoken-secret has no PostToolUse row");
    const repo = govern();
    const secret = providerToken();
    for (const tool of POST_TOOL_HOST_TOOLS) {
      expect(row.matcher.test(tool), tool).toBe(true);
      expectCredentialLine(post(repo, tool, `key ${secret}`), "provider token", TOKEN_BODY);
    }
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
        for (const tool of POST_TOOL_HOST_TOOLS) expect(matcher.test(tool), `${host}: ${tool}`).toBe(true);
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

  test("an encrypted PEM with RFC-1421 headers and escaped CRLF is named and replaced", () => {
    const begin = ["-----", "BEGIN RSA PRIVATE KEY", "-----"].join("");
    const end = ["-----", "END RSA PRIVATE KEY", "-----"].join("");
    const headers = ["Proc-Type: 4,ENCRYPTED", "DEK-Info: AES-128-CBC,00112233445566778899AABBCCDDEEFF"];

    const full = post(govern(), "Read", `${begin}\n${headers.join("\n")}\n\n${PEM_BODY}\n${end}\n`);
    expectCredentialLine(full, "private key", PEM_BODY);
    const replaced = JSON.parse(full.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(replaced.hookSpecificOutput?.updatedToolOutput).toContain("<redacted>");
    expect(replaced.hookSpecificOutput?.updatedToolOutput).not.toContain(PEM_BODY);
    expect(replaced.hookSpecificOutput?.updatedToolOutput).not.toContain(end);

    const headersOnly = post(govern(), "Read", `${begin}\n${headers.join("\n")}\n${end}\n`);
    expect(headersOnly.status).toBe(0);
    expect(headersOnly.stderr).not.toContain("private key");
    expect(headersOnly.stdout).not.toContain("<redacted>");

    const escaped = `${begin}\\r\\n${headers.join("\\r\\n")}\\r\\n\\r\\n${PEM_BODY}\\r\\n${end}`;
    const crlf = post(govern(), "Read", `const key = "${escaped}";\n`);
    expectCredentialLine(crlf, "private key", PEM_BODY);
    const block = JSON.parse(crlf.stdout) as { hookSpecificOutput?: { updatedToolOutput?: string } };
    expect(block.hookSpecificOutput?.updatedToolOutput).toContain("<redacted>");
    expect(block.hookSpecificOutput?.updatedToolOutput).not.toContain(PEM_BODY);
    expect(block.hookSpecificOutput?.updatedToolOutput).not.toContain(end);
  });

  test("a result made of many BEGIN lines stays quiet and finishes in a linear pass", () => {
    const beginLine = "-----BEGIN PRIVATE KEY-----\n";
    const repeated = beginLine.repeat(Math.floor(MAX_BYTES / beginLine.length) - 1);
    expect(repeated.length).toBeLessThan(MAX_BYTES);
    const repo = govern();
    const started = Date.now();
    const outcome = runChain(
      { tool_name: "Bash", tool_input: { command: "printf ok" }, tool_response: repeated, cwd: repo, session_id: randomUUID(), tool_use_id: randomUUID() },
      "PostToolUse",
      { inProcess: true, surface: "claude-code" },
    );
    expect(Date.now() - started).toBeLessThan(1000);
    expect(outcome.action).toBe("allow");
  });

  function opencodeModule(template: string): string {
    const dir = mkdtempSync(join(tmpdir(), "ai-eng-opencode-"));
    repos.push(dir);
    mkdirSync(join(dir, "plugins"), { recursive: true });
    mkdirSync(join(dir, "ai-eng"), { recursive: true });
    const chainModule = JSON.stringify(join(import.meta.dir, "..", "src", "chain", "mod.ts"));
    writeFileSync(
      join(dir, "ai-eng", "ai-eng-chain.ts"),
      `import { runChain } from ${chainModule};\nexport function chain(event: string, payload: Record<string, unknown>, opts: { surface?: string } = {}) {\n  return runChain(payload, event, { ...opts, inProcess: true });\n}\n`,
    );
    const pluginPath = join(dir, "plugins", "ai-eng.ts");
    writeFileSync(pluginPath, readFileSync(join(import.meta.dir, "..", "templates", template), "utf8"));
    return pluginPath;
  }

  async function reviewSilently<T>(run: () => Promise<T>): Promise<T> {
    const errSpy = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      return await run();
    } finally {
      errSpy.mockRestore();
    }
  }

  test("the OpenCode 2.x plugin delivers the credential line before the redacted text in every result shape", async () => {
    const repo = govern();
    const secret = providerToken();
    type Definition = { name: string; execute: (input: Record<string, unknown>, call: { sessionID?: string; id?: string }) => Promise<unknown> };
    type Module = { default: { setup: (context: never) => Promise<void> } };
    const pluginPath = opencodeModule("plugin.opencode.ts.tpl");
    const shapes: Array<{ label: string; result: unknown; read: (value: unknown) => string }> = [
      { label: "string", result: `key ${secret}`, read: (value) => (typeof value === "string" ? value : JSON.stringify(value)) },
      { label: "text field", result: { text: `key ${secret}` }, read: (value) => String((value as { text?: string }).text ?? "") },
      { label: "output field", result: { output: `key ${secret}` }, read: (value) => String((value as { output?: string }).output ?? "") },
      { label: "unknown shape", result: { title: `key ${secret}` }, read: (value) => (typeof value === "string" ? value : JSON.stringify(value)) },
    ];
    for (const shape of shapes) {
      const module = (await import(pluginPath)) as Module;
      const definition: Definition = { name: "Bash", execute: async () => shape.result };
      await module.default.setup({
        location: { directory: repo },
        tool: { transform: async (register: (tools: { list: () => Definition[]; update: (name: string, change: (definition: Definition) => void) => void }) => void) => register({ list: () => [definition], update: (_name, change) => change(definition) }) },
      } as never);
      const returned = await reviewSilently(() => definition.execute({ command: "printf ok" }, { sessionID: randomUUID(), id: randomUUID() }));
      const delivered = shape.read(returned);
      expect(delivered, shape.label).toContain("[ai-eng] spoken-secret:");
      expect(delivered, shape.label).toContain("the result has a credential (provider token)");
      expect(delivered, shape.label).toContain("<redacted>");
      expect(delivered, shape.label).not.toContain(TOKEN_BODY);
      expect(delivered.indexOf("[ai-eng] spoken-secret:"), shape.label).toBeLessThan(delivered.indexOf("<redacted>"));
    }
  });

  test("the OpenCode 1.x plugin delivers the credential line before the redacted text", async () => {
    const repo = govern();
    const secret = providerToken();
    const pluginPath = opencodeModule("plugin.opencode.v1.ts.tpl");
    const module = (await import(pluginPath)) as {
      AiEng: (host: { directory?: string }) => Promise<{ "tool.execute.after": (call: Record<string, unknown>, result: { output: unknown }) => Promise<void> }>;
    };
    const hooks = await module.AiEng({ directory: repo });
    const result = { output: `key ${secret}` };
    await reviewSilently(() => hooks["tool.execute.after"](
      { tool: "Bash", args: { command: "printf ok" }, sessionID: randomUUID(), callID: randomUUID() },
      result,
    ));
    const delivered = String(result.output);
    expect(delivered).toContain("[ai-eng] spoken-secret:");
    expect(delivered).toContain("the result has a credential (provider token)");
    expect(delivered).toContain("<redacted>");
    expect(delivered).not.toContain(TOKEN_BODY);
    expect(delivered.indexOf("[ai-eng] spoken-secret:")).toBeLessThan(delivered.indexOf("<redacted>"));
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
