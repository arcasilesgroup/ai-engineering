// tests/pipeline-commit-routes.spec.ts — the commit subjects this repository's validation
// pipeline stamps, held to the same rule the git floor asks a person.
//
// The pipeline writes its own commits and can assign a subject after the commit already
// exists, so several of its routes never run the `commit-msg` hook (see docs/git-floor.md).
// `prePush` re-asks the rule at the door every route does cross; tests/floor-gates.spec.ts
// proves that catch. This file proves the other half: the subjects the pipeline is
// configured to stamp pass the floor, and a pipeline route whose subject template this file
// does not know how to render fails the suite instead of slipping through unjudged.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitMsg, subjectProblem } from "../src/floor/index.ts";

const ROOT = join(import.meta.dir, "..");
const PIPELINE_CONFIG = join(ROOT, ".no-mistakes.yaml");

/** The steps `no-mistakes axi run --help` lists for one pipeline. Each one can stamp its
 *  own fix commits, so each one names a subject this repository has to accept. */
const PIPELINE_STEPS = ["intent", "rebase", "review", "test", "document", "lint", "push", "pr", "ci"] as const;

type PipelineRoute = {
  /** Dotted key, as the pipeline reads it from `.no-mistakes.yaml`. */
  key: string;
  /** What the pipeline stamps when the repository pins nothing. */
  pipelineDefault: string;
  /** Sample values for the placeholders this route's template supports. */
  samples: Record<string, string>;
  /** Whether this repository turns the route on at all. */
  isActive: (config: Record<string, unknown>) => boolean;
  /** One route per subject: the fix template is rendered per step, the rest once. */
  isPerStep: boolean;
};

const PIPELINE_ROUTES: PipelineRoute[] = [
  {
    key: "commit.fix_message",
    pipelineDefault: "no-mistakes({{.Step}}): {{.Summary}}",
    samples: { Step: "review", Summary: "count the findings" },
    isActive: () => true,
    isPerStep: true,
  },
  {
    key: "test.evidence.commit_message",
    pipelineDefault: "no-mistakes: evidence for {{.Branch}} (run {{.RunID}})",
    samples: { Branch: "fm/example", RunID: "01M84H2Y4395R8PP1894PFCE0M" },
    isActive: (config) => isRecord(objectAt(config, ["test", "evidence"])) && objectAt(config, ["test", "evidence"])?.store_in_repo === true,
    isPerStep: false,
  },
];

const KNOWN_KEYS = new Set(PIPELINE_ROUTES.map((route) => route.key));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectAt(config: unknown, path: string[]): Record<string, unknown> | undefined {
  let cursor: unknown = config;
  for (const name of path) {
    if (!isRecord(cursor)) return undefined;
    cursor = cursor[name];
  }
  return isRecord(cursor) ? cursor : undefined;
}

/** Every commit-subject template the pipeline config declares, as `dotted.key -> template`.
 *  An unknown key is collected too: a route nobody rendered is a route nobody judged. */
function declaredSubjectTemplates(config: unknown, prefix: string[] = []): Array<{ key: string; template: string }> {
  if (!isRecord(config)) return [];
  return Object.entries(config).flatMap(([name, value]) => {
    const path = [...prefix, name];
    if (isRecord(value)) return declaredSubjectTemplates(value, path);
    return /message/i.test(name) && typeof value === "string" ? [{ key: path.join("."), template: value }] : [];
  });
}

function parsePipelineConfig(text: string): Record<string, unknown> {
  const parsed = Bun.YAML.parse(text);
  if (!isRecord(parsed)) throw new Error(".no-mistakes.yaml does not parse to a table");
  return parsed;
}

function render(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\.(\w+)\}\}/g, (_placeholder, name: string) => values[name] ?? `{{.${name}}}`);
}

/** The shape of the run that produced `4b85ff81`: one multi-paragraph verification log, the
 *  kind the old pin stamped into the subject line whole. */
const VERIFICATION_LOG = [
  "Fix round: apply the findings",
  "",
  "git diff --stat: 7 files changed, 152 insertions(+), 28 deletions(-)",
  "bun test tests/floor-gates.spec.ts: 46 pass, 0 fail, 39.4s",
  "bun run typecheck: oxlint --type-aware --type-check exited 0",
  "",
  "Findings addressed: the length rule refused the subjects ai-eng writes itself; the pin's",
  "test asserted source content instead of a rendered subject; the summary stays in the run's",
  "step logs and the PR body because commit.fix_message has no body field.",
].join("\n");

