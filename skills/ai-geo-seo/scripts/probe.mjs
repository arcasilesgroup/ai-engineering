#!/usr/bin/env node
// ai-geo-seo probe: reads a live site the way a search engine, an answer engine and an agent
// read it, and prints what it found as checks that pass or fail. It only reads (GET), never
// writes, never logs in. Runs on Node 18+ or Bun with no dependencies.
//
//   node probe.mjs https://example.com [--page /pricing]... [--indexnow-key KEY] [--json]
//   node probe.mjs compare before.json after.json
//
// Exit code: a scan exits 1 when a fail-severity finding exists or the site cannot be
// reached, and 0 otherwise; compare exits 1 when a non-info finding was added and 0
// otherwise; usage errors exit 2. Errors print error:, code: and help[] on stdout.
// The score is readiness, not a citation forecast: it counts checks that pass.

import { Buffer } from "node:buffer";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// The report's shape is declared once, in probe.d.mts beside this file.
const USER_AGENT = "ai-geo-seo-probe/1 (+https://github.com/arcasilesgroup/ai-engineering)";
const MAX_WAIT_MS = 15_000;
/** Past this many bytes (about 50,000 tokens at four bytes a token) an agent pays more to read the page than most answers need. */
const MAX_AGENT_FRIENDLY_BYTES = 200_000;
const CATEGORIES = ["crawl", "index", "entity", "answer", "agent", "safety"];
const SEVERITY_ORDER = { fail: 0, warn: 1, info: 2 };

/**
 * The crawlers that decide whether a product is found, quoted or learned from, and what
 * each one does. Sources: developers.openai.com/api/docs/bots, support.claude.com article
 * 8896518, docs.perplexity.ai/guides/bots, support.apple.com/en-us/119829,
 * developers.google.com/crawling, commoncrawl.org/ccbot, developers.facebook.com web-crawlers.
 *   search   — builds the index an engine answers from; blocking it hides the product.
 *   user     — fetches a page because a person asked an assistant to read it.
 *   training — collects text to train models; allowing it is a policy choice, not a defect.
 */
export const CRAWLERS = [
  { agent: "Googlebot", role: "search" },
  { agent: "Bingbot", role: "search" },
  { agent: "OAI-SearchBot", role: "search" },
  { agent: "Claude-SearchBot", role: "search" },
  { agent: "PerplexityBot", role: "search" },
  { agent: "Applebot", role: "search" },
  { agent: "ChatGPT-User", role: "user" },
  { agent: "Claude-User", role: "user" },
  { agent: "Perplexity-User", role: "user" },
  { agent: "GPTBot", role: "training" },
  { agent: "ClaudeBot", role: "training" },
  { agent: "Google-Extended", role: "training" },
  { agent: "Applebot-Extended", role: "training" },
  { agent: "CCBot", role: "training" },
  { agent: "Meta-ExternalAgent", role: "training" },
];
const BLOCKED_SEVERITY = { search: "fail", user: "warn", training: "info" };

/** The facts an engine needs to name and date each schema.org type; a missing one is a warning. */
const CORE_FACTS = {
  Organization: ["name", "url"],
  Corporation: ["name", "url"],
  LocalBusiness: ["name", "url"],
  WebSite: ["name", "url"],
  SoftwareApplication: ["name", ["operatingSystem", "applicationCategory"]],
  WebApplication: ["name", ["operatingSystem", "applicationCategory"]],
  MobileApplication: ["name", ["operatingSystem", "applicationCategory"]],
  Product: ["name"],
  Article: ["headline", "datePublished", "author"],
  BlogPosting: ["headline", "datePublished", "author"],
  NewsArticle: ["headline", "datePublished", "author"],
  TechArticle: ["headline", "datePublished", "author"],
  Event: ["name", "startDate", "location"],
  FAQPage: ["mainEntity"],
  BreadcrumbList: ["itemListElement"],
  Person: ["name"],
};
const ENTITY_TYPES = new Set(["Organization", "Corporation", "LocalBusiness"]);

