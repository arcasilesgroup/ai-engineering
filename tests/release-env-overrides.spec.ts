// Release overrides: AI_ENG_REGISTRY_URL and AI_ENG_OPENCODE_MAJOR are test seams that
// only source runs honor; the compiled release ignores them. AI_ENG_HOME keeps working
// everywhere, and `ai-eng doctor` warns while it is set.

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const REGISTRY_URL = "https://registry.npmjs.org/ai-engineering/latest";
const OVERRIDE_URL = "http://127.0.0.1:9/ai-engineering/latest";

const scratch: string[] = [];
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Run = { status: number | null; stdout: string; stderr: string };

function run(command: string, args: string[], env: NodeJS.ProcessEnv, cwd = ROOT): Run {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout: 60_000 });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function fakeOpencode(dir: string, version: string): void {
  if (process.platform === "win32") {
    writeFileSync(join(dir, "opencode.cmd"), `@echo ${version}\r\n`);
    return;
  }
  const path = join(dir, "opencode");
  writeFileSync(path, `#!/bin/sh\necho ${version}\n`);
  chmodSync(path, 0o755);
}

/** A harness that speaks the two seams and the home override in one binary. It carries
 *  the payload assets, like the release program, so Bun.embeddedFiles is non-empty. */
function harness(): { source: string; compiled: string } {
  const dir = tempDir("ai-eng-release-harness-");
  const path = join(dir, "harness.ts");
  const notice = join(ROOT, "src", "notice.ts").replaceAll("\\", "/");
  const adapters = join(ROOT, "src", "surfaces", "adapters.ts").replaceAll("\\", "/");
  const env = join(ROOT, "src", "env.ts").replaceAll("\\", "/");
  writeFileSync(
    path,
    [
      `import { fetchLatest } from ${JSON.stringify(notice)};`,
      `import { carrierFiles } from ${JSON.stringify(adapters)};`,
      `import { home, machineBase } from ${JSON.stringify(env)};`,
      "const mode = process.argv[2];",
      "if (mode === \"registry\") {",
      "  const calls: string[] = [];",
      "  globalThis.fetch = async (input: string | URL | Request) => {",
      "    calls.push(String(input));",
      "    return new Response(JSON.stringify({ version: \"9.9.9\" }), { status: 200 });",
      "  };",
      "  const version = await fetchLatest();",
      "  console.log(JSON.stringify({ version, url: calls[0] ?? null }));",
      "} else if (mode === \"opencode\") {",
      "  const main = carrierFiles(\"opencode\")?.main ?? \"\";",
      "  console.log(JSON.stringify({ major: main.includes(\"tool.execute.before\") ? 1 : 2 }));",
      "} else if (mode === \"home\") {",
      "  console.log(JSON.stringify({ home: home() }));",
      "} else if (mode === \"machineBase\") {",
      "  console.log(JSON.stringify({ machineBase: machineBase() }));",
      "}",
      "",
    ].join("\n"),
  );
  const outPath = join(dir, process.platform === "win32" ? "harness.exe" : "harness");
  const built = spawnSync(
    process.execPath,
    [
      "build",
      path,
      "--compile",
      "--asset",
      "skills",
      "--asset",
      "agents",
      "--asset",
      "templates",
      "--asset",
      "generated",
      "--outfile",
      outPath,
    ],
    { cwd: ROOT, encoding: "utf8", timeout: 120_000 },
  );
  if (built.status !== 0) throw new Error(`harness compile failed: ${built.stderr}`);
  const compiled = existsSync(outPath) ? outPath : `${outPath}.exe`;
  if (!existsSync(compiled)) throw new Error("harness compile produced no executable");
  return { source: path, compiled };
}

function jsonLine<T>(run: Run): T {
  if (run.status !== 0) throw new Error(`harness exited ${run.status}: ${run.stderr}`);
  return JSON.parse(run.stdout.trim()) as T;
}

const binaries = harness();

describe("the release program ignores the test-only seams while source runs still honor them", () => {
  test("AI_ENG_REGISTRY_URL moves the registry read from source and not in the release binary", () => {
    const env = { ...process.env, AI_ENG_REGISTRY_URL: OVERRIDE_URL };
    const fromSource = jsonLine<{ version: string; url: string }>(run(process.execPath, [binaries.source, "registry"], env));
    expect(fromSource).toEqual({ version: "9.9.9", url: OVERRIDE_URL });

    const fromRelease = jsonLine<{ version: string; url: string }>(run(binaries.compiled, ["registry"], env));
    expect(fromRelease).toEqual({ version: "9.9.9", url: REGISTRY_URL });
  });

  test("AI_ENG_OPENCODE_MAJOR pins the carrier from source and not in the release binary", () => {
    const host = tempDir("ai-eng-release-opencode-");
    fakeOpencode(host, "2.0.0");
    const env = { ...process.env, AI_ENG_OPENCODE_MAJOR: "1", PATH: `${host}${process.platform === "win32" ? ";" : ":"}${process.env.PATH ?? ""}` };

    const fromSource = jsonLine<{ major: number }>(run(process.execPath, [binaries.source, "opencode"], env));
    expect(fromSource).toEqual({ major: 1 });

    const fromRelease = jsonLine<{ major: number }>(run(binaries.compiled, ["opencode"], env));
    expect(fromRelease).toEqual({ major: 2 });
  });

  test("AI_ENG_HOME keeps working in the release binary", () => {
    const override = tempDir("ai-eng-release-home-");
    const cwd = tempDir("ai-eng-release-cwd-");
    const env = { ...process.env, AI_ENG_HOME: override };
    const fromRelease = jsonLine<{ home: string }>(run(binaries.compiled, ["home"], env, cwd));
    expect(fromRelease).toEqual({ home: override });
  });
});