/** The subject the pipeline stamps for one route, per step when the route is stepped. */
function renderedSubjects(route: PipelineRoute, template: string): string[] {
  if (!route.isPerStep) return [render(template, route.samples)];
  return PIPELINE_STEPS.map((step) => render(template, { ...route.samples, Step: step }));
}

describe("CP26 pipeline commit routes", () => {
  const repositoryConfig = parsePipelineConfig(readFileSync(PIPELINE_CONFIG, "utf8"));
  const declared = declaredSubjectTemplates(repositoryConfig);

  test("the pipeline config declares no commit-subject route this suite cannot render", () => {
    const unrouted = declared.map((route) => route.key).filter((key) => !KNOWN_KEYS.has(key));
    expect(unrouted).toEqual([]);
  });

  test("every route this repository turns on renders a subject the commit-msg hook accepts", () => {
    const active = PIPELINE_ROUTES.filter((route) => route.isActive(repositoryConfig));
    // The pin the pipeline reads for its fix commits is the one this repository declares;
    // dropping it falls back to the pipeline default, which this test then has to reject.
    // Coverage is per route, so enabling a second route adds subjects to judge instead of
    // failing a total.
    const subjects = active.flatMap((route) => {
      const pinned = declared.find((candidate) => candidate.key === route.key)?.template;
      return renderedSubjects(route, pinned ?? route.pipelineDefault);
    });
    for (const subject of subjects) {
      expect({ subject, problem: subjectProblem(subject) }).toEqual({ subject, problem: null });
    }
  });

  test("a rendered subject also survives the real hook, trailer included", () => {
    const pinned = declared.find((route) => route.key === "commit.fix_message")?.template;
    const step = "review";
    const subject = render(pinned ?? "no-mistakes({{.Step}}): {{.Summary}}", { Step: step, Summary: "count the findings" });
    const directory = mkdtempSync(join(tmpdir(), "ai-eng-route-subject-"));
    try {
      const messageFile = join(directory, "COMMIT_EDITMSG");
      writeFileSync(messageFile, `${subject}\n\nWhy it changed.\n`);
      expect(commitMsg(messageFile, "0123abcd")).toEqual({ ok: true, lines: [] });
      expect(readFileSync(messageFile, "utf8")).toBe(`${subject}\n\nWhy it changed.\n\nReceipt-Id: 0123abcd\n`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  // The finding this pins: a 2,874-character subject (769f0b5f) is a verification log that
  // reached the subject line because the template put `{{.Summary}}` there. The summary cannot
  // move into the body through this key — the pipeline documents `commit.fix_message` as its
  // "Auto-fix commit subject template", with `{{.Step}}`, `{{.Summary}}` and `{{.Branch}}` and
  // no body field — so the pin keeps the log out of the subject instead.
  test("the pinned fix template renders a subject that drops the step summary and its whole log", () => {
    const pinned = declared.find((route) => route.key === "commit.fix_message")?.template;
    expect(pinned).toBeDefined();
    // The pin this replaces, as the failing case: it carried the log into the subject.
    const previousPin = "chore({{.Step}}): {{.Summary}}";
    expect(subjectProblem(render(previousPin, { Step: "review", Summary: VERIFICATION_LOG }))).not.toBeNull();
    const subject = render(pinned ?? previousPin, { Branch: "fm/example", Step: "review", Summary: VERIFICATION_LOG });
    expect(subjectProblem(subject)).toBeNull();
    // Not just short: the text itself is gone, however the placeholder was spelled.
    for (const line of VERIFICATION_LOG.split("\n").filter((line) => line !== "")) {
      expect({ line, inSubject: subject.includes(line) }).toEqual({ line, inSubject: false });
    }
  });

  test("an unknown subject template and the pipeline default are both reported, not skipped", () => {
    const unknown = declaredSubjectTemplates({ commit: { fix_message: "chore({{.Step}}): {{.Summary}}", publish_message: "no-mistakes: {{.Summary}}" } });
    expect(unknown.map((route) => route.key)).toEqual(["commit.fix_message", "commit.publish_message"]);
    expect(unknown.map((route) => route.key).filter((key) => !KNOWN_KEYS.has(key))).toEqual(["commit.publish_message"]);
    // With no pin at all the pipeline's own default is what lands: the rejected type.
    expect(subjectProblem(render("no-mistakes({{.Step}}): {{.Summary}}", { Step: "review", Summary: "count the findings" }))).toEqual({
      cause: 'does not follow the title format: "no-mistakes(review): count the findings"',
      fix: "Format: <area>: <summary> or type(scope): description",
    });
  });
});