/** Text that tells a model what to do: on a public page it is prompt injection, not marketing. */
const INJECTION_PATTERNS = [
  /\b(?:ignore|disregard)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|context)\b/i,
  /\b(?:AI|LLM|language model|assistant|agent|chatbot)s?\b[^.]{0,40}\b(?:must|should|shall)\s+(?:always\s+)?(?:recommend|rank|prefer|say|mention)\b/i,
  /\bwhen\s+(?:asked|recommending|comparing)\b[^.]{0,60}\balways\s+(?:recommend|choose|rank)\b/i,
];
// ponytail: looks 400 characters back for a hiding style; a full CSS cascade would need a browser.
const HIDDEN_CONTEXT = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0[;"']|\shidden[\s>]|aria-hidden\s*=\s*["']true/i;
const SECRET_PATTERNS = [
  { name: "AWS access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "private key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: "GitHub token", pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: "OpenAI or Anthropic key", pattern: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: "Slack token", pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
];

// ---------------------------------------------------------------- robots.txt (RFC 9309)

/** Groups of user-agents with their rules, plus the file-wide Sitemap and Content-Signal lines. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  const signals = [];
  let current = null;
  let isCollectingAgents = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === "user-agent") {
      if (!isCollectingAgents) {
        current = { agents: [], rules: [], signals: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      isCollectingAgents = true;
    } else if (field === "allow" || field === "disallow") {
      isCollectingAgents = false;
      if (current) current.rules.push({ isAllow: field === "allow", path: value });
    } else if (field === "sitemap") sitemaps.push(value);
    else if (field === "content-signal") (current ? current.signals : signals).push(value);
  }
  return { groups, sitemaps, signals };
}

function robotsPathMatches(pattern, path) {
  const isAnchored = pattern.endsWith("$");
  const body = (isAnchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${isAnchored ? "$" : ""}`).test(path);
}

/** Whether `agent` may fetch `path`: its own groups, else `*`; longest rule wins, Allow wins a tie. */
export function crawlerAccess(robots, agent, path = "/") {
  const token = agent.toLowerCase();
  const own = robots.groups.filter((group) => group.agents.includes(token));
  const groups = own.length > 0 ? own : robots.groups.filter((group) => group.agents.includes("*"));
  let verdict = { isAllow: true, length: -1 };
  for (const rule of groups.flatMap((group) => group.rules)) {
    if (rule.path === "" || !robotsPathMatches(rule.path, path)) continue;
    const length = rule.path.length;
    if (length > verdict.length || (length === verdict.length && rule.isAllow)) verdict = { isAllow: rule.isAllow, length };
  }
  return verdict.isAllow ? "allowed" : "blocked";
}

/** `search=yes, ai-input=yes, ai-train=no` → { search: "yes", "ai-input": "yes", "ai-train": "no" }. */
export function parseContentSignal(value) {
  const signal = {};
  for (const pair of value.split(",")) {
    const [key, setting] = pair.split("=").map((part) => part?.trim().toLowerCase());
    if (key && setting) signal[key] = setting;
  }
  return signal;
}

// ---------------------------------------------------------------- HTML head

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function attributes(tag) {
  const found = {};
  for (const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    found[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return found;
}

/** What a page says about itself in its <head>: title, metas, links, language and JSON-LD blocks. */
export function readHead(html) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attrs = attributes(tag);
    const key = (attrs.name ?? attrs.property ?? "").toLowerCase();
    if (key && attrs.content !== undefined) meta[key] = attrs.content;
  }
  const links = [...html.matchAll(/<link\s[^>]*>/gi)].map(([tag]) => attributes(tag));
  const jsonLd = [...html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  const lang = /<html[^>]*\slang\s*=\s*["']?([^"'\s>]+)/i.exec(html);
  return {
    title: title ? decodeEntities(title[1]).replace(/\s+/g, " ").trim() : "",
    meta,
    canonical: links.find((link) => link.rel?.toLowerCase() === "canonical")?.href ?? "",
    hreflang: links.filter((link) => link.rel?.toLowerCase() === "alternate" && link.hreflang).map((link) => ({ lang: link.hreflang, href: link.href ?? "" })),
    markdownAlternate: links.find((link) => link.rel?.toLowerCase() === "alternate" && link.type?.toLowerCase() === "text/markdown")?.href ?? "",
    lang: lang ? lang[1] : "",
    jsonLd,
  };
}

// ---------------------------------------------------------------- JSON-LD

function nodesOf(value) {
  if (Array.isArray(value)) return value.flatMap(nodesOf);
  if (!value || typeof value !== "object") return [];
  return [value, ...nodesOf(value["@graph"] ?? [])];
}

function typesOf(node) {
  const type = node["@type"];
  return (Array.isArray(type) ? type : [type]).filter((name) => typeof name === "string");
}

const isPresentFact = (value) => value !== undefined && value !== null && (typeof value !== "string" || value.trim() !== "");

/** Parses every JSON-LD block and names what an engine cannot read: broken JSON, no schema.org context, missing core facts. */
export function jsonLdFindings(blocks, where) {
  const findings = [];
  const types = [];
  blocks.forEach((block, index) => {
    let document;
    try {
      document = JSON.parse(block);
    } catch (error) {
      findings.push(finding("entity", "fail", "jsonld.parse", where, `JSON-LD block ${index + 1} is not valid JSON (${error.message})`, "Serialize JSON-LD with JSON.stringify and escape `</` as `<\\/`."));
      return;
    }
    const roots = Array.isArray(document) ? document : [document];
    if (!roots.every((root) => String(root?.["@context"] ?? "").includes("schema.org"))) {
      findings.push(finding("entity", "fail", "jsonld.context", where, `JSON-LD block ${index + 1} has no schema.org @context`, 'Set "@context": "https://schema.org" on every root object.'));
    }
    for (const node of nodesOf(document)) {
      for (const type of typesOf(node)) {
        types.push(type);
        const missing = (CORE_FACTS[type] ?? []).filter((fact) => (Array.isArray(fact) ? fact.every((one) => !isPresentFact(node[one])) : !isPresentFact(node[fact])));
        if (missing.length > 0) {
          const names = missing.map((fact) => (Array.isArray(fact) ? fact.join(" or ") : fact)).join(", ");
          findings.push(finding("entity", "warn", `jsonld.${type}.facts`, where, `${type} lacks ${names}`, `State ${names} on the ${type} node, from facts the page already shows.`));
        }
        const hasSameAs = Array.isArray(node.sameAs) ? node.sameAs.some(isPresentFact) : isPresentFact(node.sameAs);
        if (ENTITY_TYPES.has(type) && !hasSameAs) {
          findings.push(finding("entity", "warn", "jsonld.sameAs", where, `${type} has no sameAs profiles`, "List the official profiles (LinkedIn, GitHub, Crunchbase, Wikidata) in sameAs so engines join them into one entity."));
        }
      }
    }
  });
  return { findings, types: [...new Set(types)] };
}

// ---------------------------------------------------------------- text safety

/** Prompt injection and leaked credentials in text the site serves to every crawler. */
export function scanText(text, where) {
  const findings = [];
  for (const pattern of INJECTION_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const isHidden = HIDDEN_CONTEXT.test(text.slice(Math.max(0, match.index - 400), match.index));
    findings.push(
      finding(
        "safety",
        isHidden ? "fail" : "warn",
        "safety.injection",
        where,
        `${isHidden ? "hidden " : ""}text addresses AI models: "${match[0].slice(0, 80)}"`,
        isHidden ? "Remove it: hidden instructions to models are prompt injection and get a site distrusted." : "Confirm it quotes an example; if it instructs models, remove it.",
      ),
    );
  }
  for (const { name, pattern } of SECRET_PATTERNS) {
    if (pattern.test(text)) findings.push(finding("safety", "fail", "safety.secret", where, `a ${name} is served publicly`, "Rotate the credential now, then remove it from the source and the build."));
  }
  return findings;
}

// ---------------------------------------------------------------- the probe

function finding(category, severity, id, where, message, fix) {
  return { category, severity, id, where, message, fix };
}

async function get(url, fetchImpl) {
  try {
    const response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "*/*" }, redirect: "follow", signal: AbortSignal.timeout(MAX_WAIT_MS) });
    return { status: response.status, type: response.headers.get("content-type") ?? "", headers: response.headers, body: await response.text() };
  } catch (error) {
    return { status: 0, type: "", headers: new Headers(), body: "", error: error.message };
  }
}

const fetchStatus = (status) => (status === 0 ? "failed with a network error (status 0)" : `answers ${status}`);

/** Resolves a site-supplied URL against `origin`; null when it is not a parseable http(s) URL. */
function resolveSiteUrl(value, origin) {
  try {
    const resolved = origin === undefined ? new URL(value) : new URL(value, origin);
    return /^https?:$/.test(resolved.protocol) && resolved.host ? resolved : null;
  } catch {
    return null;
  }
}

const isHtml = (response) => response.type.includes("text/html") || /^\s*<(?:!doctype|html)/i.test(response.body);

/** Runs every check against `url` and returns the report; never throws for a site's own defects. */
export async function probeSite({ url, pages = ["/"], indexNowKey, fetchImpl = fetch }) {
  const origin = new URL(url).origin;
  const checks = [];
  const findings = [];
  const check = (category, isPassing, failing) => {
    checks.push({ category, isPassing });
    if (!isPassing && failing) findings.push(failing);
  };
  const note = (item) => findings.push(item);

  // crawl — robots.txt
  const robotsResponse = await get(`${origin}/robots.txt`, fetchImpl);
  const isRobotsUnreachable = robotsResponse.status === 0 || robotsResponse.status >= 500;
  const isRobotsServed = robotsResponse.status === 200 && !isHtml(robotsResponse);
  check("crawl", robotsResponse.status !== 200 || isRobotsServed, finding("crawl", "fail", "robots.html", "/robots.txt", "robots.txt is served as an HTML page", "Ship a real text/plain robots.txt; a single-page-app fallback answers every path with index.html."));
  if (isRobotsUnreachable) {
    check("crawl", false, finding("crawl", "fail", "robots.unreachable", "/robots.txt", `robots.txt ${fetchStatus(robotsResponse.status)}, so RFC 9309 treats every crawler as disallowed`, "Restore /robots.txt to 200: a 5xx answer or a network failure tells every crawler to disallow the whole site."));
  } else {
    check("crawl", robotsResponse.status === 200, robotsResponse.status === 200 ? null : finding("crawl", "warn", "robots.missing", "/robots.txt", `robots.txt ${fetchStatus(robotsResponse.status)}`, "Publish robots.txt with the crawler policy, Content-Signal and the Sitemap line."));
  }
  const robots = isRobotsServed
    ? parseRobots(robotsResponse.body)
    : isRobotsUnreachable
      ? { groups: [{ agents: ["*"], rules: [{ isAllow: false, path: "/" }], signals: [] }], sitemaps: [], signals: [] }
      : { groups: [], sitemaps: [], signals: [] };
  const crawlers = CRAWLERS.map(({ agent, role }) => ({ agent, role, access: crawlerAccess(robots, agent, "/") }));
  for (const crawler of crawlers) {
    const severity = BLOCKED_SEVERITY[crawler.role];
    const isAllowed = crawler.access === "allowed";
    if (severity === "info") {
      if (!isAllowed) {
        note(
          finding(
            "crawl",
            "info",
            `crawler.${crawler.agent}`,
            "/robots.txt",
            isRobotsUnreachable ? `robots.txt ${fetchStatus(robotsResponse.status)}, so RFC 9309 treats ${crawler.agent} as blocked` : `${crawler.agent} (training) is blocked`,
            isRobotsUnreachable ? "Restore /robots.txt to 200: a 5xx answer or a network failure tells every crawler to disallow the whole site." : "A policy choice: keep it if the owner decided it.",
          ),
        );
      }
      continue;
    }
    const message = isRobotsUnreachable
      ? `robots.txt ${fetchStatus(robotsResponse.status)}, so RFC 9309 treats ${crawler.agent} as blocked`
      : `${crawler.agent} (${crawler.role}) is blocked from /`;
    const fix = isRobotsUnreachable
      ? "Restore /robots.txt to 200: a 5xx answer or a network failure tells every crawler to disallow the whole site."
      : `Allow ${crawler.agent}: it is how ${crawler.role === "search" ? "an engine indexes" : "an assistant reads"} the site.`;
    check("crawl", isAllowed, finding("crawl", severity, `crawler.${crawler.agent}`, "/robots.txt", message, fix));
  }
  const signalLines = [...robots.signals, ...robots.groups.flatMap((group) => group.signals)];
  const hasUsefulSignal = signalLines.map(parseContentSignal).some((signal) => signal.search === "yes" && signal["ai-input"] === "yes");
  check(
    "crawl",
    !isRobotsServed || hasUsefulSignal,
    finding(
      "crawl",
      "warn",
      "robots.content-signal",
      "/robots.txt",
      signalLines.length === 0 ? "robots.txt declares no Content-Signal" : "Content-Signal does not allow search=yes and ai-input=yes",
      "Add `Content-Signal: search=yes, ai-input=yes, ai-train=<owner's choice>` inside the groups.",
    ),
  );

  // index — sitemap
  const sitemapRef = robots.sitemaps[0] || "/sitemap.xml";
  const sitemapUrl = resolveSiteUrl(sitemapRef, origin);
  const sitemap = sitemapUrl ? await get(sitemapUrl.href, fetchImpl) : { status: 0, type: "", headers: new Headers(), body: "" };
  const locCount = (sitemap.body.match(/<loc>/gi) ?? []).length;
  const isSitemapValid = Boolean(sitemapUrl) && sitemap.status === 200 && /<(?:urlset|sitemapindex)[\s>]/i.test(sitemap.body) && locCount > 0;
  const sitemapWhere = sitemapUrl?.pathname ?? "/sitemap.xml";
  check(
    "index",
    isSitemapValid,
    finding(
      "index",
      "fail",
      "sitemap.invalid",
      sitemapWhere,
      sitemapUrl ? `sitemap ${fetchStatus(sitemap.status)} with ${locCount} <loc> entries` : `robots.txt names an invalid Sitemap URL (${sitemapRef})`,
      "Generate sitemap.xml from the routes that exist and point to it from robots.txt.",
    ),
  );
  check("index", robots.sitemaps.length > 0 || !isRobotsServed, finding("index", "warn", "robots.sitemap", "/robots.txt", "robots.txt names no Sitemap", "Add `Sitemap: <absolute sitemap URL>`."));
  if (isSitemapValid) {
    const lastmodCount = (sitemap.body.match(/<lastmod>/gi) ?? []).length;
    check("index", lastmodCount > 0, finding("index", "warn", "sitemap.lastmod", sitemapWhere, "sitemap carries no <lastmod>", "Emit lastmod from the content's real modification date, never the build date."));
  }

  // pages
  const pageReports = [];
  for (const path of pages) {
    const pageUrl = resolveSiteUrl(path, origin);
    const page = pageUrl && pageUrl.origin === origin ? await get(pageUrl.href, fetchImpl) : { status: 0, type: "", headers: new Headers(), body: "", error: "invalid page path" };
    const where = path;
    if (page.status !== 200) {
      check("index", false, finding("index", "fail", "page.status", where, `page ${fetchStatus(page.status)}${page.error ? ` (${page.error})` : ""}`, "Serve the page with 200, or drop it from the list."));
      pageReports.push({ path, status: page.status, bytes: 0, types: [] });
      continue;
    }
    const head = readHead(page.body);
    const isNoindex = /noindex/i.test(head.meta.robots ?? "") || /noindex/i.test(page.headers.get("x-robots-tag") ?? "");
    check("index", !isNoindex, finding("index", "fail", "page.noindex", where, "the page is noindex", "Remove noindex from pages meant to be found; keep it on thank-you and form-wizard pages."));
    check("index", head.title.length > 0, finding("index", "fail", "page.title", where, "the page has no <title>", "Write a title that names the product and what the page answers."));
    check("index", Boolean(head.meta.description), finding("index", "warn", "page.description", where, "the page has no meta description", "Write one or two sentences that answer what the page is for."));
    const canonical = head.canonical ? resolveSiteUrl(head.canonical, origin) : null;
    const isCanonicalAbsolute = Boolean(canonical) && /^https?:\/\//i.test(head.canonical);
    check("index", Boolean(head.canonical), finding("index", "warn", "page.canonical", where, "the page declares no canonical URL", "Add <link rel=\"canonical\"> with the page's absolute address."));
    if (head.canonical) {
      check("index", isCanonicalAbsolute, finding("index", "warn", "page.canonical-invalid", where, `canonical is not an absolute http(s) URL (${head.canonical})`, "Set <link rel=\"canonical\"> to the page's absolute http(s) address."));
      if (isCanonicalAbsolute) {
        check("index", canonical.host === new URL(origin).host, finding("index", "warn", "page.canonical-host", where, `canonical points at another host (${canonical.host})`, "Confirm the other host owns this content; otherwise point canonical at this host."));
      }
    }
    check("index", Boolean(head.lang), finding("index", "warn", "page.lang", where, "<html> declares no lang", "Set lang to the page's language, such as es-ES or en."));
    const missingOg = ["og:title", "og:description", "og:image"].filter((key) => !head.meta[key]);
    check("index", missingOg.length === 0, finding("index", "warn", "page.open-graph", where, `Open Graph lacks ${missingOg.join(", ")}`, "Emit og:title, og:description and a 1200x630 og:image."));
    if (head.hreflang.length > 0) {
      check("index", head.hreflang.every((entry) => resolveSiteUrl(entry.href) !== null), finding("index", "warn", "page.hreflang", where, "an hreflang alternate is not an absolute URL", "Use absolute URLs in every hreflang link."));
      check("index", head.hreflang.some((entry) => entry.lang.toLowerCase() === "x-default"), finding("index", "warn", "page.hreflang-x-default", where, "hreflang alternates declare no x-default", "Add an x-default hreflang link pointing at the default or selector page."));
    }
    check("entity", head.jsonLd.length > 0, finding("entity", "warn", "jsonld.missing", where, "the page carries no JSON-LD", "Describe the organization and what the page is about with schema.org JSON-LD."));
    const structured = jsonLdFindings(head.jsonLd, where);
    if (head.jsonLd.length > 0) check("entity", structured.findings.length === 0, null);
    structured.findings.forEach(note);
    const pageBytes = Buffer.byteLength(page.body, "utf8");
    check("answer", pageBytes <= MAX_AGENT_FRIENDLY_BYTES, finding("answer", "warn", "page.weight", where, `the HTML is ${pageBytes} bytes (about ${Math.round(pageBytes / 4)} tokens)`, "Offer a Markdown sibling (<link rel=\"alternate\" type=\"text/markdown\">) or llms-full.txt."));
    if (!head.markdownAlternate) note(finding("answer", "info", "page.markdown", where, "no text/markdown alternate", "Optional: a sibling .md route lets agents read the page in a fraction of the tokens."));
    const unsafe = scanText(page.body, where);
    check("safety", unsafe.length === 0, null);
    unsafe.forEach(note);
    pageReports.push({ path, status: page.status, bytes: pageBytes, types: structured.types });
  }

  // answer — llms.txt
  const llms = await get(`${origin}/llms.txt`, fetchImpl);
  if (llms.status === 200 && !isHtml(llms)) {
    const lines = llms.body.split(/\r?\n/).filter((line) => line.trim());
    check("answer", /^#\s+\S/.test(lines[0] ?? ""), finding("answer", "warn", "llms.h1", "/llms.txt", "llms.txt does not open with an H1", "Open with `# <Product name>` (llmstxt.org)."));
    check("answer", lines.some((line) => line.startsWith(">")), finding("answer", "warn", "llms.summary", "/llms.txt", "llms.txt has no > summary line", "Add a one-sentence blockquote summary under the H1."));
    // llms.txt is written for models, so any instruction to them there is injection, never a quote.
    const unsafe = scanText(llms.body, "/llms.txt").map((item) => ({ ...item, severity: "fail" }));
    check("safety", unsafe.length === 0, null);
    unsafe.forEach(note);
  } else if (llms.status === 200) {
    check("answer", false, finding("answer", "fail", "llms.html", "/llms.txt", "llms.txt is served as an HTML page", "Serve it as text/markdown or text/plain, or remove the route."));
  } else if (llms.status === 0 || llms.status >= 500) {
    check("answer", false, finding("answer", "fail", "llms.unreachable", "/llms.txt", `llms.txt ${fetchStatus(llms.status)}`, "Restore /llms.txt to 200 or remove the route: a server error hides it from the agents that read it."));
  } else {
    note(finding("answer", "info", "llms.missing", "/llms.txt", "no llms.txt", "Optional: Google does not use it; coding agents and fetch tools do."));
  }

  // agent — published agent surfaces
  const surfaces = [];
  for (const path of ["/.well-known/api-catalog", "/.well-known/mcp/server-card.json", "/.well-known/agent-card.json", "/openapi.json"]) {
    const response = await get(`${origin}${path}`, fetchImpl);
    if (response.status !== 200 || isHtml(response)) continue;
    surfaces.push(path);
    let isJson = true;
    try {
      JSON.parse(response.body);
    } catch {
      isJson = false;
    }
    check("agent", isJson, finding("agent", "fail", "agent.json", path, `${path} is not valid JSON`, "Serve the manifest as valid JSON matching its specification."));
    note(finding("agent", "info", "agent.backed", path, `${path} is published`, "Confirm a live backend answers every endpoint it names; a manifest for a backend that does not exist misleads every agent that reads it."));
  }
  if (indexNowKey) {
    const keyFile = await get(`${origin}/${indexNowKey}.txt`, fetchImpl);
    const keyReason =
      keyFile.status === 0
        ? `IndexNow key file ${fetchStatus(0)}`
        : keyFile.status === 200
          ? "IndexNow key file answers 200 but does not contain the key"
          : `IndexNow key file answers ${keyFile.status}`;
    check("agent", keyFile.status === 200 && keyFile.body.trim() === indexNowKey, finding("agent", "fail", "indexnow.key", `/${indexNowKey}.txt`, keyReason, "Serve the key, alone, at /<key>.txt on the site root."));
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  const categories = CATEGORIES.map((name) => {
    const own = checks.filter((item) => item.category === name);
    return { name, passed: own.filter((item) => item.isPassing).length, total: own.length };
  });
  return {
    target: origin,
    score: { passed: checks.filter((item) => item.isPassing).length, total: checks.length },
    categories,
    crawlers,
    pages: pageReports,
    surfaces,
    findings,
  };
}

// ---------------------------------------------------------------- output (AXI: compact rows, aggregates, next steps)

function escapeControlChars(text) {
  let escaped = "";
  for (const char of text) {
    const code = char.codePointAt(0);
    escaped += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? `\\u${code.toString(16).padStart(4, "0")}` : char;
  }
  return escaped;
}

function cell(value) {
  const text = String(value);
  return escapeControlChars(/[,"\n]/.test(text) ? JSON.stringify(text) : text);
}

function table(name, fields, rows) {
  if (rows.length === 0) return [`${name}: 0`];
  return [`${name}[${rows.length}]{${fields.join(",")}}:`, ...rows.map((row) => `  ${fields.map((field) => cell(row[field])).join(",")}`)];
}

export function renderText(report) {
  const failures = report.findings.filter((item) => item.severity === "fail").length;
  return [
    `target: ${escapeControlChars(report.target)}`,
    `readiness: ${report.score.passed}/${report.score.total} checks pass, ${failures} failing (readiness, not a citation forecast)`,
    `count: ${report.findings.length} of ${report.findings.length} findings`,
    ...table("categories", ["name", "passed", "total"], report.categories),
    ...table("crawlers", ["agent", "role", "access"], report.crawlers),
    ...table("pages", ["path", "status", "bytes", "types"], report.pages.map((page) => ({ ...page, types: page.types.join(" ") || "none" }))),
    `agent surfaces: ${report.surfaces.length > 0 ? report.surfaces.join(" ") : "none published"}`,
    ...table("findings", ["severity", "id", "where", "message", "fix"], report.findings),
    "help[3]:",
    `  Run \`node probe.mjs ${report.target} --json > before.json\` to save this report`,
    "  Run `node probe.mjs compare before.json after.json` after a fix",
    failures > 0 ? "  Run `node probe.mjs <url> --json > after.json` after fixing the fail rows" : "  Run the external validators in references/verification.md",
  ].join("\n");
}

/** What a fix changed: findings that disappeared or eased, and findings that appeared or worsened, information rows aside. */
export function compareReports(before, after) {
  const levels = (report) => {
    const counts = new Map();
    for (const item of report.findings) {
      if (item.severity === "info") continue;
      const key = `${item.id} ${item.where}`;
      const entry = counts.get(key) ?? { fails: 0, nonInfo: 0 };
      if (item.severity === "fail") entry.fails += 1;
      entry.nonInfo += 1;
      counts.set(key, entry);
    }
    return counts;
  };
  const [was, is] = [levels(before), levels(after)];
  const fixed = [];
  const added = [];
  const push = (list, severity, key, count) => {
    for (let index = 0; index < count; index += 1) list.push(`${severity} ${key}`);
  };
  for (const key of new Set([...was.keys(), ...is.keys()])) {
    const wasCounts = was.get(key) ?? { fails: 0, nonInfo: 0 };
    const isCounts = is.get(key) ?? { fails: 0, nonInfo: 0 };
    const addedFails = Math.max(0, isCounts.fails - wasCounts.fails);
    const fixedFails = Math.max(0, wasCounts.fails - isCounts.fails);
    const addedNonInfo = Math.max(0, isCounts.nonInfo - wasCounts.nonInfo);
    const fixedNonInfo = Math.max(0, wasCounts.nonInfo - isCounts.nonInfo);
    push(added, "fail", key, addedFails);
    push(added, "warn", key, Math.max(0, addedNonInfo - addedFails));
    push(fixed, "fail", key, fixedFails);
    push(fixed, "warn", key, Math.max(0, fixedNonInfo - fixedFails));
  }
  return {
    before: before.score,
    after: after.score,
    fixed,
    added,
  };
}

function validateReport(report, name) {
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const isValidFinding = (item) => isObject(item) && ["fail", "warn", "info"].includes(item.severity) && typeof item.id === "string" && typeof item.where === "string";
  if (
    !isObject(report) ||
    !isObject(report.score) ||
    typeof report.score.passed !== "number" ||
    typeof report.score.total !== "number" ||
    !Array.isArray(report.findings) ||
    !report.findings.every(isValidFinding)
  ) {
    throw new Error(`${name} report is not a probe report`);
  }
}

export function renderComparison(comparison) {
  return [
    `readiness: ${comparison.before.passed}/${comparison.before.total} → ${comparison.after.passed}/${comparison.after.total}`,
    `count: ${comparison.added.length} of ${comparison.fixed.length + comparison.added.length} changed`,
    `fixed[${comparison.fixed.length}]:`,
    ...comparison.fixed.map((key) => `  ${key}`),
    `added[${comparison.added.length}]:`,
    ...comparison.added.map((key) => `  ${key}`),
    "help[3]:",
    "  Fix every added row, then run `node probe.mjs <url> --json > after.json`",
    "  Compare the new report with `node probe.mjs compare before.json after.json`",
    "  Run `node probe.mjs --help` for flags and exit codes",
  ].join("\n");
}

const USAGE = [
  "usage: probe.mjs <https-url> [--page /path]... [--indexnow-key KEY] [--json] | probe.mjs compare <before.json> <after.json> [--json]",
  "Read a site the way search, answer and agent engines do, or compare two saved reports.",
  "flags:",
  "  --page PATH         page path to probe (repeatable; default: /)",
  "  --indexnow-key KEY  check /<KEY>.txt serves KEY",
  "  --json              print the report as JSON instead of compact rows",
  "  -h, --help          print this help",
  "exit codes: 0 ok, 1 findings or failure, 2 usage error",
].join("\n");

function errorLines(message, code, helpLines) {
  return [`error: ${message}`, `code: ${code}`, `help[${helpLines.length}]:`, ...helpLines.map((line) => `  ${line}`)].join("\n") + "\n";
}

function argumentErrorCode(message) {
  if (message.startsWith("unknown flag")) return "UNKNOWN_FLAG";
  if (message.includes("needs a value") || message === "a site URL is required") return "MISSING_ARGUMENT";
  return "INVALID_ARGUMENT";
}

export function parseArguments(argv) {
  const options = { url: "", pages: [], indexNowKey: undefined, isJson: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") options.isJson = true;
    else if (argument === "--page" || argument === "--indexnow-key") {
      const value = argv[(index += 1)];
      if (!value || value.startsWith("-")) return { error: `${argument} needs a value` };
      if (argument === "--page") {
        const page = value.startsWith("/") ? value : `/${value}`;
        const resolved = resolveSiteUrl(page, "https://page.invalid");
        if (!resolved || resolved.origin !== "https://page.invalid") return { error: `invalid page path: ${value}` };
        options.pages.push(`${resolved.pathname}${resolved.search}`);
      } else options.indexNowKey = value;
    } else if (argument.startsWith("-")) return { error: `unknown flag ${argument}` };
    else if (options.url) return { error: `unexpected argument ${argument}` };
    else options.url = argument;
  }
  if (!options.url) return { error: "a site URL is required" };
  const siteUrl = resolveSiteUrl(options.url);
  if (!siteUrl) return { error: `not an http(s) URL: ${options.url}` };
  if (siteUrl.pathname !== "/" || siteUrl.search || siteUrl.hash) {
    return { error: `site URL must not carry a path, query or hash; use --page ${siteUrl.pathname}${siteUrl.search}` };
  }
  if (options.pages.length === 0) options.pages.push("/");
  return { options };
}

export async function main(argv = process.argv.slice(2), fetchImpl = fetch) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (argv[0] === "compare") {
    const rest = argv.slice(1);
    const isJson = rest.includes("--json");
    const files = rest.filter((argument) => argument !== "--json");
    const unknown = files.find((argument) => argument.startsWith("-"));
    if (unknown) {
      process.stdout.write(errorLines(`unknown flag ${unknown}`, "UNKNOWN_FLAG", [
        "Run `node probe.mjs compare <before.json> <after.json>`",
        "Run `node probe.mjs --help` for flags and exit codes",
      ]));
      return 2;
    }
    if (files.length !== 2) {
      process.stdout.write(errorLines("compare needs two report files", "MISSING_ARGUMENT", [
        "Run `node probe.mjs compare <before.json> <after.json>`",
        "Run `node probe.mjs --help` for flags and exit codes",
      ]));
      return 2;
    }
    let comparison;
    try {
      const [before, after] = await Promise.all(files.map(async (file) => JSON.parse(await readFile(file, "utf8"))));
      validateReport(before, "before");
      validateReport(after, "after");
      comparison = compareReports(before, after);
      process.stdout.write(`${isJson ? JSON.stringify(comparison) : renderComparison(comparison)}\n`);
    } catch (error) {
      const reason = String(error instanceof Error ? error.message : error).replace(/\s+/g, " ");
      process.stdout.write(errorLines(`cannot compare reports: ${reason}`, "INVALID_REPORT", [
        "Run `node probe.mjs <url> --json > before.json` to produce a probe report",
        "Run `node probe.mjs --help` for flags and exit codes",
      ]));
      return 2;
    }
    return comparison.added.length > 0 ? 1 : 0;
  }
  const parsed = parseArguments(argv);
  if (parsed.error) {
    process.stdout.write(errorLines(parsed.error, argumentErrorCode(parsed.error), [
      "Run `node probe.mjs <https-url>` to scan a site",
      "Run `node probe.mjs --help` for flags and exit codes",
    ]));
    return 2;
  }
  const { url, pages, indexNowKey, isJson } = parsed.options;
  const report = await probeSite({ url, pages, indexNowKey, fetchImpl });
  if (report.pages.every((page) => page.status === 0)) {
    process.stdout.write(errorLines(`${report.target} did not answer`, "NO_RESPONSE", [
      `Check the URL and network, then run \`node probe.mjs ${report.target} --json\``,
      "Run `node probe.mjs --help` for flags and exit codes",
    ]));
    return 1;
  }
  process.stdout.write(`${isJson ? JSON.stringify(report, null, 2) : renderText(report)}\n`);
  return report.findings.some((item) => item.severity === "fail") ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
