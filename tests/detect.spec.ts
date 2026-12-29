// tests/detect.spec.ts — `ai-eng detect` (design 8.3): one fixture per wave-1 stack and
// one negative case per fact, because the contract of a detector is two-sided. It prints
// a fact only when a file proves it, and it prints NOTHING it cannot prove: no guess from
// a repository name or a dependency, no BFF heuristic, no config file to write.
//
// The security contract is tested too, not asserted in prose: a fixture whose PATH is all
// recording shims leaves every recorder silent, the tree is byte-identical after the
// read, and a symbolic link out of the tree is never followed.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { detectFacts, type DetectedFact } from "../src/commands/detect-facts.ts";
import { DETECT_JSON_SCHEMA, detectDocument } from "../src/commands/detect.ts";
import { envWithPath } from "./fixtures/fake-command.ts";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const REPO = resolve(import.meta.dir, "..");
const temps: string[] = [];

// A test's own limit does not cover its hooks, and deleting the entry-cap test's 20,000
// folders can outlast Bun's 5 s default on a busy computer.
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
}, { timeout: 20_000 });

const json = (value: unknown): string => JSON.stringify(value, null, 2);

/** A fixture tree: `files` keyed by repo-relative path; `name` becomes the checkout's
 *  folder name, because a repository name must never decide a fact by itself. */
function fixture(files: Record<string, string>, name = "tree"): string {
  const parent = mkdtempSync(join(tmpdir(), "ai-eng-detect-"));
  temps.push(parent);
  const root = join(parent, name);
  mkdirSync(root, { recursive: true });
  for (const [relativePath, body] of Object.entries(files)) writeTreeFile(root, relativePath, body);
  return root;
}

function writeTreeFile(root: string, relativePath: string, body: string): void {
  const path = join(root, ...relativePath.split("/"));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

const idsOf = (facts: readonly DetectedFact[]): string[] => facts.map((fact) => fact.id);
const factOf = (facts: readonly DetectedFact[], id: string): DetectedFact | undefined => facts.find((fact) => fact.id === id);

/** Runs the detector and holds it to its own invariant: every fact names at least one
 *  evidence path, every named path exists in the tree, no list is empty or padded past
 *  the cap, and the list is sorted with no duplicate id. Every test reads facts through
 *  here, so the invariant holds for every fixture in the suite. */
function proved(root: string): DetectedFact[] {
  const facts = detectFacts(root);
  for (const fact of facts) {
    expect({ fact: fact.id, empty: fact.evidence.length === 0 }).toEqual({ fact: fact.id, empty: false });
    expect(fact.evidence.length).toBeLessThanOrEqual(5);
    for (const evidence of fact.evidence) {
      const exists = existsSync(join(root, ...evidence.split("/")));
      expect({ fact: fact.id, evidence, exists }).toEqual({ fact: fact.id, evidence, exists: true });
    }
  }
  expect(idsOf(facts)).toEqual([...idsOf(facts)].sort());
  expect(new Set(idsOf(facts)).size).toBe(facts.length);
  return facts;
}

function expectFacts(root: string, expected: readonly string[], absent: readonly string[] = []): DetectedFact[] {
  const facts = proved(root);
  expect(idsOf(facts)).toEqual([...expected].sort());
  for (const id of absent) expect(factOf(facts, id)).toBeUndefined();
  return facts;
}

// ---- the spawned CLI ----------------------------------------------------------------

let home: string;
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "ai-eng-detect-home-"));
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

type Run = { readonly status: number | null; readonly stdout: string; readonly stderr: string };

function eng(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env): Run {
  const run = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...env, AI_ENG_HOME: home, AI_ENG_NO_UPDATE_NOTICES: "1", NO_COLOR: "1", CI: "1" },
    input: "",
    timeout: 30_000,
  });
  return {
    status: run.status,
    stdout: stripVTControlCharacters(run.stdout ?? ""),
    stderr: stripVTControlCharacters(run.stderr ?? ""),
  };
}

// ---- one fixture per wave-1 stack (design 9.2, DV19) --------------------------------

const WAVE_1: readonly { readonly stack: string; readonly files: Record<string, string>; readonly expected: readonly string[] }[] = [
  {
    stack: "TypeScript/JavaScript",
    files: {
      "package.json": json({ devDependencies: { typescript: "5.6.0" } }),
      "tsconfig.json": json({ compilerOptions: { strict: true } }),
      "src/index.ts": "export const answer = 42;\n",
    },
    expected: ["language.typescript"],
  },
  {
    stack: "React",
    files: {
      "package.json": json({ dependencies: { react: "18.3.1", "react-dom": "18.3.1" }, devDependencies: { vite: "5.4.0" } }),
      "index.html": "<!doctype html><html><body><div id=\"root\"></div></body></html>\n",
      "src/App.tsx": "export const App = () => null;\n",
    },
    expected: ["language.javascript", "project.has-web-ui"],
  },
  {
    stack: "Svelte",
    files: {
      "package.json": json({ devDependencies: { svelte: "5.0.0", vite: "5.4.0" } }),
      "src/App.svelte": "<script>let count = 0;</script>\n",
    },
    expected: ["language.javascript", "project.has-web-ui"],
  },
  {
    stack: ".NET",
    files: {
      "src/Web/Web.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web">\n  <PropertyGroup></PropertyGroup>\n</Project>\n',
      "src/Web/Program.cs": "var app = WebApplication.CreateBuilder(args).Build();\napp.Run();\n",
    },
    expected: ["language.dotnet", "project.has-server"],
  },
  {
    stack: "Rust",
    files: {
      "Cargo.toml": '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.7"\n',
      "src/main.rs": "fn main() {}\n",
    },
    expected: ["language.rust", "project.has-server"],
  },
  {
    stack: "YAML",
    files: {
      ".github/workflows/ci.yml": "name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps: []\n",
      "deploy/deployment.yaml": "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n",
    },
    expected: ["ci.github-actions", "iac.kubernetes", "project.has-containers", "project.has-infrastructure"],
  },
  {
    stack: "Bash",
    files: { "scripts/deploy.sh": "#!/bin/sh\nset -eu\necho deploying\n" },
    expected: [],
  },
  {
    stack: "Terraform (infrastructure as code)",
    files: {
      "infra/main.tf": [
        'provider "aws" {}',
        'resource "aws_lambda_function" "fn" {}',
        'resource "aws_apigatewayv2_api" "api" {}',
        "",
      ].join("\n"),
    },
    expected: ["cloud.aws", "cloud.target.api-gateway", "cloud.target.lambda", "iac.terraform", "project.has-infrastructure"],
  },
  {
    stack: "Bicep (infrastructure as code)",
    files: {
      "infra/main.bicep": "resource site 'Microsoft.Web/sites@2023-01-01' = {\n  name: 'app'\n  kind: 'app'\n}\n",
    },
    expected: ["cloud.azure", "cloud.target.app-service", "iac.bicep", "project.has-infrastructure"],
  },
];

