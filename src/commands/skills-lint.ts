// `skills.lint` (design 24.1 S6): every `skills/<name>/SKILL.md` has a valid
// frontmatter, a name allowed by the Agent Skills format, a description of at
// most 1,024 characters, a body under the token budget, and the repository's
// own licence declared in its header. `skillsLint` returns the counts and findings; check.ts
// wraps them in the check-result record a `--json` reader consumes.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const MAX_SKILL_NAME_LENGTH = 64;
export const MAX_SKILL_DESCRIPTION_LENGTH = 1024;
/** Body budget in bytes/4 tokens: the largest shipped skill (ai-architect) is about 8,000. */
export const SKILL_BODY_TOKEN_BUDGET = 10_000;
/** The token estimate scripts/tokens.ts already uses: one token per four bytes. */
const BYTES_PER_TOKEN = 4;
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SkillFinding = {
  readonly rule: string;
  readonly severity: "error";
  readonly message: string;
  readonly file: string;
};

export type SkillsLintReport = {
  readonly skillCount: number;
  readonly passingCount: number;
  readonly findings: readonly SkillFinding[];
  readonly outcome: "pass" | "fail";
};

type ParsedFrontmatter = {
  readonly fields: Readonly<Record<string, string>>;
  readonly body: string;
};

type FrontmatterResult =
  | { readonly ok: true; readonly frontmatter: ParsedFrontmatter }
  | { readonly ok: false; readonly missing: boolean; readonly message: string };

/** Strip matching outer quotes from a YAML scalar; whole-file frontmatter of this
 *  repository uses bare values, folded blocks and quoted strings only. */
function unquote(value: string): string {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.length >= 2 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** The YAML subset a SKILL.md header uses: `key: value`, quoted scalars, folded
 *  (`>`, `>-`) and literal (`|`, `|-`) blocks. Anything else is refused rather
 *  than guessed, so a malformed header cannot pass as valid. */
export function parseSkillFrontmatter(content: string): FrontmatterResult {
  const lines = content.split(/\r?\n/);
  if (lines[0] !== "---") return { ok: false, missing: true, message: "missing frontmatter block" };
  const closeIndex = lines.findIndex((line, index) => index > 0 && line === "---");
  if (closeIndex === -1) return { ok: false, missing: true, message: "frontmatter has no closing ---" };

  const fields: Record<string, string> = {};
  let key: string | null = null;
  let mode: "folded" | "literal" | null = null;
  let values: string[] = [];

  const flush = (): void => {
    if (key === null) return;
    if (mode === "folded") fields[key] = values.join(" ");
    else if (mode === "literal") fields[key] = values.join("\n");
    else fields[key] = "";
    key = null;
    mode = null;
    values = [];
  };

  for (let index = 1; index < closeIndex; index++) {
    const line = lines[index] ?? "";
    if (line.trim() === "") continue;
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (pair !== null) {
      flush();
      const fieldName = pair[1] ?? "";
      const rest = pair[2] ?? "";
      if (rest === ">" || rest === ">-" || rest === ">+") {
        key = fieldName;
        mode = "folded";
        values = [];
      } else if (rest === "|" || rest === "|-" || rest === "|+") {
        key = fieldName;
        mode = "literal";
        values = [];
      } else if (rest === "") {
        key = fieldName;
        mode = null;
        values = [];
      } else {
        if (!/^\s*["']/.test(rest) && /:\s/.test(rest)) {
          return { ok: false, missing: false, message: `invalid YAML scalar on line ${index + 1}` };
        }
        fields[fieldName] = unquote(rest);
      }
      continue;
    }
    if (/^\s+\S/.test(line) && key !== null) {
      if (mode === null) mode = "folded";
      values.push(line.trim());
      continue;
    }
    return { ok: false, missing: false, message: `unparsable frontmatter line ${index + 1}` };
  }
  flush();
  return {
    ok: true,
    frontmatter: { fields, body: lines.slice(closeIndex + 1).join("\n") },
  };
}

/** A trimmed, non-empty licence string; null when the field declares none. */
function licenceValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** The repository's own licence: `license` in package.json, else `license` under
 *  `[package]` or `[workspace.package]` in Cargo.toml; null when neither declares
 *  one. A Cargo `license.workspace = true` entry parses as an object, so it falls
 *  through to the workspace's own value. */
export function repositoryLicense(root: string): string | null {
  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { license?: unknown };
    const declared = licenceValue(manifest.license);
    if (declared !== null) return declared;
  } catch {
    // A missing or unparsable manifest declares no licence either.
  }
  try {
    const cargo = Bun.TOML.parse(readFileSync(join(root, "Cargo.toml"), "utf8")) as {
      package?: { license?: unknown };
      workspace?: { package?: { license?: unknown } };
    };
    return licenceValue(cargo.package?.license) ?? licenceValue(cargo.workspace?.package?.license);
  } catch {
    // So does a Cargo.toml that is absent or not TOML.
  }
  return null;
}

function skillDirectories(root: string): string[] {
  const skillsRoot = join(root, "skills");
  if (!existsSync(skillsRoot) || !statSync(skillsRoot).isDirectory()) return [];
  return readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "en"));
}

