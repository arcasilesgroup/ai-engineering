// `ai-eng check run delivery`: what a project's files prove about the pinned delivery rules.

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import { deliveryReport, heldBack, PROJECT_KINDS, type DeliveryReport } from "../src/commands/delivery-check.ts";
import { detectKind, planEntries } from "../src/commands/init-shared.ts";

const ROOT = resolve(import.meta.dir, "..");
const scratch = mkdtempSync(join(tmpdir(), "ai-eng-delivery-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const TODAY = "2027-01-02";
const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";

function git(cwd: string, ...args: string[]): void {
  const done = spawnSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  expect(done.status, done.stderr).toBe(0);
}

function project(files: Record<string, string>, kind: string | null = "tool", subject = "feat: start"): string {
  const root = mkdtempSync(join(scratch, "project-"));
  const all = kind === null ? files : { ".ai-engineering/config.toml": `[delivery]\nkind = "${kind}"\n`, ...files };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, "init", "-q", "--template=", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-q", "--allow-empty", "-m", subject);
  return root;
}

function report(root: string): DeliveryReport {
  const result = deliveryReport(root, TODAY);
  if ("error" in result) throw new Error(result.error);
  return result;
}

const statuses = (root: string): Record<string, string> => Object.fromEntries(report(root).rules.map((rule) => [rule.id, rule.status]));
const proofOf = (root: string, id: string): string => report(root).rules.find((rule) => rule.id === id)?.proof ?? "";

const release = (publish: string, tests: string, after: string): string => `on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@${SHA}
      - run: ${tests}
  publish:
    needs: test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: ${publish}
      - run: ${after}
`;

const COMPLETE = {
  "package.json": JSON.stringify({ version: "1.2.0", dependencies: { left: "1.0.0" } }),
  "bunfig.toml": "[install]\nminimumReleaseAge = 259200\n",
  "CHANGELOG.md": "# Changelog\n\n## 1.2.0\n\n- A change.\n",
  "SECURITY.md": "Report a fault by mail. The last two versions receive fixes.\n",
  "RELEASE.md": "# Releasing\n\n## Roll back\n\nPublish the version before again.\n",
  ".github/workflows/release.yml": release("npm publish", "bun test", "curl -f https://example.com/health"),
};

describe("the delivery report", () => {
  test("lists the pinned catalogue's rules of the declared kind, and no other", () => {
    for (const kind of PROJECT_KINDS) {
      const expected = catalogue.rules.filter((rule) => "kinds" in rule && (rule.kinds as string[]).includes(kind)).map((rule) => rule.id);
      const result = report(project({ ".github/workflows/a.yml": "on: workflow_dispatch\njobs: {}\n" }, kind));
      expect(result.rules.map((rule) => rule.id)).toEqual(expected);
      expect(result.rulesVersion).toBe(catalogue.version);
    }
  });

  test("a project that names no kind, or an unknown one, is told how to set it", () => {
    for (const kind of [null, "service"]) {
      expect(deliveryReport(project({}, kind), TODAY)).toEqual({ error: expect.stringContaining("website, app, package, tool") });
    }
  });

  test("a project whose files prove its release meets every rule that holds one", () => {
    const root = project(COMPLETE);
    expect(heldBack(report(root))).toEqual([]);
    expect(statuses(root)).toMatchObject({
      "release.notes": "met",
      "release.tested-commit": "met",
      "release.way-back": "met",
      "release.live-check": "met",
      "release.commit-form": "met",
      "release.vulnerability-disclosure": "met",
      "supply-chain.package-wait": "met",
      "quality.flaky-tests": "met",
      "quality.urgent-fault": "cannot tell",
      "release.own-version": "cannot tell",
    });
    expect(proofOf(root, "release.way-back")).toContain("RELEASE.md:3");
  });

  test("a wait for a token and a job that reports a failed publish prove nothing live", () => {
    const workflow = `${release("npm publish", "bun test", "curl https://example.com/token")}  published:
    needs: publish
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: echo "nothing was published"
`;
    expect(statuses(project({ ...COMPLETE, ".github/workflows/release.yml": workflow }))["release.live-check"]).toBe("missing");
  });

  test("each gap is missing, with the file that shows it", () => {
    const root = project(
      {
        "package.json": JSON.stringify({ version: "1.3.0", dependencies: { left: "1.0.0" } }),
        "CHANGELOG.md": "## 1.2.0\n",
        "playwright.config.ts": "export default { retries: 2 };\n",
        ".github/workflows/release.yml": release("npm publish", "echo build", "echo done").replace(`actions/checkout@${SHA}`, "actions/checkout@v7"),
        ".github/workflows/ci.yml": "on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: bun test\n",
      },
      "tool",
      "fixed stuff",
    );
    expect(statuses(root)).toMatchObject({
      "release.notes": "missing",
      "release.tested-commit": "missing",
      "release.way-back": "missing",
      "release.live-check": "missing",
      "release.commit-form": "missing",
      "release.vulnerability-disclosure": "missing",
      "supply-chain.package-wait": "missing",
      "supply-chain.ci-hardening": "missing",
      "quality.flaky-tests": "missing",
      "build.check-time": "missing",
    });
    expect(proofOf(root, "quality.flaky-tests")).toContain("playwright.config.ts:1");
    expect(proofOf(root, "supply-chain.ci-hardening")).toContain(".github/workflows/release.yml:");
    expect(proofOf(root, "build.check-time")).toContain(".github/workflows/ci.yml job test has no timeout-minutes");
  });

  test("a release workflow speaks for the release, and another publish does not", () => {
    const root = project({
      ...COMPLETE,
      ".github/workflows/release.yml": release("npm publish", "bun test", "echo done"),
      ".github/workflows/docs.yml": release("wrangler deploy", "echo build", "curl -f https://example.com"),
    });
    expect(statuses(root)).toMatchObject({ "release.tested-commit": "met", "release.live-check": "missing" });
    expect(proofOf(root, "release.live-check")).not.toContain("docs.yml");
  });

  test("with no release workflow, what only one could show is cannot tell", () => {
    expect(statuses(project({}))).toMatchObject({ "release.tested-commit": "cannot tell", "release.live-check": "cannot tell" });
  });

  test("the workflow init writes is timed, cancelled and run once per change", () => {
    const root = project({});
    for (const entry of planEntries([], "github-actions", root).filter((planned) => planned.path.startsWith(".github/workflows/"))) {
      mkdirSync(join(root, ".github/workflows"), { recursive: true });
      writeFileSync(join(root, entry.path), entry.ours);
    }
    writeFileSync(join(root, ".ai-engineering/config.toml"), '[delivery]\nkind = "tool"\ngithub-ceiling = "5 USD a month"\n');
    expect(statuses(root)["build.check-time"]).toBe("met");
  });
});

describe("delivery exceptions", () => {
  const withExceptions = (entries: string): string => project({ ".ai-engineering/overrides.toml": entries });
  const except = (fields: string): string => `[[delivery.except]]\nrule = "release.way-back"\n${fields}\n`;

  test("a reason with an end date, or the owner's decision, excepts a missing rule", () => {
    for (const term of [`until = "${TODAY}"`, 'owner-decision = "2026-12-29"']) {
      const root = withExceptions(except(`reason = "being written"\n${term}`));
      expect(statuses(root)["release.way-back"]).toBe("excepted");
      expect(proofOf(root, "release.way-back")).toContain("being written");
      expect(heldBack(report(root)).map((rule) => rule.id)).not.toContain("release.way-back");
    }
  });

  test("an ended, unexplained, undated or misnamed entry excuses nothing and is named", () => {
    const refused = [
      except('reason = "old"\nuntil = "2027-01-01"'),
      except('until = "2027-03-01"'),
      except('reason = "forever"'),
      except('reason = "x"\nuntil = "soon"\nowner-decision = "2026-12-29"'),
      '[[delivery.except]]\nrule = "release.nothing"\nreason = "x"\nuntil = "2027-03-01"\n',
    ];
    for (const entry of refused) {
      const result = report(withExceptions(entry));
      expect(result.rules.map((rule) => rule.status)).not.toContain("excepted");
      expect(result.warnings).toHaveLength(1);
    }
  });
});

describe("ai-eng check run delivery", () => {
  const run = (root: string, ...flags: string[]) => spawnSync(process.execPath, [join(ROOT, "src/cli.ts"), "check", "run", ...flags, "delivery"], { cwd: root, encoding: "utf8" });

  test("a daily run never fails for a missing rule; a release run does for one that holds a release", () => {
    const root = project({});
    const daily = run(root);
    expect(daily.status, daily.stderr).toBe(0);
    expect(daily.stdout).toMatch(/^missing +release\.way-back +\[holds a release\]/m);
    const held = run(root, "--release");
    expect(held.status, held.stderr).toBe(1);
    expect(held.stdout).toContain("release: held by release.notes, release.tested-commit, release.way-back, release.live-check");
    const ready = run(project(COMPLETE), "--release", "--json");
    expect(ready.status, ready.stderr).toBe(0);
    expect(JSON.parse(ready.stdout).record.outcome).toBe("pass");
  });

  test("a rule that holds no release never stops one", () => {
    const root = project({ ...COMPLETE, "SECURITY.md": "Write to us.\n" });
    expect(run(root, "--release").status).toBe(0);
  });
});

describe("the kind init writes", () => {
  const manifest = (fields: Record<string, unknown>) => ({ "package.json": JSON.stringify(fields) });

  test("is read from the tree", () => {
    const cases: Array<[Record<string, string>, ReturnType<typeof detectKind>]> = [
      [manifest({ dependencies: { electron: "1.0.0" } }), "app"],
      [manifest({ bin: "cli.js", exports: "./index.js" }), "tool"],
      [manifest({ exports: "./index.js" }), "package"],
      [{ "index.html": "<!doctype html>\n" }, "website"],
      [{ "go.mod": "module x\n" }, "tool"],
      [{}, undefined],
    ];
    for (const [files, kind] of cases) expect(detectKind(project(files, null))).toBe(kind);
  });

  test("is written by init, and changed on a governed repo only when --kind names it", () => {
    const root = project({ "index.html": "<!doctype html>\n" }, null);
    const home = mkdtempSync(join(scratch, "home-"));
    const init = (...flags: string[]) => {
      const done = spawnSync(process.execPath, [join(ROOT, "src/cli.ts"), "init", "--yes", "--surface", "claude-code", ...flags], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, HOME: home, AI_ENG_HOME: home, CI: "1", AI_ENG_NO_UPDATE_NOTICES: "1" },
      });
      expect(done.status, done.stdout + done.stderr).toBe(0);
    };
    const config = () => readFileSync(join(root, ".ai-engineering/config.toml"), "utf8");
    init();
    expect(config()).toContain('\nkind = "website"\n');
    const written = spawnSync(process.execPath, [join(ROOT, "src/cli.ts"), "init", "--kind", "app"], { cwd: root, encoding: "utf8", env: { ...process.env, HOME: home, AI_ENG_HOME: home, AI_ENG_NO_UPDATE_NOTICES: "1" } });
    expect(written.status, written.stderr).toBe(0);
    expect(config()).toContain('\nkind = "app"\n');
  });
});