describe("one fixture per wave-1 stack prints its facts with the file that proves each one", () => {
  for (const { stack, files, expected } of WAVE_1) {
    test(stack, () => {
      const facts = expectFacts(fixture(files), expected);
      // A language fact only ever comes from a language fixture: YAML and Bash prove none.
      if (stack === "YAML" || stack === "Bash") {
        expect(idsOf(facts).filter((id) => id.startsWith("language."))).toEqual([]);
      }
    });
  }

  test("the TypeScript fixture's evidence names both manifests", () => {
    const facts = expectFacts(fixture(WAVE_1[0]?.files ?? {}), ["language.typescript"]);
    expect(factOf(facts, "language.typescript")?.evidence).toEqual(["package.json", "tsconfig.json"]);
  });

  test("the React fixture's web-ui fact names the manifest and the entry page", () => {
    const facts = expectFacts(fixture(WAVE_1[1]?.files ?? {}), ["language.javascript", "project.has-web-ui"]);
    expect(factOf(facts, "project.has-web-ui")?.evidence).toEqual(["index.html", "package.json"]);
  });

  test("a Bash-only tree proves nothing: the detector prints no fact it cannot prove", () => {
    expect(proved(fixture({ "scripts/deploy.sh": "#!/bin/sh\n" }))).toEqual([]);
  });

  test("a tree with no marker at all prints an empty list", () => {
    expect(proved(fixture({ "notes.txt": "hello\n" }))).toEqual([]);
  });
});

// ---- negative cases: one per relevant fact -------------------------------------------