function bodyTokens(body: string): number {
  return Math.ceil(Buffer.byteLength(body, "utf8") / BYTES_PER_TOKEN);
}

function lintSkill(
  root: string,
  directory: string,
  expectedLicense: string,
): readonly SkillFinding[] {
  const relativeFile = `skills/${directory}/SKILL.md`;
  const path = join(root, "skills", directory, "SKILL.md");
  if (!existsSync(path) || !statSync(path).isFile()) {
    return [
      {
        rule: "missing-skill-file",
        severity: "error",
        message: `skills/${directory} has no SKILL.md`,
        file: relativeFile,
      },
    ];
  }
  const parsed = parseSkillFrontmatter(readFileSync(path, "utf8"));
  if (!parsed.ok) {
    return [
      {
        rule: parsed.missing ? "frontmatter-missing" : "frontmatter-invalid",
        severity: "error",
        message: parsed.message,
        file: relativeFile,
      },
    ];
  }

  const findings: SkillFinding[] = [];
  const add = (rule: string, message: string): void => {
    findings.push({ rule, severity: "error", message, file: relativeFile });
  };
  const { fields, body } = parsed.frontmatter;

  const name = fields["name"]?.trim() ?? "";
  if (name === "") {
    add("name-missing", "frontmatter has no name");
  } else {
    if (name.length > MAX_SKILL_NAME_LENGTH) {
      add(
        "name-too-long",
        `name is ${name.length} characters; the maximum is ${MAX_SKILL_NAME_LENGTH}`,
      );
    } else if (!SKILL_NAME_PATTERN.test(name)) {
      add("name-invalid", `name "${name}" must use lowercase letters, digits and hyphens`);
    }
    if (name !== directory) {
      add("name-mismatch", `name "${name}" does not match its directory "${directory}"`);
    }
  }

  const description = fields["description"]?.trim() ?? "";
  if (description === "") {
    add("description-missing", "frontmatter has no description");
  } else if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    add(
      "description-too-long",
      `description is ${description.length} characters; the maximum is ${MAX_SKILL_DESCRIPTION_LENGTH}`,
    );
  }

  const license = fields["license"]?.trim() ?? "";
  if (license === "") {
    add("license-missing", `frontmatter declares no license; expected ${expectedLicense}`);
  } else if (license !== expectedLicense) {
    add("license-mismatch", `license is ${license}; expected ${expectedLicense}`);
  }

  const tokens = bodyTokens(body);
  if (tokens > SKILL_BODY_TOKEN_BUDGET) {
    add(
      "body-over-budget",
      `body is ${tokens} tokens; the budget is ${SKILL_BODY_TOKEN_BUDGET}`,
    );
  }
  return findings;
}

/** Lint every `skills/<name>/SKILL.md` under the repository root. */
export function skillsLint(root: string): SkillsLintReport {
  const expectedLicense = repositoryLicense(root);
  const directories = skillDirectories(root);
  if (expectedLicense === null) {
    return {
      skillCount: directories.length,
      passingCount: 0,
      findings: [
        {
          rule: "repository-license-missing",
          severity: "error",
          message:
            "neither package.json nor Cargo.toml declares a license; skills cannot be checked against the repository's",
          file: existsSync(join(root, "package.json")) ? "package.json" : "Cargo.toml",
        },
      ],
      outcome: "fail",
    };
  }
  const findings: SkillFinding[] = [];
  const failing = new Set<string>();
  for (const directory of directories) {
    const skillFindings = lintSkill(root, directory, expectedLicense);
    if (skillFindings.length > 0) failing.add(directory);
    findings.push(...skillFindings);
  }
  return {
    skillCount: directories.length,
    passingCount: directories.length - failing.size,
    findings,
    outcome: findings.length === 0 ? "pass" : "fail",
  };
}
