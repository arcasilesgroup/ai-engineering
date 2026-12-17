export type Severity = "fail" | "warn" | "info";
export type Category = "crawl" | "index" | "entity" | "answer" | "agent" | "safety";
export type CrawlerRole = "search" | "user" | "training";
export type Access = "allowed" | "blocked";

export type Finding = {
  category: Category;
  severity: Severity;
  id: string;
  where: string;
  message: string;
  fix: string;
};

export type Score = { passed: number; total: number };

export type Report = {
  target: string;
  score: Score;
  categories: (Score & { name: Category })[];
  crawlers: { agent: string; role: CrawlerRole; access: Access }[];
  pages: { path: string; status: number; bytes: number; types: string[] }[];
  surfaces: string[];
  findings: Finding[];
};

export type RobotsGroup = { agents: string[]; rules: { isAllow: boolean; path: string }[]; signals: string[] };
export type Robots = { groups: RobotsGroup[]; sitemaps: string[]; signals: string[] };

export type Head = {
  title: string;
  meta: Record<string, string>;
  canonical: string;
  hreflang: { lang: string; href: string }[];
  markdownAlternate: string;
  lang: string;
  jsonLd: string[];
};

/** The only part of fetch the probe calls: one GET, no streaming, no body upload. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ProbeOptions = { url: string; pages: string[]; indexNowKey: string | undefined; isJson: boolean };

export declare const CRAWLERS: readonly { agent: string; role: CrawlerRole }[];
export declare function parseRobots(text: string): Robots;
export declare function crawlerAccess(robots: Robots, agent: string, path?: string): Access;
export declare function parseContentSignal(value: string): Record<string, string>;
export declare function readHead(html: string): Head;
export declare function jsonLdFindings(blocks: readonly string[], where: string): { findings: Finding[]; types: string[] };
export declare function scanText(text: string, where: string): Finding[];
export declare function probeSite(options: { url: string; pages?: string[]; indexNowKey?: string; fetchImpl?: FetchLike }): Promise<Report>;
export declare function renderText(report: Report): string;
export declare function compareReports(before: Report, after: Report): { before: Score; after: Score; fixed: string[]; added: string[] };
export declare function renderComparison(comparison: ReturnType<typeof compareReports>): string;
export declare function parseArguments(argv: readonly string[]): { options?: ProbeOptions; error?: string };
export declare function main(argv?: readonly string[], fetchImpl?: FetchLike): Promise<number>;