describe("it prints nothing it cannot prove", () => {
  test("a TypeScript project with no framework and no entry page has no project.has-web-ui", () => {
    const facts = proved(
      fixture({
        "package.json": json({ devDependencies: { typescript: "5.6.0" } }),
        "tsconfig.json": "{}",
        "src/server.ts": "export const x = 1;\n",
      }),
    );
    expect(factOf(facts, "language.typescript")).toBeDefined();
    expect(factOf(facts, "project.has-web-ui")).toBeUndefined();
  });

  test("a repository named -bff with a web UI and a server is not a BFF by name", () => {
    const facts = proved(
      fixture(
        {
          "package.json": json({ dependencies: { "react-dom": "18.3.1", express: "4.19.0" } }),
          "index.html": "<!doctype html><html><body></body></html>\n",
        },
        "shop-bff",
      ),
    );
    expect(factOf(facts, "project.has-web-ui")).toBeDefined();
    expect(factOf(facts, "project.has-server")).toBeDefined();
    expect(factOf(facts, "project.has-bff")).toBeUndefined();
  });

  test("an owner name and a brand-tokens dependency never switch on the customer profile", () => {
    const facts = proved(
      fixture(
        {
          "package.json": json({ dependencies: { "@arcasilesgroup/brand-tokens": "1.0.0" } }),
          ".git/config": '[remote "origin"]\n\turl = https://github.com/arcasilesgroup/web.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n',
        },
        "arcasiles-web",
      ),
    );
    expect(factOf(facts, "forge.github")).toBeDefined();
    expect(factOf(facts, "project.has-customer-profile")).toBeUndefined();
  });

  test("a config.toml with surfaces but no customer declares no profile", () => {
    const facts = proved(
      fixture({
        "package.json": json({ name: "x" }),
        ".ai-engineering/config.toml": '[surfaces]\nenabled = ["claude-code"]\n',
      }),
    );
    expect(factOf(facts, "project.has-customer-profile")).toBeUndefined();
    expect(factOf(facts, "project.has-bff")).toBeUndefined();
  });

  // Engineering Rules applies its ISO 27001 rules only where `project.wants-iso-27001` is
  // declared, so printing it for anyone else would hold them to a standard they never chose.
  test("the ISO 27001 opt-in fact is omitted unless config.toml sets it to boolean true", () => {
    for (const configToml of [
      '[facts]\n"project.has-bff" = true\n',
      '[facts]\n"project.wants-iso-27001" = false\n',
      '[facts]\n"project.wants-iso-27001" = "true"\n',
    ]) {
      const facts = proved(
        fixture({
          "package.json": json({ name: "x" }),
          ".ai-engineering/config.toml": configToml,
        }),
      );
      expect(factOf(facts, "project.wants-iso-27001")).toBeUndefined();
    }
  });

  test("a file called tokens.json holding a credential is not a design system", () => {
    const facts = proved(fixture({ "tokens.json": json({ access_token: "ghp_notarealtoken" }) }));
    expect(factOf(facts, "project.has-design-system")).toBeUndefined();
  });

  test("a plain YAML file proves no Kubernetes manifest and no cloud target", () => {
    const facts = proved(fixture({ "deploy/config.yaml": "name: app\non: push\nsteps: []\n" }));
    expect(factOf(facts, "iac.kubernetes")).toBeUndefined();
    expect(factOf(facts, "cloud.aws")).toBeUndefined();
    expect(facts).toEqual([]);
  });

  test("a Kubernetes manifest named template.yaml still proves Kubernetes", () => {
    const facts = proved(
      fixture({ "k8s/template.yaml": "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: cfg\n" }),
    );
    expect(factOf(facts, "iac.kubernetes")?.evidence).toEqual(["k8s/template.yaml"]);
    expect(factOf(facts, "project.has-containers")).toBeDefined();
    expect(factOf(facts, "project.has-infrastructure")).toBeDefined();
  });

  test("openai in pyproject prose is not an AI dependency", () => {
    const facts = proved(
      fixture({
        "pyproject.toml": '[project]\nname = "notes"\ndescription = "a tool that talks about openai in prose"\n',
      }),
    );
    expect(factOf(facts, "project.has-ai-features")).toBeUndefined();
    expect(factOf(facts, "language.python")).toBeDefined();
  });

  test("a Dockerfile alone proves no web UI and no BFF", () => {
    const facts = proved(fixture({ Dockerfile: "FROM node:22-slim\n" }));
    expect(factOf(facts, "iac.dockerfile")).toBeDefined();
    expect(factOf(facts, "project.has-web-ui")).toBeUndefined();
    expect(factOf(facts, "project.has-bff")).toBeUndefined();
  });

  test("an Xcode project without an application target is no mobile app", () => {
    const facts = proved(
      fixture({
        "App.xcodeproj/project.pbxproj": "productType = \"com.apple.product-type.framework\";\n",
        "Sources/App.swift": "public struct App {}\n",
      }),
    );
    expect(factOf(facts, "language.swift")).toBeDefined();
    expect(factOf(facts, "project.has-mobile-app")).toBeUndefined();
  });

  test("host.json without function code proves no Azure Functions target and no Azure", () => {
    const facts = proved(fixture({ "host.json": json({ version: "2.0" }) }));
    expect(factOf(facts, "cloud.target.azure-functions")).toBeUndefined();
    expect(factOf(facts, "cloud.azure")).toBeUndefined();
  });

  test("a cloud container target needs its Dockerfile", () => {
    const withoutDockerfile = proved(
      fixture({ "infra/main.tf": 'resource "google_cloud_run_v2_service" "api" {}\n' }),
    );
    expect(factOf(withoutDockerfile, "cloud.target.cloud-run")).toBeUndefined();
    expect(factOf(withoutDockerfile, "cloud.gcp")).toBeDefined();

    const withDockerfile = proved(
      fixture({
        "infra/main.tf": 'resource "google_cloud_run_v2_service" "api" {}\n',
        "api/Dockerfile": "FROM scratch\n",
      }),
    );
    expect(factOf(withDockerfile, "cloud.target.cloud-run")).toBeDefined();
  });

  test("an App Service plan alone proves no app-service target", () => {
    const facts = proved(
      fixture({ "infra/main.tf": 'resource "azurerm_app_service_plan" "plan" { name = "plan" }\n' }),
    );
    expect(factOf(facts, "cloud.azure")).toBeDefined();
    expect(factOf(facts, "cloud.target.app-service")).toBeUndefined();
  });

  test("a Cloud Run IAM binding proves no cloud-run target", () => {
    const facts = proved(
      fixture({
        "infra/main.tf": 'resource "google_cloud_run_v2_service_iam_member" "member" {}\n',
        Dockerfile: "FROM scratch\n",
      }),
    );
    expect(factOf(facts, "cloud.gcp")).toBeDefined();
    expect(factOf(facts, "cloud.target.cloud-run")).toBeUndefined();
  });

  test("a deploymentTemplate.json mention outside $schema proves no ARM template", () => {
    const facts = proved(
      fixture({
        "package.json": json({ scripts: { validate: "ajv -s deploymentTemplate.json" } }),
        "schema/notes.json": json({
          description: "see https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
        }),
      }),
    );
    expect(factOf(facts, "iac.arm")).toBeUndefined();
    expect(factOf(facts, "project.has-infrastructure")).toBeUndefined();
  });

  test("a deeply nested JSON document does not crash the detector", () => {
    const depth = 60_000;
    const nested = `{"x":${"[".repeat(depth)}{"type":"Microsoft.Web/sites"}${"]".repeat(depth)}}`;
    const root = fixture({ "deep.json": nested });
    expect(() => proved(root)).not.toThrow();
  });
});

// ---- one fixture per fact: positive evidence and the exact file named ----------------

