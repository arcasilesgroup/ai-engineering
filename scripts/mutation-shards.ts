// The nightly campaign is one core cut into pieces that each fit a runner. One job stopped
// being enough on 2026-12-20: runs 50607713782, 50783320913 and 51033186645 reused about
// 10,300 of 15,900 mutants and still could not run the rest inside their ceiling.
//
// Each shard mutates its own files and writes its own incremental report. Only the files a
// shard owns are read back from it: Stryker keeps the restored results of every other file
// in that report, and those are older than what the owning shard just ran.
//
// Usage: bun scripts/mutation-shards.ts files --shard <n> --of <total> <file>[,<file>…]
//        bun scripts/mutation-shards.ts score --of <total> --reports <dir> --out <dir> <file>[,<file>…]
// Exit:  0 the shard's files, or a whole-core score at or above the break threshold ·
//        1 a shard's report is missing or the score is below it · 2 unusable arguments.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

type Mutant = { id: string; status: string; coveredBy?: string[]; killedBy?: string[] };
type TestCase = { id: string; name: string; location?: unknown };
type TestFile = { tests: TestCase[] };
type SourceFile = { mutants: Mutant[] };
export type Report = { files: Record<string, SourceFile>; testFiles?: Record<string, TestFile> };

/**
 * The split is a function of the tree alone, so every job of one run computes the same one:
 * largest file first, each into the shard with the fewest lines so far.
 */
export function splitShards(root: string, files: string[], total: number): string[][] {
  const sized = files.map((file) => ({ file, lines: readFileSync(join(root, file), "utf8").split("\n").length }));
  sized.sort((left, right) => right.lines - left.lines || left.file.localeCompare(right.file));
  const shards = Array.from({ length: total }, () => ({ files: [] as string[], lines: 0 }));
  for (const { file, lines } of sized) {
    const lightest = shards.reduce((best, shard) => (shard.lines < best.lines ? shard : best));
    lightest.files.push(file);
    lightest.lines += lines;
  }
  return shards.map((shard) => shard.files.sort());
}

/**
 * One report holding each shard's own files. Test ids are numbered per run, so they are
 * matched by test file, name and location and renumbered; mutant ids are renumbered too.
 * A file no shard report owns is left out, so the next campaign runs it again instead of
 * trusting a result recorded against older tests.
 */
export function mergeReports(shards: Array<{ report: Report; files: string[] }>): Report {
  const testFiles: Record<string, TestFile> = {};
  const mergedIds = new Map<string, string>();
  const files: Record<string, SourceFile> = {};
  let mutantCount = 0;
  for (const shard of shards) {
    const shardIds = new Map<string, string>();
    for (const [path, testFile] of Object.entries(shard.report.testFiles ?? {})) {
      const merged = (testFiles[path] ??= { ...testFile, tests: [] });
      for (const testCase of testFile.tests) {
        const identity = JSON.stringify([path, testCase.name, testCase.location]);
        let id = mergedIds.get(identity);
        if (id === undefined) {
          id = String(mergedIds.size);
          mergedIds.set(identity, id);
          merged.tests.push({ ...testCase, id });
        }
        shardIds.set(testCase.id, id);
      }
    }
    const renumber = (ids: string[]) => ids.flatMap((id) => shardIds.get(id) ?? []);
    for (const path of shard.files) {
      const file = shard.report.files[path];
      if (!file) continue;
      const mutants = file.mutants.map((mutant) => {
        const renumbered: Mutant = { ...mutant, id: String(mutantCount++) };
        if (mutant.coveredBy) renumbered.coveredBy = renumber(mutant.coveredBy);
        if (mutant.killedBy) renumbered.killedBy = renumber(mutant.killedBy);
        return renumbered;
      });
      files[path] = { ...file, mutants };
    }
  }
  return { ...shards[0]?.report, files, testFiles };
}

/** Stryker's mutation score: detected over valid. Ignored and errored mutants count for neither. */
export function mutationScore(report: Report): number {
  let detected = 0;
  let undetected = 0;
  for (const file of Object.values(report.files)) {
    for (const { status } of file.mutants) {
      if (status === "Killed" || status === "Timeout") detected += 1;
      else if (status === "Survived" || status === "NoCoverage") undetected += 1;
    }
  }
  const valid = detected + undetected;
  return valid === 0 ? 0 : (detected / valid) * 100;
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, `${line.replace(/^::\w+::/, "")}\n`);
}

async function scoreCampaign(root: string, files: string[], total: number, reports: string, out: string): Promise<number> {
  const finished: Array<{ report: Report; files: string[] }> = [];
  const missing: number[] = [];
  for (const [index, owned] of splitShards(root, files, total).entries()) {
    const path = join(reports, `shard-${index + 1}.json`);
    if (existsSync(path)) finished.push({ report: JSON.parse(readFileSync(path, "utf8")) as Report, files: owned });
    else missing.push(index + 1);
  }
  const merged = mergeReports(finished);
  if (finished.length > 0) {
    mkdirSync(out, { recursive: true });
    for (const name of ["stryker-incremental.json", "mutation.json"]) writeFileSync(join(out, name), JSON.stringify(merged));
  }
  if (missing.length > 0) {
    say(`::error::no whole-core score: shard(s) ${missing.join(", ")} of ${total} left no report.`);
    return 1;
  }
  // Loaded from the campaign's own config so the threshold has one home.
  const config = (await import(resolve(root, "stryker.conf.mjs"))) as { default: { thresholds: { break: number } } };
  const minimum = config.default.thresholds.break;
  const score = mutationScore(merged);
  const verdict = `whole-core mutation score ${score.toFixed(2)} over ${Object.keys(merged.files).length} file(s), break threshold ${minimum}`;
  if (score >= minimum) {
    say(`::notice::${verdict}`);
    return 0;
  }
  say(`::error::${verdict}`);
  return 1;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { shard: { type: "string" }, of: { type: "string" }, reports: { type: "string" }, out: { type: "string" } },
  });
  const [command, ...surface] = positionals;
  const files = surface.flatMap((argument) => argument.split(/[,\n]/)).filter((file) => file !== "");
  const total = Number(values.of);
  const shard = Number(values.shard);
  const isTotalValid = Number.isInteger(total) && total > 0 && files.length > 0;
  if (command === "files" && isTotalValid && Number.isInteger(shard) && shard >= 1 && shard <= total) {
    process.stdout.write(`${(splitShards(process.cwd(), files, total)[shard - 1] ?? []).join(",")}\n`);
  } else if (command === "score" && isTotalValid && values.reports && values.out) {
    process.exit(await scoreCampaign(process.cwd(), files, total, values.reports, values.out));
  } else {
    process.stderr.write("mutation-shards: `files --shard n --of total` or `score --of total --reports dir --out dir`, then the files\n");
    process.exit(2);
  }
}
