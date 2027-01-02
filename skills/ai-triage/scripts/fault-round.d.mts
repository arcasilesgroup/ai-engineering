export type Fault = {
  id: string;
  kind: "issue" | "check" | "alert" | "site" | "crash" | "freeze";
  where: string;
  what: string;
  url?: string;
  from?: "ours" | "outside";
  since?: string;
};

export type FaultSources = {
  repos: readonly string[];
  sites: readonly string[];
  siteLists: readonly string[];
  artiData?: string | undefined;
};

export type KnownIds = { live: string[]; closed: string[]; noted: string[] };

export type FaultReport = { faults: Fault[]; recovered: string[]; unread: string[]; found: number };

export function idsIn(text: string): string[];

export function gather(
  sources: FaultSources,
  deps: {
    github: (path: string, options?: { paginate?: boolean }) => unknown;
    fetchSite?: (url: string) => Promise<{ ok: boolean; status: number }>;
    known?: KnownIds;
  },
): Promise<FaultReport>;

export function projectRepositories(
  listing: string,
  archivedKeys: ReadonlySet<string>,
  originOf: (folder: string) => string,
): string[];

export function main(argv?: string[]): Promise<number>;