describe("each fact names the file that proves it", () => {
  const POSITIVE: readonly { readonly id: string; readonly files: Record<string, string>; readonly evidence: readonly string[] }[] = [
    { id: "language.javascript", files: { "package.json": json({ name: "x" }) }, evidence: ["package.json"] },
    { id: "language.rust", files: { "Cargo.toml": "[package]\nname = \"x\"\n" }, evidence: ["Cargo.toml"] },
    { id: "language.go", files: { "go.mod": "module example.com/x\n\ngo 1.22\n" }, evidence: ["go.mod"] },
    { id: "language.python", files: { "pyproject.toml": '[project]\nname = "x"\n' }, evidence: ["pyproject.toml"] },
    { id: "language.dotnet", files: { "App.sln": "Microsoft Visual Studio Solution File\n" }, evidence: ["App.sln"] },
    { id: "language.java", files: { "pom.xml": "<project><modelVersion>4.0.0</modelVersion></project>\n" }, evidence: ["pom.xml"] },
    {
      id: "language.kotlin",
      files: { "build.gradle.kts": 'plugins {\n    kotlin("jvm") version "2.0.0"\n}\n' },
      evidence: ["build.gradle.kts"],
    },
    { id: "language.swift", files: { "Package.swift": "// swift-tools-version:5.9\n" }, evidence: ["Package.swift"] },
    {
      id: "project.has-web-ui",
      files: { "web/index.html": "<!doctype html><html></html>\n" },
      evidence: ["web/index.html"],
    },
    {
      id: "project.has-design-system",
      files: { "design/tokens.tokens.json": json({ color: { brand: { $type: "color", $value: "#0055ff" } } }) },
      evidence: ["design/tokens.tokens.json"],
    },
    {
      id: "project.has-design-system",
      files: { "tailwind.config.ts": "export default { theme: {} };\n" },
      evidence: ["tailwind.config.ts"],
    },
    {
      id: "project.has-design-system",
      files: { "tailwind.config.mts": "export default { theme: {} };\n" },
      evidence: ["tailwind.config.mts"],
    },
    {
      id: "project.has-design-system",
      files: { "src/styles.css": '@import "tailwindcss";\n@theme { --color-brand: #0055ff; }\n' },
      evidence: ["src/styles.css"],
    },
    {
      id: "project.has-design-system",
      files: { "package.json": json({ dependencies: { "@primer/react": "36.0.0" } }) },
      evidence: ["package.json"],
    },
    {
      id: "project.has-ai-features",
      files: { "pyproject.toml": '[project]\nname = "x"\ndependencies = ["openai>=1.0"]\n' },
      evidence: ["pyproject.toml"],
    },
    {
      id: "project.has-ai-features",
      files: { "package.json": json({ dependencies: { "@anthropic-ai/sdk": "0.30.0" } }) },
      evidence: ["package.json"],
    },
    {
      id: "project.has-server",
      files: { "requirements.txt": "fastapi==0.115.0\n" },
      evidence: ["requirements.txt"],
    },
    {
      id: "project.has-server",
      files: { "src/Program.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>\n' },
      evidence: ["src/Program.csproj"],
    },
    { id: "project.has-api", files: { "openapi.yaml": "openapi: 3.1.0\n" }, evidence: ["openapi.yaml"] },
    {
      id: "project.has-database",
      files: { "migrations/001_init.sql": "create table t (id int);\n" },
      evidence: ["migrations/001_init.sql"],
    },
    {
      id: "project.has-database",
      files: { "package.json": json({ dependencies: { pg: "8.12.0" } }) },
      evidence: ["package.json"],
    },
    { id: "project.has-containers", files: { "docker-compose.yml": "services: {}\n" }, evidence: ["docker-compose.yml"] },
    { id: "project.has-containers", files: { "Chart.yaml": "apiVersion: v2\nname: app\n" }, evidence: ["Chart.yaml"] },
    { id: "project.has-docs", files: { "README.md": "# App\n" }, evidence: ["README.md"] },
    {
      id: "project.has-mobile-app",
      files: { "AndroidManifest.xml": "<manifest package=\"com.example\" />\n" },
      evidence: ["AndroidManifest.xml"],
    },
    {
      id: "project.has-mobile-app",
      files: { "App.xcodeproj/project.pbxproj": "productType = \"com.apple.product-type.application\";\n" },
      evidence: ["App.xcodeproj/project.pbxproj"],
    },
    { id: "project.has-infrastructure", files: { "main.tf": "terraform {}\n" }, evidence: ["main.tf"] },
    { id: "iac.terraform", files: { "main.tf": "terraform {}\n" }, evidence: ["main.tf"] },
    { id: "iac.bicep", files: { "main.bicep": "param name string\n" }, evidence: ["main.bicep"] },
    {
      id: "iac.arm",
      files: {
        "azuredeploy.json": json({
          $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
          contentVersion: "1.0.0.0",
          resources: [],
        }),
      },
      evidence: ["azuredeploy.json"],
    },
    {
      id: "iac.arm",
      files: {
        "subscription.json": json({
          $schema: "https://schema.management.azure.com/schemas/2018-05-01/subscriptionDeploymentTemplate.json#",
          contentVersion: "1.0.0.0",
          resources: [],
        }),
      },
      evidence: ["subscription.json"],
    },
    {
      id: "iac.cloudformation",
      files: { "template.yaml": "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Bucket:\n    Type: AWS::S3::Bucket\n" },
      evidence: ["template.yaml"],
    },
    {
      id: "iac.sam",
      files: {
        "template.yaml": "AWSTemplateFormatVersion: '2010-09-09'\nTransform: AWS::Serverless-2016-10-31\nResources:\n  Fn:\n    Type: AWS::Serverless::Function\n",
        "samconfig.toml": "[default.deploy.parameters]\n",
      },
      evidence: ["samconfig.toml", "template.yaml"],
    },
    { id: "iac.cdk", files: { "cdk.json": json({ app: "npx ts-node bin/app.ts" }) }, evidence: ["cdk.json"] },
    { id: "iac.pulumi", files: { "Pulumi.yaml": "name: app\nruntime: nodejs\n" }, evidence: ["Pulumi.yaml"] },
    { id: "iac.helm", files: { "charts/app/Chart.yaml": "apiVersion: v2\nname: app\n" }, evidence: ["charts/app/Chart.yaml"] },
    { id: "iac.kustomize", files: { "kustomization.yaml": "resources:\n  - deployment.yaml\n" }, evidence: ["kustomization.yaml"] },
    {
      id: "iac.kubernetes",
      files: { "k8s/service.yaml": "apiVersion: v1\nkind: Service\nmetadata:\n  name: api\n" },
      evidence: ["k8s/service.yaml"],
    },
    { id: "iac.dockerfile", files: { "Dockerfile.dev": "FROM scratch\n" }, evidence: ["Dockerfile.dev"] },
    { id: "cloud.azure", files: { "bicepconfig.json": "{}" }, evidence: ["bicepconfig.json"] },
    { id: "cloud.azure", files: { "main.tf": 'provider "azapi" {}\n' }, evidence: ["main.tf"] },
    { id: "cloud.aws", files: { "cdk.json": "{}" }, evidence: ["cdk.json"] },
    { id: "cloud.gcp", files: { "app.yaml": "runtime: nodejs22\n" }, evidence: ["app.yaml"] },
    {
      id: "cloud.target.azure-functions",
      files: { "host.json": "{}", "HttpTrigger/function.json": "{}" },
      evidence: ["host.json", "HttpTrigger/function.json"],
    },
    { id: "cloud.target.logic-apps", files: { "workflows/order/workflow.json": "{}" }, evidence: ["workflows/order/workflow.json"] },
    {
      id: "cloud.target.container-apps",
      files: {
        "infra/main.bicep": "resource app 'Microsoft.App/containerApps@2024-03-01' = {\n  name: 'api'\n}\n",
        "Dockerfile": "FROM scratch\n",
      },
      evidence: ["infra/main.bicep"],
    },
    {
      id: "cloud.target.aks",
      files: { "infra/main.tf": 'resource "azurerm_kubernetes_cluster" "aks" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.app-service",
      files: {
        "azuredeploy.json": json({
          $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
          resources: [{ type: "Microsoft.Web/sites", apiVersion: "2022-09-01" }],
        }),
      },
      evidence: ["azuredeploy.json"],
    },
    {
      id: "cloud.target.api-gateway",
      files: { "infra/main.tf": 'resource "aws_api_gateway_rest_api" "api" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.api-gateway",
      files: { "template.yaml": "Resources:\n  R:\n    Type: AWS::ApiGateway::Resource\n" },
      evidence: ["template.yaml"],
    },
    {
      id: "cloud.target.cloud-run",
      files: { "infra/main.tf": 'resource "google_cloud_run_job" "batch" {}\n', Dockerfile: "FROM scratch\n" },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.api-management",
      files: { "infra/main.tf": 'resource "azurerm_api_management" "apim" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.static-web-apps",
      files: { "staticwebapp.config.json": "{}" },
      evidence: ["staticwebapp.config.json"],
    },
    {
      id: "cloud.target.step-functions",
      files: { "template.yaml": "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  S:\n    Type: AWS::StepFunctions::StateMachine\n" },
      evidence: ["template.yaml"],
    },
    {
      id: "cloud.target.ecs",
      files: {
        "template.yaml": "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  T:\n    Type: AWS::ECS::TaskDefinition\n",
        "Dockerfile": "FROM scratch\n",
      },
      evidence: ["template.yaml"],
    },
    {
      id: "cloud.target.eks",
      files: { "infra/main.tf": 'resource "aws_eks_cluster" "eks" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.app-runner",
      files: { "infra/main.tf": 'resource "aws_apprunner_service" "svc" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.cloud-run-functions",
      files: { "package.json": json({ dependencies: { "@google-cloud/functions-framework": "3.4.0" } }) },
      evidence: ["package.json"],
    },
    {
      id: "cloud.target.gke",
      files: { "infra/main.tf": 'resource "google_container_cluster" "gke" {}\n' },
      evidence: ["infra/main.tf"],
    },
    {
      id: "cloud.target.app-engine",
      files: { "app.yaml": "runtime: python312\n" },
      evidence: ["app.yaml"],
    },
    {
      id: "forge.github",
      files: { ".git/config": '[remote "origin"]\n\turl = https://github.com/acme/app.git\n' },
      evidence: [".git/config"],
    },
    {
      id: "forge.azure-devops",
      files: { ".git/config": '[remote "origin"]\n\turl = https://dev.azure.com/acme/app/_git/app\n' },
      evidence: [".git/config"],
    },
    {
      id: "forge.azure-devops",
      files: { ".git/config": '[remote "origin"]\n\turl = git@ssh.dev.azure.com:v3/acme/app/app\n' },
      evidence: [".git/config"],
    },
    {
      id: "forge.azure-devops",
      files: { ".git/config": '[remote "origin"]\n\turl = https://acme.visualstudio.com/app/_git/app\n' },
      evidence: [".git/config"],
    },
    { id: "ci.github-actions", files: { ".github/workflows/check.yml": "on: push\n" }, evidence: [".github/workflows/check.yml"] },
    { id: "ci.azure-pipelines", files: { "azure-pipelines.yml": "trigger: [main]\n" }, evidence: ["azure-pipelines.yml"] },
  ];

  for (const { id, files, evidence } of POSITIVE) {
    test(`${id} from ${evidence.join(", ")}`, () => {
      const facts = proved(fixture(files));
      const fact = factOf(facts, id);
      expect({ id, found: fact !== undefined }).toEqual({ id, found: true });
      expect(fact?.evidence).toEqual(evidence);
    });
  }

  test("a function app in the same template does not hide a web app", () => {
    const facts = proved(
      fixture({
        "azuredeploy.json": json({
          $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
          resources: [
            { type: "Microsoft.Web/sites", kind: "app,linux" },
            { type: "Microsoft.Web/sites", kind: "functionapp" },
          ],
        }),
      }),
    );
    expect(factOf(facts, "cloud.azure")).toBeDefined();
    expect(factOf(facts, "cloud.target.app-service")?.evidence).toEqual(["azuredeploy.json"]);
  });

  test("a function app alone proves no app-service target", () => {
    const facts = proved(
      fixture({
        "azuredeploy.json": json({
          $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
          resources: [{ type: "Microsoft.Web/sites", kind: "functionapp" }],
        }),
      }),
    );
    expect(factOf(facts, "cloud.azure")).toBeDefined();
    expect(factOf(facts, "cloud.target.app-service")).toBeUndefined();
  });

  test("a function app with child resources proves no app-service target", () => {
    const armFacts = proved(
      fixture({
        "azuredeploy.json": json({
          $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
          resources: [
            { type: "Microsoft.Web/sites", kind: "functionapp" },
            { type: "Microsoft.Web/sites/config", name: "site/appsettings" },
          ],
        }),
      }),
    );
    expect(factOf(armFacts, "cloud.target.app-service")).toBeUndefined();

    const bicepFacts = proved(
      fixture({
        "main.bicep":
          "resource fn 'Microsoft.Web/sites@2023-01-01' = {\n  name: 'fn'\n  kind: 'functionapp'\n}\nresource settings 'Microsoft.Web/sites/config@2023-01-01' = {\n  name: 'fn/appsettings'\n}\n",
      }),
    );
    expect(factOf(bicepFacts, "cloud.target.app-service")).toBeUndefined();
  });

  test("only the origin remote decides the forge: another remote is not evidence", () => {
    const facts = proved(
      fixture({ ".git/config": '[remote "upstream"]\n\turl = https://github.com/acme/app.git\n' }),
    );
    expect(factOf(facts, "forge.github")).toBeUndefined();
  });

  test("the declared customer profile comes from config.toml and prints no customer id", () => {
    const root = fixture({
      "package.json": json({ name: "x" }),
      ".ai-engineering/config.toml": 'customer = "example-co"\n',
    });
    const facts = expectFacts(root, ["language.javascript", "project.has-customer-profile"]);
    expect(factOf(facts, "project.has-customer-profile")?.evidence).toEqual([".ai-engineering/config.toml"]);
    expect(JSON.stringify(facts)).not.toContain("example-co");
  });

  test("a declared BFF comes from config.toml and prints no heuristic", () => {
    const root = fixture({
      "package.json": json({ name: "x" }),
      ".ai-engineering/config.toml": '[facts]\n"project.has-bff" = true\n',
    });
    const facts = expectFacts(root, ["language.javascript", "project.has-bff"]);
    expect(factOf(facts, "project.has-bff")?.evidence).toEqual([".ai-engineering/config.toml"]);
  });

  test("a declared ISO 27001 opt-in comes from config.toml and prints in detect --json", () => {
    const root = fixture({
      "package.json": json({ name: "x" }),
      ".ai-engineering/config.toml": '[facts]\n"project.wants-iso-27001" = true\n',
    });
    const facts = expectFacts(root, ["language.javascript", "project.wants-iso-27001"]);
    expect(factOf(facts, "project.wants-iso-27001")?.evidence).toEqual([".ai-engineering/config.toml"]);

    const run = eng(["detect", "--json"], root);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const document = JSON.parse(run.stdout) as { schema: string; facts: DetectedFact[] };
    expect(document.schema).toBe(DETECT_JSON_SCHEMA);
    expect(document.facts).toEqual([
      { id: "language.javascript", evidence: ["package.json"] },
      { id: "project.wants-iso-27001", evidence: [".ai-engineering/config.toml"] },
    ]);
  });

  test("the Kotlin plugin in a Gradle file is Kotlin's evidence, not Java's", () => {
    const facts = proved(fixture({ "build.gradle.kts": 'plugins {\n    id("org.jetbrains.kotlin.jvm") version "2.0.0"\n}\n' }));
    expect(factOf(facts, "language.kotlin")?.evidence).toEqual(["build.gradle.kts"]);
    expect(factOf(facts, "language.java")).toBeUndefined();
  });

  test("a plain Gradle file stays Java's evidence", () => {
    const facts = proved(fixture({ "build.gradle": "apply plugin: 'java'\n" }));
    expect(factOf(facts, "language.java")?.evidence).toEqual(["build.gradle"]);
    expect(factOf(facts, "language.kotlin")).toBeUndefined();
  });

  test("a Kotlin dependency in a Java Gradle project stays Java's evidence", () => {
    const facts = proved(
      fixture({
        "build.gradle":
          "plugins {\n    id 'java'\n}\ndependencies {\n    implementation 'org.jetbrains.kotlin:kotlin-stdlib:1.9.25'\n}\n",
      }),
    );
    expect(factOf(facts, "language.java")?.evidence).toEqual(["build.gradle"]);
    expect(factOf(facts, "language.kotlin")).toBeUndefined();
  });

  test("a settings Gradle file is not Java's evidence", () => {
    const facts = proved(
      fixture({
        "build.gradle.kts": 'plugins {\n    kotlin("jvm") version "2.0.0"\n}\n',
        "settings.gradle.kts": 'rootProject.name = "app"\n',
      }),
    );
    expect(factOf(facts, "language.kotlin")?.evidence).toEqual(["build.gradle.kts"]);
    expect(factOf(facts, "language.java")).toBeUndefined();
  });

  test("a commented-out plugin does not prove Kotlin or a mobile app", () => {
    const facts = proved(
      fixture({
        "build.gradle":
          "plugins {\n    id 'java'\n}\n// id 'org.jetbrains.kotlin.jvm' version '1.9.0'\n/* alias(libs.plugins.android.application) */\n",
      }),
    );
    expect(factOf(facts, "language.java")?.evidence).toEqual(["build.gradle"]);
    expect(factOf(facts, "language.kotlin")).toBeUndefined();
    expect(factOf(facts, "project.has-mobile-app")).toBeUndefined();
  });

  test("a Kotlin version-catalog alias is Kotlin's evidence, not Java's", () => {
    const facts = proved(
      fixture({
        "build.gradle.kts": "plugins {\n    alias(libs.plugins.kt)\n}\n",
        "gradle/libs.versions.toml":
          '[plugins]\nkt = { id = "org.jetbrains.kotlin.jvm", version = "2.0.0" }\n',
      }),
    );
    expect(factOf(facts, "language.kotlin")?.evidence).toEqual(["build.gradle.kts"]);
    expect(factOf(facts, "language.java")).toBeUndefined();
  });

  test("an Android version-catalog alias proves a mobile app", () => {
    const facts = proved(
      fixture({
        "build.gradle.kts": "plugins {\n    alias(libs.plugins.androidApp)\n}\n",
        "gradle/libs.versions.toml":
          '[plugins]\nandroidApp = { id = "com.android.application", version = "8.7.0" }\n',
      }),
    );
    expect(factOf(facts, "project.has-mobile-app")?.evidence).toEqual(["build.gradle.kts"]);
  });

  test("evidence is capped at five files, shallowest first", () => {
    const files: Record<string, string> = {};
    for (const name of ["a", "b", "c", "d", "e", "f", "g"]) files[`${name}.tf`] = "terraform {}\n";
    files["modules/network/main.tf"] = "terraform {}\n";
    const facts = proved(fixture(files));
    expect(factOf(facts, "iac.terraform")?.evidence).toEqual(["a.tf", "b.tf", "c.tf", "d.tf", "e.tf"]);
  });
});

// ---- the tree this repository is (a real tree, not a fixture) ------------------------

describe("this repository", () => {
  test("prints its TypeScript, CI and docs facts with files that exist", () => {
    const facts = proved(REPO);
    expect(factOf(facts, "language.typescript")?.evidence).toContain("package.json");
    expect(factOf(facts, "language.typescript")?.evidence).toContain("tsconfig.json");
    expect(factOf(facts, "ci.github-actions")).toBeDefined();
    expect(factOf(facts, "project.has-docs")).toBeDefined();
  });
});

// ---- the security contract ----------------------------------------------------------

describe("it reads the tree and nothing else", () => {
  /** Shims for every tool a detector might be tempted to run: each records its own name
   *  and fails, so one accidental call leaves a line in the record file. */
  function writeRecorders(binDir: string, recordFile: string): void {
    const tools = ["bun", "npm", "npx", "node", "yarn", "pnpm", "git", "tsc", "cargo", "docker", "make", "python", "python3", "go", "dotnet", "kubectl", "terraform"];
    for (const name of tools) {
      if (process.platform === "win32") {
        writeFileSync(join(binDir, `${name}.cmd`), `@echo ${name}>>"${recordFile}"\r\n@exit /b 1\r\n`);
        continue;
      }
      const path = join(binDir, name);
      writeFileSync(path, `#!/bin/sh\necho ${name} >> "${recordFile}"\nexit 1\n`);
      chmodSync(path, 0o755);
    }
  }

  test("a fixture whose PATH is all recording shims runs no command and writes no file", () => {
    const root = fixture({
      "package.json": json({
        name: "trapped",
        scripts: { preinstall: "touch SHOULD_NOT_EXIST", prepare: "touch SHOULD_NOT_EXIST", build: "touch SHOULD_NOT_EXIST" },
        dependencies: { next: "14.2.0" },
      }),
      Makefile: "all:\n\ttouch SHOULD_NOT_EXIST\n",
      "node_modules/.bin/tsc": "#!/bin/sh\ntouch SHOULD_NOT_EXIST\n",
      "scripts/setup.sh": "#!/bin/sh\ntouch SHOULD_NOT_EXIST\n",
      "main.tf": 'provider "aws" {}\n',
    });
    const binDir = mkdtempSync(join(tmpdir(), "ai-eng-detect-bin-"));
    temps.push(binDir);
    const recordFile = join(binDir, "ran.log");
    writeRecorders(binDir, recordFile);

    const before = treeListing(root);
    const run = eng(["detect", "--json"], root, envWithPath(process.env, binDir));
    expect(run.status).toBe(0);
    const document = JSON.parse(run.stdout) as { facts: DetectedFact[] };
    expect(idsOf(document.facts)).toContain("project.has-web-ui");

    expect(existsSync(recordFile)).toBe(false);
    expect(existsSync(join(root, "SHOULD_NOT_EXIST"))).toBe(false);
    expect(treeListing(root)).toEqual(before);
  });

  test("a symbolic link out of the tree is never followed", () => {
    const outside = mkdtempSync(join(tmpdir(), "ai-eng-detect-outside-"));
    temps.push(outside);
    writeFileSync(join(outside, "Cargo.toml"), '[package]\nname = "outside"\n');
    writeFileSync(join(outside, "index.html"), "<!doctype html><html></html>\n");
    const root = fixture({ "README.md": "# empty\n" });
    try {
      symlinkSync(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      return; // a platform that refuses the link cannot carry the case
    }
    const facts = proved(root);
    expect(factOf(facts, "language.rust")).toBeUndefined();
    expect(factOf(facts, "project.has-web-ui")).toBeUndefined();
  });

  test("a symbolic .git or .ai-engineering directory is never followed", () => {
    const outside = mkdtempSync(join(tmpdir(), "ai-eng-detect-outside-"));
    temps.push(outside);
    writeFileSync(join(outside, "config"), '[remote "origin"]\n\turl = https://github.com/acme/app.git\n');
    writeFileSync(join(outside, "config.toml"), 'customer = "example-co"\n[facts]\n"project.has-bff" = true\n');
    const root = fixture({ "README.md": "# empty\n" });
    try {
      symlinkSync(outside, join(root, ".git"), process.platform === "win32" ? "junction" : "dir");
      symlinkSync(outside, join(root, ".ai-engineering"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      return;
    }
    const facts = proved(root);
    expect(factOf(facts, "forge.github")).toBeUndefined();
    expect(factOf(facts, "project.has-customer-profile")).toBeUndefined();
    expect(factOf(facts, "project.has-bff")).toBeUndefined();
  });

  test("fixed marker reads survive a tree that spends the read budget", () => {
    const root = fixture({ ".git/config": '[remote "origin"]\n\turl = https://github.com/acme/app.git\n' });
    const bigDir = join(root, "big");
    mkdirSync(bigDir, { recursive: true });
    const seed = join(bigDir, "seed.json");
    writeFileSync(seed, `{"pad":"${"x".repeat(262_000)}"}`);
    for (let index = 0; index < 132; index += 1) {
      linkSync(seed, join(bigDir, `copy-${String(index).padStart(3, "0")}.json`));
    }
    const facts = proved(root);
    expect(factOf(facts, "forge.github")?.evidence).toEqual([".git/config"]);
  });

  test("the walk stops at the entry cap even when no files have been found", () => {
    const root = fixture({});
    for (let index = 0; index < 20_000; index += 1) {
      mkdirSync(join(root, `d${String(index).padStart(5, "0")}`));
    }
    writeTreeFile(root, "d00000/Cargo.toml", '[package]\nname = "hidden"\n');
    expect(proved(root)).toEqual([]);
  }, 20_000);

  test("a remote URL carrying a credential never reaches the output", () => {
    const root = fixture({
      "package.json": json({ name: "x" }),
      ".git/config": '[remote "origin"]\n\turl = https://user:ghp_notarealtoken@github.com/acme/app.git\n',
    });
    const run = eng(["detect", "--json"], root);
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("ghp_notarealtoken");
    expect(run.stdout).not.toContain("user:");
    const document = JSON.parse(run.stdout) as { facts: DetectedFact[] };
    expect(factOf(document.facts, "forge.github")?.evidence).toEqual([".git/config"]);
  });
});

function treeListing(root: string, dir = ""): string[] {
  const paths: string[] = [];
  let entries: { name: string; isDirectory(): boolean; isFile(): boolean }[];
  try {
    entries = readdirSync(dir === "" ? root : join(root, ...dir.split("/")), { withFileTypes: true });
  } catch {
    return paths;
  }
  for (const entry of entries) {
    const relativePath = dir === "" ? entry.name : `${dir}/${entry.name}`;
    paths.push(relativePath);
    if (entry.isDirectory()) paths.push(...treeListing(root, relativePath));
  }
  return paths.sort();
}

// ---- the CLI: machine-readable with --json, clean for a person ----------------------

describe("the CLI", () => {
  test("--json prints one JSON document with the schema, the facts and their evidence", () => {
    const root = fixture({
      "package.json": json({ dependencies: { next: "14.2.0" } }),
      "tsconfig.json": "{}",
    });
    const run = eng(["detect", "--json"], root);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const document = JSON.parse(run.stdout) as { schema: string; version: string; generated_at: string; facts: DetectedFact[] };
    expect(document.schema).toBe(DETECT_JSON_SCHEMA);
    expect(document.version).toBe((JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string }).version);
    expect(Number.isNaN(Date.parse(document.generated_at))).toBe(false);
    expect(idsOf(document.facts)).toEqual(["language.typescript", "project.has-web-ui"]);
    expect(factOf(document.facts, "language.typescript")?.evidence).toEqual(["package.json", "tsconfig.json"]);
  });

  test("the human run lists the same facts, one padded line each, and exits 0", () => {
    const root = fixture({ "package.json": json({ dependencies: { next: "14.2.0" } }), "tsconfig.json": "{}" });
    const run = eng(["detect"], root);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    const lines = run.stdout.trimEnd().split("\n");
    expect(lines[0]).toBe("2 facts proved by this tree");
    expect(lines[1]).toMatch(/^language\.typescript\s+package\.json, tsconfig\.json$/);
    expect(lines[2]).toMatch(/^project\.has-web-ui\s+package\.json$/);
    expect(lines.length).toBe(3);
  });

  test("a tree that proves nothing says so in one clean line", () => {
    const run = eng(["detect"], fixture({ "notes.txt": "hello\n" }));
    expect(run.status).toBe(0);
    expect(run.stdout).toBe("0 facts proved by this tree\n");
    expect(run.stderr).toBe("");
  });

  test("--json prints an empty list, never a placeholder fact", () => {
    const run = eng(["detect", "--json"], fixture({ "notes.txt": "hello\n" }));
    expect(run.status).toBe(0);
    expect((JSON.parse(run.stdout) as { facts: DetectedFact[] }).facts).toEqual([]);
  });

  test("an argument that does not fit exits 2 and prints the usage on stderr", () => {
    const run = eng(["detect", "extra"], fixture({}));
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("usage: ai-eng detect [--json]");
  });

  test("detectDocument stamps the schema and an ISO-8601 time", () => {
    const document = detectDocument([], new Date("2026-12-15T10:00:00.000Z"));
    expect(document).toEqual({
      schema: "urn:ai-eng:detect:1",
      version: (document as { version: string }).version,
      generated_at: "2026-12-15T10:00:00.000Z",
      facts: [],
    });
  });
});
