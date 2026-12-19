// The spoken-secret guard's contract: it refuses only high-confidence credentials
// and stays silent on spoken phrases, prose and quoted examples. Secret-shaped
// values are written in pieces, so this source file is not itself a gitleaks finding.

import { describe, expect, test } from "bun:test";
import { candidates, runSpokenSecret, slug } from "../src/guards/spoken-secret.ts";

const VALUE = ["velvet-anchor", "thistle-21"].join("-");
const OTHER_VALUE = ["velvet-anchor", "thistle-22"].join("-");
const GHP_TOKEN = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
const SK_LIVE_TOKEN = ["sk_live", "51NxAbCdEfGhIjKlMnOpQr"].join("_");
const SK_PROJ_TOKEN = ["sk-proj", "aBcDeFgHiJkLmNoPqRsTuVwXyZ012345"].join("-");
const AWS_KEY = ["AKIA", "IOSFODNN7QZ3MPLU"].join("");
const SLACK_TOKEN = ["xoxb", "1234567890-abcdefghij"].join("-");
const CREDENTIAL_URL = ["postgres://admin", "correct-horse@db:5432/app"].join(":");
const runPrompt = (prompt: string) => runSpokenSecret({ tool_name: "Bash", tool_input: {}, prompt });

describe("candidates — high-confidence shapes", () => {
  const none = { auto: [] };

  test("provider tokens with known prefixes are detected anywhere", () => {
    for (const [prompt, token] of [
      [`use ${GHP_TOKEN} for the deploy`, GHP_TOKEN],
      [`paste ${SK_LIVE_TOKEN} into env`, SK_LIVE_TOKEN],
      [`use ${SK_PROJ_TOKEN} please`, SK_PROJ_TOKEN],
      [`use ${AWS_KEY} for the bucket`, AWS_KEY],
      [`token ${SLACK_TOKEN} here`, SLACK_TOKEN],
    ] as const) {
      const { auto } = candidates(prompt);
      expect(auto.map((entry) => entry.value)).toEqual([token]);
      expect(runPrompt(prompt)?.deny).toBe(true);
    }
  });

  test("shared provider-token placeholders are allowed in env lines and URLs", () => {
    const awsExample = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const allX = ["ghp", "xxxxxxxxxxxxxxxxxxxxxxxxxxxx"].join("_");
    const lowEntropy = ["ghp", "aaaaaaaaaaaaaaaaaaaa"].join("_");
    const shortStripe = ["sk_live", "x"].join("_");
    for (const prompt of [
      `API_KEY=${awsExample}`,
      `ACCESS_KEY=${awsExample}`,
      `GITHUB_TOKEN=${allX}`,
      `API_KEY=${lowEntropy}`,
      `SECRET=${shortStripe}`,
      `ADMIN_PASSWORD=${shortStripe}`,
      `postgres://user:${shortStripe}@host/db`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("real provider tokens in env lines and URL passwords still deny", () => {
    expect(candidates(`API_KEY=${SK_LIVE_TOKEN}`)).toEqual({
      auto: [{ value: SK_LIVE_TOKEN, label: "prompt-api-key" }],
    });
    expect(candidates(`GITHUB_TOKEN=${GHP_TOKEN}`)).toEqual({
      auto: [{ value: GHP_TOKEN, label: "prompt-github-token" }],
    });
    const url = `postgres://user:${SK_LIVE_TOKEN}@db/app`;
    expect(candidates(`connect ${url} now`)).toEqual({
      auto: [{ value: url, label: "prompt-credential-url" }],
    });
  });

  test("provider token filters keep documentation examples and placeholders quiet", () => {
    for (const prompt of [
      `explain why the AWS docs use ${["AKIA", "IOSFODNN7EXAMPLE"].join("")} as the sample key`,
      `example ${["ghp", "xxxxxxxxxxxxxxxxxxxxxxxxxxxx"].join("_")}`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("inline credential URLs are detected and placeholder passwords stay quiet", () => {
    expect(candidates(`connect to ${CREDENTIAL_URL} now`)).toEqual({
      auto: [{ value: CREDENTIAL_URL, label: "prompt-credential-url" }],
    });
    expect(candidates("connect postgres://admin:your-password-here@db:5432/app")).toEqual(none);
  });

  test("URL passwords obey the shared usability predicate", () => {
    for (const prompt of [
      "connect postgres://user:12345678@db/app",
      "connect postgres://user:a@host/db",
      "connect postgres://user:development@db/app",
      "connect https://user:pass@example.com",
      "connect postgres://user:password@db/app",
      "connect postgres://user:sk_live_x@host/db",
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
    const refused = `postgres://user:${VALUE}@db/app`;
    expect(candidates(`connect ${refused}`)).toEqual({
      auto: [{ value: refused, label: "prompt-credential-url" }],
    });
  });

  test("a long URL scheme still keeps an env assignment out of the env-secret arm", () => {
    const scheme = "abcdefghijklmnopqrstuvwxyzabcdef";
    const prompt = `DB_SECRET=${scheme}://user:${VALUE}@host/db`;
    expect(candidates(prompt)).toEqual(none);
    expect(runPrompt(prompt)).toBeUndefined();
  });

  test("URL passwords with an empty username are refused like any other inline credential", () => {
    const bare = `redis://:${VALUE}@localhost:6379/0`;
    expect(candidates(`REDIS_URL=${bare}`)).toEqual({
      auto: [{ value: bare, label: "prompt-credential-url" }],
    });
    expect(candidates(`connect ${bare} now`)).toEqual({
      auto: [{ value: bare, label: "prompt-credential-url" }],
    });
    expect(runPrompt(`connect ${bare}`)?.deny).toBe(true);
  });

  test("SECRET_KEY and prefixed secret keys are detected; partial keys stay allowed", () => {
    expect(candidates(`SECRET_KEY=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-secret-key" }],
    });
    expect(candidates(`STRIPE_SECRET_KEY=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-stripe-secret-key" }],
    });
    expect(candidates(`SIGNING_KEY=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-signing-key" }],
    });
    expect(candidates(`ENCRYPTION_KEY=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-encryption-key" }],
    });
    for (const prompt of [`MY_PASS=${VALUE}`, `SECRET_KEYISH=${VALUE}`]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("public-by-design env keys stay allowed; inline credential URLs still deny", () => {
    for (const prompt of [
      `NEXT_PUBLIC_API_KEY=${VALUE}`,
      `NEXT_PUBLIC_ACCESS_KEY=${VALUE}`,
      `NEXT_PUBLIC_SECRET_KEY=${VALUE}`,
      `PUBLIC_PASSWORD=${VALUE}`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
    const url = `postgres://user:${VALUE}@host/db`;
    const prompt = `NEXT_PUBLIC_API_KEY=${url}`;
    expect(candidates(prompt)).toEqual({
      auto: [{ value: url, label: "prompt-credential-url" }],
    });
    expect(runPrompt(prompt)?.deny).toBe(true);
  });

  test("provider-prefix body floors apply by value in URLs and secret env keys", () => {
    const shortGhp = ["ghp", "abcdefghij"].join("_");
    for (const prompt of [
      `SECRET=${shortGhp}`,
      `ADMIN_PASSWORD=${shortGhp}`,
      `GITHUB_TOKEN=${shortGhp}`,
      `postgres://user:${shortGhp}@host/db`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
    expect(candidates(`SECRET=${GHP_TOKEN}`)).toEqual({
      auto: [{ value: GHP_TOKEN, label: "prompt-secret" }],
    });
    expect(runPrompt(`postgres://user:${GHP_TOKEN}@host/db`)?.deny).toBe(true);
  });

  test("standalone unquoted .env assignments with an uppercase secret key are detected", () => {
    expect(candidates(`ADMIN_PASSWORD=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-admin-password" }],
    });
    expect(candidates(`export DB_TOKEN=${VALUE}`)).toEqual({
      auto: [{ value: VALUE, label: "prompt-db-token" }],
    });
    expect(candidates(`DB_TOKEN=${VALUE}\nADMIN_PASSWORD=${OTHER_VALUE}`)).toEqual({
      auto: [
        { value: VALUE, label: "prompt-db-token" },
        { value: OTHER_VALUE, label: "prompt-admin-password" },
      ],
    });
  });

  test("dotenv whitespace around the separator and leading indentation are detected", () => {
    const spaced = `ADMIN_PASSWORD = ${VALUE}`;
    expect(candidates(spaced)).toEqual({
      auto: [{ value: VALUE, label: "prompt-admin-password" }],
    });
    const indented = `  ADMIN_PASSWORD = ${VALUE} # production`;
    expect(candidates(indented)).toEqual({
      auto: [{ value: VALUE, label: "prompt-admin-password" }],
    });
    expect(runPrompt(indented)?.deny).toBe(true);
    expect(candidates(`ADMIN_PASSWORD = "${VALUE}"`)).toEqual(none);
  });

  test("a standalone .env assignment with a trailing comment is refused", () => {
    const prompt = `ADMIN_PASSWORD=${VALUE} # production`;
    expect(candidates(prompt)).toEqual({
      auto: [{ value: VALUE, label: "prompt-admin-password" }],
    });
    expect(runPrompt(prompt)?.deny).toBe(true);
  });

  test("a placeholder .env assignment with a trailing comment stays allowed", () => {
    const prompt = "ADMIN_PASSWORD=password # production";
    expect(candidates(prompt)).toEqual(none);
    expect(runPrompt(prompt)).toBeUndefined();
  });

  test("quoted, embedded, lowercased and partial-key assignments stay allowed", () => {
    for (const prompt of [
      `ADMIN_PASSWORD="${VALUE}"`,
      `ADMIN_PASSWORD=\`${VALUE}\``,
      `let fixture = "ADMIN_PASSWORD=${VALUE}"`,
      `the note reads ADMIN_PASSWORD=${VALUE} here`,
      `# ADMIN_PASSWORD=${VALUE}`,
      `admin_password=${VALUE}`,
      `MY_PASS=${VALUE}`,
      `DB_TOKENISH=${VALUE}`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("short, numeric, path, placeholder and truncated env values stay allowed", () => {
    for (const prompt of [
      "ADMIN_PASSWORD=abc",
      "ADMIN_PASSWORD=12345678",
      "ADMIN_PASSWORD=/etc/secret-file",
      "ADMIN_PASSWORD=your-password-here",
      "ADMIN_PASSWORD=password",
      "ADMIN_PASSWORD=passwd",
      "ADMIN_PASSWORD=passphrase",
      "ADMIN_PASSWORD=secret",
      "ADMIN_PASSWORD=token",
      "ADMIN_PASSWORD=pwd",
      "postgres://user:password@localhost:5432/app",
      "mysql://root:password@127.0.0.1/app",
      "DATABASE_DSN=postgres://user:secret@db/app",
      `ADMIN_PASSWORD=${VALUE}...`,
      "API_KEY=••••••",
      "API_KEY=sk_live_x",
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("spoken phrases and ambiguous prose are allowed by design", () => {
    for (const prompt of [
      `my new staging password is ${VALUE}, note it`,
      `the admin password is "copper lantern thicket" ok?`,
      "the admin password is purple monkey dishwasher",
      "my password is purple monkey dishwasher; my token is red velvet cake dessert",
      "Tokens are semantic",
      "- Tokens are semantic, never colours, and the theme answers with system colours.",
      "Tokens are semantic in the theme",
      "Tokens are stored locally",
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("Swift fixtures and quoted example lines stay quiet", () => {
    const shortStripe = ["sk_live", "x"].join("_");
    const pemHeader = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
    const pemFooter = ["-----END", "PRIVATE KEY-----"].join(" ");
    for (const prompt of [
      `XCTAssertEqual(SecretMasker.mask("API_KEY=${shortStripe}"), "API_KEY=••••••")`,
      `let env = "API_KEY=${shortStripe}\\n"`,
      `let fixture = "API_KEY=secret"`,
      `let fixtureLong = "API_KEY=fixture-api-key-value"`,
      `I checked this: \`"# comment\\r\\nAPI_KEY=secret\\r\\n".split(separator: "\\n").count == 1\`.`,
      `Multi-line quoted values leak too: \`KEY="${pemHeader}\\nMIIE...\\n${pemFooter}"\`.`,
      `(1) Commented-out assignments such as \`# OLD_STRIPE_KEY=sk_live_...\` are shown verbatim.`,
      `# API_KEY=${VALUE}`,
      `API_KEY="${VALUE}"`,
    ]) {
      expect(candidates(prompt)).toEqual(none);
      expect(runPrompt(prompt)).toBeUndefined();
    }
  });

  test("real credentials still deny in prose, quotes and env lines", () => {
    for (const prompt of [
      `let apiKey = "${SK_LIVE_TOKEN}"`,
      `let env = "API_KEY=${SK_LIVE_TOKEN}\\n"`,
      `GITHUB_TOKEN=${GHP_TOKEN}`,
      `ADMIN_PASSWORD=${VALUE}`,
      `connect ${CREDENTIAL_URL}`,
    ]) {
      expect(runPrompt(prompt)?.deny).toBe(true);
    }
  });
});

describe("runSpokenSecret — the denial text is the contract", () => {
  const run = (prompt?: string) =>
    runSpokenSecret({ tool_name: "Bash", tool_input: {}, ...(prompt === undefined ? {} : { prompt }) });
  const reasonOf = (prompt: string): string => {
    const out = run(prompt);
    if (!out || out.deny !== true) throw new Error("expected the prompt to be denied");
    return out.reason;
  };

  test("one credential: singular, its label, and the exact guidance", () => {
    const reason = reasonOf(`ADMIN_PASSWORD=${VALUE}`);
    expect(reason).toContain("the prompt carries 1 probable credential (label: prompt-admin-password).");
    expect(reason).toContain(
      "Do not write the value into code, .env or a commit: put it in a gitignored file (or the user's secret store) and refer to it by label.",
    );
    expect(reason).not.toContain(VALUE);
  });

  test("two credentials: plural, labels comma-joined in prompt order", () => {
    const reason = reasonOf(`ADMIN_PASSWORD=${VALUE}\nTOKEN=${OTHER_VALUE}`);
    expect(reason).toContain("the prompt carries 2 probable credentials (labels: prompt-admin-password, prompt-token).");
  });

  test("no prompt field, or nothing high-confidence, stays silent", () => {
    expect(run()).toBeUndefined();
    expect(run("add a dark mode toggle to the settings page")).toBeUndefined();
    expect(run(`my staging password is ${VALUE}`)).toBeUndefined();
  });
});

describe("candidates — long prompt stays fast", () => {
  test("repeated separator-like prefixes finish under 50 ms at 100,000 characters", () => {
    for (const unit of ["a-", "a.", "sk-", "xoxb-"]) {
      const prompt = unit.repeat(Math.ceil(100_000 / unit.length));
      const startedAt = performance.now();
      candidates(prompt);
      expect(performance.now() - startedAt).toBeLessThan(50);
    }
  });
});

describe("slug keeps its length cap and fallback", () => {
  test("slug strips punctuation runs and caps length", () => {
    expect(slug("!!!")).toBe("value");
    expect(slug("!!hello!!")).toBe("hello");
    expect(slug("Hello, World!")).toBe("hello-world");
    expect(slug("a very long label name that goes on and on and on")).toBe("a-very-long-label-name-that-goes-on-and-on-and-o");
  });
});