/** A copy of what npm publishes: package.json plus every existing entry in its files
 *  list, so the tests folder the tarball does not ship is absent. */
function packedPackage(): string {
  const root = tempDir("ai-eng-packed-package-");
  const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files: string[] };
  for (const entry of ["package.json", ...manifest.files]) {
    const source = join(ROOT, entry);
    if (existsSync(source)) cpSync(source, join(root, entry), { recursive: true });
  }
  return root;
}

describe("the installed package running from source ignores the test-only seams", () => {
  const packed = packedPackage();
  const probe = join(packed, "probe.ts");
  writeFileSync(
    probe,
    [
      'import { fetchLatest } from "./src/notice.ts";',
      'import { carrierFiles } from "./src/surfaces/adapters.ts";',
      "const calls: string[] = [];",
      "globalThis.fetch = async (input: string | URL | Request) => {",
      "  calls.push(String(input));",
      '  return new Response(JSON.stringify({ version: "9.9.9" }), { status: 200 });',
      "};",
      "const version = await fetchLatest();",
      'const main = carrierFiles("opencode")?.main ?? "";',
      "console.log(JSON.stringify({ version, url: calls[0] ?? null, major: main.includes(\"tool.execute.before\") ? 1 : 2 }));",
      "",
    ].join("\n"),
  );

  test("neither AI_ENG_REGISTRY_URL nor AI_ENG_OPENCODE_MAJOR has an effect", () => {
    const host = tempDir("ai-eng-packed-opencode-");
    fakeOpencode(host, "2.0.0");
    const env = {
      ...process.env,
      AI_ENG_REGISTRY_URL: OVERRIDE_URL,
      AI_ENG_OPENCODE_MAJOR: "1",
      PATH: `${host}${process.platform === "win32" ? ";" : ":"}${process.env.PATH ?? ""}`,
    };
    const result = jsonLine<{ version: string; url: string; major: number }>(run(process.execPath, [probe], env, packed));
    expect(result).toEqual({ version: "9.9.9", url: REGISTRY_URL, major: 2 });
  });
});

describe("an empty AI_ENG_HOME means unset everywhere", () => {
  test("machineBase stays the physical home when AI_ENG_HOME is empty", () => {
    const homeDir = tempDir("ai-eng-empty-home-");
    const cwd = tempDir("ai-eng-empty-cwd-");
    const env = { ...process.env, HOME: homeDir, USERPROFILE: homeDir, AI_ENG_HOME: "" };
    const result = jsonLine<{ machineBase: string }>(run(process.execPath, [binaries.source, "machineBase"], env, cwd));
    expect(result).toEqual({ machineBase: homeDir });
  });
});

describe("doctor names an active AI_ENG_HOME override only while it is set", () => {
  function doctorJson(env: NodeJS.ProcessEnv, cwd: string): { checks: Array<{ name: string; status: string; detail: string }> } {
    const runResult = run(process.execPath, [CLI, "doctor", "--json"], env, cwd);
    return JSON.parse(runResult.stdout) as { checks: Array<{ name: string; status: string; detail: string }> };
  }

  function baseEnv(homeDir: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: homeDir, USERPROFILE: homeDir, NO_COLOR: "1", CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" };
    delete env.AI_ENG_HOME;
    return env;
  }

  test("the row is one warning with the path and how to remove it", () => {
    const homeDir = tempDir("ai-eng-doctor-home-");
    const override = tempDir("ai-eng-doctor-override-");
    const cwd = tempDir("ai-eng-doctor-cwd-");
    const env = { ...baseEnv(homeDir), AI_ENG_HOME: override };
    const document = doctorJson(env, cwd);
    const rows = document.checks.filter((check) => check.name === "AI_ENG_HOME");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("warn");
    expect(rows[0]?.detail).toContain(override);
    expect(rows[0]?.detail).toContain("unset AI_ENG_HOME");
  });

  test("the row is absent when AI_ENG_HOME is not set", () => {
    const homeDir = tempDir("ai-eng-doctor-home-");
    const cwd = tempDir("ai-eng-doctor-cwd-");
    const document = doctorJson(baseEnv(homeDir), cwd);
    expect(document.checks.some((check) => check.name === "AI_ENG_HOME")).toBe(false);
  });
});
