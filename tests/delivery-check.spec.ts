// `ai-eng check run delivery`: what a project's files prove about the pinned delivery rules.

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import catalogue from "@arcasiles/engineering-rules" with { type: "json" };
import { deliveryReport, heldBack, type DeliveryReport } from "../src/commands/delivery-check.ts";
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
    const everyKind = [
      "quality.test-first",
      "supply-chain.ci-hardening",
      "release.vulnerability-disclosure",
      "release.own-version",
      "release.commit-form",
      "release.notes",
      "release.tested-commit",
      "release.files-never-replaced",
      "release.way-back",
      "release.live-check",
      "quality.urgent-fault",
      "quality.flaky-tests",
      "build.check-time",
      "supply-chain.package-wait",
    ];
    for (const kind of ["website", "app", "package", "tool"]) {
      const expected = kind === "website" ? everyKind.filter((id) => id !== "release.files-never-replaced") : everyKind;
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
      "release.vulnerability-disclosure": "cannot tell",
      "supply-chain.package-wait": "met",
      "quality.flaky-tests": "met",
      "quality.urgent-fault": "cannot tell",
      "release.own-version": "cannot tell",
    });
    expect(proofOf(root, "release.way-back")).toContain("RELEASE.md:3");
  });

  test("a wait for a token and a job that reports a failed publish are not a live check", () => {
    const workflow = `${release("npm publish", "bun test", "curl https://example.com/token")}  published:
    needs: publish
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: echo "nothing was published"
`;
    expect(statuses(project({ ...COMPLETE, ".github/workflows/release.yml": workflow }))["release.live-check"]).toBe("cannot tell");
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
    expect(proofOf(root, "release.live-check")).toContain("not read as a release: .github/workflows/docs.yml");
  });

  const publishing = (steps: string, extra = ""): string => `on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    timeout-minutes: 10
${extra}    steps:
${steps}`;
  const withRelease = (workflow: string, more: Record<string, string> = {}) => project({ ...COMPLETE, ".github/workflows/release.yml": workflow, ...more });

  test("a way back headed go back, and a publishing step named as its own check, are found", () => {
    const root = project({
      ...COMPLETE,
      "RELEASE.md": "## Go back\n",
      ".github/workflows/release.yml": publishing("      - run: bun test\n      - name: Publish and confirm the live version names this commit\n        run: npm run deploy\n"),
    });
    expect(statuses(root)).toMatchObject({ "release.way-back": "met", "release.live-check": "met" });
  });

  test("a publish that waits for a check that passed is a tested one", () => {
    const deploy = (condition: string) => `on:
  workflow_run:
    workflows: [Check]
    types: [completed]
jobs:
  deploy:
    ${condition}
    runs-on: ubuntu-latest
    steps:
      - run: npm publish
`;
    const check = { ".github/workflows/check.yml": "name: Check\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: bun test\n" };
    const gated = withRelease(deploy("if: github.event.workflow_run.conclusion == 'success'"), check);
    expect(statuses(gated)["release.tested-commit"]).toBe("met");
    expect(statuses(withRelease(deploy("if: always()"), check))["release.tested-commit"]).toBe("missing");
  });

  test("steps after a publish that none recognises are named as cannot tell", () => {
    const root = withRelease(publishing("      - run: npm publish\n      - name: must be installable\n        run: node scripts/verify.mjs\n"));
    expect(statuses(root)["release.live-check"]).toBe("cannot tell");
    expect(proofOf(root, "release.live-check")).toContain("must be installable");
    const onlyPlumbing = withRelease(publishing(`      - run: npm publish\n      - uses: actions/upload-artifact@${SHA}\n      - run: gh release upload v1 sbom.json\n`));
    expect(statuses(onlyPlumbing)["release.live-check"]).toBe("missing");
  });

  test("text that proves nothing is not read as proof", () => {
    const tested = (steps: string, extra = "") => statuses(withRelease(publishing(steps, extra)))["release.tested-commit"];
    for (const check of ["bun run verify-tag", "npm run check:types", "echo bun test"]) {
      expect(tested(`      - run: ${check}\n      - run: npm publish\n`)).toBe("missing");
    }
    expect(tested("      - run: bun test\n        continue-on-error: true\n      - run: npm publish\n")).toBe("missing");
    expect(tested("      - run: bun test\n      - run: npm publish\n        if: always()\n")).toBe("missing");
    for (const after of ["      - name: Post release notes to Slack\n        run: ./slack.sh\n", '      - run: echo "live site"\n']) {
      expect(statuses(withRelease(publishing(`      - run: npm publish\n${after}`)))["release.live-check"]).not.toBe("met");
    }
    const notes = (files: Record<string, string>) => statuses(project({ ...COMPLETE, ...files }));
    expect(notes({ "CHANGELOG.md": "## 1.2.0-rc.1\n" })["release.notes"]).toBe("missing");
    const commented = release("gh release create v1 # --generate-notes", "bun test", "echo done");
    expect(statuses(project({ ".github/workflows/release.yml": commented }))["release.notes"]).toBe("missing");
    expect(notes({ "RELEASE.md": "## Right to withdraw consent\n" })["release.way-back"]).toBe("missing");
  });

  const liveCheckOf = (steps: string): string | undefined => statuses(withRelease(publishing(steps)))["release.live-check"];

  test("only what runs after the last publishing step is read as after it", () => {
    const floors = "      - run: bun run scripts/publish-floors.ts\n      - run: bun install\n      - run: npm publish\n";
    expect(liveCheckOf(floors)).toBe("missing");
    const early = "      - run: npm publish\n      - name: Smoke test\n        run: ./smoke.sh\n      - run: gh release upload v1 sbom.json\n";
    expect(liveCheckOf(early)).toBe("cannot tell");
  });

  test("a publish that does not run after a failure waits for the tests", () => {
    const publish = "      - run: npm publish\n";
    const root = withRelease(`${publishing(publish, "    needs: test\n    if: ${{ !failure() && !cancelled() }}\n")}  test:
    runs-on: ubuntu-latest
    steps:
      - run: bun test
`);
    expect(statuses(root)["release.tested-commit"]).toBe("met");
  });

  test("a printed message and a check before the publish are no proof", () => {
    const printed = '      - run: echo "Run bun test first; then publish" >&2\n      - run: npm publish\n';
    expect(statuses(withRelease(publishing(printed)))["release.tested-commit"]).toBe("missing");
    expect(liveCheckOf("      - name: Verify the tag and publish the released files\n        run: npm publish\n")).toBe("missing");
  });

  test("a build read back after the publish is a check", () => {
    expect(liveCheckOf("      - run: npm publish\n      - name: Read the build back from the internal track\n        run: node internal.mjs\n")).toBe("met");
  });

  test("what only partly reads says so, or is cannot tell", () => {
    const root = project({ "requirements.txt": "requests\n" });
    expect(statuses(root)["supply-chain.package-wait"]).toBe("cannot tell");
    expect(proofOf(root, "quality.flaky-tests")).toContain("owner is not read here");
  });

  test("a list of files over 1 MiB is read whole", () => {
    const root = project({});
    const folder = join(root, "a".repeat(200));
    mkdirSync(folder);
    for (let index = 0; index < 3000; index++) writeFileSync(join(folder, `${"b".repeat(200)}${index}`), "");
    writeFileSync(join(root, "vitest.config.ts"), "export default { retry: 2 };\n");
    expect(statuses(root)["quality.flaky-tests"]).toBe("missing");
  });

  test("a folder git cannot list is an error, not an empty project", () => {
    const root = project({});
    rmSync(join(root, ".git"), { recursive: true });
    expect(deliveryReport(root, TODAY)).toEqual({ error: expect.stringContaining("git cannot list the files") });
  });

  test("a file that cannot be parsed is named, and no rule reads it as met", () => {
    const root = project({ ...COMPLETE, ".github/workflows/broken.yml": "jobs: [\n" });
    expect(report(root).warnings.join()).toContain(".github/workflows/broken.yml");
    expect(statuses(root)["release.live-check"]).toBe("cannot tell");
    const unreadable = project({}, null);
    mkdirSync(join(unreadable, ".ai-engineering/config.toml"), { recursive: true });
    expect(deliveryReport(unreadable, TODAY)).toEqual({ error: expect.stringContaining("cannot be read") });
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

describe("what the report refuses to read as proof", () => {
  test("a linter that only names a job or a step lints nothing", () => {
    const named = release("npm publish", "bun test", "curl -f https://example.com/health").replace("- run: bun test", "- name: actionlint\n        run: bun test").replace("  test:\n", "  zizmor:\n").replace("needs: test", "needs: zizmor");
    const root = project({ ...COMPLETE, ".github/workflows/release.yml": named });
    expect(statuses(root)["supply-chain.ci-hardening"]).toBe("cannot tell");
  });

  test("a test configuration that cannot be read may hold a retry", () => {
    const root = project(COMPLETE);
    mkdirSync(join(root, "vitest.config.ts.d"));
    symlinkSync("vitest.config.ts.d", join(root, "vitest.config.ts"));
    expect(statuses(root)["quality.flaky-tests"]).toBe("cannot tell");
  });

  test("a link out of the project is not read, so its contents are not quoted", () => {
    const outside = join(mkdtempSync(join(scratch, "outside-")), "token");
    writeFileSync(outside, "9.9.9-private-value\n");
    const root = project({ "README.md": "# A\n" });
    symlinkSync(outside, join(root, "VERSION"));
    expect(JSON.stringify(report(root))).not.toContain("private-value");
    expect(report(root).warnings.join()).toContain("VERSION is there and cannot be read");
  });

  test("an exception ending on a day no calendar has excuses nothing", () => {
    const root = project({ ".ai-engineering/overrides.toml": '[[delivery.except]]\nrule = "release.way-back"\nreason = "later"\nuntil = "2027-02-31"\n' });
    expect(statuses(root)["release.way-back"]).toBe("missing");
    expect(report(root).warnings.join()).toContain("until is not a date");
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
    init();
    expect(config()).toContain('\nkind = "app"\n');
  });

  test("is not written through a link, nor under a folder another repository governs", () => {
    const home = mkdtempSync(join(scratch, "home-"));
    const initKind = (cwd: string) =>
      spawnSync(process.execPath, [join(ROOT, "src/cli.ts"), "init", "--kind", "app"], { cwd, encoding: "utf8", env: { ...process.env, HOME: home, AI_ENG_HOME: home, AI_ENG_NO_UPDATE_NOTICES: "1" } });
    const outside = join(mkdtempSync(join(scratch, "outside-")), "config.toml");
    writeFileSync(outside, "[delivery]\n");
    const linked = project({}, null);
    mkdirSync(join(linked, ".ai-engineering"));
    symlinkSync(outside, join(linked, ".ai-engineering", "config.toml"));
    const refused = initKind(linked);
    expect(refused.status).toBe(2);
    expect(refused.stdout + refused.stderr).not.toContain("not written: linked");
    const governed = { ".ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n', "inner/.ai-engineering/config.toml": "[delivery]\n" };
    const nested = join(project(governed, null), "inner");
    expect(initKind(nested).status).toBe(2);
    expect(readFileSync(outside, "utf8")).toBe("[delivery]\n");
    expect(readFileSync(join(nested, ".ai-engineering", "config.toml"), "utf8")).toBe("[delivery]\n");
  });
});
